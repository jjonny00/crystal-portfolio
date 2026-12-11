import { useState, useEffect, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { getFaceVideoByFacetKey, getOverlayImageByFacetKey } from '../data/projects';
import { whenPerformanceTierKnown } from './usePerformanceV2';
import { loadOverlayImage } from '../loader/preloadOverlayImages';
import {
  applyArtworkMask,
  createArtworkMaskTexture,
  setArtworkMaskStrength,
} from '../components/materials/artworkMask';
import { createLogger } from '../utils/logger';

const logger = createLogger('facet-overlay');

const PROJECT_DISPLAY_SLOT = 'ProjectDisplay';
const EPSILON = 1e-5;

// The artwork is drawn by its own mesh laid over the ProjectDisplay face, not by
// swapping that face's material for it. Swapped in, the transparent artwork
// material left the face see-through while it faded — the inside of the facet
// showed — and the glass popped back once the fade finished. Layered on top, the
// face stays solid underneath and the artwork fades over it.
//
// The overlay mesh shares the facet mesh's geometry. On a multi-material mesh
// every group but ProjectDisplay gets this hidden material, which the renderer
// skips (an empty slot would also be skipped, but compile() and anything else
// walking the array would trip on it).
const HIDDEN_GROUP_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });
const NO_RAYCAST = () => {};

// The artwork fades over a fixed time and lands exactly on 0 or 1. It used to
// close a fraction of the remaining gap each frame, which never reaches 0, so it
// was cut off below 1% — and over dark glass 1% of a bright image is still a
// visible ghost, so the cut read as a pop. The case-study cut-out runs quicker:
// it has to finish in the moment before the case study covers the scene.
const FADE_SECONDS = 0.8;
const CUTOUT_FADE_SECONDS = 0.45;
const easeFade = (t) => t * t * (3 - 2 * t);

// A masked artwork lets the crystal face through in places, so the case-study
// cut-out can't hide the face under it as it stands: those places would lose their
// crystal at a stroke. The mask's transparency eases out first, leaving the photo
// opaque over the face, and eases back in once the face has returned. Short,
// because the cut-out waits on it. The refraction stays throughout: it needs no
// face behind it.
const MASK_EASE_SECONDS = 0.3;

// slot.maskLevel runs linearly 0..1 (1 = the mask as configured), eased here. It
// scales the transparency only; the optics take the configured strength as is.
const syncMaskStrength = (slot) => {
  setArtworkMaskStrength(
    slot.overlayMaterial,
    slot.maskStrength * easeFade(slot.maskLevel),
    slot.maskStrength
  );
};

// --- Face video -----------------------------------------------------------
//
// A project can name a looping video for its face (projects.js `faceVideo`, a
// base path: <base>.webm / <base>.mp4, stored upright; configureFaceVideoTexture
// turns it to the way the face draws its artwork). While that project is the one up, a
// THREE.VideoTexture takes the overlay's map; when it goes, the still (the
// project's overlayImage, its poster) comes back once the artwork has faded,
// and the video and texture are disposed. The video is never attached to the
// DOM. It pauses while the face is cut out for the case study.
//
// Not on the low tier (the poster is a normal texture there, and no video is
// requested), and not with reduced motion.

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const pickFaceVideoSource = (video, base) => {
  const webm = video.canPlayType?.('video/webm; codecs="vp9"');
  return webm ? `${base}.webm` : `${base}.mp4`;
};

const startFaceVideo = (slot) => {
  if (!slot.faceVideoBase || slot.faceVideo || typeof document === 'undefined') return;
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.preload = 'auto';
  video.src = pickFaceVideoSource(video, slot.faceVideoBase);

  const texture = new THREE.VideoTexture(video);
  const face = { video, texture, showing: false };
  slot.faceVideo = face;

  // Swap the map only once a frame exists, so the face never goes black.
  const show = () => {
    if (slot.faceVideo !== face || face.showing) return;
    configureFaceVideoTexture(texture, slot.bounds, slot.originalMaterial);
    // No mipmaps on a video: a mipmap filter would sample nothing.
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    slot.overlayMaterial.map = texture;
    slot.overlayMaterial.needsUpdate = true;
    face.showing = true;
  };
  video.addEventListener('loadeddata', show, { once: true });
  video.play?.().catch(() => {});
};

const stopFaceVideo = (slot) => {
  const face = slot.faceVideo;
  if (!face) return;
  slot.faceVideo = null;
  if (face.showing && slot.overlayMaterial.map === face.texture) {
    slot.overlayMaterial.map = slot.overlayTexture;
    slot.overlayMaterial.needsUpdate = true;
  }
  face.video.pause();
  face.video.removeAttribute('src');
  face.video.load();
  face.texture.dispose();
};

const faceMaterialOf = (slot) => {
  const materials = Array.isArray(slot.mesh.material) ? slot.mesh.material : [slot.mesh.material];
  return materials[slot.materialIndex ?? 0];
};

// Hides or restores the face itself, under the artwork. Only the case study
// does this: with the face gone, the faded-out artwork leaves the fragment open.
const setFaceHidden = (slot, hidden) => {
  slot.faceHidden = hidden;
  ensureMaterialAssignment(
    slot.mesh,
    slot.materialIndex,
    hidden ? HIDDEN_GROUP_MATERIAL : slot.originalMaterial
  );
};

const createOverlayMesh = (mesh, materialIndex, overlayMaterial) => {
  let material = overlayMaterial;
  if (materialIndex != null) {
    const count = Math.max(
      materialIndex + 1,
      Array.isArray(mesh.material) ? mesh.material.length : 1
    );
    material = new Array(count).fill(HIDDEN_GROUP_MATERIAL);
    material[materialIndex] = overlayMaterial;
  }

  const overlayMesh = new THREE.Mesh(mesh.geometry, material);
  overlayMesh.name = `${mesh.name || 'facet'}__projectOverlay`;
  overlayMesh.userData.isOverlay = true;
  // Picks belong to the face beneath, which is the same shape.
  overlayMesh.raycast = NO_RAYCAST;
  overlayMesh.frustumCulled = mesh.frustumCulled;
  overlayMesh.castShadow = false;
  overlayMesh.receiveShadow = false;
  overlayMesh.visible = false;
  mesh.add(overlayMesh);
  return overlayMesh;
};

const removeOverlayMesh = (slot) => {
  slot?.overlayMesh?.removeFromParent();
};

// Shows or hides a slot's artwork. The face's own material is never touched.
export const setOverlaySlotShown = (slot, shown) => {
  if (!slot) return;
  slot.isActive = shown;
  if (!slot.overlayMesh) return;
  // Follow the facet's geometry (the flat-normals toggle swaps it).
  if (slot.overlayMesh.geometry !== slot.mesh.geometry) {
    slot.overlayMesh.geometry = slot.mesh.geometry;
  }
  slot.overlayMesh.visible = shown;
};

// For code that re-applies a facet's material: keeps a cut-out face cut out.
export const reassertOverlayFace = (slot) => {
  if (slot?.faceHidden) setFaceHidden(slot, true);
};

// Drops a slot straight back to rest: artwork off, face back.
export const resetOverlaySlot = (slot) => {
  if (!slot) return;
  slot.targetOpacity = 0;
  slot.fadeLevel = 0;
  slot.currentOpacity = 0;
  slot.cutout = false;
  slot.maskLevel = 1;
  if (slot.overlayMaterial) {
    slot.overlayMaterial.opacity = 0;
    syncMaskStrength(slot);
  }
  if (slot.faceHidden) setFaceHidden(slot, false);
  setOverlaySlotShown(slot, false);
};

const ensureMaterialAssignment = (mesh, materialIndex, material) => {
  if (!mesh) return;

  if (materialIndex != null) {
    const current = Array.isArray(mesh.material) ? mesh.material.slice() : [mesh.material];
    current[materialIndex] = material;
    mesh.material = current;
    current.forEach((mat) => {
      if (mat && typeof mat === 'object') {
        mat.needsUpdate = true;
      }
    });
  } else {
    mesh.material = material;
    if (material && typeof material === 'object') {
      material.needsUpdate = true;
    }
  }
};

const computeSlotUVBounds = (geometry, materialIndex) => {
  if (!geometry) return null;

  const uvAttr = geometry.getAttribute('uv');
  if (!uvAttr) return null;

  const indexAttr = geometry.index;
  const hasGroups = Array.isArray(geometry.groups) && geometry.groups.length > 0;

  const groups = hasGroups
    ? geometry.groups.filter((group) =>
        materialIndex == null ? true : group.materialIndex === materialIndex
      )
    : [
        {
          start: 0,
          count: indexAttr ? indexAttr.count : uvAttr.count,
        },
      ];

  if (!groups.length) return null;

  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;

  const pushVertex = (vertexIndex) => {
    const u = uvAttr.getX(vertexIndex);
    const v = uvAttr.getY(vertexIndex);

    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  };

  groups.forEach(({ start, count }) => {
    if (indexAttr) {
      for (let i = start; i < start + count; i += 1) {
        const vertexIndex = indexAttr.array[i];
        pushVertex(vertexIndex);
      }
    } else {
      for (let i = start; i < start + count; i += 1) {
        pushVertex(i);
      }
    }
  });

  if (!isFinite(minU) || !isFinite(minV) || !isFinite(maxU) || !isFinite(maxV)) {
    return null;
  }

  const width = maxU - minU;
  const height = maxV - minV;

  if (width < EPSILON || height < EPSILON) {
    return null;
  }

  return {
    minU,
    minV,
    maxU,
    maxV,
    width,
    height,
    aspect: width / height,
  };
};

const MAX_OVERLAY_TEXTURE_SIZE = 2048;

// The artwork turned 90° clockwise and cropped to cover the face's aspect, at
// most MAX_OVERLAY_TEXTURE_SIZE on its longer side, in one draw. It used to be
// turned onto a full-size canvas first and then cropped from that one: a second
// canvas and a second full-size draw, on the frame the fragments first mount
// (the explosion into Work). The turned image is image.height × image.width;
// the crop, scale and centring are worked out on it exactly as before.
const createCoverCanvas = (image, targetAspect) => {
  if (!image || typeof document === 'undefined') return null;

  const rotatedWidth = image.height;
  const rotatedHeight = image.width;
  const overlayAspect = rotatedWidth / rotatedHeight;
  const aspect = targetAspect > 0 ? targetAspect : overlayAspect;

  let canvasWidth;
  let canvasHeight;

  if (overlayAspect >= aspect) {
    canvasHeight = rotatedHeight;
    canvasWidth = Math.max(1, Math.round(canvasHeight * aspect));
  } else {
    canvasWidth = rotatedWidth;
    canvasHeight = Math.max(1, Math.round(canvasWidth / aspect));
  }

  const largestDimension = Math.max(canvasWidth, canvasHeight);
  if (largestDimension > MAX_OVERLAY_TEXTURE_SIZE) {
    const scaleDown = MAX_OVERLAY_TEXTURE_SIZE / largestDimension;
    canvasWidth = Math.max(1, Math.round(canvasWidth * scaleDown));
    canvasHeight = Math.max(1, Math.round(canvasHeight * scaleDown));
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const scale = Math.max(
    canvas.width / rotatedWidth,
    canvas.height / rotatedHeight
  );
  const drawWidth = rotatedWidth * scale;
  const drawHeight = rotatedHeight * scale;
  const offsetX = (canvas.width - drawWidth) / 2;
  const offsetY = (canvas.height - drawHeight) / 2;

  // Place the turned image's box (offsetX, offsetY, drawWidth × drawHeight),
  // then turn: the source's top-left lands at the box's top-right, as the
  // full-size turn (translate by its width, rotate 90°) put it.
  ctx.translate(offsetX + drawWidth, offsetY);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(image, 0, 0, drawHeight, drawWidth);

  return canvas;
};

const configureOverlayTexture = (texture, bounds, referenceMaterial) => {
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;

  if (referenceMaterial?.map) {
    texture.minFilter = referenceMaterial.map.minFilter;
    texture.magFilter = referenceMaterial.map.magFilter;
    texture.anisotropy = referenceMaterial.map.anisotropy;
  } else {
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
  }

  const repeatU = bounds.width > EPSILON ? 1 / bounds.width : 1;
  const repeatV = bounds.height > EPSILON ? 1 / bounds.height : 1;
  texture.repeat.set(repeatU, repeatV);
  texture.offset.set(-bounds.minU * repeatU, -bounds.minV * repeatV);
  texture.center.set(0, 0);
  texture.rotation = 0;
  texture.needsUpdate = true;
};

// The face video is stored upright, but the face draws its artwork turned:
// the stills are turned on a canvas (above), the video by its UV transform.
// configureOverlayTexture maps the face onto q = repeat·uv + offset; the
// upright frame is q turned 90° (u = 1 − q.v, v = q.u), which in three's
// setUvTransform is the repeat swapped, a −90° rotation about (0, 0), and the
// offset moved to match.
const configureFaceVideoTexture = (texture, bounds, referenceMaterial) => {
  configureOverlayTexture(texture, bounds, referenceMaterial);
  const { x: repeatU, y: repeatV } = texture.repeat;
  const { x: offsetU, y: offsetV } = texture.offset;
  texture.repeat.set(repeatV, repeatU);
  texture.offset.set(1 - offsetV, offsetU);
  texture.center.set(0, 0);
  texture.rotation = -Math.PI / 2;
  texture.needsUpdate = true;
};

const snapshotTextureTransform = (texture) => {
  if (!texture) {
    return null;
  }

  return {
    offset: texture.offset.clone(),
    repeat: texture.repeat.clone(),
    rotation: texture.rotation ?? 0,
    center: texture.center ? texture.center.clone() : new THREE.Vector2(0.5, 0.5),
  };
};

const cloneStoredTransform = (transform) => {
  if (!transform) {
    return null;
  }

  return {
    offset: transform.offset.clone(),
    repeat: transform.repeat.clone(),
    rotation: transform.rotation ?? 0,
    center: transform.center ? transform.center.clone() : new THREE.Vector2(0.5, 0.5),
  };
};

const applyStoredTextureTransform = (texture, transform) => {
  if (!texture || !transform) return;

  texture.offset.copy(transform.offset);
  texture.repeat.copy(transform.repeat);
  texture.rotation = transform.rotation ?? 0;

  if (texture.center && transform.center) {
    texture.center.copy(transform.center);
  }

  texture.needsUpdate = true;
};

// `maskPathForFacet(facetKey)` names the artwork mask for a facet, or null for none
// (keep it stable: a new function reloads the masks). `maskStrength` is
// materials.facet.artworkMask.strength.
export const useFacetOverlayGeometry = (facetKeys, { maskPathForFacet = null, maskStrength = 1 } = {}) => {
  const [overlayImages, setOverlayImages] = useState(new Map());
  const [isReady, setIsReady] = useState(false);
  const overlaySlotsRef = useRef(new Map());
  const canvasCacheRef = useRef(new Map());
  const maskTexturesRef = useRef(new Map());
  const maskStrengthRef = useRef(maskStrength);
  // Whether face videos may play: known once the device tier is.
  const faceVideoAllowedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    whenPerformanceTierKnown().then((tier) => {
      if (cancelled) return;
      faceVideoAllowedRef.current = tier !== 'low' && !prefersReducedMotion();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    setIsReady(false);
    setOverlayImages(new Map());
    canvasCacheRef.current.clear();
    overlaySlotsRef.current.clear();

    const loadImages = async () => {
      // The tier picks a fragment's low-tier artwork where it has one (its face
      // maps differently there). Known before the scene mounts, in practice.
      const tier = await whenPerformanceTierKnown();
      if (cancelled) return;
      const entries = await Promise.all(
        facetKeys.map(async (facetKey) => {
          const imagePath = getOverlayImageByFacetKey(facetKey, tier);
          if (!imagePath) return [facetKey, null];

          try {
            // Usually already loaded: boot starts these (preloadOverlayImages).
            const image = await loadOverlayImage(imagePath);

            if (cancelled) return [facetKey, null];

            return [facetKey, image];
          } catch (error) {
            console.warn(`❌ Failed to load overlay image for ${facetKey}:`, error);
            return [facetKey, null];
          }
        })
      );

      if (cancelled) return;

      const map = new Map();
      entries.forEach(([facetKey, image]) => {
        if (image) {
          map.set(facetKey, image);
          console.log(`✅ Loaded overlay image for ${facetKey}`);
        }
      });

      setOverlayImages(map);
      setIsReady(true);
    };

    loadImages();

    return () => {
      cancelled = true;
    };
  }, [facetKeys]);

  // Masks load apart from the photos, so neither waits on the other. One that
  // arrives after its slot registered goes straight onto the slot's material;
  // registerOverlaySlot puts it on any later one.
  useEffect(() => {
    let cancelled = false;
    const textures = maskTexturesRef.current;
    const slots = overlaySlotsRef.current;

    facetKeys.forEach((facetKey) => {
      const maskPath = maskPathForFacet?.(facetKey);
      if (!maskPath) return;

      // The same cached image loader as the artwork; nothing about it is photo-specific.
      loadOverlayImage(maskPath)
        .then((image) => {
          if (cancelled) return;
          const texture = createArtworkMaskTexture(image);
          textures.set(facetKey, texture);
          const slot = slots.get(facetKey);
          if (slot) {
            applyArtworkMask(slot.overlayMaterial, texture);
            syncMaskStrength(slot);
          }
        })
        .catch((error) => {
          logger.warn(`Failed to load the artwork mask for ${facetKey}:`, error);
        });
    });

    return () => {
      cancelled = true;
      textures.forEach((texture, facetKey) => {
        const slot = slots.get(facetKey);
        if (slot?.overlayMaterial?.alphaMap === texture) {
          applyArtworkMask(slot.overlayMaterial, null);
        }
        texture.dispose();
      });
      textures.clear();
    };
  }, [facetKeys, maskPathForFacet]);

  // Strength is a uniform: a live change reaches every slot without a recompile.
  useEffect(() => {
    maskStrengthRef.current = maskStrength;
    overlaySlotsRef.current.forEach((slot) => {
      slot.maskStrength = maskStrength;
      syncMaskStrength(slot);
    });
  }, [maskStrength]);

  const getOrCreateCanvas = useCallback((image, slotAspect) => {
    const aspect = Number.isFinite(slotAspect) ? slotAspect : 1;
    const cacheKey = `${image.src || image.currentSrc || ''}|${aspect.toFixed(4)}`;
    if (canvasCacheRef.current.has(cacheKey)) {
      return canvasCacheRef.current.get(cacheKey);
    }

    const canvas = createCoverCanvas(image, aspect);
    if (canvas) {
      canvasCacheRef.current.set(cacheKey, canvas);
    }
    return canvas;
  }, []);

  const registerOverlaySlot = useCallback(
    (facetRef, facetKey) => {
      if (!facetRef?.current) return null;

      const image = overlayImages.get(facetKey);
      if (!image) return null;

      const existingSlot = overlaySlotsRef.current.get(facetKey) || null;
      let candidate = null;

      facetRef.current.traverse((child) => {
        if (candidate || !child.isMesh || child.userData?.isOverlay) return;

        const isArrayMaterial = Array.isArray(child.material);
        const materials = isArrayMaterial ? child.material : [child.material];
        const originalInfo = child.userData?.__originalMaterialInfo;
        const originalSlots = originalInfo?.slots || [];
        const materialCount = Math.max(originalSlots.length, materials.length);
        const storedProjectMap = originalInfo?.projectDisplayMap || null;
        const storedProjectTransform =
          originalInfo?.projectDisplayMapTransform || null;

        const preferredIndices = originalSlots
          .filter((slot) => (slot.name || slot.slotId) === PROJECT_DISPLAY_SLOT)
          .map((slot) => slot.index);

        const storedProjectDisplayIndex =
          typeof originalInfo?.projectDisplayIndex === 'number'
            ? originalInfo.projectDisplayIndex
            : null;

        if (
          preferredIndices.length === 0 &&
          storedProjectDisplayIndex !== null
        ) {
          preferredIndices.push(storedProjectDisplayIndex);
        }

        const indicesToCheck = preferredIndices.length
          ? preferredIndices
          : materials.map((_, index) => index);

        indicesToCheck.some((index) => {
          if (!isArrayMaterial && index > 0) {
            return false;
          }

          const materialIndex = isArrayMaterial ? index : null;
          const rawMaterial = isArrayMaterial ? materials[index] : materials[0];
          const slotMeta = originalSlots.find((slot) => slot.index === index);
          const fallbackName = rawMaterial?.name || rawMaterial?.userData?.slotId;
          const slotName = slotMeta?.name || slotMeta?.slotId || fallbackName;

          const nameMatches = slotName === PROJECT_DISPLAY_SLOT;
          const indexMatchesStored = storedProjectDisplayIndex === index;

          if (!nameMatches && !indexMatchesStored) {
            return false;
          }

          const previousSlotMatches =
            existingSlot &&
            existingSlot.mesh === child &&
            existingSlot.materialIndex === materialIndex;

          const baseMaterial = previousSlotMatches
            ? existingSlot.originalMaterial
            : rawMaterial;

          if (!baseMaterial) {
            return false;
          }

          if (!baseMaterial.map && storedProjectMap) {
            baseMaterial.map = storedProjectMap;
            if (storedProjectTransform) {
              applyStoredTextureTransform(baseMaterial.map, storedProjectTransform);
            } else {
              baseMaterial.map.needsUpdate = true;
            }
            baseMaterial.needsUpdate = true;
          }

          const bounds = computeSlotUVBounds(
            child.geometry,
            materialCount > 1 ? index : null
          );

          if (!bounds) {
            console.warn(
              `❌ Unable to compute UV bounds for ProjectDisplay slot on facet ${facetKey}`
            );
            return false;
          }

          candidate = {
            mesh: child,
            materialIndex,
            baseMaterial,
            bounds,
            storedProjectMap,
            storedProjectTransform,
          };

          return true;
        });
      });

      if (!candidate) {
        console.warn(`❌ No ProjectDisplay slot found for facet ${facetKey}`);
        return null;
      }

      const {
        mesh,
        materialIndex,
        baseMaterial,
        bounds,
        storedProjectMap,
        storedProjectTransform,
      } = candidate;

      const canvas = getOrCreateCanvas(image, bounds.aspect || 1);
      if (!canvas) {
        console.warn(`❌ Unable to prepare overlay canvas for facet ${facetKey}`);
        return null;
      }

      let overlayTexture = existingSlot?.overlayTexture || null;
      let overlayMaterial = existingSlot?.overlayMaterial || null;
      const previousOpacity = existingSlot?.currentOpacity ?? 0;
      const previousLevel = existingSlot?.fadeLevel ?? previousOpacity;
      const previousTarget = existingSlot?.targetOpacity ?? 0;
      const wasActive = existingSlot?.isActive ?? false;

      const baseMaterialChanged = baseMaterial !== existingSlot?.originalMaterial;
      const boundsChanged = existingSlot && existingSlot.bounds
        ? Math.abs(existingSlot.bounds.minU - bounds.minU) > EPSILON ||
          Math.abs(existingSlot.bounds.minV - bounds.minV) > EPSILON ||
          Math.abs(existingSlot.bounds.maxU - bounds.maxU) > EPSILON ||
          Math.abs(existingSlot.bounds.maxV - bounds.maxV) > EPSILON
        : false;

      if (!overlayTexture || baseMaterialChanged || boundsChanged) {
        if (overlayTexture) {
          overlayTexture.dispose();
        }
        overlayTexture = new THREE.CanvasTexture(canvas);
      }

      configureOverlayTexture(overlayTexture, bounds, baseMaterial);

      if (!overlayMaterial || baseMaterialChanged || boundsChanged) {
        if (overlayMaterial) {
          overlayMaterial.dispose();
        }

        overlayMaterial = new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: wasActive ? previousOpacity : 0,
          map: overlayTexture,
        });

        overlayMaterial.depthWrite = false;
        overlayMaterial.depthTest = true;
        // Drawn on the face's own triangles: pull it toward the camera so it
        // never z-fights the face beneath.
        overlayMaterial.polygonOffset = true;
        overlayMaterial.polygonOffsetFactor = -1;
        overlayMaterial.polygonOffsetUnits = -1;
        overlayMaterial.toneMapped = false;
        overlayMaterial.side = baseMaterial.side ?? THREE.FrontSide;
      } else {
        overlayMaterial.map = overlayTexture;
      }

      // This fragment's mask, if it has one and it has loaded: its own texture on
      // the raw UVs, with none of the photo's rotation, crop or transform.
      applyArtworkMask(overlayMaterial, maskTexturesRef.current.get(facetKey) ?? null);
      overlayMaterial.opacity = wasActive ? previousOpacity : 0;
      overlayMaterial.needsUpdate = true;

      const fallbackMap = baseMaterial.map || storedProjectMap || null;
      const fallbackTransform = baseMaterial.map
        ? snapshotTextureTransform(baseMaterial.map)
        : storedProjectTransform
        ? cloneStoredTransform(storedProjectTransform)
        : null;

      const slot = {
        facetKey,
        mesh,
        materialIndex,
        originalMaterial: baseMaterial,
        originalOpacity: baseMaterial.opacity ?? 1,
        originalTransparent: baseMaterial.transparent ?? false,
        originalMap: fallbackMap,
        originalMapTransform: fallbackTransform,
        overlayMaterial,
        overlayMesh: null,
        overlayTexture,
        bounds,
        targetOpacity: previousTarget,
        // fadeLevel runs linearly 0..1; currentOpacity is it eased (easeFade).
        fadeLevel: previousLevel,
        currentOpacity: previousOpacity,
        isActive: wasActive,
        cutout: existingSlot?.cutout ?? false,
        faceHidden: false,
        keepBaseMapDetached: true,
        maskStrength: maskStrengthRef.current,
        maskLevel: existingSlot?.maskLevel ?? 1,
        faceVideoBase: getFaceVideoByFacetKey(facetKey),
        faceVideo: existingSlot?.faceVideo ?? null,
      };
      syncMaskStrength(slot);
      // A re-registration keeps a playing face video, on the new material.
      if (slot.faceVideo?.showing) {
        configureFaceVideoTexture(slot.faceVideo.texture, bounds, baseMaterial);
        slot.faceVideo.texture.generateMipmaps = false;
        slot.faceVideo.texture.minFilter = THREE.LinearFilter;
        slot.overlayMaterial.map = slot.faceVideo.texture;
        slot.overlayMaterial.needsUpdate = true;
      }

      // A fresh overlay mesh each registration: cheap (no GPU resources of its
      // own), and it picks up a changed mesh, slot index or material.
      removeOverlayMesh(existingSlot);
      slot.overlayMesh = createOverlayMesh(mesh, materialIndex, overlayMaterial);

      overlaySlotsRef.current.set(facetKey, slot);

      // Ensure project artwork is rendered only by overlayMaterial so it can
      // fade independently from the base tinted facet. Only the map comes off:
      // the facet material's transparency is the crystal's as authored, and
      // forcing it opaque here (or at the end of a fade) switched the face to a
      // different render path — double-sided transparent draws back faces first —
      // which read as a pop.
      if (slot.keepBaseMapDetached && slot.originalMaterial?.map) {
        slot.originalMaterial.map = null;
        slot.originalMaterial.needsUpdate = true;
      }

      // The face keeps its own material, the artwork riding on top — unless a
      // case study had it cut out, which a re-registration mid case study keeps.
      const keepFaceHidden =
        existingSlot?.faceHidden &&
        existingSlot.mesh === mesh &&
        existingSlot.materialIndex === materialIndex;
      setFaceHidden(slot, Boolean(keepFaceHidden));
      slot.overlayMaterial.opacity = slot.currentOpacity;
      setOverlaySlotShown(slot, slot.isActive);

      return slot;
    },
    [getOrCreateCanvas, overlayImages]
  );

  const setOverlayVisibility = useCallback((facetKey, visible) => {
    const slot = overlaySlotsRef.current.get(facetKey);
    if (!slot) return;

    slot.targetOpacity = visible ? 1 : 0;

    // The face video starts with the project, once its face is showing (not
    // while a case study has it cut out); it stops once the artwork has faded
    // out (updateOverlays).
    if (visible && faceVideoAllowedRef.current && !slot.cutout && !slot.faceHidden) {
      startFaceVideo(slot);
    }

    if (visible && !slot.isActive) {
      slot.overlayMaterial.opacity = slot.currentOpacity;
      setOverlaySlotShown(slot, true);
    }
  }, []);

  // The case study's project has its face cut out (see setFaceHidden); every
  // other slot is a plain overlay. Called each frame with the current one.
  const setOverlayCutout = useCallback((facetKey) => {
    overlaySlotsRef.current.forEach((slot, key) => {
      slot.cutout = key === facetKey;
    });
  }, []);

  const updateOverlays = useCallback((deltaTime, options = {}) => {
    const forceHide = options?.forceHide === true;

    overlaySlotsRef.current.forEach((slot) => {
      if (!slot.mesh) return;

      if (forceHide) {
        if (slot.isActive || slot.faceHidden || slot.fadeLevel > 0) {
          slot.fadeLevel = 0;
          slot.currentOpacity = 0;
          slot.overlayMaterial.opacity = 0;
          slot.maskLevel = 1;
          syncMaskStrength(slot);
          if (slot.faceHidden) setFaceHidden(slot, false);
          setOverlaySlotShown(slot, false);
        }
        stopFaceVideo(slot);
        return;
      }

      // Where the artwork is headed. A case study cuts the face out: the artwork
      // comes fully up over the face, the face is hidden under it (unseen, the
      // artwork covers it), then the artwork fades away and leaves the fragment
      // open. Leaving runs it backwards — the face returns once the artwork is
      // fully back over it. Leaving the project from its case study (back to the
      // overview, say) brings the face straight back: the case study is still
      // covering the scene then.
      //
      // A masked artwork first eases its transparency out (MASK_EASE_SECONDS), so
      // the face goes under an opaque photo; it comes back once the face has.
      const masked = Boolean(slot.overlayMaterial.alphaMap);
      const maskTarget = slot.cutout || slot.faceHidden ? 0 : 1;
      if (slot.maskLevel !== maskTarget) {
        const maskStep = deltaTime / MASK_EASE_SECONDS;
        slot.maskLevel = maskTarget > slot.maskLevel
          ? Math.min(maskTarget, slot.maskLevel + maskStep)
          : Math.max(maskTarget, slot.maskLevel - maskStep);
        syncMaskStrength(slot);
      }

      let target = slot.targetOpacity > 0 ? 1 : 0;
      if (slot.cutout) {
        const maskOut = !masked || slot.maskLevel === 0;
        if (!slot.faceHidden && slot.fadeLevel >= 1 && maskOut) setFaceHidden(slot, true);
        target = slot.faceHidden ? 0 : 1;
      } else if (slot.faceHidden && (target === 0 || slot.fadeLevel >= 1)) {
        setFaceHidden(slot, false);
      }
      // A facet material re-application puts the face back; keep it cut out.
      if (slot.faceHidden && faceMaterialOf(slot) !== HIDDEN_GROUP_MATERIAL) {
        setFaceHidden(slot, true);
      }

      // The face video rests while the case study has the face cut out.
      if (slot.faceVideo) {
        const video = slot.faceVideo.video;
        const rest = slot.cutout || slot.faceHidden;
        if (rest && !video.paused) video.pause();
        else if (!rest && video.paused) video.play?.().catch(() => {});
      }

      if (!slot.isActive && target === 0 && slot.fadeLevel === 0) {
        if (slot.faceVideo) stopFaceVideo(slot);
        return;
      }
      // Shown (again) — this also keeps it on the facet's current geometry.
      setOverlaySlotShown(slot, true);

      const seconds = slot.cutout || slot.faceHidden ? CUTOUT_FADE_SECONDS : FADE_SECONDS;
      const step = deltaTime / seconds;
      slot.fadeLevel = target > slot.fadeLevel
        ? Math.min(target, slot.fadeLevel + step)
        : Math.max(target, slot.fadeLevel - step);
      slot.currentOpacity = easeFade(slot.fadeLevel);
      // Opacity is a uniform: no needsUpdate (that re-checks the program).
      slot.overlayMaterial.opacity = slot.currentOpacity;

      // Off only once it has actually reached nothing.
      if (target === 0 && slot.fadeLevel === 0) {
        stopFaceVideo(slot);
        setOverlaySlotShown(slot, false);
        if (slot.keepBaseMapDetached && slot.originalMaterial.map) {
          slot.originalMaterial.map = null;
          slot.originalMaterial.needsUpdate = true;
        }
      }
    });
  }, []);

  const cleanup = useCallback(() => {
    overlaySlotsRef.current.forEach((slot) => {
      stopFaceVideo(slot);
      if (slot.faceHidden) setFaceHidden(slot, false);
      removeOverlayMesh(slot);

      if (slot.overlayMaterial) {
        slot.overlayMaterial.dispose();
      }

      if (slot.overlayTexture) {
        slot.overlayTexture.dispose();
      }

      if (slot.originalMaterial && slot.originalMap) {
        slot.originalMaterial.map = slot.originalMap;
        if (slot.originalMapTransform) {
          applyStoredTextureTransform(slot.originalMaterial.map, slot.originalMapTransform);
        } else {
          slot.originalMaterial.map.needsUpdate = true;
        }
        slot.originalMaterial.needsUpdate = true;
      }
    });

    overlaySlotsRef.current.clear();
    canvasCacheRef.current.clear();
  }, []);

  return {
    isReady,
    registerOverlaySlot,
    setOverlayVisibility,
    setOverlayCutout,
    updateOverlays,
    cleanup,
    overlaySlots: overlaySlotsRef.current,
  };
};
