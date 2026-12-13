// FIXED: src/components/three/UnifiedCrystalScene.jsx
// Fixed facet color conflicts between hover and scroll focus

import React, { useRef, useState, useEffect, useCallback, forwardRef, useImperativeHandle, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF, Html, useCursor } from '@react-three/drei'
import * as THREE from 'three'
import FractureBurstParticles from './FractureBurstParticles'
import { getFractureRingTexture, getGlowingSphereTexture } from '../../loader/preloadFractureAssets'

// Import existing material manager
import MaterialManager from './MaterialManager'
import { attachInternalGlow, updateInternalGlow, hasInternalGlow, FACET_GLOW_PROGRAM_KEY } from '../materials/internalGlow'
import { attachEdgeWear, detachEdgeWear, updateEdgeWear, hasEdgeWear, readEdgeWear, supportsEdgeWear, ensureEdgeWearGeometry, setEdgeWearReveal, FACET_EDGE_WEAR_PROGRAM_KEY } from '../materials/edgeWear'

// Import enhanced sphere component
import GlowingSphereImage, { BLEND_STYLES } from './GlowingSphereImage'
import OrbEnergyParticles from './OrbEnergyParticles'
import FractureRingImage from './FractureRingImage'
import FractureRays from './FractureRays'
import FractureSmokePuff from './FractureSmokePuff'
import CrystalDebris, { buildCrystalDebris } from './CrystalDebris'
import projects, {
  facetKeys as canonicalFacetKeys,
  getProjectColorByFacetKey,
  getProjectModelKeyByFacetKey,
  getProjectPlacementKeyByFacetKey,
  getSceneFacetKeyByProjectId,
  getProjectIdByAnyKey,
  getProjectIdBySceneFacetKey,
  getFacetSlotByProjectId,
  getFacetSlotBySceneFacetKey
} from '../../data/projects'
import FacetLabels from './FacetLabels'
import FacetHoverParticles from './FacetHoverParticles'
import OverviewTouchPicker from './OverviewTouchPicker'
import SceneBackgroundClick from './SceneBackgroundClick'
import HeroCrystalTap from './HeroCrystalTap'
import { effects, materials as defaultCrystalMaterials, crystalWholePathForTier, projectModelPathForTier } from '../../crystalConfig'
import { projectFaceMaskPathForTier, CRYSTAL_DEBRIS_MODELS } from '../../config/assetPaths'
import { setArtworkOptics, readArtworkOptics, setArtworkOpticsDebug } from '../materials/artworkMask'
import { useFacetOverlayGeometry, resetOverlaySlot, reassertOverlayFace } from '../../hooks/useFacetOverlayGeometry'
import { ANIMATION_CONFIG } from '../../hooks/useUnifiedAnimationController'
import { useHoverCapable } from '../../hooks/useHoverCapable'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { MQ_REDUCED_MOTION } from '../../config/breakpoints'
import { createFacetMagnet, useWindowPointer, beginFacetMagnetFrame, applyFacetMagnet } from './facetMagnet'
import { createLogger } from '../../utils/logger'
import { frameEase } from '../../utils/frameEase'
// TEMPORARY DIAGNOSTIC — remove together with src/debug/edgeWearMaskDebug.js
import { inspectEdgeWearAttributes, applyEdgeWearMaskDebug, getEdgeWearDebugMode, getEdgeWearDebugOverride, installEdgeWearMaskDebug, setEdgeWearDebugParams } from '../../debug/edgeWearMaskDebug'
import { HERO_OVERVIEW_CINEMATIC_RESOLVED, HERO_OVERVIEW_EASING, HERO_RETURN_CINEMATIC } from '../../config/heroOverviewCinematicConfig'
import { easeFragmentTravel, getExplosionMoveSeconds, getFragmentTravelSeconds, startExplosionTime, stopExplosionTime } from '../../lib/explosionTime'
import { getExplosionLook, getExplosionLookScale } from '../../lib/explosionLook'
import { markHeroReformStart } from '../../lib/heroReformClock'
import { getProjectRouteMove, projectRouteProgress } from '../../lib/projectRouteClock'
import { markScenePrep } from '../../loader/loadProgress'
import { setProjectSectionsInFlow } from '../../navigation/projectSectionsFlow'
import { devShortcutsEnabled } from '../../lib/devShortcuts'

const PROJECT_DISPLAY_SLOT = 'ProjectDisplay'
// One glow program for all the debris (CrystalDebris), apart from the facets',
// which carry edge wear.
const DEBRIS_GLOW_PROGRAM_KEY = 'internalGlow-debris'
const DEBRIS_MODEL_NAMES = Object.keys(CRYSTAL_DEBRIS_MODELS)
const DEBRIS_MODEL_URLS = Object.values(CRYSTAL_DEBRIS_MODELS)
const FOCUS_ROTATION_PROGRESS_LEAD = 1
// Exponential rate the focused facet's idle float decays at when a case study
// opens. Lower is slower; ~2.2 brings it to rest over roughly the camera's move
// to the case-study pose, so the facet eases to a stop rather than snapping.
// (The usual focus handover uses 8 — see the float block in the frame loop.)
const CASE_STUDY_FLOAT_SETTLE_RATE = 2.2
const ISOLATE_FOCUSED_ROTATION_FROM_POSITION = true
const FORWARD_PRE_SWAP_WINDOW_MS = 120

// How far into the hero -> overview explosion the overview labels are released to
// begin their fade, as a fraction of the whole run (fracture hold + facet travel).
// 1 = the frame the facets land; 0.5 halves that wait.
//
// The travel is the bullet-time ease (bulletTimeBurst): the facets keep moving
// out, slowly, right through the camera's orbit, and only ease into their
// anchors at the end. At 0.9 of the run (~2.7s) they are ~98% of the way there,
// so the labels come up over a composition that reads as settled.
const LABEL_REVEAL_EXPLOSION_FRACTION = 0.9
// ...and no earlier than this far into the camera's move (its orbit takes longer
// the further round it goes, up to a full turn, so it can outlast the
// explosion). A camera that never reports its progress gets this long.
const LABEL_REVEAL_CAMERA_PROGRESS = 0.9
const LABEL_REVEAL_CAMERA_WAIT_LIMIT_MS = 2000
// Both of those points brought forward by this long (seconds), so the labels
// start coming up while the camera is still finishing its move.
const LABEL_REVEAL_LEAD_SECONDS = 0.3
// 0.14 (was 0.22): a sharper pulse from inside the crystal, gone before time
// has finished collapsing, so the split and the burst are seen (look.flash
// raises its peak).
const FORWARD_MASK_GLOW_DURATION_S = 0.14
const FORWARD_MASK_GLOW_PEAK_INTENSITY = 4.5
// Fraction of the facet travel over which the fracture glow shifts from
// flare-blue to the project color ("very quickly" / front-loaded).
const FRACTURE_GLOW_COLOR_FADE_PORTION = 0.2
const REFORM_PRE_SWAP_WINDOW_MS = 110
// After a reform is reversed back out, the overview labels come up once the facets
// are most of the way back (there is no explosion clock to time them by).
const REVERSAL_LABEL_REVEAL_DELAY_MS = 700
const REFORM_MASK_GLOW_DURATION_S = 0.2
const REFORM_MASK_GLOW_PEAK_INTENSITY = 3.5
const REFORM_FACET_MASK_GLOW_PEAK_INTENSITY = 3.5
const REFORM_SWAP_OVERLAP_MS = 100
// The orb behind the fragments (the two glow sprites) stays lit through the
// reform and fades out over this long once the fragments reach the centre, so
// it is gone as the masked swap to the whole crystal completes and the camera
// lands (HERO_RETURN_CINEMATIC: reformSeconds 2.05, durationSeconds 2.4).
const ORB_FADE_OUT_SECONDS = 0.35

// Facet hover/focus color-transition rates (progress units per second; duration ≈ 1/rate).
// The hover-out fade runs at half rate so exiting a hover fades back twice as slowly.
const FACET_COLOR_TRANSITION_SPEED = 4
const FACET_COLOR_HOVER_OUT_TRANSITION_SPEED = FACET_COLOR_TRANSITION_SPEED / 2

// Activation (hover/focus in) eases out — snappy start, settles into the peak with
// near-zero velocity. Deactivation (fade-out) eases in-and-out so it *leaves* the peak
// gently too; matching the near-zero velocity at the peak avoids a visible strength dip
// when a fade-out begins right as the ramp-up finishes.
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const FACET_EASE_ACTIVATE = 'out'
const FACET_EASE_DEACTIVATE = 'inout'

// Selecting a project pops the facet's internal glow above its active (hover/select)
// level, then eases back down to that level while the project is being viewed.
const FACET_SELECT_GLOW_BOOST_MULT = 2.3
const FACET_SELECT_GLOW_DECAY_SPEED = 1.4 // ~0.7s ease back to the active level
const easeFacetTransition = (mode, t) => (
  mode === FACET_EASE_DEACTIVATE ? easeInOutCubic(t) : easeOutCubic(t)
)

const logger = createLogger('unified-crystal-scene');

// DIAGNOSTIC TOGGLE — flat (per-face) normals for hard-faceted glass.
// Faceted reflections/refractions on a transmissive material are driven by the
// surface normal. A GLB that ships smoothed/averaged (shared) normals bends the
// reflection across facet edges and scrambles it per facet; recomputing flat
// normals (one independent normal per triangle) makes each facet reflect
// coherently.
//
// Two switches, because the whole crystal and the six project meshes are authored
// separately and need not agree. The crystal keeps the recompute. The project
// meshes are off: their exported normals are being treated as the source of truth,
// so overwriting them here would hide whatever they actually ship.
//
// A/B either at runtime with no rebuild — window.__setFlatNormals(true|false) moves
// both, window.__setProjectFlatNormals(true|false) moves just the project meshes.
let FLATTEN_CRYSTAL_NORMALS = true;
let FLATTEN_PROJECT_NORMALS = false;

// Loud, default-visible marker (plain console.log, not warn) so a stale/un-applied
// HMR module is obvious — if you don't see this after a hard reload, the dev
// server is serving old code.
if (import.meta.env.DEV) {
  console.log(
    '[flatNormals] module loaded — crystal =', FLATTEN_CRYSTAL_NORMALS,
    'projects =', FLATTEN_PROJECT_NORMALS,
  );
}

// Non-destructive, reversible per-mesh swap, so true/false can A/B without a hard
// reload:
//   userData.__originalGeometry — exported geometry, cached on the first pass and
//                                 never disposed
//   userData.__flatGeometry     — toNonIndexed -> drop normals ->
//                                 computeVertexNormals (independent per-face normals)
//
// The flat side is built on first ENABLE rather than on first sight of the mesh: a
// mesh that never turns it on never pays for it. That matters now that the project
// meshes default to off — otherwise all six would carry a second, unused geometry
// (and toNonIndexed inflates the vertex count, since every triangle stops sharing).
// Flipping one on at runtime builds it then, once.
// How much would flat normals actually change this mesh? computeVertexNormals on a
// non-indexed geometry returns exactly the geometric face normal at all three
// corners, so the angle between a shipped normal and its own triangle's face normal
// IS the change the toggle makes. Near zero everywhere means the export is already
// flat and the toggle is a visual no-op — which is a different thing from the toggle
// being broken, and the two are otherwise indistinguishable by eye.
//
// Reported by window.__compareFlatNormals(). Reads the exported geometry, so the
// answer does not depend on which side is currently swapped in.
const measureFlatNormalShift = (geometry) => {
  const pos = geometry?.attributes?.position;
  const nrm = geometry?.attributes?.normal;
  if (!pos || !nrm) return null;

  const index = geometry.index;
  const triCount = Math.floor((index ? index.count : pos.count) / 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const face = new THREE.Vector3();
  const vertexNormal = new THREE.Vector3();
  let sum = 0;
  let max = 0;
  let counted = 0;

  for (let t = 0; t < triCount; t += 1) {
    const corners = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
    a.fromBufferAttribute(pos, corners[0]);
    b.fromBufferAttribute(pos, corners[1]);
    c.fromBufferAttribute(pos, corners[2]);
    face.copy(ab.subVectors(b, a)).cross(ac.subVectors(c, a));
    if (face.lengthSq() < 1e-20) continue; // degenerate triangle, no face normal
    face.normalize();

    corners.forEach((i) => {
      vertexNormal.fromBufferAttribute(nrm, i).normalize();
      const deg = THREE.MathUtils.radToDeg(
        Math.acos(THREE.MathUtils.clamp(vertexNormal.dot(face), -1, 1)),
      );
      sum += deg;
      if (deg > max) max = deg;
      counted += 1;
    });
  }

  if (!counted) return null;
  return {
    tris: triCount,
    indexed: Boolean(index),
    meanDeg: Number((sum / counted).toFixed(2)),
    maxDeg: Number(max.toFixed(2)),
  };
};

const applyFlatNormals = (scene, enabled, label = 'scene') => {
  if (!scene) {
    if (import.meta.env.DEV) console.log(`[flatNormals] ${label} is ${scene} — nothing to process`);
    return scene;
  }
  let meshCount = 0;
  scene.traverse((child) => {
    if (!child?.isMesh || !child.geometry) return;
    meshCount += 1;

    if (!child.userData.__originalGeometry) {
      child.userData.__originalGeometry = child.geometry;
    }

    if (enabled && !child.userData.__flatGeometry) {
      const original = child.userData.__originalGeometry;
      // Non-indexed so each triangle owns its 3 vertices (no shared normals).
      const flat = original.index ? original.toNonIndexed() : original.clone();
      flat.deleteAttribute('normal');
      flat.computeVertexNormals();
      flat.attributes.normal.needsUpdate = true;
      flat.computeBoundingSphere?.();
      child.userData.__flatGeometry = flat;
    }

    // The ?? is for the impossible case only: with `enabled` true the build above
    // has just run, so falling back to the exported geometry means something threw
    // rather than that we silently chose the wrong side.
    const target = enabled
      ? (child.userData.__flatGeometry ?? child.userData.__originalGeometry)
      : child.userData.__originalGeometry;
    if (child.geometry !== target) {
      child.geometry = target;
      child.geometry.computeBoundingSphere?.();
    }

    if (import.meta.env.DEV) {
      console.log(
        `[flatNormals] ${label}/${child.name || 'mesh'} ` +
        `enabled=${enabled} verts=${child.geometry.attributes.position.count} ` +
        `wasIndexed=${!!child.userData.__originalGeometry.index}`
      );
    }
  });
  if (import.meta.env.DEV) console.log(`[flatNormals] ${label}: ${meshCount} mesh(es) traversed`);
  return scene;
};

// Edge wear stores one edge-distance triple per triangle, which an indexed geometry
// cannot hold: its vertices are shared between triangles, so there is nowhere to put
// per-triangle data. The whole crystal gets a non-indexed geometry for free from
// applyFlatNormals; the project facets, which render their exported normals, do not.
//
// This is NOT the flat-normals path and does not touch shading: toNonIndexed copies
// each shared vertex's normal to every corner that used it, so the rendered normals
// are exactly what the export specified. Only the vertex count changes. Skipped
// entirely for a mesh with no mask, so a facet GLB without edgeWear colours pays
// nothing.
//
// The flat-normals cache is moved along with it, so that toggle's "off" side keeps
// pointing at the geometry actually mounted rather than at a detached original.
// Pull one edge-wear source (materials.crystal.edgeWear or materials.facet.edgeWear)
// into the shape attachEdgeWear/updateEdgeWear expect. The defaults are the
// no-op ones, so a missing or half-written config block degrades to "no wear"
// rather than to something arbitrary.
const resolveEdgeWearParams = (source) => ({
  roughnessBoost: source?.roughnessBoost ?? 0,
  transmissionReduction: source?.transmissionReduction ?? 0,
  falloff: source?.falloff ?? 0,
  brightness: source?.brightness ?? 0,
  brightnessColor: source?.brightnessColor ?? '#ffffff',
  noiseAmount: source?.noiseAmount ?? 0,
  noiseScale: source?.noiseScale ?? 1,
});

// Does anything in this model carry the edgeWear vertex mask? Facet GLBs are being
// masked one at a time, so this decides per model whether the injection is worth
// attaching at all.
const sceneHasEdgeWearMask = (scene) => {
  let has = false;
  scene?.traverse((child) => {
    if (has || !child.isMesh || child.userData?.isOverlay) return;
    if (child.geometry?.attributes?.color) has = true;
  });
  return has;
};

const unshareForEdgeWear = (scene, label = 'scene') => {
  scene?.traverse((child) => {
    if (!child?.isMesh || !child.geometry) return;
    const geometry = child.geometry;
    if (!geometry.attributes.color) return;   // no mask on this mesh
    if (!geometry.index) return;              // already unshared
    if (geometry.attributes.aEdgeDist) return; // already prepared

    const unshared = geometry.toNonIndexed();
    unshared.computeBoundingSphere?.();
    if (child.userData.__originalGeometry === geometry) {
      child.userData.__originalGeometry = unshared;
    }
    child.geometry = unshared;

    if (import.meta.env.DEV) {
      console.log(
        `[edgeWear] unshared ${label}/${child.name || 'mesh'} for the mask: ` +
        `${geometry.attributes.position.count} -> ${unshared.attributes.position.count} verts`
      );
    }
  });
};

// Module-level scratch objects reused inside per-frame loops to avoid GC churn.
// Safe because each is fully consumed synchronously before the next write; never
// retained across iterations or returned to callers.
const _anchorOffsetScratch = new THREE.Vector3();
const _anchorRotatedOffsetScratch = new THREE.Vector3();
const _facetBaseEulerScratch = new THREE.Euler();
const _facetFinalEulerScratch = new THREE.Euler();
const _facetFinalQuatScratch = new THREE.Quaternion();
const _facetMagnetTargetScratch = new THREE.Vector3();

// A fragment's slight tumble as it flies out: `radians` about its own axis
// (fixed per fragment, from its index), pivoting on the fragment's centre
// rather than its origin so it turns in place instead of swinging.
const _fragmentCentres = new WeakMap();
const _tumbleBoxScratch = new THREE.Box3();
const _tumbleAxisScratch = new THREE.Vector3();
const _tumbleQuatScratch = new THREE.Quaternion();
const _tumbleBeforeScratch = new THREE.Vector3();
const _tumbleAfterScratch = new THREE.Vector3();
const applyFragmentTumble = (object, index, radians) => {
  let centre = _fragmentCentres.get(object);
  if (!centre) {
    object.updateWorldMatrix(true, true);
    _tumbleBoxScratch.setFromObject(object);
    if (_tumbleBoxScratch.isEmpty()) return;
    centre = object.worldToLocal(_tumbleBoxScratch.getCenter(new THREE.Vector3()));
    _fragmentCentres.set(object, centre);
  }
  const axis = _tumbleAxisScratch.set(
    Math.sin(index * 2.399 + 0.7),
    Math.cos(index * 1.713 + 0.3),
    Math.sin(index * 3.137 + 1.1),
  ).normalize();
  // 0.65–1× the full tumble, alternating direction fragment to fragment.
  const share = (0.65 + 0.35 * Math.abs(Math.sin(index * 12.9898 + 4.1))) * (index % 2 ? -1 : 1);
  _tumbleBeforeScratch.copy(centre).multiply(object.scale).applyQuaternion(object.quaternion);
  object.quaternion.multiply(_tumbleQuatScratch.setFromAxisAngle(axis, radians * share));
  _tumbleAfterScratch.copy(centre).multiply(object.scale).applyQuaternion(object.quaternion);
  object.position.add(_tumbleBeforeScratch).sub(_tumbleAfterScratch);
};
const vectorToPlain = (v) => v ? ({ x: Number(v.x?.toFixed?.(4) ?? v.x), y: Number(v.y?.toFixed?.(4) ?? v.y), z: Number(v.z?.toFixed?.(4) ?? v.z) }) : null;
const quaternionToPlain = (q) => q ? ({ x: Number(q.x?.toFixed?.(4) ?? q.x), y: Number(q.y?.toFixed?.(4) ?? q.y), z: Number(q.z?.toFixed?.(4) ?? q.z), w: Number(q.w?.toFixed?.(4) ?? q.w) }) : null;
const objectTransformSnapshot = (object) => {
  if (!object) return null;
  object.updateMatrixWorld?.(true);
  const worldPosition = new THREE.Vector3();
  const worldQuaternion = new THREE.Quaternion();
  const worldScale = new THREE.Vector3();
  object.matrixWorld.decompose(worldPosition, worldQuaternion, worldScale);
  return {
    name: object.name || object.type || null,
    localPosition: vectorToPlain(object.position),
    localQuaternion: quaternionToPlain(object.quaternion),
    localScale: vectorToPlain(object.scale),
    worldPosition: vectorToPlain(worldPosition),
    worldQuaternion: quaternionToPlain(worldQuaternion),
    worldScale: vectorToPlain(worldScale),
  };
};
const _facetCentroidScratch = new THREE.Vector3();
const facetCentroidSnapshot = (refs) => {
  let x = 0; let y = 0; let z = 0; let count = 0;
  refs.forEach((ref) => {
    if (!ref?.current) return;
    ref.current.getWorldPosition(_facetCentroidScratch);
    x += _facetCentroidScratch.x; y += _facetCentroidScratch.y; z += _facetCentroidScratch.z; count += 1;
  });
  return count ? vectorToPlain({ x: x / count, y: y / count, z: z / count }) : null;
};

// One-shot GPU warmup. The hero→overview effects (fracture ring, orb + backdrop
// glow, orb energy motes, crack rays) and the exploded facets are normally not
// visibly rendered during hero — so their shader programs compile and their
// textures upload to the GPU all in the single frame the transition starts,
// producing a visible freeze the *first* time it plays.
//
// To avoid that, the effect components are mounted invisibly (via their `warmup`
// prop) as soon as the models load, and this component then does one real
// off-screen render with everything visible while the crystal is still idle in
// the hero (see runWarmupRender). After this runs once, the real trigger just
// flips the already-warm objects visible — no compile, no upload, no hitch.
//
// The exploded facets (heavy transmissive glass) plus the fracture effects are
// NOT visibly rendered during hero, so their shader PROGRAMS only compile on the
// transition frame — where three's linkProgram/getProgramInfoLog blocks the main
// thread for hundreds of ms (confirmed via Performance profile).
//
// `gl.compile()` is not enough here: a program is keyed by material defines +
// geometry attributes + mesh type (morph/skin) + full render state (lights, env,
// tone mapping, and the transmission pass). `compile()` doesn't reproduce the
// transmission pass, and plain-Mesh proxies drop mesh-type flags, so it compiled
// the WRONG variants and the real ones stayed cold. The only reliable way to get
// the exact programs is a REAL render.
//
// So: clone the facet meshes (clone() preserves class + morph/skin and shares
// geometry+material → identical cache key), add them to the real scene, force
// every scene object visible for ONE off-screen render, then restore. That
// compiles every program the transition needs via the real path — the
// unavoidable link stall now happens here, during the invisible hero idle,
// instead of mid-transition.
const runWarmupRender = (gl, scene, camera, roots) => {
  const proxies = [];
  roots.forEach((root) => {
    root?.traverse?.((obj) => {
      if (obj.isMesh && obj.geometry && obj.material) {
        const proxy = obj.clone(false); // same class → morph/skin/attrib flags preserved
        proxy.frustumCulled = false;
        scene.add(proxy);
        proxies.push(proxy);
      }
    });
  });

  // Force everything visible so a single real render touches every material
  // (the effect meshes are mounted but invisible during hero).
  const savedVisibility = [];
  scene.traverse((obj) => {
    savedVisibility.push([obj, obj.visible]);
    obj.visible = true;
  });
  proxies.forEach((p) => { p.visible = true; });

  const target = new THREE.WebGLRenderTarget(8, 8);
  const prevTarget = gl.getRenderTarget();
  try {
    gl.setRenderTarget(target);
    gl.render(scene, camera);
  } finally {
    gl.setRenderTarget(prevTarget);
    target.dispose();
    savedVisibility.forEach(([obj, v]) => { obj.visible = v; });
    proxies.forEach((p) => scene.remove(p));
  }
};

// Frames drawn after the warmup before the loader counts the scene as ready: the
// first ones through the full post-processing chain still have work of their own.
const WARMUP_SETTLE_FRAMES = 3;

const SceneWarmup = ({ active, geometryRoots = [] }) => {
  const { gl, scene, camera } = useThree();
  const doneRef = useRef(false);
  const framesSinceWarmupRef = useRef(-1);

  // The loader's last steps (src/loader/loadProgress.js): warmup compiled, then a
  // few real frames drawn.
  useFrame(() => {
    if (framesSinceWarmupRef.current < 0) return;
    framesSinceWarmupRef.current += 1;
    if (framesSinceWarmupRef.current === WARMUP_SETTLE_FRAMES) markScenePrep('frames');
  });

  // Read geometryRoots through a ref so a new array identity each render doesn't
  // retrigger the effect (which would cancel the pending warmup rAF every frame
  // and never fire it).
  const geometryRootsRef = useRef(geometryRoots);
  geometryRootsRef.current = geometryRoots;

  useEffect(() => {
    if (!active || doneRef.current || !gl || !scene || !camera) return undefined;
    doneRef.current = true;

    // Wait two frames so materials (and the invisible effect meshes) are fully
    // in place before we do the warmup render.
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        try {
          [getFractureRingTexture(), getGlowingSphereTexture()].forEach((tex) => {
            if (tex) gl.initTexture(tex);
          });
          // One real off-screen render with everything (incl. facet proxies)
          // visible — compiles every transition shader now, during hero idle.
          runWarmupRender(gl, scene, camera, geometryRootsRef.current.filter(Boolean));
        } catch {
          // Warmup is best-effort; never let it break the scene.
        }
        markScenePrep('warmup');
        framesSinceWarmupRef.current = 0;
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [active, gl, scene, camera]);

  return null;
};

const UnifiedCrystalScene = forwardRef(({
  animationData,
  config,
  materialVariant = 'default',
  performanceProfile = { useNormalMaps: true, textureQuality: 'high', pbrQuality: 'high', usePBR: true },
  isMobile = false,
  simplifiedAnimations = false,
  scrollToProgress,
  scrollToProject,
  onDirectProjectSelect,
  onFractureStart,
  onBackgroundClick = null,
  onHeroCrystalTap = null,
  onFocusedFacetClick = null,
  sharedCameraMoveProgressRef = null,
  introRevealRef = null,
  heroOverviewRuntime = null,
  holdOverviewLabels = false,
  heroOverviewExplosionClockRef = null,
}, ref) => {
  // Component refs for crystal animation
  const crystalGroupRef = useRef();
  const wholeCrystalRef = useRef();
  const facetRefs = useRef([]);
  const facetsGroupRef = useRef();
  const crystalMaterialRef = useRef();

  // TEMPORARY DIAGNOSTIC — live scene/renderer for the edge-wear mask audit.
  // Selector form on purpose: `useThree()` with no selector subscribes to the whole
  // r3f store and would re-render this component on every size/state change. `scene`
  // and `gl` are stable for the canvas lifetime, so these never re-render it.
  const r3fScene = useThree((s) => s.scene);
  const r3fGl = useThree((s) => s.gl);

  // Sphere state
  const [sphereVisible, setSphereVisible] = useState(false);
  const [ringVisible, setRingVisible] = useState(false);
  const [burstId, setBurstId] = useState(0);
  const [heroOverviewEffectsManualMode, setHeroOverviewEffectsManualMode] = useState(false);
  const [heroOverviewRingTriggerId, setHeroOverviewRingTriggerId] = useState(0);
  const [heroOverviewExplosionBurstId, setHeroOverviewExplosionBurstId] = useState(0);
  
  // Crystal state tracking
  const [showWholeCrystal, setShowWholeCrystal] = useState(true);
  const [showFacets, setShowFacets] = useState(false);
  const lastCrystalForm = useRef('whole');

  // Track rotation at fracture start so we can slerp back to neutral
  const fractureStartQuatRef = useRef(new THREE.Quaternion());
  const neutralQuat = useMemo(() => new THREE.Quaternion(), []);
  const origin = useMemo(() => new THREE.Vector3(0, 0, 0), []);
  const swapMaskGlowColor = useMemo(() => new THREE.Color('#2e3fff'), []);
  
  // Debug panel state
  const [showCrystalDebug, setShowCrystalDebug] = useState(false);
  const heroOverviewFragmentWriterLoggedRef = useRef(false);
  const heroOverviewFragmentPhaseLoggedRef = useRef(new Set());
  const heroOverviewFragmentObservedPhaseLoggedRef = useRef(new Set());
  const heroOverviewFragmentAlignmentPhaseLoggedRef = useRef(new Set());
  const heroOverviewFragmentResolvedConfigLoggedRef = useRef(new Set());
  const heroOverviewFragmentFinalTransformLoggedRef = useRef(new Set());
  const heroOverviewFragmentTravelLoggedRef = useRef(new Set());
  const heroOverviewFragmentPreviousTravelProgressRef = useRef(new Map());
  const heroOverviewPostCompleteWriterLoggedRef = useRef(new Set());
  const heroOverviewFragmentCurveSampleLoggedRef = useRef(new Set());
  const heroOverviewFragmentTimingResolvedLoggedRef = useRef(false);
  const heroOverviewTravelDistanceAuditLoggedRef = useRef(false);
  const heroOverviewVisibleTravelSampleLoggedRef = useRef(new Set());
  const heroOverviewEffectsRunStartedAtRef = useRef(null);
  const heroOverviewParticlesTriggeredRef = useRef(false);
  const heroOverviewRingTriggeredRef = useRef(false);
  const heroOverviewExplosionParticlesTriggeredRef = useRef(false);
  const heroOverviewParticlesSuppressedRef = useRef(false);
  const heroOverviewRingSuppressedRef = useRef(false);
  const heroOverviewEffectsImmediateBypassRef = useRef(false);
  const heroOverviewEffectsFrameRef = useRef(0);
  const heroOverviewEffectsDiagnosticsRef = useRef({
    particlesTriggered: false,
    particlesTriggerFrame: null,
    particlesTriggerTime: null,
    particlesTriggerSource: null,
    particlesSuppressedByConfig: false,
    ringTriggered: false,
    ringTriggerFrame: null,
    ringTriggerTime: null,
    ringTriggerSource: null,
    ringSuppressedByConfig: false,
    runExplodeSwapImmediateEffectsBypassedForHeroOverview: false,
    nonHeroOverviewFallbackBehaviorPreserved: true,
    particleTriggerValue: null,
    burstId: null,
    particlesTriggeredCountForRun: 0,
    lastBurstGeneratedFrame: null,
    lastBurstGeneratedTime: null,
    lastGeneratedParticleCount: null,
    lastGeneratedParticleSpread: null,
    lastGeneratedParticleSpawnRadius: null,
    lastGeneratedEmitterScale: null,
    lastGeneratedEmitterPosition: null,
    lastGeneratedInitialBoundsXMin: null,
    lastGeneratedInitialBoundsXMax: null,
    lastGeneratedInitialBoundsYMin: null,
    lastGeneratedInitialBoundsYMax: null,
    lastGeneratedInitialBoundsZMin: null,
    lastGeneratedInitialBoundsZMax: null,
    lastGeneratedInitialRadiusMin: null,
    lastGeneratedInitialRadiusMax: null,
    lastGeneratedTravelDistanceMin: null,
    lastGeneratedTravelDistanceMax: null,
    spreadAppliedToInitialPosition: false,
    spreadAppliedToVelocityOrTravel: false,
    emitterScaleAppliedToInitialPosition: false,
    emitterScaleAppliedToVelocityOrTravel: false,
    lastGeneratedLifetimeMin: null,
    lastGeneratedLifetimeMax: null,
    lastGeneratedVelocityMin: null,
    lastGeneratedVelocityMax: null,
    lastGeneratedSpeedMin: null,
    lastGeneratedSpeedMax: null,
    lastGeneratedSizeMin: null,
    lastGeneratedSizeMax: null,
    lastGeneratedOpacity: null,
    lifetimeMode: null,
    speedMode: null,
    sizeMode: null,
    opacityMode: null,
    lifetimeSource: null,
    speedSource: null,
    resolvedParticleBlending: null,
    lifetimeWasFixed: false,
    lifetimeWasRandomized: false,
    speedWasFixed: false,
    speedWasRandomized: false,
    sizeWasFixed: false,
    sizeWasDefaultRandomized: false,
    opacityWasConfigDriven: false,
    regeneratedThisFrame: false,
    regenerationReason: null,
    generationCountForCurrentTrigger: 0,
    invalidParticleRuntimeValues: [],
    onBurstGeneratedCausedRegeneration: false,
    particleCountAppliedDuringLastBurst: false,
    particleSpreadAppliedDuringLastBurst: false,
  });

  const deriveFragmentVisualTiming = (runtimeState, explosionProgress) => {
    const timing = runtimeState?.timing || {};
    const fractureChargeEnd = THREE.MathUtils.clamp(timing.fractureChargeEnd ?? 0.0933333333, 0, 1);
    const explosionImpulseEnd = THREE.MathUtils.clamp(timing.explosionImpulseEnd ?? 0.24, fractureChargeEnd, 1);
    const bulletTimeSlowdownEnd = THREE.MathUtils.clamp(timing.bulletTimeSlowdownEnd ?? 0.72, explosionImpulseEnd, 1);
    const overviewSettleEnd = THREE.MathUtils.clamp(timing.overviewSettleEnd ?? 1, bulletTimeSlowdownEnd, 1);
    const clampedExplosionProgress = THREE.MathUtils.clamp(explosionProgress, 0, 1);
    const mappedMainProgress = THREE.MathUtils.lerp(fractureChargeEnd, 1, clampedExplosionProgress);

    let fragmentVisualPhase = 'complete';
    if (mappedMainProgress < explosionImpulseEnd) fragmentVisualPhase = 'explosionImpulse';
    else if (mappedMainProgress < bulletTimeSlowdownEnd) fragmentVisualPhase = 'bulletTimeSlowdown';
    else if (mappedMainProgress < overviewSettleEnd) fragmentVisualPhase = 'overviewSettle';

    const fragmentVisualProgress = clampedExplosionProgress;

    return {
      fragmentVisualPhase,
      fragmentVisualProgress,
    };
  };

  const resolveHeroOverviewFragmentTravel = (runtimeSettings, sharedProgressEased) => {
    const zeroRotationOffset = new THREE.Euler(0, 0, 0, 'XYZ');
    if (sharedProgressEased == null) {
      return {
        travelProgress: 1,
        useBaseInterpolation: true,
        computedRotationOffset: zeroRotationOffset,
        appliedRotationOffset: zeroRotationOffset,
      };
    }

    const timing = runtimeSettings || {};
    const progress = THREE.MathUtils.clamp(sharedProgressEased ?? 0, 0, 1);
    const easeOutPower = (t, strength) => {
      const clampedT = THREE.MathUtils.clamp(t, 0, 1);
      const clampedStrength = Math.max(1, Number(strength ?? 2.4));
      return THREE.MathUtils.clamp(1 - ((1 - clampedT) ** clampedStrength), 0, 1);
    };
    const easeOutNormalizedExpo = (t, impulseRate, timeExponent) => {
      const clampedT = THREE.MathUtils.clamp(t, 0, 1);
      const safeRate = Math.max(0.0001, Number(impulseRate ?? 5.5));
      const safeExponent = Math.max(0.0001, Number(timeExponent ?? 1.35));
      const shapedT = clampedT ** safeExponent;
      const raw = 1 - Math.exp(-safeRate * shapedT);
      const normalizer = 1 - Math.exp(-safeRate);
      if (normalizer <= 0.0000001) return clampedT;
      return THREE.MathUtils.clamp(raw / normalizer, 0, 1);
    };
    const travelEaseType = timing.heroOverviewMotionEaseType ?? 'expoOut';
    const travelEaseStrength = Math.max(
      1,
      Number(timing.fragmentTravelEaseStrength ?? timing.fragmentTravelCurveStrength ?? 2.4),
    );
    const travelImpulseRate = Math.max(0.0001, Number(timing.fragmentTravelImpulseRate ?? 5.5));
    const travelTimeExponent = Math.max(0.0001, Number(timing.fragmentTravelTimeExponent ?? 1.35));
    const travelProgress = progress;

    const clampedTravelProgress = THREE.MathUtils.clamp(travelProgress, 0, 1);
    const appliedRotationOffset = zeroRotationOffset.clone();
    const computedRotationOffset = zeroRotationOffset.clone();

    return {
      travelProgress: clampedTravelProgress,
      travelEaseType,
      travelEaseStrength,
      travelImpulseRate,
      travelTimeExponent,
      useBaseInterpolation: false,
      computedRotationOffset,
      appliedRotationOffset,
    };
  };
  
  // FIXED: Better hover state tracking
  const [hoveredFacet, setHoveredFacet] = useState(null);
  const hoveredFacetRef = useRef(null);

  // Track material updates so we can reapply when ready
  const [materialVersion, setMaterialVersion] = useState(0);
  const hoverSourcesRef = useRef({});

  // FIXED: Better tracking of focus changes
  const prevFocusedFacetRef = useRef(null);
  const prevMaterialVersionRef = useRef(materialVersion);
  const prevOverlaysReadyRef = useRef(false);
  const focusUpdateTimeoutRef = useRef();
  const inActiveOverview =
    animationData?.currentZone === 'overview' &&
    animationData?.crystalForm === 'exploded' &&
    animationData?.isTransitioning === false;
  const cameraSettled = animationData?.cameraSettled === true;
  const cameraMoveProgress = sharedCameraMoveProgressRef?.current ?? animationData?.cameraMoveProgress ?? 1;
  const hoverInteractionReady =
    animationData?.currentZone === 'overview' &&
    animationData?.crystalForm === 'exploded' &&
    (animationData?.isTransitioning === false || cameraSettled || cameraMoveProgress >= 0.995);

  const heroOverviewFractureTimingRouteActiveRef = useRef(false);
  const hoverCapable = useHoverCapable();
  useCursor(Boolean(hoverCapable && hoveredFacet));

  // Overview cursor magnetism (see facetMagnet.js). Mouse-only, and off for
  // reduced motion and the simplified-animation tier.
  const reducedMotion = useMediaQuery(MQ_REDUCED_MOTION);
  const magnetEnabled = Boolean(
    effects.idle.magnet?.enabled && hoverCapable && !reducedMotion && !simplifiedAnimations
  );
  const magnetPointerRef = useWindowPointer(magnetEnabled);
  const facetMagnetRef = useRef(null);
  if (!facetMagnetRef.current) facetMagnetRef.current = createFacetMagnet();
  const facetMagnetFrameRef = useRef({});

  const mergedConfig = config;

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const hero = mergedConfig?.cameraPositions?.hero;
    const overview = mergedConfig?.cameraPositions?.overview;
    logger.debug('📷 Effective layout camera positions', { hero, overview });
  }, [mergedConfig?.cameraPositions?.hero, mergedConfig?.cameraPositions?.overview]);

  const crystalConfig = animationData?.crystalConfig;
  const heroOverviewParticlesConfig = HERO_OVERVIEW_CINEMATIC_RESOLVED.particles;
  // Per-tier share of the explosion sparkles (deviceProfiles explosionParticleScale).
  const explosionParticleScale = performanceProfile?.explosionParticleScale ?? 1;
  const heroOverviewRingConfig = HERO_OVERVIEW_CINEMATIC_RESOLVED.ring;
  const heroOverviewShardBurstConfig = HERO_OVERVIEW_CINEMATIC_RESOLVED.shardBurst;
  const heroOverviewExplosionParticlesConfig = HERO_OVERVIEW_CINEMATIC_RESOLVED.explosionParticles;
  const heroOverviewCameraForceConfig = HERO_OVERVIEW_CINEMATIC_RESOLVED.cameraForce;
  const resetHeroOverviewEffectsRun = useCallback((startedAt = null) => {
    heroOverviewEffectsRunStartedAtRef.current = startedAt;
    heroOverviewParticlesTriggeredRef.current = false;
    heroOverviewRingTriggeredRef.current = false;
    heroOverviewExplosionParticlesTriggeredRef.current = false;
    heroOverviewParticlesSuppressedRef.current = false;
    heroOverviewRingSuppressedRef.current = false;
    heroOverviewEffectsImmediateBypassRef.current = false;
    heroOverviewEffectsDiagnosticsRef.current = {
      particlesTriggered: false,
      particlesTriggerFrame: null,
      particlesTriggerTime: null,
      particlesTriggerSource: null,
      particlesSuppressedByConfig: false,
      ringTriggered: false,
      explosionParticlesTriggered: false,
      explosionParticlesTriggerFrame: null,
      explosionParticlesTriggerTime: null,
      explosionParticlesGenerationRanges: null,
      shardBurstTriggerAt: heroOverviewShardBurstConfig.triggerAt,
      shardBurstActivePhase: 'idle',
      cameraImpactState: { active: false, phase: 'idle' },
      ringTriggerFrame: null,
      ringTriggerTime: null,
      ringTriggerSource: null,
      ringSuppressedByConfig: false,
      runExplodeSwapImmediateEffectsBypassedForHeroOverview: false,
      nonHeroOverviewFallbackBehaviorPreserved: true,
      lastGeneratedParticleCount: null,
      lastGeneratedParticleSpread: null,
      lastGeneratedParticleSpawnRadius: null,
      lastGeneratedEmitterScale: null,
      lastGeneratedInitialBoundsXMin: null,
      lastGeneratedInitialBoundsXMax: null,
      lastGeneratedInitialBoundsYMin: null,
      lastGeneratedInitialBoundsYMax: null,
      lastGeneratedInitialBoundsZMin: null,
      lastGeneratedInitialBoundsZMax: null,
      lastGeneratedInitialRadiusMin: null,
      lastGeneratedInitialRadiusMax: null,
      lastGeneratedTravelDistanceMin: null,
      lastGeneratedTravelDistanceMax: null,
      spreadAppliedToInitialPosition: false,
      spreadAppliedToVelocityOrTravel: false,
      emitterScaleAppliedToInitialPosition: false,
      emitterScaleAppliedToVelocityOrTravel: false,
      particleCountAppliedDuringLastBurst: false,
      particleSpreadAppliedDuringLastBurst: false,
    };
  }, []);

  // Every explosion out of hero — into the overview or straight to About — runs the
  // same fracture effects, so this is no longer gated on the destination zone.
  const isHeroOverviewFractureTimingRouteCandidate = animationData?.crystalForm === 'exploded';
  const getHeroOverviewFractureTimingState = useCallback(() => {
    const normalizeDuration = (value, fallback, allowZero = false) => {
      const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
      const seconds = numeric > 10 ? numeric / 1000 : numeric;
      const min = allowZero ? 0 : 0.0001;
      return Math.max(min, Number.isFinite(seconds) ? seconds : fallback);
    };
    const originalCrystalFracturePause = normalizeDuration(crystalConfig?.fracturePause, 0.5, true);
    const originalCrystalExplodeDuration = normalizeDuration(crystalConfig?.explodeDuration, 1.6);
    const originalFacetTravelDuration = Math.max(0.0001, originalCrystalExplodeDuration - originalCrystalFracturePause);
    const fractureConfig = HERO_OVERVIEW_CINEMATIC_RESOLVED.fracture;
    const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
    const runtimeIndicatesHeroOverview = Boolean(
      runtimeSnapshot?.active ||
      runtimeSnapshot?.phase === 'fractureCharge' ||
      runtimeSnapshot?.phase === 'explosionImpulse' ||
      runtimeSnapshot?.phase === 'bulletTimeSlowdown' ||
      runtimeSnapshot?.phase === 'overviewTravel' ||
      runtimeSnapshot?.phase === 'overviewSettle'
    );

    if (animationData?.crystalForm !== 'exploded') {
      heroOverviewFractureTimingRouteActiveRef.current = false;
    } else if (isHeroOverviewFractureTimingRouteCandidate && runtimeIndicatesHeroOverview) {
      heroOverviewFractureTimingRouteActiveRef.current = true;
    }

    const routeLocal = Boolean(
      isHeroOverviewFractureTimingRouteCandidate &&
      heroOverviewFractureTimingRouteActiveRef.current
    );
    const effectiveCrystalFracturePause = routeLocal ? fractureConfig.holdDuration : originalCrystalFracturePause;
    // The fragments travel on the explosion's bullet-time clock (lib/explosionTime):
    // for as long as the camera's move takes, so they land together.
    const effectiveFacetTravelDuration = routeLocal ? getFragmentTravelSeconds() : originalFacetTravelDuration;
    const effectiveCrystalExplodeDuration = routeLocal
      ? effectiveCrystalFracturePause + effectiveFacetTravelDuration
      : originalCrystalExplodeDuration;
    const fractureTravelEase = routeLocal ? 'explosionTime' : 'legacy-crystalConfig.explosionEase/shared-expoOut';
    const travelEaseFunction = routeLocal ? easeFragmentTravel : null;
    return {
      routeLocal,
      fractureConfig,
      fractureConfigWired: Boolean(fractureConfig?.wired),
      fractureTimingSource: routeLocal
        ? 'HERO_OVERVIEW_CINEMATIC_CONFIG.fracture'
        : 'animationData.crystalConfig',
      originalCrystalFracturePause,
      originalCrystalExplodeDuration,
      originalFacetTravelDuration,
      effectiveCrystalFracturePause,
      effectiveCrystalExplodeDuration,
      effectiveFacetTravelDuration,
      fractureHoldDurationSeconds: effectiveCrystalFracturePause,
      fractureTravelDurationSeconds: effectiveFacetTravelDuration,
      fractureTotalDurationSeconds: effectiveCrystalExplodeDuration,
      fractureTravelEase,
      travelEaseFunction,
      fractureDistanceMultiplier: routeLocal ? fractureConfig.fractureDistanceMultiplier : 1,
      multipliersWired: fractureConfig.multipliersWired,
      defaultsPreservePreviousBehavior: Boolean(
        fractureConfig.holdDuration === 0.6 &&
        fractureConfig.travelDuration === 2.5 &&
        fractureConfig.travelEase === 'easeOutExpo'
      ),
      invalidFractureConfigFallbackState: {
        fallbackUsed: Boolean(fractureConfig.fallbackUsed),
        invalidKeys: fractureConfig.invalidKeys || [],
      },
    };
  }, [
    animationData?.crystalForm,
    animationData?.currentZone,
    animationData?.state,
    animationData?.viewMode,
    crystalConfig?.explodeDuration,
    crystalConfig?.fracturePause,
    heroOverviewRuntime,
    isHeroOverviewFractureTimingRouteCandidate,
  ]);

  useEffect(() => {
    if (typeof globalThis === 'undefined') return undefined;
    globalThis.__printHeroOverviewFractureTimingConfig = () => {
      const timing = getHeroOverviewFractureTimingState();
      const { travelEaseFunction, ...timingForLog } = timing;
      console.log('[hero-overview-fracture-timing] config', {
        facetExplosionTriggerSource: 'animationData.crystalForm -> UnifiedCrystalScene pendingExplodeSwapAtRef -> runExplodeSwap()',
        facetTravelProgressSource: timing.routeLocal
          ? 'config-driven elapsed explosion progress after holdDuration'
          : 'crystalConfig elapsed explosion progress',
        facetTravelDurationSource: timing.fractureTimingSource,
        facetTravelEasingSource: timing.routeLocal
          ? `HERO_OVERVIEW_EASING.${timing.fractureTravelEase}`
          : timing.fractureTravelEase,
        facetRotationProgressSource: 'same effective explosion progress/easing used by facet travel',
        particleTriggerSource: timing.routeLocal
          ? 'HERO_OVERVIEW_CINEMATIC_CONFIG.particles.triggerAt -> burstId'
          : 'runExplodeSwap() burstId legacy fallback',
        ringTriggerSource: timing.routeLocal
          ? 'HERO_OVERVIEW_CINEMATIC_CONFIG.ring.triggerAt -> FractureRingImage manual trigger'
          : 'runExplodeSwap() ringVisible + FractureRingImage crystalForm watcher legacy fallback',
        cameraTimelineSource: 'HERO_OVERVIEW_CINEMATIC_CONFIG.timeline',
        cameraAndFacetTimelinesSynchronized: false,
        cameraFacetSynchronizationNotes: timing.routeLocal
          ? 'Both systems read heroOverviewCinematicConfig, but camera progress and facet explosion progress remain separate clocks.'
          : 'Legacy crystalConfig path is active, so camera config does not drive facet timing.',
        ...timingForLog,
      });
    };
    return () => {
      if (globalThis.__printHeroOverviewFractureTimingConfig) {
        delete globalThis.__printHeroOverviewFractureTimingConfig;
      }
    };
  }, [getHeroOverviewFractureTimingState]);

  const getHeroOverviewEffectsTimingState = useCallback(() => {
    const timing = getHeroOverviewFractureTimingState();
    const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
    const startedAt = runtimeSnapshot?.startedAt || heroOverviewEffectsRunStartedAtRef.current || null;
    const elapsedSeconds = startedAt ? Math.max(0, (performance.now() - startedAt) / 1000) : null;
    return {
      routeLocal: timing.routeLocal,
      runtimeStartedAt: startedAt,
      elapsedSeconds,
      particles: heroOverviewParticlesConfig,
      explosionParticles: heroOverviewExplosionParticlesConfig,
      shardBurst: heroOverviewShardBurstConfig,
      cameraForce: heroOverviewCameraForceConfig,
      ring: heroOverviewRingConfig,
      diagnostics: heroOverviewEffectsDiagnosticsRef.current,
    };
  }, [getHeroOverviewFractureTimingState, heroOverviewRuntime, heroOverviewParticlesConfig, heroOverviewRingConfig]);


  const resolveHeroOverviewBurstState = useCallback((elapsedSeconds) => {
    const cfg = heroOverviewShardBurstConfig;
    if (!cfg?.enabled || elapsedSeconds == null || elapsedSeconds < cfg.triggerAt) {
      return { active: false, phase: 'idle', offsetScale: 0, triggerAt: cfg?.triggerAt ?? null };
    }
    const local = Math.max(0, elapsedSeconds - cfg.triggerAt);
    const burstEnd = cfg.burstDuration;
    // The pop, then held: the fragment writer carries the offset off with the
    // travel still to go (see burstCarry there), so it ends with the travel.
    let phase = 'carried';
    let offsetScale = 1;
    if (local <= burstEnd) {
      phase = 'burst';
      offsetScale = (HERO_OVERVIEW_EASING[cfg.burstEase] || HERO_OVERVIEW_EASING.easeOutExpo)(local / Math.max(0.0001, burstEnd));
    }
    return { active: true, phase, offsetScale, triggerAt: cfg.triggerAt, elapsedSinceTrigger: local };
  }, [heroOverviewShardBurstConfig]);

  const maybeTriggerHeroOverviewEffects = useCallback((source = 'frame') => {
    const timing = getHeroOverviewFractureTimingState();
    const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
    const startedAt = runtimeSnapshot?.startedAt || heroOverviewEffectsRunStartedAtRef.current;

    if (!timing.routeLocal || !startedAt || animationData?.crystalForm !== 'exploded') {
      return;
    }

    if (heroOverviewEffectsRunStartedAtRef.current !== startedAt) {
      resetHeroOverviewEffectsRun(startedAt);
    }

    const elapsedSeconds = Math.max(0, (performance.now() - startedAt) / 1000);
    const roundedElapsed = Number(elapsedSeconds.toFixed(4));
    const frame = heroOverviewEffectsFrameRef.current;
    const nextDiagnostics = {
      ...heroOverviewEffectsDiagnosticsRef.current,
      runExplodeSwapImmediateEffectsBypassedForHeroOverview: heroOverviewEffectsImmediateBypassRef.current,
      nonHeroOverviewFallbackBehaviorPreserved: true,
      particlesTriggerAt: heroOverviewParticlesConfig.triggerAt,
      ringTriggerAt: heroOverviewRingConfig.triggerAt,
      explosionParticlesTriggerAt: heroOverviewExplosionParticlesConfig.triggerAt,
      shardBurstTriggerAt: heroOverviewShardBurstConfig.triggerAt,
      elapsedSeconds: roundedElapsed,
      timingSource: 'heroOverviewRuntime.startedAt seconds',
    };

    if (!heroOverviewParticlesConfig.enabled) {
      if (!heroOverviewParticlesSuppressedRef.current) {
        heroOverviewParticlesSuppressedRef.current = true;
        nextDiagnostics.particlesSuppressedByConfig = true;
        nextDiagnostics.particlesTriggerSource = 'suppressed by HERO_OVERVIEW_CINEMATIC_CONFIG.particles.enabled=false';
      }
    } else if (!heroOverviewParticlesTriggeredRef.current && elapsedSeconds >= (heroOverviewParticlesConfig.triggerAt ?? 0)) {
      heroOverviewParticlesTriggeredRef.current = true;
      nextDiagnostics.particlesTriggered = true;
      nextDiagnostics.particlesTriggeredCountForRun = (nextDiagnostics.particlesTriggeredCountForRun ?? 0) + 1;
      nextDiagnostics.burstId = burstId + 1;
      nextDiagnostics.particleTriggerValue = burstId + 1;
      nextDiagnostics.particlesTriggerFrame = frame;
      nextDiagnostics.particlesTriggerTime = roundedElapsed;
      nextDiagnostics.particlesTriggerSource = `HERO_OVERVIEW_CINEMATIC_CONFIG.particles.triggerAt (${source})`;
      setBurstId(id => id + 1);
    }

    if (!heroOverviewExplosionParticlesConfig.enabled) {
      nextDiagnostics.explosionParticlesSuppressedByConfig = true;
    } else if (!heroOverviewExplosionParticlesTriggeredRef.current && elapsedSeconds >= (heroOverviewExplosionParticlesConfig.triggerAt ?? 0)) {
      heroOverviewExplosionParticlesTriggeredRef.current = true;
      nextDiagnostics.explosionParticlesTriggered = true;
      nextDiagnostics.explosionParticlesTriggerFrame = frame;
      nextDiagnostics.explosionParticlesTriggerTime = roundedElapsed;
      nextDiagnostics.explosionParticlesTriggerSource = `HERO_OVERVIEW_CINEMATIC_CONFIG.explosionParticles.triggerAt (${source})`;
      setHeroOverviewExplosionBurstId(id => id + 1);
    }

    if (!heroOverviewRingConfig.enabled) {
      if (!heroOverviewRingSuppressedRef.current) {
        heroOverviewRingSuppressedRef.current = true;
        nextDiagnostics.ringSuppressedByConfig = true;
        nextDiagnostics.ringTriggerSource = 'suppressed by HERO_OVERVIEW_CINEMATIC_CONFIG.ring.enabled=false';
      }
    } else if (!heroOverviewRingTriggeredRef.current && elapsedSeconds >= (heroOverviewRingConfig.triggerAt ?? 0)) {
      heroOverviewRingTriggeredRef.current = true;
      nextDiagnostics.ringTriggered = true;
      nextDiagnostics.ringTriggerFrame = frame;
      nextDiagnostics.ringTriggerTime = roundedElapsed;
      nextDiagnostics.ringTriggerSource = `HERO_OVERVIEW_CINEMATIC_CONFIG.ring.triggerAt (${source})`;
      setRingVisible(true);
      setHeroOverviewRingTriggerId(id => id + 1);
    }

    heroOverviewEffectsDiagnosticsRef.current = nextDiagnostics;
    if (typeof globalThis !== 'undefined') {
      globalThis.__HERO_OVERVIEW_EFFECTS_TIMING_STATE__ = {
        particles: heroOverviewParticlesConfig,
        ring: heroOverviewRingConfig,
        explosionParticles: heroOverviewExplosionParticlesConfig,
        shardBurst: heroOverviewShardBurstConfig,
        cameraForce: heroOverviewCameraForceConfig,
        ...nextDiagnostics,
      };
    }
  }, [
    animationData?.crystalForm,
    getHeroOverviewFractureTimingState,
    heroOverviewRuntime,
    heroOverviewParticlesConfig,
    heroOverviewRingConfig,
    heroOverviewExplosionParticlesConfig,
    heroOverviewShardBurstConfig,
    heroOverviewCameraForceConfig,
    resetHeroOverviewEffectsRun,
  ]);

  useEffect(() => {
    if (animationData?.crystalForm === 'exploded') return;
    if (heroOverviewEffectsManualMode) {
      setHeroOverviewEffectsManualMode(false);
    }
    resetHeroOverviewEffectsRun(null);
  }, [animationData?.crystalForm, heroOverviewEffectsManualMode, resetHeroOverviewEffectsRun]);

  useEffect(() => {
    if (typeof globalThis === 'undefined') return undefined;
    globalThis.__printHeroOverviewEffectsTimingConfig = () => {
      const state = getHeroOverviewEffectsTimingState();
      const diagnostics = state.diagnostics || {};
      const summary = {
        timingSource: 'seconds from heroOverviewRuntime.startedAt',
        routeLocalActive: state.routeLocal,
        elapsedSeconds: state.elapsedSeconds != null ? Number(state.elapsedSeconds.toFixed(4)) : null,
        particles: {
          enabled: state.particles.enabled,
          triggerAt: state.particles.triggerAt,
          delay: state.particles.delay,
          duration: state.particles.duration,
          count: state.particles.count,
          color: state.particles.color,
          emitterPosition: state.particles.emitterPosition,
          wired: state.particles.wired,
          routeTimelineWired: state.particles.routeTimelineWired,
          rawConfig: HERO_OVERVIEW_CINEMATIC_RESOLVED.rawParticles,
          resolvedConfig: state.particles,
          fieldsWired: HERO_OVERVIEW_CINEMATIC_RESOLVED.particleFieldsWired,
          fieldsPlaceholders: HERO_OVERVIEW_CINEMATIC_RESOLVED.particleFieldsPlaceholders,
          invalidKeys: HERO_OVERVIEW_CINEMATIC_RESOLVED.invalidParticleKeys,
          fallbackUsed: HERO_OVERVIEW_CINEMATIC_RESOLVED.particleConfigFallbackUsed,
          finalPropsPassedToFractureBurstParticles: state.particles.finalProps,
          finalParticleCountProp: state.particles.finalProps?.count ?? null,
          finalParticleSpawnRadiusProp: state.particles.finalProps?.spawnRadius ?? null,
          finalParticleEmitterScaleProp: state.particles.finalProps?.emitterScale ?? null,
          finalParticleSpreadProp: state.particles.finalProps?.spread ?? null,
          finalParticleDurationProp: state.particles.finalProps?.duration ?? null,
          finalParticleLifetimeProp: state.particles.finalProps?.lifetime ?? null,
          finalParticleLifetimeMinProp: state.particles.finalProps?.lifetimeMin ?? null,
          finalParticleLifetimeMaxProp: state.particles.finalProps?.lifetimeMax ?? null,
          finalParticleSpeedProp: state.particles.finalProps?.speed ?? null,
          finalParticleSpeedMinProp: state.particles.finalProps?.speedMin ?? null,
          finalParticleSpeedMaxProp: state.particles.finalProps?.speedMax ?? null,
          finalParticleSizeProp: state.particles.finalProps?.size ?? null,
          finalParticleOpacityProp: state.particles.finalProps?.opacity ?? null,
          finalParticleBlendingProp: state.particles.finalProps?.blending ?? null,
          resolvedParticleBlending: diagnostics.resolvedParticleBlending ?? state.particles.finalProps?.blending ?? null,
          particleTriggerValue: diagnostics.particleTriggerValue ?? null,
          burstId: diagnostics.burstId ?? null,
          particlesTriggeredCountForRun: diagnostics.particlesTriggeredCountForRun ?? 0,
          lastBurstGeneratedFrame: diagnostics.lastBurstGeneratedFrame ?? null,
          lastBurstGeneratedTime: diagnostics.lastBurstGeneratedTime ?? null,
          lastGeneratedParticleCount: diagnostics.lastGeneratedParticleCount ?? null,
          lastGeneratedSpawnRadius: diagnostics.lastGeneratedParticleSpawnRadius ?? null,
          lastGeneratedEmitterScale: diagnostics.lastGeneratedEmitterScale ?? null,
          lastGeneratedSpreadValue: diagnostics.lastGeneratedParticleSpread ?? null,
          lastGeneratedEmitterPosition: diagnostics.lastGeneratedEmitterPosition ?? null,
          lastGeneratedInitialBoundsXMin: diagnostics.lastGeneratedInitialBoundsXMin ?? null,
          lastGeneratedInitialBoundsXMax: diagnostics.lastGeneratedInitialBoundsXMax ?? null,
          lastGeneratedInitialBoundsYMin: diagnostics.lastGeneratedInitialBoundsYMin ?? null,
          lastGeneratedInitialBoundsYMax: diagnostics.lastGeneratedInitialBoundsYMax ?? null,
          lastGeneratedInitialBoundsZMin: diagnostics.lastGeneratedInitialBoundsZMin ?? null,
          lastGeneratedInitialBoundsZMax: diagnostics.lastGeneratedInitialBoundsZMax ?? null,
          lastGeneratedInitialRadiusMin: diagnostics.lastGeneratedInitialRadiusMin ?? null,
          lastGeneratedInitialRadiusMax: diagnostics.lastGeneratedInitialRadiusMax ?? null,
          lastGeneratedTravelDistanceMin: diagnostics.lastGeneratedTravelDistanceMin ?? null,
          lastGeneratedTravelDistanceMax: diagnostics.lastGeneratedTravelDistanceMax ?? null,
          spreadAppliedToInitialPosition: diagnostics.spreadAppliedToInitialPosition === true,
          spreadAppliedToVelocityOrTravel: diagnostics.spreadAppliedToVelocityOrTravel === true,
          emitterScaleAppliedToInitialPosition: diagnostics.emitterScaleAppliedToInitialPosition === true,
          emitterScaleAppliedToVelocityOrTravel: diagnostics.emitterScaleAppliedToVelocityOrTravel === true,
          lastGeneratedLifetimeMin: diagnostics.lastGeneratedLifetimeMin ?? null,
          lastGeneratedLifetimeMax: diagnostics.lastGeneratedLifetimeMax ?? null,
          lastGeneratedVelocityMin: diagnostics.lastGeneratedVelocityMin ?? null,
          lastGeneratedVelocityMax: diagnostics.lastGeneratedVelocityMax ?? null,
          lastGeneratedSpeedMin: diagnostics.lastGeneratedSpeedMin ?? null,
          lastGeneratedSpeedMax: diagnostics.lastGeneratedSpeedMax ?? null,
          lastGeneratedSizeMin: diagnostics.lastGeneratedSizeMin ?? null,
          lastGeneratedSizeMax: diagnostics.lastGeneratedSizeMax ?? null,
          lastGeneratedOpacity: diagnostics.lastGeneratedOpacity ?? null,
          lifetimeMode: diagnostics.lifetimeMode ?? null,
          speedMode: diagnostics.speedMode ?? null,
          sizeMode: diagnostics.sizeMode ?? null,
          opacityMode: diagnostics.opacityMode ?? null,
          lifetimeSource: diagnostics.lifetimeSource ?? null,
          speedSource: diagnostics.speedSource ?? null,
          lifetimeWasFixed: diagnostics.lifetimeWasFixed === true,
          lifetimeWasRandomized: diagnostics.lifetimeWasRandomized === true,
          speedWasFixed: diagnostics.speedWasFixed === true,
          speedWasRandomized: diagnostics.speedWasRandomized === true,
          sizeWasFixed: diagnostics.sizeWasFixed === true,
          sizeWasDefaultRandomized: diagnostics.sizeWasDefaultRandomized === true,
          opacityWasConfigDriven: diagnostics.opacityWasConfigDriven === true,
          regeneratedThisFrame: diagnostics.regeneratedThisFrame === true,
          regenerationReason: diagnostics.regenerationReason ?? null,
          generationCountForCurrentTrigger: diagnostics.generationCountForCurrentTrigger ?? 0,
          invalidParticleRuntimeValues: diagnostics.invalidParticleRuntimeValues ?? [],
          onBurstGeneratedCausedRegeneration: diagnostics.onBurstGeneratedCausedRegeneration === true,
          countAppliedDuringLastBurst: diagnostics.particleCountAppliedDuringLastBurst === true,
          spreadAppliedDuringLastBurst: diagnostics.particleSpreadAppliedDuringLastBurst === true,
          heroOverviewUsesConfigOverrides: state.routeLocal,
          triggered: diagnostics.particlesTriggered,
          firedOnce: diagnostics.particlesTriggered === true,
          triggerFrame: diagnostics.particlesTriggerFrame,
          triggerTime: diagnostics.particlesTriggerTime,
          triggerSource: diagnostics.particlesTriggerSource,
          suppressedByConfig: diagnostics.particlesSuppressedByConfig,
          unwiredFields: state.particles.unwiredFields,
        },
        ring: {
          enabled: state.ring.enabled,
          triggerAt: state.ring.triggerAt,
          duration: state.ring.duration,
          startScale: state.ring.startScale,
          endScale: state.ring.endScale,
          easing: state.ring.easing,
          wired: state.ring.wired,
          routeTimelineWired: state.ring.routeTimelineWired,
          triggered: diagnostics.ringTriggered,
          triggerFrame: diagnostics.ringTriggerFrame,
          triggerTime: diagnostics.ringTriggerTime,
          triggerSource: diagnostics.ringTriggerSource,
          suppressedByConfig: diagnostics.ringSuppressedByConfig,
          mappedProps: state.ring.mappedProps,
          unwiredFields: state.ring.unwiredFields,
        },
        runExplodeSwapImmediateEffectsBypassedForHeroOverview: diagnostics.runExplodeSwapImmediateEffectsBypassedForHeroOverview,
        nonHeroOverviewFallbackBehaviorPreserved: diagnostics.nonHeroOverviewFallbackBehaviorPreserved,
      };
      console.log('[hero-overview-effects-timing] config', summary);
      return summary;
    };
    return () => {
      if (globalThis.__printHeroOverviewEffectsTimingConfig) {
        delete globalThis.__printHeroOverviewEffectsTimingConfig;
      }
    };
  }, [getHeroOverviewEffectsTimingState]);

  // Facet configuration
  const facetKeys = canonicalFacetKeys;

  // Individual facet materials and colors
  const facetMaterialsRef = useRef([]);
  // Set by the edge-wear effect, called by the material effect when it clones a facet
  // material. A ref rather than a callback dep on purpose: the material effect must
  // not re-clone every facet just because an edge-wear slider moved.
  const edgeWearFacetAttachRef = useRef(null);
  // DEV-only live overrides from __setFacetEdgeWear, merged over the config values
  // whenever a facet material is born. Without this, tuning a facet by hand would
  // survive only until the next focus change re-cloned the material out from under
  // it — which is the one thing the crystal never has to deal with.
  const facetEdgeWearOverrideRef = useRef(null);
  const activeFacetRef = useRef(null);
  const defaultColorRef = useRef(new THREE.Color('#ffffff'));
  const projectColors = useMemo(
    () => facetKeys.map(key => new THREE.Color(getProjectColorByFacetKey(key))),
    [facetKeys]
  );

  // Maps each scene facet key (e.g. 'narrative') to the project's DOM label key
  // (data-facet-key), used by the hover connector particles to locate the label.
  const domKeyBySceneKey = useMemo(() => {
    const map = {};
    projects.forEach((project) => {
      const domKey = project.facetKey || project.id;
      const sceneKey = getSceneFacetKeyByProjectId(domKey);
      if (domKey && sceneKey) map[sceneKey] = domKey;
    });
    return map;
  }, [projects]);

  // Non-project (default) internal-glow color, e.g. #6AFFEE. Held in a ref so it
  // can be read inside callbacks/useFrame without re-creating them.
  const glowDefaultColorRef = useRef(new THREE.Color('#6AFFEE'));
  useEffect(() => {
    glowDefaultColorRef.current.set(config?.materials?.crystal?.glow?.color ?? '#6AFFEE');
  }, [config?.materials?.crystal?.glow?.color]);

  // Whole-crystal glow materials + their steady base intensity, collected by the
  // glow-owner effect so the useFrame hero pulse can drive uGlowIntensity cheaply.
  const wholeCrystalGlowMaterialsRef = useRef([]);
  const wholeCrystalGlowBaseIntensityRef = useRef(0);
  // Intro glow reveal: the core glow color lerps up from black to the configured
  // default as the intro reveal (0→1) progresses. Scratch refs so the per-frame
  // lerp allocates nothing; `settled` gates the single hand-back write at the end.
  const glowRevealBlackRef = useRef(new THREE.Color('#000000'));
  const glowRevealTmpRef = useRef(new THREE.Color());
  const glowRevealSettledRef = useRef(false);

  // Resting + active facet glow intensities (tier-scaled), read when setting up the
  // hover/select glow transition. Active = brighter glow on hover/selected facet.
  const facetGlowLevelsRef = useRef({ base: 0, active: 0 });

  // Per-tier multiplier for the emissive-driven EVENT glows only — the fracture
  // flare peaks and the hover/selected active glow. Kept separate from the resting
  // glowIntensityScale so non-PBR tiers (low = MeshPhong) can boost the flare/hover
  // pop without over-lifting the resting glow. Synced from the performance profile
  // in the glow-owner effect; read at runtime by the flare sites below.
  const emissiveGlowBoostRef = useRef(1);

  const facetModelKeys = useMemo(
    () => facetKeys.map((key) => getProjectModelKeyByFacetKey(key)),
    [facetKeys]
  );

  const facetPlacementKeys = useMemo(
    () => Object.fromEntries(facetKeys.map((key) => [key, getProjectPlacementKeyByFacetKey(key)])),
    [facetKeys]
  );


  const resolveSceneFacetKey = useCallback(
    (projectOrSceneKey) => {
      const projectMappedKey = getSceneFacetKeyByProjectId(projectOrSceneKey);
      const candidate = projectMappedKey || projectOrSceneKey;
      return facetKeys.includes(candidate) ? candidate : projectOrSceneKey;
    },
    [facetKeys]
  );

  // Precompute random floating parameters for facets
  const floatParamsRef = useRef(
    facetKeys.map(() => ({
      amp: effects.idle.float.baseAmplitude * (0.8 + Math.random() * 0.4),
      phaseX: Math.random() * Math.PI * 2,
      phaseY: Math.random() * Math.PI * 2,
      phaseZ: Math.random() * Math.PI * 2
    }))
  );
  const focusedFloatBlendRef = useRef(0);
  // The project whose case study was last open: the one fragment turned to its
  // case-study angle, and so the one a move back from a case study turns back
  // from it (see routeTurnQuat in the frame loop).
  const caseStudyProjectRef = useRef(null);
  // Where each fragment was when the running project move started, keyed by the
  // move's start (see routeTurnQuat): a fragment turned from where it is rather
  // than from where it is meant to have been can't be pulled back by a move
  // that replaces another.
  const routeStartQuatsRef = useRef({ startedAt: null, quats: {} });
  // The fragment that last lost the focus, when, and where it was then: held
  // there until the move that turns it home has started (see routeTurnQuat).
  const focusLeftRef = useRef({ current: null, left: null, at: 0, quat: null });
  if (animationData?.viewMode === 'caseStudy' && animationData?.focusedProject) {
    caseStudyProjectRef.current = animationData.focusedProject;
  }
  // When the case study last closed (performance.now ms). Taken here, not in the
  // frame loop: the canvas is frozen under a case study, so its first frames
  // back may already see it closed.
  const caseStudyViewRef = useRef({ open: false, closedAt: null });
  {
    const open = animationData?.viewMode === 'caseStudy';
    if (caseStudyViewRef.current.open && !open) caseStudyViewRef.current.closedAt = performance.now();
    caseStudyViewRef.current.open = open;
  }

  // Track explosion timing so we can implement fracture pause
  const explosionStartRef = useRef(null);
  const fractureGlowStartRef = useRef(null);
  const pendingExplodeSwapAtRef = useRef(null);
  const explosionCycleCompleteRef = useRef(false);
  // Gates the overview labels' fade, which waits out most of the explosion rather
  // than starting under facets still flying (see LABEL_REVEAL_EXPLOSION_FRACTION).
  // State because it has to reach the DOM — FacetLabels reads it as a prop; the ref
  // beside it keeps the frame loop from re-dispatching the same value every frame
  // once the threshold is passed.
  const [labelRevealReady, setLabelRevealReady] = useState(false);
  const labelRevealFiredRef = useRef(false);
  // The reform's clock: when it began and where each facet started from (its
  // position and rotation), so the facets gather on HERO_RETURN_CINEMATIC's
  // timing, in step with the camera's return, along the same straight paths in.
  const reformClockRef = useRef(null);
  // The explosion's share of the wait is over but the camera's orbit is not (a
  // longer orbit runs past the explosion): the time to give up waiting on it.
  const labelRevealAwaitingCameraUntilRef = useRef(null);
  const pendingReformSwapAtRef = useRef(null);
  const pendingFacetHideAtRef = useRef(null);
  const swapMaskGlowStartRef = useRef(null);
  const swapMaskGlowModeRef = useRef(null);
  const reformProgressGlowRef = useRef(0);
  // A reform reversed back out (animationData.formReversal): ease the reform glow
  // off the facets, and bring the labels up once the facets are most of the way out.
  const reformGlowReleaseRef = useRef(false);
  const reversalLabelRevealAtRef = useRef(null);
  const wholeCrystalBaseEmissiveIntensityRef = useRef(0);
  const wholeCrystalBaseEmissiveColorRef = useRef(new THREE.Color('#000000'));

  const triggerSwapMaskGlow = useCallback((mode = 'forward') => {
    swapMaskGlowModeRef.current = mode;
    swapMaskGlowStartRef.current = performance.now();
  }, []);

  // The whole crystal's resting glow is kept on the material while a swap flare
  // lights it (userData.__wholeCrystalRest), so the materials effect, which can
  // run mid-flare (a tier switch, a deep link), never takes the flare's blue for
  // the rest. It did, and every reset after "restored" the crystal to it: the
  // hero came back glowing blue after a deep link or About.
  const stashWholeCrystalRest = (mat) => {
    if (!mat || mat.userData?.__wholeCrystalRest) return;
    mat.userData = {
      ...(mat.userData || {}),
      __wholeCrystalRest: {
        color: mat.emissive.clone(),
        intensity: mat.userData?.introDimBase?.emissiveIntensity ?? mat.emissiveIntensity ?? 0,
      },
    };
  };

  const resetWholeCrystalMaskGlow = useCallback(() => {
    const mat = crystalMaterialRef.current;
    if (!mat) return;
    mat.emissive.copy(wholeCrystalBaseEmissiveColorRef.current);
    mat.emissiveIntensity = wholeCrystalBaseEmissiveIntensityRef.current;
    if (mat.userData) delete mat.userData.__wholeCrystalRest;
    mat.needsUpdate = true;
  }, []);

  const triggerFractureGlow = useCallback(() => {
    const delay = mergedConfig?.fracture?.emissive?.delay ?? 0;
    fractureGlowStartRef.current = performance.now() + delay * 1000;
    facetMaterialsRef.current.forEach((mat) => {
      // Start at the whole-crystal flare (color + level) so the very first frame
      // after the swap matches it — no dark dip. The useFrame fade then holds
      // this through the fracture pause and animates it across travel.
      mat.emissive.copy(swapMaskGlowColor);
      mat.emissiveIntensity = FORWARD_MASK_GLOW_PEAK_INTENSITY * emissiveGlowBoostRef.current;
      mat.userData = { ...(mat.userData || {}), isFading: true };
      mat.needsUpdate = true;
    });
    onFractureStart?.();
  }, [mergedConfig, onFractureStart, swapMaskGlowColor]);

  const runExplodeSwap = useCallback(() => {
    heroOverviewTravelDistanceAuditLoggedRef.current = false;
    heroOverviewVisibleTravelSampleLoggedRef.current.clear();
    // Any swap is an explosion out of hero, so it always runs the config-driven
    // fracture (timing, ring, particles, rays, shard burst). Latch that here rather
    // than relying on having seen the effects clock active.
    heroOverviewFractureTimingRouteActiveRef.current = true;
    const fractureTiming = getHeroOverviewFractureTimingState();
    const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;

    // Only (re)arm the effect triggers when this is a genuinely new run.
    // maybeTriggerHeroOverviewEffects('frame') runs every frame while crystalForm is
    // already 'exploded', so it may have started this run (same startedAt) and fired
    // the initial particle burst before this deferred runExplodeSwap fires ~120ms
    // later. Re-resetting here would clear the "already triggered" guards, and the
    // immediate maybeTriggerHeroOverviewEffects call below would re-fire that initial
    // burst on top of the main explosion beat.
    const runStartedAt = runtimeSnapshot?.startedAt || performance.now();
    if (heroOverviewEffectsRunStartedAtRef.current !== runStartedAt) {
      resetHeroOverviewEffectsRun(runStartedAt);
    }
    heroOverviewEffectsImmediateBypassRef.current = true;
    heroOverviewEffectsDiagnosticsRef.current = {
      ...heroOverviewEffectsDiagnosticsRef.current,
      runExplodeSwapImmediateEffectsBypassedForHeroOverview: true,
    };
    setHeroOverviewEffectsManualMode(true);

    setShowWholeCrystal(false);
    setShowFacets(true);
    setSphereVisible(true);
    setRingVisible(false);
    maybeTriggerHeroOverviewEffects('runExplodeSwap');
    explosionStartRef.current = performance.now() - FORWARD_PRE_SWAP_WINDOW_MS;
    startExplosionTime(explosionStartRef.current);

    // Capture hero rotation so facets start from same orientation
    if (wholeCrystalRef.current && facetsGroupRef.current) {
      fractureStartQuatRef.current.copy(wholeCrystalRef.current.quaternion);
      facetsGroupRef.current.quaternion.copy(wholeCrystalRef.current.quaternion);
    }

    // Snap facets immediately to fracture positions (small initial offset)
    const fractureDistance = (crystalConfig?.fractureDistance ?? 0.3) * fractureTiming.fractureDistanceMultiplier;
    const fracture = crystalConfig?.fracturePositions;
    if (fracture || fractureDistance) {
      facetRefs.current.forEach((facetRef, idx) => {
        const facetKey = facetKeys[idx];
        const explodedPos = crystalConfig?.positions?.[facetPlacementKeys[facetKey] || facetKey];
        const configuredFracture = fracture?.[facetPlacementKeys[facetKey] || facetKey];
        if (facetRef?.current && explodedPos) {
          const fallback = explodedPos
            .clone()
            .normalize()
            .multiplyScalar(explodedPos.length() * fractureDistance);
          const fracturePos = configuredFracture ? configuredFracture.clone() : fallback;
          facetRef.current.position.copy(fracturePos);

          logger.debug(`💥 ${facetKey} fracture:`, fracturePos.toArray());
        }
      });
    }

    triggerFractureGlow();
  }, [
    crystalConfig,
    facetKeys,
    facetPlacementKeys,
    getHeroOverviewFractureTimingState,
    heroOverviewRuntime,
    maybeTriggerHeroOverviewEffects,
    resetHeroOverviewEffectsRun,
    triggerFractureGlow,
  ]);

  const runReformSwap = useCallback(() => {
    pendingReformSwapAtRef.current = null;
    setShowWholeCrystal(true);
    pendingFacetHideAtRef.current = performance.now() + REFORM_SWAP_OVERLAP_MS;
  }, []);

  const applyReformFacetMaskGlow = useCallback((strength) => {
    if (!facetMaterialsRef.current.length) return;
    const clampedStrength = THREE.MathUtils.clamp(strength, 0, 1);
    facetMaterialsRef.current.forEach((facetMat) => {
      const baseFacetColor = facetMat.userData?.baseEmissiveColor || defaultColorRef.current;
      const baseFacetIntensity = facetMat.userData?.baseEmissiveIntensity ?? 0.02;
      facetMat.emissive.copy(baseFacetColor).lerp(swapMaskGlowColor, clampedStrength * 0.9);
      facetMat.emissiveIntensity = THREE.MathUtils.lerp(
        baseFacetIntensity,
        REFORM_FACET_MASK_GLOW_PEAK_INTENSITY * emissiveGlowBoostRef.current,
        clampedStrength
      );
      facetMat.needsUpdate = true;
    });

    // Also apply to the live rendered facet mesh materials (including any non-standard assignments)
    facetRefs.current.forEach((facetRef) => {
      const root = facetRef?.current;
      if (!root) return;
      root.traverse((child) => {
        if (!child?.isMesh || !child.material) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((mat) => {
          if (!mat || typeof mat !== 'object' || !mat.emissive) return;
          if (!mat.userData) mat.userData = {};
          if (!mat.userData.__reformMaskBaseEmissiveColor) {
            mat.userData.__reformMaskBaseEmissiveColor = mat.emissive.clone();
          }
          if (mat.userData.__reformMaskBaseEmissiveIntensity == null) {
            mat.userData.__reformMaskBaseEmissiveIntensity = mat.emissiveIntensity ?? 0;
          }
          const baseColor = mat.userData.__reformMaskBaseEmissiveColor;
          const baseIntensity = mat.userData.__reformMaskBaseEmissiveIntensity;
          mat.emissive.copy(baseColor).lerp(swapMaskGlowColor, clampedStrength * 0.9);
          mat.emissiveIntensity = THREE.MathUtils.lerp(
            baseIntensity,
            REFORM_FACET_MASK_GLOW_PEAK_INTENSITY * emissiveGlowBoostRef.current,
            clampedStrength
          );
          mat.needsUpdate = true;
        });
      });
    });
  }, [swapMaskGlowColor]);

  const resetRenderedFacetMaskGlow = useCallback(() => {
    facetRefs.current.forEach((facetRef) => {
      const root = facetRef?.current;
      if (!root) return;
      root.traverse((child) => {
        if (!child?.isMesh || !child.material) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((mat) => {
          if (!mat || typeof mat !== 'object' || !mat.emissive || !mat.userData) return;
          const baseColor = mat.userData.__reformMaskBaseEmissiveColor;
          const baseIntensity = mat.userData.__reformMaskBaseEmissiveIntensity;
          if (!baseColor || baseIntensity == null) return;
          mat.emissive.copy(baseColor);
          mat.emissiveIntensity = baseIntensity;
          mat.needsUpdate = true;
          delete mat.userData.__reformMaskBaseEmissiveColor;
          delete mat.userData.__reformMaskBaseEmissiveIntensity;
        });
      });
    });
  }, []);

  // Track when GLTF models have loaded
  const [modelsLoaded, setModelsLoaded] = useState(false);
  // Store precomputed anchor offsets for label placement
  const [anchorOffsets, setAnchorOffsets] = useState({});

  const handleMaterialReady = useCallback(() => {
    setMaterialVersion(v => v + 1);
    markScenePrep('materials');
  }, []);

  // Artwork masks (materials.facet.artworkMask) belong to the fragment's GLB, so
  // they are looked up by model key, and only exist for the high/medium exports.
  // Same tier field the facet GLBs are picked by below.
  const artworkMaskConfig = config?.materials?.facet?.artworkMask;
  const artworkMaskEnabled = artworkMaskConfig?.enabled ?? false;
  const artworkMaskTier = performanceProfile?.pbrQuality ?? 'high';
  const [artworkMaskStrengthOverride, setArtworkMaskStrengthOverride] = useState(null);
  const artworkMaskStrength =
    artworkMaskStrengthOverride ?? artworkMaskConfig?.strength ?? 1;
  const artworkMaskPathForFacet = useCallback(
    (facetKey) => {
      if (!artworkMaskEnabled) return null;
      const modelKey = getProjectModelKeyByFacetKey(facetKey);
      return modelKey ? projectFaceMaskPathForTier(modelKey, artworkMaskTier) : null;
    },
    [artworkMaskEnabled, artworkMaskTier]
  );

  const {
    isReady: overlaysReady,
    registerOverlaySlot,
    setOverlayVisibility,
    setOverlayCutout,
    updateOverlays,
    cleanup: cleanupOverlays,
    overlaySlots
  } = useFacetOverlayGeometry(facetKeys, {
    maskPathForFacet: artworkMaskPathForFacet,
    maskStrength: artworkMaskStrength,
  });

  // The optics settings are shared by every masked overlay, so they go straight to
  // the material module rather than through the overlay hook.
  const artworkOpticsConfig = config?.materials?.facet?.artworkOptics;
  const artworkOpticsKey = JSON.stringify(artworkOpticsConfig ?? null);
  useEffect(() => {
    setArtworkOptics(artworkOpticsConfig ?? { enabled: false });
    // artworkOpticsConfig is read inside, but the key is what says it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artworkOpticsKey]);

  // DEV: __setArtworkMask({ strength: 0.5 }) tunes the mask live (a uniform, no
  // recompile); __setArtworkMask({ strength: null }) goes back to the config value.
  // __setArtworkOptics({ refractionStrength: 3, debug: true }) retunes the optics
  // until the config changes or the page reloads; debug paints the shift instead
  // of the photo (red = device px).
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    globalThis.__setArtworkMask = ({ strength } = {}) => {
      setArtworkMaskStrengthOverride(Number.isFinite(strength) ? strength : null);
    };
    globalThis.__setArtworkOptics = ({ debug, ...params } = {}) => {
      const current = readArtworkOptics();
      setArtworkOptics({ ...current, ...params });
      if (debug !== undefined) setArtworkOpticsDebug(debug);
      const next = readArtworkOptics();
      console.log('[artworkOptics]', next);
      return next;
    };
    return () => {
      delete globalThis.__setArtworkMask;
      delete globalThis.__setArtworkOptics;
    };
  }, []);

  // The facet whose artwork should be showing — the same pick as the focus-change
  // effect's activeSceneFacetKey. Mirrored to a ref for the idle registration
  // queue, which must not restart on every focus change.
  const overlayFocusKey = animationData?.focusedProject
    ? (getSceneFacetKeyByProjectId(animationData.focusedProject) || animationData?.focusedFacet || null)
    : (animationData?.focusedFacet ?? null);
  const overlayFocusKeyRef = useRef(overlayFocusKey);
  overlayFocusKeyRef.current = overlayFocusKey;

  useEffect(() => {
    if (facetRefs.current.length === 0) {
      facetRefs.current = facetKeys.map(() => React.createRef());
    }
  }, [facetKeys]);

  const focusedSceneFacetKey = animationData?.focusedFacet || null;

  useEffect(() => {
    if (!import.meta.env.DEV || typeof globalThis === 'undefined') return undefined;
    globalThis.__overviewProjectFacetDebug = globalThis.__overviewProjectFacetDebug || {};
    return () => {
      if (globalThis.__overviewProjectFacetDebug) {
        delete globalThis.__overviewProjectFacetDebug;
      }
    };
  }, []);
  const hideFacetMeshesDuringReformOverlap =
    animationData?.crystalForm === 'whole'
    && showWholeCrystal
    && pendingFacetHideAtRef.current != null;
  const focusedProjectKey =
    animationData?.focusedProject
    || getProjectIdBySceneFacetKey(focusedSceneFacetKey)
    || null;

  const focusedFacetSlot =
    (focusedProjectKey && getFacetSlotByProjectId(focusedProjectKey))
    || getFacetSlotBySceneFacetKey(focusedSceneFacetKey)
    || null;

  
  useImperativeHandle(ref, () => ({
    // Expose the refs array directly (this is what Fixed3DCanvas expects)
    facetRefs: facetRefs.current,

    // Loaded state for parent components
    modelsLoaded,
    
    // Helper method for getting specific facet ref
    getFacetRef: (index) => facetRefs.current[index],
    
    // Helper for finding anchor by facet key
    findAnchor: (facetKey) => {
      const facetIndex = facetKeys.indexOf(facetKey);
      if (facetIndex !== -1 && facetRefs.current[facetIndex] && facetRefs.current[facetIndex].current) {
        const anchorName = `anchor_${facetKey}`;
        return facetRefs.current[facetIndex].current.getObjectByName(anchorName) || null;
      }
      return null;
    },
    
    // Expose debug state for debug panels
    getDebugSnapshot: () => ({
      facetKeys,
      facetModels: [],
      facetRefs: { current: facetRefs.current },
      showWholeCrystal,
      showFacets,
      sphereVisible,
      showCrystalDebug,
      lastCrystalForm: lastCrystalForm.current,
      focusedSceneFacetKey,
      focusedProjectKey,
      focusedFacetSlot,
    }),

    debugState: {
      facetKeys,
      facetModels: [], // Will be populated as needed
      facetRefs: { current: facetRefs.current },
      showWholeCrystal,
      showFacets,
      sphereVisible,
      showCrystalDebug,
      lastCrystalForm: lastCrystalForm.current,
      focusedSceneFacetKey,
      focusedProjectKey,
      focusedFacetSlot
    },
    
    // Expose debug methods for debug panels
    debugMethods: {
      forceShowFacets: () => {
        if (import.meta.env.DEV) {
          logger.debug('🔥 Debug: Force showing facets');
        }
        setShowWholeCrystal(false);
        setShowFacets(true);
        setSphereVisible(true);
        setRingVisible(true);
        lastCrystalForm.current = 'exploded';
      },
      forceShowWhole: () => {
        if (import.meta.env.DEV) {
          logger.debug('🔄 Debug: Force showing whole crystal');
        }
        setShowFacets(false);
        setShowWholeCrystal(true);
        setSphereVisible(false);
        setRingVisible(false);
        lastCrystalForm.current = 'whole';
      },
      inspectModels: () => {
        if (import.meta.env.DEV) {
          logger.debug('🔍 Manual Facet Inspection');
          facetModels.forEach((model, index) => {
            const facetKey = facetKeys[index];
            if (import.meta.env.DEV) logger.debug(`\n=== ${facetKey.toUpperCase()} MODEL ===`);
            if (import.meta.env.DEV) logger.debug('Model:', model);
            if (import.meta.env.DEV) logger.debug('Scene:', model.scene);

            if (model.scene) {
              if (import.meta.env.DEV) logger.debug('Scene children:', model.scene.children.length);
              model.scene.traverse((child) => {
                if (child.name) {
                  if (import.meta.env.DEV) logger.debug(`  - ${child.name} (${child.type})`);
                }
              });

              const anchor = model.scene.getObjectByName(`anchor_${facetKey}`);
              if (import.meta.env.DEV) logger.debug(`Anchor "anchor_${facetKey}":`, anchor);
            }
          });
        }
      },
      inspectAnchors: () => {
        if (import.meta.env.DEV) {
          logger.debug('🔍 Anchor Check');
          facetModels.forEach((model, index) => {
            const facetKey = facetKeys[index];
            const anchorName = `anchor_${facetKey}`;
            const anchor = model?.scene?.getObjectByName(anchorName);
            if (anchor) {
              const pos = anchor.position.toArray().map(n => Number(n.toFixed(3)));
              logger.debug(`${anchorName} exists at`, pos);
            } else {
              console.warn(`${anchorName} missing`);
            }
          });
          
        }
      },
      verifyExplodedPositions: () => {
        if (import.meta.env.DEV) {
          logger.debug('📐 Verifying exploded facet positions');
          facetRefs.current.forEach((facetRef, index) => {
            const facetKey = facetKeys[index];
            const expected = crystalConfig?.explodedPositions?.[facetPlacementKeys[facetKey] || facetKey];
            if (!facetRef?.current || !expected) {
              console.warn(`Facet ${facetKey}: missing ref or expected position`);
              return;
            }
            const expectedVec = new THREE.Vector3().fromArray(expected);
            const actual = facetRef.current.position.clone();
            const delta = actual.clone().sub(expectedVec);
            const distance = delta.length();
            if (distance > 0.01) {
              console.warn(
                `❌ ${facetKey} discrepancy: expected [${expectedVec.x.toFixed(3)}, ${expectedVec.y.toFixed(3)}, ${expectedVec.z.toFixed(3)}], actual [${actual.x.toFixed(3)}, ${actual.y.toFixed(3)}, ${actual.z.toFixed(3)}], delta ${distance.toFixed(3)}`
              );
            } else {
              logger.debug(`✅ ${facetKey} position verified`);
            }
          });
          
        }
      }
    }
  }), [facetKeys, showWholeCrystal, showFacets, sphereVisible, showCrystalDebug, modelsLoaded, animationData, focusedSceneFacetKey, focusedProjectKey, focusedFacetSlot]);

  // Low tier renders MeshPhongMaterial, which the edge-wear injection skips, so it
  // loads the crystal exported without the wear mask instead of paying for mask
  // geometry it can never show. Same profile field the asset loader keys off, so
  // this reads the GLB the loader already prewarmed rather than fetching a second.
  const matPbrQuality = performanceProfile?.pbrQuality ?? 'high';
  const edgeWearSupported = matPbrQuality !== 'low';

  // Load models
  const wholeCrystal = useGLTF(
    edgeWearSupported
      ? mergedConfig.assets.models.crystalWhole
      : crystalWholePathForTier('low')
  );
  const loadedFacetModels = facetModelKeys.map((modelKey, index) => {
    // Same swap the crystal makes above, for the same reason: on low tier the facets
    // load the exports without the edgeWear mask. projectModelPathForTier returns null
    // for anything that is not a project facet, so a non-facet key still falls through
    // to the configured URL rather than being silently redirected.
    const modelUrl = edgeWearSupported
      ? mergedConfig.assets.models[modelKey]
      : (projectModelPathForTier(modelKey, 'low') ?? mergedConfig.assets.models[modelKey]);

    if (!modelUrl) {
      throw new Error(`Missing model URL for facet index ${index} (${modelKey ?? 'undefined'})`);
    }

    return useGLTF(modelUrl);
  });
  // One array for as long as the models are the same. map() hands back a new one
  // every render, and effects keyed on it re-ran every render: the anchor-offset
  // effect set state from there, so the scene re-rendered itself in a loop (well
  // over a thousand times a second), re-cloning every facet material each time —
  // the face under a project image was a fresh material hundreds of times a
  // second. The GLTFs themselves are cached and stable, so they are the key.
  const facetModels = useMemo(() => loadedFacetModels, loadedFacetModels); // eslint-disable-line react-hooks/exhaustive-deps

  // The debris that breaks off with the facets (CrystalDebris): shards and chips
  // laid out by debris.items, one InstancedMesh per model. Built once from the
  // cached GLTFs, so the meshes outlive the fragments' group unmounting between
  // explosions.
  const debrisModels = useGLTF(DEBRIS_MODEL_URLS);
  // A piece's `mobile` fields replace its own on the phone, whose overview frames
  // the cluster differently and sets a label beside each facet.
  const debrisConfig = useMemo(() => {
    const base = config?.debris;
    if (!isMobile || !base?.items?.some((item) => item?.mobile)) return base;
    return { ...base, items: base.items.map((item) => (item?.mobile ? { ...item, ...item.mobile } : item)) };
  }, [config?.debris, isMobile]);
  const crystalDebris = useMemo(() => buildCrystalDebris(
    Object.fromEntries(DEBRIS_MODEL_NAMES.map((name, index) => [name, debrisModels[index]?.scene])),
    debrisConfig?.enabled === false ? [] : debrisConfig?.items,
  ), [...debrisModels, debrisConfig?.enabled, debrisConfig?.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const debrisEnabled = crystalDebris.pieces.length > 0;

  // Geometry-only diagnostic: swap the crystal meshes to flat per-face normals so the
  // transmissive material renders as clean hard-faceted glass. See FLATTEN_CRYSTAL_NORMALS.
  // NOTE: this is a useEffect (not useMemo) on purpose — React Fast Refresh preserves
  // useMemo across hot edits and won't re-run a memo whose deps (the cached gltf objects)
  // never change, so the toggle/logs would silently no-op. Effects re-run on Fast Refresh.
  const applyFlatNormalsToAll = useCallback(() => {
    applyFlatNormals(wholeCrystal?.scene, FLATTEN_CRYSTAL_NORMALS, 'wholeCrystal');
    facetModels.forEach((model, i) =>
      applyFlatNormals(model?.scene, FLATTEN_PROJECT_NORMALS, `facet${i}`));
  }, [wholeCrystal, ...facetModels]);

  useEffect(() => {
    applyFlatNormalsToAll();

    if (import.meta.env.DEV) {
      // Runtime A/B helpers: re-swap instantly, no edit/rebuild needed. Each updates
      // the module default so later renders (and Fast Refresh) match what you last set.
      window.__setFlatNormals = (enabled) => {
        FLATTEN_CRYSTAL_NORMALS = !!enabled;
        FLATTEN_PROJECT_NORMALS = !!enabled;
        applyFlatNormalsToAll();
        console.log('[flatNormals] runtime toggle -> crystal + projects =', !!enabled);
      };
      window.__setProjectFlatNormals = (enabled) => {
        FLATTEN_PROJECT_NORMALS = !!enabled;
        applyFlatNormalsToAll();
        console.log('[flatNormals] runtime toggle -> projects =', FLATTEN_PROJECT_NORMALS);
      };
      // Answers "is the toggle doing nothing, or is there nothing to do?" — see
      // measureFlatNormalShift. maxDeg near 0 means that mesh is already flat as
      // exported, so flipping the toggle cannot look like anything. Reads the
      // exported side, so the answer does not depend on what is swapped in.
      window.__compareFlatNormals = () => {
        const report = (label, scene) => {
          scene?.traverse((child) => {
            if (!child?.isMesh) return;
            const exported = child.userData.__originalGeometry || child.geometry;
            console.log(
              `[flatNormals] ${label}/${child.name || 'mesh'}`,
              measureFlatNormalShift(exported) ?? '(no position/normal attribute)',
            );
          });
        };
        report('wholeCrystal', wholeCrystal?.scene);
        facetModels.forEach((model, i) => report(`facet${i}`, model?.scene));
      };
    }
    // wholeCrystal/facetModels are reached through applyFlatNormalsToAll, whose own
    // identity already tracks them — the same spread-dep pattern used elsewhere here.
  }, [applyFlatNormalsToAll, modelsLoaded]);

  // Mark models as loaded when all GLTF hooks resolve
  useEffect(() => {
    const allLoaded =
      wholeCrystal && facetModels.every((m) => m && m.scene);
    if (allLoaded) {
      setModelsLoaded(true);
      // Rendering at all means the canvas's Suspense boundary has resolved: every
      // model, the HDRI and the textures are parsed.
      markScenePrep('resolved');
    }
  }, [wholeCrystal, ...facetModels]);

  // Compute anchor world position using matrix transforms
  const computeAnchorWorldPosition = useCallback(
    (facetKey, finalQuaternion = null, finalScale = null) => {
      const index = facetKeys.indexOf(facetKey);
      if (index === -1) return null;

      const model = facetModels[index];
      const exploded = crystalConfig?.explodedPositions?.[facetPlacementKeys[facetKey] || facetKey];
      if (!model?.scene || !exploded) return null;

      const anchor = model.scene.getObjectByName(`anchor_${facetKey}`);
      if (!anchor) return null;

      // Ensure we have an up-to-date matrixWorld
      model.scene.updateMatrixWorld(true);

      const position = new THREE.Vector3().fromArray(exploded);
      const quaternion = finalQuaternion
        ? (Array.isArray(finalQuaternion)
            ? new THREE.Quaternion().fromArray(finalQuaternion)
            : finalQuaternion)
        : model.scene.quaternion;
      const scale = finalScale
        ? (Array.isArray(finalScale)
            ? new THREE.Vector3().fromArray(finalScale)
            : finalScale)
        : model.scene.scale;

      const matrixWorld = new THREE.Matrix4();
      matrixWorld.compose(position, quaternion, scale);

      return anchor.position.clone().applyMatrix4(matrixWorld);
    },
    [facetKeys, facetModels, crystalConfig?.explodedPositions, facetPlacementKeys]
  );

  // Calculate anchor offsets relative to facet centers once models are ready
  useEffect(() => {
    if (!modelsLoaded) return;
    const offsets = {};
    facetKeys.forEach((facetKey, index) => {
      const model = facetModels[index];
      if (!model?.scene) return;
      const anchor = model.scene.getObjectByName(`anchor_${facetKey}`);
      if (anchor) {
        anchor.updateMatrixWorld(true);
        const worldAnchor = new THREE.Vector3();
        anchor.getWorldPosition(worldAnchor);
        const localAnchor = model.scene.worldToLocal(worldAnchor.clone());
        offsets[facetKey] = localAnchor.toArray();

        const rotation = crystalConfig?.explodedRotations?.[facetPlacementKeys[facetKey] || facetKey];
        const worldPos = computeAnchorWorldPosition(facetKey, rotation);
        const exploded = crystalConfig?.explodedPositions?.[facetPlacementKeys[facetKey] || facetKey];
        if (worldPos && exploded && import.meta.env.DEV) {
          const offset = localAnchor;
          const rotQuat = rotation
            ? new THREE.Quaternion().fromArray(rotation)
            : model.scene.quaternion;
          const manualWorld = new THREE.Vector3()
            .fromArray(exploded)
            .add(offset.clone().applyQuaternion(rotQuat));
          const diff = worldPos.clone().sub(manualWorld);
          const distance = diff.length();
          if (distance > 0.001) {
            console.warn(`❌ Anchor mismatch for ${facetKey}`, {
              viaMatrix: worldPos.toArray(),
              manual: manualWorld.toArray(),
              delta: diff.toArray()
            });
          } else {
            logger.debug(`✅ Anchor match for ${facetKey}`, worldPos.toArray());
          }
        }
      }
    });
    setAnchorOffsets(offsets);
  }, [modelsLoaded, facetKeys, facetModels, computeAnchorWorldPosition, crystalConfig?.explodedPositions, facetPlacementKeys]);

  const getAnchorAdjustedPosition = useCallback(
    (facetKey, basePosition, targetQuat) => {
      if (!basePosition || !targetQuat) return basePosition;
      const offsetArray = anchorOffsets?.[facetKey];
      if (!offsetArray) return basePosition;
      const offset = _anchorOffsetScratch.fromArray(offsetArray);
      const rotatedOffset = _anchorRotatedOffsetScratch.copy(offset).applyQuaternion(targetQuat);
      return basePosition.clone().add(offset).sub(rotatedOffset);
    },
    [anchorOffsets]
  );

  const eulerDegreesToQuaternion = useCallback((eulerDeg) => {
    if (!Array.isArray(eulerDeg)) return neutralQuat.clone();
    const [x = 0, y = 0, z = 0] = eulerDeg;
    return new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(x),
        THREE.MathUtils.degToRad(y),
        THREE.MathUtils.degToRad(z),
        'XYZ'
      )
    );
  }, [neutralQuat]);

  const baseFacetTargetQuats = useMemo(() => Object.fromEntries(
    facetKeys.map((facetKey) => [
      facetKey,
      eulerDegreesToQuaternion(mergedConfig?.facetRotationsEulerDeg?.[facetPlacementKeys[facetKey] || facetKey])
    ])
  ), [eulerDegreesToQuaternion, facetKeys, facetPlacementKeys, mergedConfig?.facetRotationsEulerDeg]);

  const selectedFacetTargetQuats = useMemo(() => Object.fromEntries(
    facetKeys.map((facetKey) => [
      facetKey,
      eulerDegreesToQuaternion(mergedConfig?.selectedFacetRotationsEulerDeg?.[facetPlacementKeys[facetKey] || facetKey])
    ])
  ), [eulerDegreesToQuaternion, facetKeys, facetPlacementKeys, mergedConfig?.selectedFacetRotationsEulerDeg]);

  const caseStudyFacetTargetQuats = useMemo(() => {
    const deviceKey = isMobile ? 'mobile' : 'desktop';
    return Object.fromEntries(
      facetKeys.map((facetKey) => {
        const sceneKey = facetPlacementKeys[facetKey] || facetKey;
        const projectId = getProjectIdBySceneFacetKey(sceneKey);
        const caseStudyRotation = mergedConfig?.projectCameraSettings?.[projectId]?.[deviceKey]?.caseStudy?.facetRotation;
        return [facetKey, eulerDegreesToQuaternion(caseStudyRotation)];
      })
    );
  }, [eulerDegreesToQuaternion, facetKeys, facetPlacementKeys, isMobile, mergedConfig?.projectCameraSettings]);

  useEffect(() => {
    if (!import.meta.env.DEV || animationData?.cameraState !== 'caseStudy') return;
    const deviceKey = isMobile ? 'mobile' : 'desktop';
    logger.debug('🔄 [CaseStudy FacetRotation Resolve]', {
      deviceKey,
      entries: facetKeys.map((facetKey) => {
        const sceneKey = facetPlacementKeys[facetKey] || facetKey;
        const projectId = getProjectIdBySceneFacetKey(sceneKey);
        return {
          projectId,
          caseStudyFacetRotation: mergedConfig?.projectCameraSettings?.[projectId]?.[deviceKey]?.caseStudy?.facetRotation ?? null
        };
      })
    });
  }, [animationData?.cameraState, facetKeys, facetPlacementKeys, isMobile, mergedConfig?.projectCameraSettings]);

  // FIXED: Improved handleLabelHover with better state management
  const applyHoverVisual = useCallback(
    (facetKey, hovering) => {
      if (import.meta.env.DEV) {
        logger.debug(`🎨 Label hover: ${facetKey}, hovering: ${hovering}, currentFocus: ${animationData?.focusedFacet}`);
      }

      const index = facetKeys.indexOf(facetKey)
      if (index === -1 || !facetMaterialsRef.current[index]) return;
      
      const mat = facetMaterialsRef.current[index];
      if (!mat) return;

      // FIXED: Determine target color based on priority:
      // 1. Hover state (highest priority)
      // 2. Focus state (medium priority) 
      // 3. Default (lowest priority)
      let targetColor;
      
      if (hovering) {
        // Hovering takes precedence
        targetColor = projectColors[index];
        if (import.meta.env.DEV) {
          logger.debug(`🎨 Setting hover color for ${facetKey}`);
        }
      } else {
        // Not hovering - check if this facet is focused or if another facet is hovered
        const currentlyFocused = animationData?.focusedFacet === facetKey;
        const anotherFacetHovered = hoveredFacetRef.current && hoveredFacetRef.current !== facetKey;
        
        if (currentlyFocused && !anotherFacetHovered) {
          // This facet is focused and no other facet is hovered
          targetColor = projectColors[index];
          if (import.meta.env.DEV) {
            logger.debug(`🎨 Maintaining focus color for ${facetKey}`);
          }
        } else {
          // Default color
          targetColor = defaultColorRef.current;
          if (import.meta.env.DEV) {
            logger.debug(`🎨 Resetting to default color for ${facetKey}`);
          }
        }
      }

      // A transition toward the project color is an "activation" (hover/focus in);
      // toward the default color it's a "deactivation" (fade-out).
      const isActivate = targetColor === projectColors[index]

      // Set up material transition. Exiting hover fades back at a slower rate (longer
      // duration); entering hover keeps the standard rate. Both start from the CURRENT
      // color/glow (captured below), so mousing out mid-ramp reverses smoothly from
      // wherever the ramp had reached rather than snapping or forcing a full peak.
      const facetColorTransitionSpeed = hovering
        ? FACET_COLOR_TRANSITION_SPEED
        : FACET_COLOR_HOVER_OUT_TRANSITION_SPEED
      mat.userData.startColor.copy(mat.color)
      mat.userData.targetColor.copy(targetColor)
      mat.userData.progress = 0
      mat.userData.colorTransitionSpeed = facetColorTransitionSpeed
      mat.userData.transitionEase = isActivate ? FACET_EASE_ACTIVATE : FACET_EASE_DEACTIVATE

      // Mirror activation onto the internal-glow color: project color when
      // active (targetColor was assigned projectColors[index] by reference),
      // otherwise the non-project glow color.
      const glowUniforms = mat.userData.glowUniforms
      if (glowUniforms) {
        const glowTarget = targetColor === projectColors[index]
          ? projectColors[index]
          : glowDefaultColorRef.current
        if (!mat.userData.glowStartColor) mat.userData.glowStartColor = new THREE.Color()
        if (!mat.userData.glowTargetColor) mat.userData.glowTargetColor = new THREE.Color()
        mat.userData.glowStartColor.copy(glowUniforms.uGlowColor.value)
        mat.userData.glowTargetColor.copy(glowTarget)
        // Ramp glow intensity to the active level when this facet is active, back to
        // base otherwise — using the SAME glowProgress transition as the color.
        const activeNow = glowTarget === projectColors[index]
        mat.userData.glowStartIntensity = glowUniforms.uGlowIntensity.value
        mat.userData.glowTargetIntensity = activeNow
          ? facetGlowLevelsRef.current.active
          : facetGlowLevelsRef.current.base
        mat.userData.glowProgress = 0
        mat.userData.glowTransitionSpeed = facetColorTransitionSpeed
      }
    },
    [facetKeys, projectColors, animationData?.focusedFacet]
  )

  const syncActiveHoverFromSources = useCallback(() => {
    const activeFacetKey =
      Object.entries(hoverSourcesRef.current).find(
        ([, sources]) => sources?.label || sources?.facet
      )?.[0] ?? null;

    hoveredFacetRef.current = activeFacetKey;
    setHoveredFacet(activeFacetKey);

    facetKeys.forEach((key) => {
      const sources = hoverSourcesRef.current[key];
      applyHoverVisual(key, Boolean(sources?.label || sources?.facet));
    });
  }, [applyHoverVisual, facetKeys]);

  const updateHoverSources = useCallback(
    (facetKey, source, hovering) => {
      const currentSources = hoverSourcesRef.current[facetKey] || {
        label: false,
        facet: false,
      };
      const nextSources = {
        ...currentSources,
        [source]: hovering,
      };

      hoverSourcesRef.current = {
        ...hoverSourcesRef.current,
        [facetKey]: nextSources,
      };

      if (!hoverInteractionReady) return;
      syncActiveHoverFromSources();
    },
    [hoverInteractionReady, syncActiveHoverFromSources]
  );

  useEffect(() => {
    if (!hoverInteractionReady) return;
    syncActiveHoverFromSources();
  }, [hoverInteractionReady, syncActiveHoverFromSources]);

  const handleLabelHover = useCallback(
    (facetKey, hovering) => {
      updateHoverSources(resolveSceneFacetKey(facetKey), 'label', hovering);
    },
    [updateHoverSources, resolveSceneFacetKey]
  );

  const handleFacetHover = useCallback(
    (facetKey, hovering) => {
      updateHoverSources(resolveSceneFacetKey(facetKey), 'facet', hovering);
    },
    [updateHoverSources, resolveSceneFacetKey]
  );

  const getProjectByAnyFacetKeySafe = useCallback(
    (facetKey) => getProjectIdByAnyKey(facetKey),
    []
  );
  const projectSelectionSignalLogRef = useRef({ from: null, to: null, clicked: null });

  // Pop the selected facet's internal glow above its active level, then let the frame
  // loop ease it back down to that level (owned by the loop, so the sync writers won't
  // clobber it mid-decay). Keyed by any project/facet key the selection carries.
  const applyFacetSelectGlowBoost = useCallback((projectOrFacetKey) => {
    const sceneKey = getSceneFacetKeyByProjectId(projectOrFacetKey) || projectOrFacetKey;
    const index = facetKeys.indexOf(sceneKey);
    if (index === -1) return;
    const mat = facetMaterialsRef.current[index];
    const glowUniforms = mat?.userData?.glowUniforms;
    if (!glowUniforms) return;
    const activeLevel = facetGlowLevelsRef.current.active;
    const projectColor = projectColors[index];
    if (!mat.userData.glowStartColor) mat.userData.glowStartColor = new THREE.Color();
    if (!mat.userData.glowTargetColor) mat.userData.glowTargetColor = new THREE.Color();
    // Hold the project color steady; only the intensity pops and decays.
    mat.userData.glowStartColor.copy(projectColor);
    mat.userData.glowTargetColor.copy(projectColor);
    glowUniforms.uGlowColor.value.copy(projectColor);
    glowUniforms.uGlowIntensity.value = activeLevel * FACET_SELECT_GLOW_BOOST_MULT;
    mat.userData.glowStartIntensity = activeLevel * FACET_SELECT_GLOW_BOOST_MULT;
    mat.userData.glowTargetIntensity = activeLevel;
    mat.userData.glowProgress = 0;
    mat.userData.glowTransitionSpeed = FACET_SELECT_GLOW_DECAY_SPEED;
    mat.userData.transitionEase = FACET_EASE_DEACTIVATE;
  }, [facetKeys, projectColors]);

  const selectProjectAndNavigate = useCallback((projectKey) => {
    if (!projectKey) return;
    applyFacetSelectGlowBoost(projectKey);
    if (import.meta.env.DEV) {
      const fromProjectId = animationData?.focusedProject ?? null;
      const logKey = `${fromProjectId ?? 'none'}->${projectKey}`;
      const prevKey = `${projectSelectionSignalLogRef.current.from ?? 'none'}->${projectSelectionSignalLogRef.current.to ?? 'none'}`;
      if (logKey !== prevKey || projectSelectionSignalLogRef.current.clicked !== projectKey) {
        projectSelectionSignalLogRef.current = { from: fromProjectId, to: projectKey, clicked: projectKey };
        console.log('[camera-director-pilot] project-selection-signal', {
          fromProjectId,
          toProjectId: projectKey,
          clickedProjectId: projectKey,
          previousSelected: null,
          previousFocused: fromProjectId,
          resultingSelected: projectKey,
          resultingFocused: projectKey,
        });
      }
    }

    // Choosing a project puts the project sections back into the scroll, so
    // from here the reader can scroll on through the others.
    setProjectSectionsInFlow(true);
    const sectionNode = typeof document !== 'undefined'
      ? document.getElementById(`project-${projectKey}`)
      : null;
    const scrollContainer = typeof document !== 'undefined'
      ? document.querySelector('.scroll-container')
      : null;

    if (sectionNode && scrollContainer) {
      // Instant, as the nav's jumps are (App's scrollToSection): the container's
      // smooth scrolling would run the page through every section in between,
      // and the project's copy waits for the scroll to settle. The camera's move
      // is the transition.
      scrollContainer.scrollTo({ top: sectionNode.offsetTop, behavior: 'instant' });
      onDirectProjectSelect?.(projectKey);
      return;
    }

    if (scrollToProject) {
      scrollToProject(projectKey, 'auto');
      onDirectProjectSelect?.(projectKey);
      return;
    }

    onDirectProjectSelect?.(projectKey);
    const sectionStart = ANIMATION_CONFIG.projectSections?.[projectKey]?.start;
    if (sectionStart === undefined || sectionStart === null) return;
    scrollToProgress?.(sectionStart, 'auto');
  }, [animationData?.focusedProject, onDirectProjectSelect, scrollToProgress, scrollToProject, applyFacetSelectGlowBoost]);

  const handleFacetClick = useCallback((facetKey) => {
    if (!inActiveOverview) return;
    const projectFacetKey = getProjectByAnyFacetKeySafe(facetKey);
    selectProjectAndNavigate(projectFacetKey);
  }, [getProjectByAnyFacetKeySafe, inActiveOverview, selectProjectAndNavigate]);

  useEffect(() => {
    if (inActiveOverview) return;
    hoverSourcesRef.current = {};
    hoveredFacetRef.current = null;
    setHoveredFacet(null);
  }, [inActiveOverview]);


  // Keyboard listener for debug toggle
  useEffect(() => {
    const handleKeyDown = (e) => {
      const isInputField = e.target.tagName === 'INPUT' || 
                          e.target.tagName === 'TEXTAREA' || 
                          e.target.isContentEditable;
      
      if (isInputField || !devShortcutsEnabled()) return;
      
      if (e.key === 'c' || e.key === 'C') {
        if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          setShowCrystalDebug(prev => {
            const newState = !prev;
            if (import.meta.env.DEV) {
              logger.debug(`💎 Crystal Debug Panel: ${newState ? 'ON' : 'OFF'}`);
            }
            return newState;
          });
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  
  // Apply materials to the crystal and create facet-specific clones
  useEffect(() => {
    if (!crystalMaterialRef.current) return;

    // Default color for resetting facet materials
    defaultColorRef.current.copy(
      crystalMaterialRef.current.userData?.baseColor ||
      crystalMaterialRef.current.color
    );

    // Apply material to whole crystal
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

    const updateOverlaySlotBase = (slot, baseMaterial, originalInfo = null) => {
      if (!slot || !baseMaterial) return;

      const storedMap = originalInfo?.projectDisplayMap || null;
      const storedTransform = originalInfo?.projectDisplayMapTransform || null;

      const effectiveMap = baseMaterial.map || storedMap || null;

      slot.originalMaterial = baseMaterial;
      slot.originalOpacity = baseMaterial.opacity ?? 1;
      slot.originalTransparent = baseMaterial.transparent ?? false;
      slot.originalMap = effectiveMap;
      slot.originalMapTransform = baseMaterial.map
        ? snapshotTextureTransform(baseMaterial.map)
        : storedTransform
        ? cloneStoredTransform(storedTransform)
        : null;
    };

    const applyMaterial = (modelScene, material, facetKey = null) => {
      if (!modelScene) return;
      modelScene.traverse((child) => {
        if (!child.isMesh || child.userData?.isOverlay) {
          return;
        }

        const existingMaterials = Array.isArray(child.material)
          ? child.material
          : [child.material];

        const overlaySlot =
          facetKey && overlaySlots?.get
            ? overlaySlots.get(facetKey) ?? null
            : null;
        const overlayTargetsChild =
          overlaySlot && overlaySlot.mesh === child ? overlaySlot : null;

        const projectDisplayIndex = existingMaterials.findIndex((mat) => {
          const slotName = mat?.name || mat?.userData?.slotId || null;
          return slotName === PROJECT_DISPLAY_SLOT;
        });

        const originalProjectMaterial =
          projectDisplayIndex !== -1 ? existingMaterials[projectDisplayIndex] : null;

        const projectDisplayMap = originalProjectMaterial?.map || null;
        const projectDisplayMapTransform = projectDisplayMap
          ? {
              offset: projectDisplayMap.offset.clone(),
              repeat: projectDisplayMap.repeat.clone(),
              rotation: projectDisplayMap.rotation ?? 0,
              center: projectDisplayMap.center
                ? projectDisplayMap.center.clone()
                : new THREE.Vector2(0.5, 0.5),
            }
          : null;

        if (!child.userData.__originalMaterialInfo) {
          child.userData.__originalMaterialInfo = {
            isArray: Array.isArray(child.material),
            slots: existingMaterials.map((mat, index) => ({
              index,
              name: mat?.name || null,
              slotId: mat?.userData?.slotId || null,
            })),
            projectDisplayIndex: projectDisplayIndex !== -1 ? projectDisplayIndex : null,
            projectDisplayMap,
            projectDisplayMapTransform,
          };
        } else if (
          child.userData.__originalMaterialInfo.projectDisplayIndex == null &&
          projectDisplayIndex !== -1
        ) {
          child.userData.__originalMaterialInfo.projectDisplayIndex = projectDisplayIndex;
        }

        if (
          projectDisplayMap &&
          !child.userData.__originalMaterialInfo.projectDisplayMap
        ) {
          child.userData.__originalMaterialInfo.projectDisplayMap = projectDisplayMap;
          child.userData.__originalMaterialInfo.projectDisplayMapTransform =
            projectDisplayMapTransform;
        }

        if (overlayTargetsChild) {
          const originalInfo = child.userData.__originalMaterialInfo || {};

          // The artwork belongs to the overlay mesh alone. This used to put the
          // model's ProjectDisplay texture back on the facet material on every
          // re-application (any focus change), so with the face now drawn under
          // the fading overlay, the image stayed up through the fade and then
          // popped off when the fade's end stripped it.
          if (material.map && material.map === originalInfo.projectDisplayMap) {
            material.map = null;
            material.needsUpdate = true;
          }

          updateOverlaySlotBase(overlayTargetsChild, material, originalInfo);
        }

        // The project artwork is its own mesh over the face (see
        // useFacetOverlayGeometry), so every slot here takes the facet material.
        if (existingMaterials.length > 1) {
          const materialCount = existingMaterials.length;
          const updatedMaterials = new Array(materialCount).fill(material);

          // TEMPORARY DIAGNOSTIC — while edge-wear debugging is on, the debug
          // material wins over this re-application (returns null otherwise).
          const debugOverride = getEdgeWearDebugOverride(child, updatedMaterials);
          child.material = debugOverride
            ? new Array(materialCount).fill(debugOverride)
            : updatedMaterials;
        } else {
          // TEMPORARY DIAGNOSTIC — see note above.
          child.material = getEdgeWearDebugOverride(child, material) ?? material;
        }
        // A case study's cut-out face stays cut out across the re-application.
        if (overlayTargetsChild) reassertOverlayFace(overlayTargetsChild);

        if (Array.isArray(child.material)) {
          child.material.forEach((mat) => {
            if (mat && typeof mat === 'object') {
              mat.needsUpdate = true;
            }
          });
        } else if (child.material && typeof child.material === 'object') {
          child.material.needsUpdate = true;
        }

        child.castShadow = false;
        child.receiveShadow = false;

        if (import.meta.env.DEV) {
          logger.debug(`💡 Disabled shadows for crystal mesh: ${child.name}`);
        }
      });
    };

    applyMaterial(wholeCrystal.scene, crystalMaterialRef.current);

    // Resolved fresnel internal-glow init values (tier-scaled intensity). The
    // intensity-owner useEffect keeps these in sync afterward; passing resolved
    // values here avoids a first-frame flash.
    const glowCfg = config?.materials?.crystal?.glow || {};
    const glowScale = performanceProfile?.glowIntensityScale ?? 1;
    const glowInit = {
      color: glowCfg.color ?? '#6AFFEE',
      emissiveIntensity: (glowCfg.emissiveIntensity ?? 0) * glowScale,
      fresnelPower: glowCfg.fresnelPower ?? 2.5,
      glowBias: glowCfg.glowBias ?? 0,
    };

    // Whole (un-exploded) crystal gets the non-project glow color. Attach ONCE
    // per material (re-attaching every bump would either churn programs or rebind
    // stale uniforms); the glow-owner effect keeps its values in sync afterward.
    if (!hasInternalGlow(crystalMaterialRef.current)) {
      attachInternalGlow(crystalMaterialRef.current, glowInit);
    }

    // Create or update facet materials
    const hoveredKey = hoveredFacetRef.current;
    const focusedKey = animationData?.focusedFacet;
    
    // Tier-independent resting emissive for the facet fracture-flare fade. High
    // uses crystalConfig's material emissiveIntensity (≈0), so the flare fades all
    // the way out and the resting project glow is carried by the tier-scaled
    // fresnel internal glow. Medium/low crystal materials inflate emissiveIntensity
    // (0.1 / 0.9) for the WHOLE-crystal glass read — using that as the facet flare's
    // resting point makes the "fade down" barely move (esp. low), so the glow reads
    // as never fading and then snapping off. Seed the facets' base from the shared
    // config value instead so every consumer (both fade blocks, swap-mask reset,
    // reform) dims to the same low rest on all tiers, exactly like high.
    const facetRestEmissiveIntensity = config?.materials?.crystal?.emissiveIntensity ?? 0;
    const facetRestEmissiveColor = new THREE.Color(config?.materials?.crystal?.emissive ?? '#02062b');

    const previousFacetMaterials = facetMaterialsRef.current;
    facetMaterialsRef.current = facetKeys.map((key, idx) => {
      const mat = crystalMaterialRef.current.clone();
      const existingMat = previousFacetMaterials[idx];
      // A clone taken while the arrival intro has the crystal dimmed would copy the
      // dim and keep it: the intro restores only the materials it dimmed, and the
      // facets are not mounted then. That left them dark on the tiers that light
      // the crystal through its own envMap (medium/low) until a selection rebuilt
      // them. Take the undimmed reflection the intro leaves on the source instead.
      // (Emissive is not taken: the facets' own rest/flare logic below owns it.)
      const introDimBase = mat.userData?.introDimBase;
      if (introDimBase) {
        ['envMapIntensity', 'reflectivity'].forEach((prop) => {
          if (Number.isFinite(introDimBase[prop])) mat[prop] = introDimBase[prop];
        });
        delete mat.userData.introDimBase;
      }

      if (existingMat) {
        mat.color.copy(existingMat.color);

        const previousUserData = existingMat.userData ? { ...existingMat.userData } : {};
        const previousTargetColor = previousUserData.targetColor?.clone?.();
        const previousStartColor = previousUserData.startColor?.clone?.();
        const previousBaseEmissiveColor =
          previousUserData.baseEmissiveColor?.clone?.() || facetRestEmissiveColor.clone();
        const previousBaseEmissiveIntensity =
          previousUserData.baseEmissiveIntensity ?? facetRestEmissiveIntensity;

        mat.userData = {
          ...(mat.userData || {}),
          ...previousUserData,
          targetColor: previousTargetColor || mat.color.clone(),
          startColor: previousStartColor || mat.color.clone(),
          baseEmissiveIntensity: previousBaseEmissiveIntensity,
          baseEmissiveColor: previousBaseEmissiveColor,
        };
      } else {
        // FIXED: Determine initial color based on current state
        let initialColor = defaultColorRef.current;
        
        if (hoveredKey === key) {
          // This facet is currently hovered
          initialColor = projectColors[idx];
        } else if (focusedKey === key && !hoveredKey) {
          // This facet is focused and no other facet is hovered
          initialColor = projectColors[idx];
        }

        mat.color.copy(initialColor);
        mat.userData = {
          ...(mat.userData || {}),
          isFading: mat.userData?.isFading || false,
          targetColor: mat.color.clone(),
          startColor: mat.color.clone(),
          progress: 1,
          baseEmissiveIntensity:
            mat.userData?.baseEmissiveIntensity ?? facetRestEmissiveIntensity,
          // The configured rest, not the clone's: see the rest block below.
          baseEmissiveColor:
            mat.userData?.baseEmissiveColor?.clone?.() || facetRestEmissiveColor.clone()
        };
      }

      // Every facet starts at rest. The clone carries the WHOLE crystal's live
      // emissive, which is its own (a lit blue on every tier, brighter on the
      // tiers that inflate it), and nothing about a facet's. On a normal visit
      // the hero -> overview flare overwrites that and fades the facets to rest,
      // so it never showed; a deep link lands exploded with no flare, and the
      // facets kept the whole crystal's glow for good. While a flare or reform
      // glow is mid-flight it owns these values (the blocks below and the
      // per-frame fades), so it is left alone then.
      if (!fractureGlowStartRef.current && swapMaskGlowStartRef.current == null) {
        mat.emissive.copy(mat.userData.baseEmissiveColor);
        mat.emissiveIntensity = mat.userData.baseEmissiveIntensity;
      }

      const model = facetModels[idx];
      applyMaterial(model.scene, mat, facetKeys[idx]);

      // Each facet clone gets its OWN glow uniforms but SHARES one program key, so
      // re-cloning facets reuses the cached program instead of recompiling GLSL.
      // Active (hovered/focused) facet starts at its project color AND lifted glow
      // intensity; others start at the default color and resting base. (Without the
      // intensity lift here, a re-clone mid-hover snapped the lifted glow back to base.)
      // A rebuild of a facet that already had a clone takes that clone's CURRENT glow
      // instead, so the rebuild itself never changes what is on screen: the hover and
      // focus effects own every change, as fades. This effect re-clones on every focus
      // change, and starting the fresh uniforms at the NEW focus state cut the project
      // colour out of the fragment being left (and into the next) in a frame, before
      // the focus effect's fade began from values already at its end.
      const isActiveFacet = hoveredKey === key || (focusedKey === key && !hoveredKey);
      const prevGlow = existingMat?.userData?.glowUniforms;
      attachInternalGlow(mat, {
        ...glowInit,
        emissiveIntensity: prevGlow
          ? prevGlow.uGlowIntensity.value
          : (isActiveFacet ? facetGlowLevelsRef.current.active : glowInit.emissiveIntensity),
        color: prevGlow
          ? prevGlow.uGlowColor.value.clone()
          : (isActiveFacet ? projectColors[idx] : glowInit.color),
        programKey: FACET_GLOW_PROGRAM_KEY,
      });

      // Edge wear has to be re-attached here for exactly the reason the glow above
      // does: onBeforeCompile lives on the prototype, so clone() hands back a material
      // with the injection gone. This effect re-clones on focus and visibility
      // changes — including the showFacets flip during the explosion, which lands
      // BEFORE a facet has ever been on screen. Attaching only from the edge-wear
      // effect meant every facet lost its wear before it could be seen.
      edgeWearFacetAttachRef.current?.(mat, model.scene);

      return mat;
    });

    // If fracture glow is active, apply current fade state to new materials.
    // Mirrors the useFrame fade so a mid-animation re-clone doesn't snap.
    if (fractureGlowStartRef.current) {
      const elapsedGlow = (performance.now() - fractureGlowStartRef.current) / 1000;
      const fracturePause = crystalConfig?.fracturePause || 0.5;
      const elapsedExplosion = elapsedGlow - fracturePause;
      const travel = Math.max(getHeroOverviewFractureTimingState().effectiveFacetTravelDuration, 0.0001);

      facetMaterialsRef.current.forEach((mat, idx) => {
        const baseIntensity = mat.userData?.baseEmissiveIntensity ?? 0.02;
        const startIntensity = FORWARD_MASK_GLOW_PEAK_INTENSITY * emissiveGlowBoostRef.current; // match the flare
        const startColor = swapMaskGlowColor;                    // flare-blue
        const projectColor = projectColors[idx];

        if (elapsedExplosion < 0) {
          mat.emissive.copy(startColor);
          mat.emissiveIntensity = startIntensity;
          mat.userData.isFading = true;
        } else {
          const cT = Math.min(elapsedExplosion / (travel * FRACTURE_GLOW_COLOR_FADE_PORTION), 1);
          const cEase = 1 - Math.pow(1 - cT, 3);
          mat.emissive.copy(startColor).lerp(projectColor, cEase);

          const iT = Math.min(elapsedExplosion / travel, 1);
          const iEase = 1 - Math.pow(1 - iT, 3);
          mat.emissiveIntensity = THREE.MathUtils.lerp(startIntensity, baseIntensity, iEase);
          mat.userData.isFading = iT < 1;
        }
        mat.needsUpdate = true;
      });
    }

  }, [
    wholeCrystal,
    facetModels,
    materialVersion,
    facetKeys,
    projectColors,
    animationData?.focusedFacet,
    crystalConfig?.fracturePause,
    crystalConfig?.explodeDuration,
    mergedConfig?.effects?.fracture?.initialGlow
  ]);

  // The debris' one material: the facets' (a clone of the crystal material with
  // the resting internal glow), shared by every piece. CrystalDebris drives its
  // emissive from the facets' flare and reform glow. Rebuilt with the crystal
  // material, and compiled ahead by the warmup render (the debris is among its roots).
  const debrisGlowConfig = config?.materials?.crystal?.glow;
  const debrisGlowScale = performanceProfile?.glowIntensityScale ?? 1;
  const debrisMaterialOverrides = config?.debris?.material;
  const debrisRestEmissive = useMemo(
    () => new THREE.Color(config?.materials?.crystal?.emissive ?? '#02062b'),
    [config?.materials?.crystal?.emissive]
  );
  useEffect(() => {
    const source = crystalMaterialRef.current;
    if (!source || !debrisEnabled) return undefined;
    const mat = source.clone();
    // As for the facets: never inherit the arrival intro's dim.
    const introDimBase = mat.userData?.introDimBase;
    if (introDimBase) {
      ['envMapIntensity', 'reflectivity'].forEach((prop) => {
        if (Number.isFinite(introDimBase[prop])) mat[prop] = introDimBase[prop];
      });
      delete mat.userData.introDimBase;
    }
    // Their own overrides (debris.material) where a piece's size makes the facets'
    // values wrong, such as the glass thickness the light passes through.
    Object.entries(debrisMaterialOverrides ?? {}).forEach(([prop, value]) => {
      if (prop in mat && typeof mat[prop] === typeof value) mat[prop] = value;
    });
    mat.emissive.copy(debrisRestEmissive);
    mat.emissiveIntensity = config?.materials?.crystal?.emissiveIntensity ?? 0;
    attachInternalGlow(mat, {
      color: debrisGlowConfig?.color ?? '#6AFFEE',
      emissiveIntensity: (debrisGlowConfig?.emissiveIntensity ?? 0) * debrisGlowScale,
      fresnelPower: debrisGlowConfig?.fresnelPower ?? 2.5,
      glowBias: debrisGlowConfig?.glowBias ?? 0,
      programKey: DEBRIS_GLOW_PROGRAM_KEY,
    });
    crystalDebris.meshes.forEach((mesh) => { mesh.material = mat; });
    return () => mat.dispose();
  }, [crystalDebris, debrisEnabled, materialVersion, debrisRestEmissive, debrisGlowConfig, debrisGlowScale, debrisMaterialOverrides, config?.materials?.crystal?.emissiveIntensity]);

  useEffect(() => {
    if (!overlaysReady || !modelsLoaded || !showFacets) return;

    const allFacetsReady =
      facetRefs.current.length === facetKeys.length &&
      facetRefs.current.every((ref) => ref?.current);

    if (!allFacetsReady) {
      return;
    }

    // Overlay slot registration builds up to six large (≤2048px) canvases +
    // textures for the project artwork — ~35ms of synchronous work. That artwork
    // is only needed once a project is FOCUSED, never during the hero→overview
    // explosion, so doing it all on the frame the facets mount produces the
    // explosion hitch. Instead we register one facet per idle slice (falling
    // back to a short timeout), so the work spreads across frames and never
    // blocks the transition. If a project is focused before its slot exists,
    // updateOverlays fades it in as soon as registration catches up.
    let cancelled = false;
    let pendingId = null;
    // Generous timeout: the artwork isn't needed until a project is focused
    // (well after the explosion settles), so prefer true idle over forcing the
    // work onto a busy explosion frame.
    const scheduleIdle = typeof window !== 'undefined' && window.requestIdleCallback
      ? (cb) => window.requestIdleCallback(cb, { timeout: 1000 })
      : (cb) => setTimeout(cb, 32);
    const cancelIdle = typeof window !== 'undefined' && window.cancelIdleCallback
      ? (id) => window.cancelIdleCallback(id)
      : (id) => clearTimeout(id);

    const registerAt = (index) => {
      const facetRef = facetRefs.current[index];
      const facetKey = facetKeys[index];
      if (!facetRef?.current) return;
      const overlaySlot = registerOverlaySlot(facetRef, facetKey);
      if (overlaySlot) {
        logger.debug(`📄 Registered overlay slot for ${facetKey}`);
      }
    };

    // A project already in focus (a /work/<slug> landing) is the one artwork
    // that's needed now: register it on this frame instead of queueing it behind
    // up to five idle slices, each of which can wait out the full timeout while
    // the scene keeps the main thread busy.
    const focusedIndex = facetKeys.indexOf(overlayFocusKeyRef.current);
    if (focusedIndex !== -1) {
      registerAt(focusedIndex);
      setOverlayVisibility(facetKeys[focusedIndex], true);
    }
    const queue = facetKeys
      .map((_, index) => index)
      .filter((index) => index !== focusedIndex);

    const registerNext = () => {
      pendingId = null;
      if (cancelled) return;

      registerAt(queue.shift());

      if (queue.length) {
        pendingId = scheduleIdle(registerNext);
      } else {
        // All slots registered — reveal the currently focused project's overlay.
        const currentFocus = overlayFocusKeyRef.current;
        if (currentFocus) {
          setOverlayVisibility(currentFocus, true);
        }
      }
    };
    if (queue.length) pendingId = scheduleIdle(registerNext);

    return () => {
      cancelled = true;
      if (pendingId != null) cancelIdle(pendingId);
      overlaySlots.forEach((slot) => {
        if (slot?.mesh) resetOverlaySlot(slot);
      });
    };
  }, [
    overlaysReady,
    modelsLoaded,
    showFacets,
    registerOverlaySlot,
    setOverlayVisibility,
    overlaySlots,
    facetKeys,
    materialVersion
  ]);

  // Focusing a project whose slot the idle queue hasn't reached yet: register it
  // now rather than waiting its turn. Declared ahead of the focus-change effect
  // below so the slot exists when that effect sets overlay visibility.
  useEffect(() => {
    if (!overlaysReady || !modelsLoaded || !showFacets || !overlayFocusKey) return;
    if (overlaySlots.has(overlayFocusKey)) return;
    const index = facetKeys.indexOf(overlayFocusKey);
    const facetRef = facetRefs.current[index];
    if (index === -1 || !facetRef?.current) return;
    if (registerOverlaySlot(facetRef, overlayFocusKey)) {
      logger.debug(`📄 Registered overlay slot for ${overlayFocusKey} on focus`);
      setOverlayVisibility(overlayFocusKey, true);
    }
  }, [
    overlayFocusKey,
    overlaysReady,
    modelsLoaded,
    showFacets,
    overlaySlots,
    facetKeys,
    registerOverlaySlot,
    setOverlayVisibility
  ]);

  // Debug anchor positions when facets are loaded
  useEffect(() => {
    if (import.meta.env.DEV && showCrystalDebug && facetRefs.current.length > 0) {
      logger.debug('🎯 Anchor Detection Report');
      
      facetKeys.forEach((facetKey, index) => {
        const facetRef = facetRefs.current[index];
        if (facetRef && facetRef.current) {
          const anchorName = `anchor_${facetKey}`;
          const anchor = facetRef.current.getObjectByName(anchorName);
          
          if (anchor) {
            const worldPos = new THREE.Vector3();
            anchor.getWorldPosition(worldPos);
            if (import.meta.env.DEV) logger.debug(`✅ ${anchorName}:`, {
              localPosition: anchor.position.toArray(),
              worldPosition: worldPos.toArray(),
              parent: anchor.parent?.name || 'root'
            });
          } else {
            if (import.meta.env.DEV) console.warn(`❌ ${anchorName}: NOT FOUND`);
            const availableNames = [];
            facetRef.current.traverse((child) => {
              if (child.name) availableNames.push(child.name);
            });
            if (import.meta.env.DEV) logger.debug(`Available objects in ${facetKey}:`, availableNames);
          }
        } else {
          if (import.meta.env.DEV) console.warn(`❌ Facet ref for ${facetKey} is null`);
        }
      });
      
    }
    }, [showCrystalDebug, showFacets, facetKeys]);

  // Clear hovered facet only when a new facet gains focus
  useEffect(() => {
    const hoveredKey = hoveredFacetRef.current;
    const focusedKey = animationData?.focusedFacet ?? null;

    // Only clear hover when there is an active focus that differs from the hovered facet
    if (hoveredKey && focusedKey && hoveredKey !== focusedKey) {
      handleLabelHover(hoveredKey, false);
    }
  }, [animationData?.focusedFacet, handleLabelHover]);

  // FIXED: Update facet colors when focus changes, but respect hover state
  useEffect(() => {
      const currentFacet = animationData?.focusedFacet ?? null;
      const currentHovered = hoveredFacetRef.current;

    if (import.meta.env.DEV) {
      logger.debug('🎨 Focus change effect:', {
        currentFacet,
        currentHovered,
        prevFacet: prevFocusedFacetRef.current,
        materialVersion
      });
    }

    const previousFacet = prevFocusedFacetRef.current;
    const overlaysJustBecameReady = overlaysReady && !prevOverlaysReadyRef.current;

    if (
      !overlaysJustBecameReady &&
      currentFacet === previousFacet &&
      materialVersion === prevMaterialVersionRef.current
    ) {
      if (import.meta.env.DEV) {
        logger.debug('🎨 Skipping focus effect - no change');
      }
      prevOverlaysReadyRef.current = overlaysReady;
      return;
    }

    // The focus is only recorded as applied once the colours below are, inside
    // the timeout. Recorded here, a re-render inside the 50ms (a dependency such
    // as focusedProject catching up, which a direct select from the facet map's
    // index or Back does) cleared the timeout and then skipped as "no change":
    // the camera reached the new project and its fragment never took its colour,
    // while the old one kept it.
    prevOverlaysReadyRef.current = overlaysReady;

    // Wait until materials have been created
    if (!facetMaterialsRef.current.length) {
      if (import.meta.env.DEV) {
        logger.debug('🎨 Skipping focus effect - materials not ready');
      }
      return;
    }

    if (focusUpdateTimeoutRef.current) {
      clearTimeout(focusUpdateTimeoutRef.current);
    }

    focusUpdateTimeoutRef.current = setTimeout(() => {
      if (import.meta.env.DEV) {
        logger.debug('🎨 Applying focus changes with hover respect');
      }

      facetMaterialsRef.current.forEach((mat, idx) => {
        const key = facetKeys[idx];

        // FIXED: Don't change color of hovered facets - let hover take precedence
        if (currentHovered === key) {
          if (import.meta.env.DEV) {
            logger.debug(`🎨 Skipping ${key} - currently hovered`);
          }
          return;
        }

        // Determine target color for non-hovered facets
        let targetColor;
        if (currentFacet === key) {
          // This facet is focused and not hovered by another
          targetColor = projectColors[idx];
          if (import.meta.env.DEV) {
            logger.debug(`🎨 Setting focus color for ${key}`);
          }
        } else {
          // Default color
          targetColor = defaultColorRef.current;
          if (import.meta.env.DEV) {
            logger.debug(`🎨 Resetting ${key} to default`);
          }
        }

        mat.userData.startColor.copy(mat.color);
        mat.userData.targetColor.copy(targetColor);
        mat.userData.progress = 0;
        mat.userData.colorTransitionSpeed = FACET_COLOR_TRANSITION_SPEED;
        mat.userData.transitionEase = targetColor === projectColors[idx]
          ? FACET_EASE_ACTIVATE
          : FACET_EASE_DEACTIVATE;

        // Mirror activation onto the internal-glow color.
        const glowUniforms = mat.userData.glowUniforms;
        if (glowUniforms) {
          const glowTarget = targetColor === projectColors[idx]
            ? projectColors[idx]
            : glowDefaultColorRef.current;
          if (!mat.userData.glowStartColor) mat.userData.glowStartColor = new THREE.Color();
          if (!mat.userData.glowTargetColor) mat.userData.glowTargetColor = new THREE.Color();
          mat.userData.glowStartColor.copy(glowUniforms.uGlowColor.value);
          mat.userData.glowTargetColor.copy(glowTarget);
          const activeNow = glowTarget === projectColors[idx];
          mat.userData.glowStartIntensity = glowUniforms.uGlowIntensity.value;
          mat.userData.glowTargetIntensity = activeNow
            ? facetGlowLevelsRef.current.active
            : facetGlowLevelsRef.current.base;
          mat.userData.glowProgress = 0;
          mat.userData.glowTransitionSpeed = FACET_COLOR_TRANSITION_SPEED;
        }
      });

      activeFacetRef.current = currentFacet;
      prevFocusedFacetRef.current = currentFacet;
      prevMaterialVersionRef.current = materialVersion;
    }, 50);

    if (overlaysReady) {
      const activeSceneFacetKey = animationData?.focusedProject
        ? (getSceneFacetKeyByProjectId(animationData.focusedProject) || currentFacet)
        : currentFacet;

      facetKeys.forEach((key) => {
        const shouldShow = key === activeSceneFacetKey;
        setOverlayVisibility(key, shouldShow);
      });
    }

    return () => clearTimeout(focusUpdateTimeoutRef.current);
  }, [
    animationData?.focusedFacet,
    materialVersion,
    facetKeys,
    projectColors,
    overlaysReady,
    setOverlayVisibility,
    animationData?.viewMode,
    animationData?.focusedProject
  ]);
  
  // Crystal form change detection
  useEffect(() => {
    if (!animationData) return;
    
    const currentForm = animationData.crystalForm;
    const formChanged = currentForm !== lastCrystalForm.current;
    
    if (formChanged) {
      if (import.meta.env.DEV) {
        logger.debug('💎 Crystal: Form change detected:', {
          from: lastCrystalForm.current,
          to: currentForm
        });
      }

      if (currentForm === 'exploded') {
        if (import.meta.env.DEV) {
          logger.debug('💎 Crystal: Explosion - charging whole crystal before swap');
        }
        if (!simplifiedAnimations && animationData?.formReversal) {
          // An overview→hero reform interrupted back to the overview: no explosion.
          // Keep (or bring back) the facets where the reform has them and let the
          // overview's per-frame ease carry them back out; cancel the pending swap to
          // the whole crystal and ease the reform glow back off.
          pendingExplodeSwapAtRef.current = null;
          pendingReformSwapAtRef.current = null;
          pendingFacetHideAtRef.current = null;
          if (swapMaskGlowModeRef.current === 'reform') {
            swapMaskGlowStartRef.current = null;
            swapMaskGlowModeRef.current = null;
          }
          resetWholeCrystalMaskGlow();
          reformGlowReleaseRef.current = true;
          explosionStartRef.current = null;
          stopExplosionTime();
          explosionCycleCompleteRef.current = true;
          setShowWholeCrystal(false);
          setShowFacets(true);
          // The orb is left as the reform had it: still lit if the fragments
          // hadn't reached the centre (it carries on into the overview), out
          // if they had.
          setRingVisible(false);
          reversalLabelRevealAtRef.current = performance.now() + REVERSAL_LABEL_REVEAL_DELAY_MS;
        } else if (!simplifiedAnimations && !explosionCycleCompleteRef.current) {
          pendingReformSwapAtRef.current = null;
          pendingFacetHideAtRef.current = null;
          setShowWholeCrystal(true);
          setShowFacets(false);
          setSphereVisible(false);
          setRingVisible(false);
          triggerSwapMaskGlow();
          pendingExplodeSwapAtRef.current = performance.now() + FORWARD_PRE_SWAP_WINDOW_MS;
        } else {
          // In simplified mode keep the whole crystal visible
          setShowWholeCrystal(true);
          setShowFacets(false);
          setSphereVisible(false);
          setRingVisible(false);
          // No explosion runs on this branch — either simplified animations are on
          // (the frame loop bails out entirely) or the cycle already completed and
          // we are re-entering the overview with the facets still on their marks.
          // Either way there is nothing for the labels to wait for.
          if (simplifiedAnimations) {
            labelRevealFiredRef.current = true;
            setLabelRevealReady(true);
          }
        }

      } else if (currentForm === 'whole') {
        if (import.meta.env.DEV) {
          logger.debug('💎 Crystal: Reform detected');
        }
        pendingExplodeSwapAtRef.current = null;
        pendingReformSwapAtRef.current = null;
        pendingFacetHideAtRef.current = null;
        if (swapMaskGlowModeRef.current !== 'reform') {
          swapMaskGlowStartRef.current = null;
          swapMaskGlowModeRef.current = null;
        }
        // With fragments to gather, the orb stays lit until they reach the
        // centre (the reform swap below hides it); with none, there is no
        // reform to wait for.
        if (simplifiedAnimations || !showFacets) setSphereVisible(false);
        setRingVisible(false);
        if (simplifiedAnimations) {
          setShowWholeCrystal(true);
          setShowFacets(false);
        }
        explosionStartRef.current = null;
        stopExplosionTime();
        if (heroOverviewExplosionClockRef) heroOverviewExplosionClockRef.current = null;
        explosionCycleCompleteRef.current = false;
        labelRevealFiredRef.current = false;
        labelRevealAwaitingCameraUntilRef.current = null;
        reversalLabelRevealAtRef.current = null;
        reformGlowReleaseRef.current = false;
        setLabelRevealReady(false);
        resetWholeCrystalMaskGlow();
        if (facetsGroupRef.current) {
          facetsGroupRef.current.quaternion.copy(neutralQuat);
        }
      }

    }

    lastCrystalForm.current = currentForm;
  }, [animationData?.crystalForm, resetWholeCrystalMaskGlow, triggerSwapMaskGlow, simplifiedAnimations, neutralQuat]); // eslint-disable-line react-hooks/exhaustive-deps -- formReversal is read with crystalForm, never on its own

  // Main animation loop
  useFrame((state, deltaTime) => {
    heroOverviewEffectsFrameRef.current += 1;
    maybeTriggerHeroOverviewEffects('frame');
    if (!animationData || !facetRefs.current.length || simplifiedAnimations) return;
    const now = performance.now();
    if (reversalLabelRevealAtRef.current != null && now >= reversalLabelRevealAtRef.current) {
      reversalLabelRevealAtRef.current = null;
      if (!labelRevealFiredRef.current) {
        labelRevealFiredRef.current = true;
        setLabelRevealReady(true);
      }
    }
    if (labelRevealAwaitingCameraUntilRef.current != null) {
      const revealCameraProgress = sharedCameraMoveProgressRef?.current ?? animationData?.cameraMoveProgress ?? 1;
      // The camera's progress runs linearly over its move, so the lead is a share of it.
      const revealCameraThreshold = LABEL_REVEAL_CAMERA_PROGRESS - LABEL_REVEAL_LEAD_SECONDS / Math.max(getExplosionMoveSeconds(), 1e-3)
      if (revealCameraProgress >= revealCameraThreshold || now >= labelRevealAwaitingCameraUntilRef.current) {
        labelRevealAwaitingCameraUntilRef.current = null;
        if (!labelRevealFiredRef.current) {
          labelRevealFiredRef.current = true;
          setLabelRevealReady(true);
        }
      }
    }
    if (import.meta.env.DEV && typeof globalThis !== 'undefined') {
      globalThis.__crystalSceneVisibleCompositionSnapshot = {
        frame: state.clock?.frame ?? null,
        t: Number(state.clock?.elapsedTime?.toFixed?.(4) ?? state.clock?.elapsedTime ?? 0),
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        viewMode: animationData?.viewMode ?? null,
        crystalForm: animationData?.crystalForm ?? null,
        showWholeCrystal,
        showFacets,
        crystalGroup: objectTransformSnapshot(crystalGroupRef.current),
        wholeCrystal: objectTransformSnapshot(wholeCrystalRef.current),
        facetsGroup: objectTransformSnapshot(facetsGroupRef.current),
        // The fragments' mean world position, for the camera's screen-space
        // trace of the hero → index framing (pilot samples' fragmentClusterNdc).
        facetCentroid: showFacets ? facetCentroidSnapshot(facetRefs.current) : null,
      };
    }

    if (
      animationData.crystalForm === 'exploded' &&
      pendingExplodeSwapAtRef.current != null &&
      now >= pendingExplodeSwapAtRef.current
    ) {
      if (explosionCycleCompleteRef.current) {
        pendingExplodeSwapAtRef.current = null;
      } else {
      pendingExplodeSwapAtRef.current = null;
      runExplodeSwap();
      }
    }

    if (
      animationData.crystalForm === 'whole' &&
      pendingReformSwapAtRef.current != null &&
      now >= pendingReformSwapAtRef.current
    ) {
      runReformSwap();
    }
    if (
      pendingFacetHideAtRef.current != null &&
      now >= pendingFacetHideAtRef.current
    ) {
      pendingFacetHideAtRef.current = null;
      setShowFacets(false);
    }

    if (swapMaskGlowStartRef.current != null) {
      const glowMode = swapMaskGlowModeRef.current || 'forward';
      const elapsed = (now - swapMaskGlowStartRef.current) / 1000;
      const glowDuration = glowMode === 'reform' ? REFORM_MASK_GLOW_DURATION_S : FORWARD_MASK_GLOW_DURATION_S;
      const peakIntensity = (glowMode === 'reform' ? REFORM_MASK_GLOW_PEAK_INTENSITY : FORWARD_MASK_GLOW_PEAK_INTENSITY * getExplosionLookScale('flash')) * emissiveGlowBoostRef.current;
      const glowProgress = Math.min(elapsed / glowDuration, 1);
      const attack = 0.55;
      const envelope = glowProgress < attack
        ? glowProgress / attack
        : 1 - (glowProgress - attack) / (1 - attack);
      const strength = Math.max(0, envelope);
      const mat = crystalMaterialRef.current;
      if (mat) {
        stashWholeCrystalRest(mat);
        mat.emissive.copy(wholeCrystalBaseEmissiveColorRef.current).lerp(swapMaskGlowColor, strength * 0.85);
        mat.emissiveIntensity = THREE.MathUtils.lerp(
          wholeCrystalBaseEmissiveIntensityRef.current,
          peakIntensity,
          strength
        );
        mat.needsUpdate = true;
      }

      if (glowMode === 'reform' && facetMaterialsRef.current.length) {
        const reformMaskStrength = Math.max(strength, reformProgressGlowRef.current);
        applyReformFacetMaskGlow(reformMaskStrength);
      }

      const holdReformMaskWhileFacetsVisible =
        glowMode === 'reform'
        && showFacets
        && (
          animationData.crystalForm === 'whole'
          || pendingReformSwapAtRef.current != null
          || pendingFacetHideAtRef.current != null
        );

      if (holdReformMaskWhileFacetsVisible) {
        applyReformFacetMaskGlow(1);
      }

      if (glowProgress >= 1) {
        if (holdReformMaskWhileFacetsVisible) {
          // Keep running the rest of the frame so late-stage passes can still enforce mask writes.
        } else {
          swapMaskGlowStartRef.current = null;
          swapMaskGlowModeRef.current = null;
          resetWholeCrystalMaskGlow();
          if (facetMaterialsRef.current.length) {
            facetMaterialsRef.current.forEach((facetMat) => {
              const baseFacetColor = facetMat.userData?.baseEmissiveColor || defaultColorRef.current;
              const baseFacetIntensity = facetMat.userData?.baseEmissiveIntensity ?? 0.02;
              facetMat.emissive.copy(baseFacetColor);
              facetMat.emissiveIntensity = baseFacetIntensity;
              facetMat.needsUpdate = true;
            });
          }
          resetRenderedFacetMaskGlow();
        }
      }
    }

    // Fade emissive glow timed with explosion. Facets start at the whole-crystal
    // flare (color + level), then across their travel the color shifts quickly to
    // the project color while the intensity dims to the resting level.
    if (fractureGlowStartRef.current && facetMaterialsRef.current.length) {
      const elapsedGlow = (performance.now() - fractureGlowStartRef.current) / 1000;
      const fracturePause = crystalConfig?.fracturePause || 0.5;
      const elapsedExplosion = elapsedGlow - fracturePause;
      // Real facet travel duration so the dim completes as facets arrive.
      const travel = Math.max(getHeroOverviewFractureTimingState().effectiveFacetTravelDuration, 0.0001);

      facetMaterialsRef.current.forEach((mat, idx) => {
        const baseIntensity = mat.userData?.baseEmissiveIntensity ?? 0.02;
        const startIntensity = FORWARD_MASK_GLOW_PEAK_INTENSITY * emissiveGlowBoostRef.current; // match the flare
        const startColor = swapMaskGlowColor;                    // flare-blue
        const projectColor = projectColors[idx];

        if (elapsedExplosion < 0) {
          // Fracture pause: hold at the flare so facets match the whole crystal.
          mat.emissive.copy(startColor);
          mat.emissiveIntensity = startIntensity;
          mat.userData.isFading = true;
        } else {
          // (a) Color: flare-blue -> project color, very quickly (front-loaded).
          const cT = Math.min(elapsedExplosion / (travel * FRACTURE_GLOW_COLOR_FADE_PORTION), 1);
          const cEase = 1 - Math.pow(1 - cT, 3);
          mat.emissive.copy(startColor).lerp(projectColor, cEase);

          // (b) Intensity: flare peak -> resting, across the full travel.
          const iT = Math.min(elapsedExplosion / travel, 1);
          const iEase = 1 - Math.pow(1 - iT, 3);
          mat.emissiveIntensity = THREE.MathUtils.lerp(startIntensity, baseIntensity, iEase);
          mat.userData.isFading = iT < 1;
        }

        mat.needsUpdate = true;
      });

      if (elapsedExplosion >= travel) {
        fractureGlowStartRef.current = null;
        facetMaterialsRef.current.forEach(mat => {
          if (mat.userData) mat.userData.isFading = false;
        });
      }
    }

    // Hold facets at fracture positions before the explosion resumes
    if (animationData.crystalForm === 'exploded' && explosionStartRef.current) {
      const fractureTiming = getHeroOverviewFractureTimingState();
      const fracturePause = fractureTiming.effectiveCrystalFracturePause;
      const elapsedExplosion = (performance.now() - explosionStartRef.current) / 1000;
      if (elapsedExplosion < fracturePause) {
        const fracture = crystalConfig?.fracturePositions;
        const fractureDistance = (crystalConfig?.fractureDistance ?? 0.3) * fractureTiming.fractureDistanceMultiplier;
        facetRefs.current.forEach((facetRef, idx) => {
          const facetKey = facetKeys[idx];
          const explodedPos = crystalConfig?.positions?.[facetPlacementKeys[facetKey] || facetKey];
          const configured = fracture?.[facetPlacementKeys[facetKey] || facetKey];
          if (facetRef?.current && explodedPos) {
            const fallback = explodedPos
              .clone()
              .normalize()
              .multiplyScalar(explodedPos.length() * fractureDistance);
            facetRef.current.position.copy(configured ? configured : fallback);
            facetRef.current.quaternion.slerp(neutralQuat, Math.min(1, deltaTime * 6));
          }
        });
        return; // Skip other animations during fracture pause
      }
    }

    const elapsed = state.clock.elapsedTime;
    const cameraMoveProgress = sharedCameraMoveProgressRef?.current ?? animationData?.cameraMoveProgress ?? 1;
    // The camera's project moves turn the fragment with them (the move in and the
    // push into the case study already do, through cameraMoveProgress). Back from
    // the case study it turns from its case-study angle to its selected one, not
    // via its index angle as a restarted progress would take it; back to the
    // index, on to About or on to the next project, the fragment just left
    // turns home over the move.
    const routeMove = getProjectRouteMove();
    const routeTurnProgress = routeMove
      ? projectRouteProgress(routeMove.route, routeMove.projectId)
      : null;
    // The focus moves to a new project a frame or more before the camera starts
    // its move (on a phone or a tablet, several), and with no move running the
    // fragment just left fell back to a quick turn toward home, then the move
    // started and turned it from its selected angle again: a ~5 degree flick
    // before the real turn. So it holds where it was for that gap: until the
    // move starts, or a second at most (a slow device takes a few hundred
    // milliseconds to start it). Under reduced motion no move comes, and it
    // keeps its plain chase.
    const FOCUS_LEFT_HOLD_MS = reducedMotion ? 0 : 1000;
    // How long the fragment a case study was closed on turns home on its own
    // curve (below); by then it is within 0.0006% of home, and the plain chase
    // takes over.
    const CASE_STUDY_EXIT_TURN_S = 2;
    const focusedNow = animationData?.focusedFacet ?? null;
    const focusLeft = focusLeftRef.current;
    if (focusLeft.current !== focusedNow) {
      focusLeft.left = focusLeft.current;
      focusLeft.at = now;
      focusLeft.quat = null;
      focusLeft.current = focusedNow;
    }
    const routeStartQuat = (facetKey, currentQuat) => {
      const store = routeStartQuatsRef.current;
      if (store.startedAt !== routeMove.startedAt) {
        store.startedAt = routeMove.startedAt;
        store.quats = {};
      }
      if (!store.quats[facetKey]) store.quats[facetKey] = currentQuat.clone();
      return store.quats[facetKey];
    };
    const routeTurnQuat = (projectId, isFocused, baseQuat, selectedQuat, caseStudyQuat, facetKey, currentQuat) => {
      const turned = moveTurnQuat(projectId, isFocused, baseQuat, selectedQuat, caseStudyQuat, facetKey, currentQuat);
      if (turned) return turned;
      // No move has picked it up yet: none is running, or the one that is (a
      // finished one stays registered until the next starts) began before the
      // focus left it.
      const moveIsOlder = !routeMove || routeMove.startedAt < focusLeft.at;
      // Out of a case study with no project taking the focus (Work, About, the
      // logo), it turns as soon as the case study closes; for Work and About
      // the camera's timed move picks it up a frame or so later (moveTurnQuat),
      // but the logo's way out is the camera's plain chase, and no move comes.
      // Held, it waited out the whole second and turned home only after
      // the camera had landed. It turns as the case study closes instead, on
      // the camera chase's own curve (1 − e^(−6t)) from where it was, so a long
      // frame as the canvas wakes moves both the same distance rather than
      // snapping the fragment home in one. (Out of a case study onto another
      // project the focus moves to that one, and the move that comes turns
      // this one home: held as usual.)
      const closedAt = caseStudyViewRef.current.closedAt;
      const leftCaseStudyForNoProject =
        focusLeft.current == null &&
        closedAt != null &&
        Math.abs(focusLeft.at - closedAt) < FOCUS_LEFT_HOLD_MS;
      if (!isFocused && facetKey === focusLeft.left && moveIsOlder && leftCaseStudyForNoProject) {
        const t = (now - focusLeft.at) / 1000;
        if (t >= CASE_STUDY_EXIT_TURN_S) return null;
        if (!focusLeft.quat) focusLeft.quat = currentQuat.clone();
        return focusLeft.quat.clone().slerp(baseQuat, 1 - Math.exp(-6 * Math.max(0, t)));
      }
      if (
        !isFocused &&
        facetKey === focusLeft.left &&
        moveIsOlder &&
        now - focusLeft.at < FOCUS_LEFT_HOLD_MS
      ) {
        if (!focusLeft.quat) focusLeft.quat = currentQuat.clone();
        return focusLeft.quat;
      }
      return null;
    };
    const moveTurnQuat = (projectId, isFocused, baseQuat, selectedQuat, caseStudyQuat, facetKey, currentQuat) => {
      if (routeTurnProgress == null) return null;
      if (routeMove.route === 'projectToProject') {
        // From wherever it is when the move starts, which is its selected angle
        // unless something moved it first.
        return !isFocused && projectId === routeMove.fromProjectId
          ? routeStartQuat(facetKey, currentQuat).clone().slerp(baseQuat, routeTurnProgress)
          : null;
      }
      // Out of a case study onto a different project (the facet map's index):
      // only the case study's fragment was ever turned to a case-study angle,
      // so it turns home over the move, and the new project's turns in as
      // from any other (null: the camera's progress). Taking the move's own
      // project as the one to turn back gave the new fragment a turn from an
      // angle it never had.
      //
      // It turns home from wherever it is when the move starts, not from its
      // case-study angle: closing the case study starts a move back to its
      // own project, which the move to the chosen one replaces a frame later,
      // and turning each from the case-study angle swung the fragment back
      // the way it had just come.
      const caseStudyProjectId = caseStudyProjectRef.current;
      if (
        routeMove.route === 'caseStudyToProject' &&
        caseStudyProjectId &&
        projectId === caseStudyProjectId &&
        !isFocused
      ) {
        return routeStartQuat(facetKey, currentQuat).clone().slerp(baseQuat, routeTurnProgress);
      }
      if (
        routeMove.route === 'caseStudyToProject' &&
        caseStudyProjectId &&
        caseStudyProjectId !== routeMove.projectId
      ) {
        return null;
      }
      if (projectId !== routeMove.projectId) return null;
      if (routeMove.route === 'caseStudyToProject' && isFocused) {
        return caseStudyQuat.clone().slerp(selectedQuat, routeTurnProgress);
      }
      if ((routeMove.route === 'projectToOverview' || routeMove.route === 'projectToAbout') && !isFocused) {
        return selectedQuat.clone().slerp(baseQuat, routeTurnProgress);
      }
      // Out of a case study to the index or About: from wherever it is as the
      // move starts (its case-study angle, or a frame or two into the turn
      // below that starts as the case study closes).
      if ((routeMove.route === 'caseStudyToOverview' || routeMove.route === 'caseStudyToAbout') && !isFocused) {
        return routeStartQuat(facetKey, currentQuat).clone().slerp(baseQuat, routeTurnProgress);
      }
      return null;
    };
    const floatConfig = effects.idle.float;
    const floatAll = animationData.state === 'overview' && !animationData.isTransitioning;
    // Opening a case study leaves `state` at 'project_focused' — only cameraState
    // changes — so the idle float would otherwise keep running under the case
    // study. Settle it instead: the facet the reader is about to read against
    // comes to rest as the camera arrives.
    const caseStudyEngaged = animationData.viewMode === 'caseStudy';
    const floatFocused =
      animationData.state === 'project_focused' &&
      animationData.focusedFacet &&
      !animationData.isTransitioning &&
      animationData.cameraSettled === true &&
      !caseStudyEngaged;
    const rotationLerp = Math.min(1, deltaTime * 6);
    const focusedRotationLerp = Math.min(1, deltaTime * 4);
    focusedFloatBlendRef.current = THREE.MathUtils.lerp(
      focusedFloatBlendRef.current,
      floatFocused ? 1 : 0,
      // A deliberate settle timed to the camera move on the way in; the usual
      // quick handover everywhere else, including on the way back out.
      Math.min(1, deltaTime * (caseStudyEngaged ? CASE_STUDY_FLOAT_SETTLE_RATE : 8))
    );

    // Handle whole crystal floating (no rotation)
    if (showWholeCrystal && wholeCrystalRef.current) {
      // Keep crystal oriented at neutral rotation
      wholeCrystalRef.current.rotation.set(0, 0, 0);

      if (animationData.state === 'hero') {
        const floatAmplitude = 0.008;
        const floatY = Math.sin(elapsed * 0.8) * floatAmplitude;
        const floatX = Math.sin(elapsed * 0.6) * floatAmplitude * 0.3;
        const floatZ = Math.sin(elapsed * 0.5) * floatAmplitude * 0.2;

        wholeCrystalRef.current.position.set(floatX, floatY, floatZ);
      } else {
        // Out of the hero (the explosion starts here) glide off the float to the
        // centre instead of snapping there in one frame, a visible tick at the start
        // of the fracture. At this rate it is within a tenth of a millimetre well
        // before the fragments take the crystal's place at the centre (~120ms).
        wholeCrystalRef.current.position.multiplyScalar(Math.exp(-40 * deltaTime));
      }
    }

    // Edge-wear glow reveal: ramp the worn edges' emissive 0 -> configured value on
    // the SAME intro clock the core glow reads (introRevealRef, 0→1; 1 = full/idle),
    // so the edges light up in step with the scene fade-up rather than popping in.
    // Outside the `glowMats` block on purpose — the edge wear lives on the crystal
    // material whether or not the fresnel glow is attached. No-ops when unchanged.
    setEdgeWearReveal(crystalMaterialRef.current, introRevealRef?.current ?? 1);

    // Hero internal-glow pulse: breathe the whole crystal's core glow around its
    // steady base intensity. Outside hero (or with speed/amount 0) hold the base.
    const glowMats = wholeCrystalGlowMaterialsRef.current;
    if (glowMats && glowMats.length) {
      const base = wholeCrystalGlowBaseIntensityRef.current;
      const glowCfg = config?.materials?.crystal?.glow;
      const pulseSpeed = glowCfg?.pulseSpeed ?? 0;
      const pulseAmount = glowCfg?.pulseAmount ?? 0;
      let intensity = base;
      if (animationData.state === 'hero' && pulseSpeed > 0 && pulseAmount > 0) {
        intensity = Math.max(0, base * (1 + pulseAmount * Math.sin(elapsed * pulseSpeed)));
      }

      // Intro glow reveal: fade the core glow color up from black to the configured
      // default as the shared intro reveal (introRevealRef, 0→1; 1 = full/idle)
      // progresses, so the glow materialises in step with the env-map. A black
      // uGlowColor contributes nothing, so this alone gives "no glow → full glow".
      // Read from the ref (continuous, written per-frame) so it lerps smoothly.
      const reveal = introRevealRef?.current ?? 1;
      const revealing = reveal < 1;
      let revealColor = null;
      if (revealing) {
        revealColor = glowRevealTmpRef.current.lerpColors(
          glowRevealBlackRef.current,
          glowDefaultColorRef.current,
          reveal
        );
        glowRevealSettledRef.current = false;
      }

      for (let i = 0; i < glowMats.length; i++) {
        const gu = glowMats[i]?.userData?.glowUniforms;
        if (!gu) continue;
        gu.uGlowIntensity.value = intensity;
        if (revealing) {
          gu.uGlowColor.value.copy(revealColor);
        } else if (!glowRevealSettledRef.current) {
          // One final write snapping exactly to the configured color, then hand
          // glow-color ownership back to the normal (hover/project) glow system.
          gu.uGlowColor.value.copy(glowDefaultColorRef.current);
        }
      }
      if (!revealing) glowRevealSettledRef.current = true;
    }

    // Handle facet animations
    if (showFacets && crystalConfig?.positions) {
      // Custom fracture/explosion timing
      if (animationData.crystalForm === 'exploded' && explosionStartRef.current) {
        const fractureTiming = getHeroOverviewFractureTimingState();
        const fracturePause = fractureTiming.effectiveCrystalFracturePause;
        const travelDuration = Math.max(0.0001, fractureTiming.effectiveFacetTravelDuration);
        const elapsedExplosion = (performance.now() - explosionStartRef.current) / 1000;
        const explosionElapsedMs = elapsedExplosion * 1000;

        const progress = THREE.MathUtils.clamp((elapsedExplosion - fracturePause) / travelDuration, 0, 1);

        // Let the overview labels start fading. Keyed off wall-clock elapsed rather
        // than `progress` so the fraction covers the fracture hold as well as the
        // travel — the hold is part of the wait being tuned.
        if (
          !labelRevealFiredRef.current &&
          labelRevealAwaitingCameraUntilRef.current == null &&
          elapsedExplosion >= (fracturePause + travelDuration) * LABEL_REVEAL_EXPLOSION_FRACTION - LABEL_REVEAL_LEAD_SECONDS
        ) {
          labelRevealAwaitingCameraUntilRef.current = performance.now() + LABEL_REVEAL_CAMERA_WAIT_LIMIT_MS;
        }
        const sharedProgressRaw = THREE.MathUtils.clamp(progress, 0, 1);
        const easeType = fractureTiming.routeLocal
          ? fractureTiming.fractureTravelEase
          : (config?.timing?.heroOverviewRuntime?.heroOverviewMotionEaseType ?? 'expoOut');
        const sharedProgressEased = fractureTiming.routeLocal
          ? THREE.MathUtils.clamp(fractureTiming.travelEaseFunction(sharedProgressRaw), 0, 1)
          : THREE.MathUtils.clamp(
              sharedProgressRaw >= 1 ? 1 : 1 - (2 ** (-10 * sharedProgressRaw)),
              0,
              1,
            );
        const runtimeSnapshotForClock = heroOverviewRuntime?.getSnapshot?.() ?? null;
        const { fragmentVisualPhase: explosionVisualPhase, fragmentVisualProgress: explosionVisualProgress } =
          deriveFragmentVisualTiming(runtimeSnapshotForClock, progress);
        if (heroOverviewExplosionClockRef) {
          heroOverviewExplosionClockRef.current = {
            active: true,
            startedAt: explosionStartRef.current,
            elapsedMs: explosionElapsedMs,
            progress: sharedProgressRaw,
            easedProgress: sharedProgressEased,
            phase: explosionVisualPhase,
            easeType,
            source: 'runExplodeSwap/explosionStartRef',
            shardBurst: resolveHeroOverviewBurstState((runtimeSnapshotForClock?.startedAt || heroOverviewEffectsRunStartedAtRef.current) ? Math.max(0, (performance.now() - (runtimeSnapshotForClock?.startedAt || heroOverviewEffectsRunStartedAtRef.current)) / 1000) : null),
          };
        }
        const fracture = crystalConfig?.fracturePositions;
        const fractureDistance = (crystalConfig?.fractureDistance ?? 0.3) * fractureTiming.fractureDistanceMultiplier;
        const eased = fractureTiming.routeLocal
          ? sharedProgressEased
          : (crystalConfig?.explosionEase
              ? crystalConfig?.explosionEase(progress)
              : progress);

        if (facetsGroupRef.current) {
          facetsGroupRef.current.quaternion.slerpQuaternions(
            fractureStartQuatRef.current,
            neutralQuat,
            eased
          );
        }

        facetRefs.current.forEach((facetRef, index) => {
          if (!facetRef || !facetRef.current) return;

          const facetKey = facetKeys[index];
          const end = crystalConfig?.positions?.[facetPlacementKeys[facetKey] || facetKey];
          const start = fracture?.[facetPlacementKeys[facetKey] || facetKey] ||
            end?.clone().normalize().multiplyScalar(end.length() * fractureDistance);
          if (start && end) {
            const interpolated = start.clone().lerp(end, eased);
            const targetQuat = baseFacetTargetQuats[facetKey] || neutralQuat;
            const adjusted = animationData?.crystalForm === 'exploded'
              ? getAnchorAdjustedPosition(facetKey, interpolated, targetQuat)
              : interpolated;
            const basePosition = adjusted.clone();
            const baseEuler = _facetBaseEulerScratch.setFromQuaternion(targetQuat, 'XYZ');
            const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
            const runtimePhase = runtimeSnapshot?.phase ?? 'idle';
            const runtimeProgress = runtimeSnapshot?.progress ?? 0;
            const { fragmentVisualPhase, fragmentVisualProgress } = deriveFragmentVisualTiming(runtimeSnapshot, sharedProgressRaw);
            const {
              travelProgress,
              travelEaseType,
              travelEaseStrength,
              travelImpulseRate,
              travelTimeExponent,
              useBaseInterpolation,
              computedRotationOffset,
              appliedRotationOffset,
            } = resolveHeroOverviewFragmentTravel(config?.timing?.heroOverviewRuntime, sharedProgressEased);
            const anchorAdjustedStartPosition = getAnchorAdjustedPosition(facetKey, start, targetQuat);
            const anchorAdjustedEndPosition = getAnchorAdjustedPosition(facetKey, end, targetQuat);
            const runtimeFinalPosition = useBaseInterpolation
              ? basePosition.clone()
              : anchorAdjustedStartPosition.clone().lerp(anchorAdjustedEndPosition, travelProgress);
            const steadyStateExplodedPosition = anchorAdjustedEndPosition.clone();
            const runtimeStartedAtForBurst = runtimeSnapshot?.startedAt || heroOverviewEffectsRunStartedAtRef.current || explosionStartRef.current;
            const burstElapsedSeconds = runtimeStartedAtForBurst ? Math.max(0, (performance.now() - runtimeStartedAtForBurst) / 1000) : null;
            const burstState = fractureTiming.routeLocal ? resolveHeroOverviewBurstState(burstElapsedSeconds) : { active: false, phase: 'idle', offsetScale: 0 };
            const outwardBurstDirection = anchorAdjustedEndPosition.clone().sub(origin);
            if (outwardBurstDirection.lengthSq() <= 0.000001) outwardBurstDirection.copy(anchorAdjustedEndPosition).sub(anchorAdjustedStartPosition);
            if (outwardBurstDirection.lengthSq() > 0.000001) outwardBurstDirection.normalize();
            // The burst's extra distance shrinks in step with the travel still to go
            // from the moment it fired, so position is linear in the travel's eased
            // progress: no overshoot and return, and it stops with the travel's glide.
            let burstCarry = 0;
            if (burstState.active && fractureTiming.travelEaseFunction && burstElapsedSeconds != null) {
              const triggerExplosionElapsed = elapsedExplosion - (burstElapsedSeconds - (burstState.triggerAt ?? 0));
              const triggerTravelEased = fractureTiming.travelEaseFunction(
                THREE.MathUtils.clamp((triggerExplosionElapsed - fracturePause) / travelDuration, 0, 1),
              );
              burstCarry = triggerTravelEased < 1
                ? THREE.MathUtils.clamp((1 - sharedProgressEased) / (1 - triggerTravelEased), 0, 1)
                : 0;
            }
            const burstOffset = outwardBurstDirection.multiplyScalar((heroOverviewShardBurstConfig.burstDistance ?? 0) * (burstState.offsetScale ?? 0) * burstCarry);
            const finalPosition = runtimeFinalPosition.clone().add(burstOffset);
            // Fade the overview idle float in with the travel, so the fragments arrive
            // already drifting exactly where the overview writer takes them over
            // (it aims at the same anchor-adjusted rest + float), instead of
            // stopping dead and then being pulled into the drift.
            if (floatAll) {
              const params = floatParamsRef.current[index];
              const amp = params.amp * floatConfig.overviewMultiplier * sharedProgressEased;
              finalPosition.x += Math.sin(elapsed * floatConfig.xFrequency + params.phaseX) * amp * floatConfig.xMultiplier;
              finalPosition.y += Math.sin(elapsed * floatConfig.yFrequency + params.phaseY) * amp;
              finalPosition.z += Math.sin(elapsed * floatConfig.zFrequency + params.phaseZ) * amp * floatConfig.zMultiplier;
            }
            const finalEuler = _facetFinalEulerScratch.set(
              baseEuler.x + appliedRotationOffset.x,
              baseEuler.y + appliedRotationOffset.y,
              baseEuler.z + appliedRotationOffset.z,
              'XYZ',
            );
            const finalQuat = _facetFinalQuatScratch.setFromEuler(finalEuler);

            facetRef.current.position.copy(finalPosition);
            facetRef.current.quaternion.slerpQuaternions(neutralQuat, finalQuat, eased);
            // A slight tumble on the way out (fracture.tumbleDegrees), peaking
            // mid-flight and gone as the fragment lands, so it arrives at rest.
            const tumbleRadians = THREE.MathUtils.degToRad(fractureTiming.fractureConfig?.tumbleDegrees ?? 0) * Math.sin(Math.PI * eased);
            if (tumbleRadians !== 0) applyFragmentTumble(facetRef.current, index, tumbleRadians);

            if (typeof globalThis !== 'undefined' && globalThis.__HERO_OVERVIEW_RUNTIME_DEBUG__) {
              if (!heroOverviewFragmentWriterLoggedRef.current) {
                heroOverviewFragmentWriterLoggedRef.current = true;
                console.log('[hero-overview-fragment-hook] writer identified', {
                  branch: 'crystalForm=exploded && explosionStartRef.current active',
                });
              }
              if (!heroOverviewFragmentObservedPhaseLoggedRef.current.has(runtimePhase)) {
                heroOverviewFragmentObservedPhaseLoggedRef.current.add(runtimePhase);
                console.log('[hero-overview-fragment-hook] phase observed', {
                  runtimePhase,
                  runtimeProgress: Number(runtimeProgress.toFixed?.(3) ?? runtimeProgress),
                });
              }
              if (!heroOverviewFragmentAlignmentPhaseLoggedRef.current.has(fragmentVisualPhase)) {
                heroOverviewFragmentAlignmentPhaseLoggedRef.current.add(fragmentVisualPhase);
                console.log('[hero-overview-fragment-hook] timing alignment', {
                  runtimePhase,
                  runtimeProgress: Number(runtimeProgress.toFixed?.(3) ?? runtimeProgress),
                  explosionElapsedMs: Number(explosionElapsedMs.toFixed(2)),
                  explosionProgress: Number(progress.toFixed(4)),
                  fragmentVisualPhase,
                  fragmentVisualProgress: Number(fragmentVisualProgress.toFixed(4)),
                  reason: 'explosionStartRef-derived',
                });
              }
              if (index === 0) {
                if (!heroOverviewFragmentPhaseLoggedRef.current.has(fragmentVisualPhase)) {
                  heroOverviewFragmentPhaseLoggedRef.current.add(fragmentVisualPhase);
                  const resolvedTiming = runtimeSnapshot?.timing || config?.timing?.heroOverviewRuntime || {};
                  if (!heroOverviewFragmentResolvedConfigLoggedRef.current.has(fragmentVisualPhase)) {
                    heroOverviewFragmentResolvedConfigLoggedRef.current.add(fragmentVisualPhase);
                    console.log('[hero-overview-fragment-hook] resolved config', {
                      fragmentVisualPhase,
                      fragmentBlastPortion: Number(resolvedTiming.fragmentBlastPortion ?? 0.1),
                      fragmentBlastTravel: Number(resolvedTiming.fragmentBlastTravel ?? 0.8),
                      fragmentMidPortionEnd: Number(resolvedTiming.fragmentMidPortionEnd ?? 0.25),
                      fragmentMidTravel: Number(resolvedTiming.fragmentMidTravel ?? 0.6),
                      fragmentSlowPortionEnd: Number(resolvedTiming.fragmentSlowPortionEnd ?? 0.35),
                      fragmentSlowTravelEnd: Number(resolvedTiming.fragmentSlowTravelEnd ?? 0.95),
                      fragmentTravelCurveStrength: Number(resolvedTiming.fragmentTravelCurveStrength ?? 2.4),
                      fragmentTravelEaseType: resolvedTiming.fragmentTravelEaseType ?? 'normalizedExpoOut',
                      fragmentTravelEaseStrength: Number(resolvedTiming.fragmentTravelEaseStrength ?? resolvedTiming.fragmentTravelCurveStrength ?? 2.4),
                      fragmentTravelImpulseRate: Number(resolvedTiming.fragmentTravelImpulseRate ?? 5.5),
                      fragmentTravelTimeExponent: Number(resolvedTiming.fragmentTravelTimeExponent ?? 1.35),
                      fragmentSettleCurveStrength: Number(resolvedTiming.fragmentSettleCurveStrength ?? 2.2),
                      configSource: runtimeSnapshot?.timing ? 'runtimeSnapshot.timing' : 'config.timing.heroOverviewRuntime',
                    });
                  }
                }
                if (!heroOverviewFragmentTimingResolvedLoggedRef.current) {
                  heroOverviewFragmentTimingResolvedLoggedRef.current = true;
                  const resolvedTiming = runtimeSnapshot?.timing || config?.timing?.heroOverviewRuntime || {};
                  console.log('[hero-overview-sync] resolved fragment timing config', {
                    fragmentBlastPortion: Number(resolvedTiming.fragmentBlastPortion ?? 0.08),
                    fragmentBlastTravel: Number(resolvedTiming.fragmentBlastTravel ?? 0.76),
                    fragmentMidPortionEnd: Number(resolvedTiming.fragmentMidPortionEnd ?? 0.25),
                    fragmentMidTravel: Number(resolvedTiming.fragmentMidTravel ?? 0.6),
                    fragmentSlowPortionEnd: Number(resolvedTiming.fragmentSlowPortionEnd ?? 0.25),
                    fragmentSlowTravelEnd: Number(resolvedTiming.fragmentSlowTravelEnd ?? 0.92),
                    fragmentTravelCurveStrength: Number(resolvedTiming.fragmentTravelCurveStrength ?? 2.8),
                    fragmentTravelEaseType: resolvedTiming.fragmentTravelEaseType ?? 'normalizedExpoOut',
                    fragmentTravelEaseStrength: Number(resolvedTiming.fragmentTravelEaseStrength ?? resolvedTiming.fragmentTravelCurveStrength ?? 2.4),
                    fragmentTravelImpulseRate: Number(resolvedTiming.fragmentTravelImpulseRate ?? 5.5),
                    fragmentTravelTimeExponent: Number(resolvedTiming.fragmentTravelTimeExponent ?? 1.35),
                    fragmentSettleCurveStrength: Number(resolvedTiming.fragmentSettleCurveStrength ?? 3.1),
                    configSource: runtimeSnapshot?.timing ? 'runtimeSnapshot.timing' : 'config.timing.heroOverviewRuntime',
                  });
                }
                const sampledProgressBucket = Math.round(fragmentVisualProgress * 20) / 20;
                const shouldLogTravelSample = !heroOverviewFragmentTravelLoggedRef.current.has(sampledProgressBucket);
                if (shouldLogTravelSample) {
                  heroOverviewFragmentTravelLoggedRef.current.add(sampledProgressBucket);
                  const previousTravelProgress = heroOverviewFragmentPreviousTravelProgressRef.current.get(facetKey);
                  const resolvedTravelProgress = fragmentVisualPhase === 'complete' ? 1 : travelProgress;
                  const monotonic = previousTravelProgress == null || resolvedTravelProgress >= previousTravelProgress;
                  const overshoot = resolvedTravelProgress < 0 || resolvedTravelProgress > 1;
                  heroOverviewFragmentPreviousTravelProgressRef.current.set(facetKey, resolvedTravelProgress);
                  console.log('[hero-overview-fragment-hook] travel model', {
                    facetKey,
                    fragmentVisualPhase,
                    fragmentVisualProgress: Number(fragmentVisualProgress.toFixed(4)),
                    startPosition: start.toArray(),
                    endPosition: end.toArray(),
                    anchorAdjustedStartPosition: anchorAdjustedStartPosition.toArray(),
                    anchorAdjustedEndPosition: anchorAdjustedEndPosition.toArray(),
                    runtimeFinalPosition: runtimeFinalPosition.toArray(),
                    steadyStateExplodedPosition: steadyStateExplodedPosition.toArray(),
                    differenceToSteadyState: runtimeFinalPosition.clone().sub(steadyStateExplodedPosition).toArray(),
                    travelProgress: Number(resolvedTravelProgress.toFixed(4)),
                    previousTravelProgress: previousTravelProgress == null ? null : Number(previousTravelProgress.toFixed(4)),
                    monotonic,
                    overshoot,
                    fragmentTravelEaseType: travelEaseType,
                    fragmentTravelEaseStrength: Number(travelEaseStrength.toFixed(4)),
                    fragmentTravelImpulseRate: Number(travelImpulseRate.toFixed(4)),
                    fragmentTravelTimeExponent: Number(travelTimeExponent.toFixed(4)),
                    finalPosition: finalPosition.toArray(),
                    appliedRotationOffset: [appliedRotationOffset.x, appliedRotationOffset.y, appliedRotationOffset.z],
                  });
                  const cameraAppliedOffsetLength = Number(globalThis.__HERO_OVERVIEW_CAMERA_APPLIED_OFFSET_LENGTH__ ?? 0);
                  const cameraNearFinal = cameraAppliedOffsetLength <= 0.01;
                  const fragmentNearFinal = steadyStateExplodedPosition.distanceTo(runtimeFinalPosition) <= 0.01;
                  globalThis.__HERO_OVERVIEW_FRAGMENT_TRAVEL_PROGRESS__ = resolvedTravelProgress;
                  globalThis.__HERO_OVERVIEW_FRAGMENT_NEAR_FINAL__ = fragmentNearFinal;
                  console.log('[hero-overview-sync] timing sample', {
                    runtimeProgress: Number(runtimeProgress.toFixed?.(3) ?? runtimeProgress),
                    runtimePhase,
                    fragmentVisualProgress: Number(fragmentVisualProgress.toFixed(4)),
                    fragmentVisualPhase,
                    fragmentTravelProgress: Number(resolvedTravelProgress.toFixed(4)),
                    cameraAppliedOffsetLength: Number(cameraAppliedOffsetLength.toFixed(4)),
                    cameraNearFinal,
                    fragmentNearFinal,
                  });
                  const runtimeStartedAt = runtimeSnapshot?.startedAt ?? null;
                  const runtimeElapsedMs = runtimeSnapshot?.elapsedMs ?? null;
                  const cameraProgress = Number(globalThis.__HERO_OVERVIEW_CAMERA_PROGRESS__ ?? 0);
                  const cameraTimingSource = globalThis.__HERO_OVERVIEW_CAMERA_TIMING_SOURCE__ ?? 'runtime';
                  const explosionStartedAt = explosionStartRef.current ?? null;
                  const timingDeltaMs = runtimeStartedAt != null && explosionStartedAt != null
                    ? Number((explosionStartedAt - runtimeStartedAt).toFixed(2))
                    : null;
                  console.log('[hero-overview-sync] clock alignment', {
                    runtimeStartedAt,
                    runtimeElapsedMs: runtimeElapsedMs == null ? null : Number(runtimeElapsedMs.toFixed(2)),
                    runtimeProgress: Number(runtimeProgress.toFixed?.(4) ?? runtimeProgress),
                    runtimePhase,
                    explosionStartedAt,
                    explosionElapsedMs: Number(explosionElapsedMs.toFixed(2)),
                    explosionProgress: Number(progress.toFixed(4)),
                    fragmentVisualProgress: Number(fragmentVisualProgress.toFixed(4)),
                    fragmentVisualPhase,
                    cameraTimingSource,
                    cameraProgress,
                    timingDeltaMs,
                  });
                  console.log('[hero-overview-sync] simple motion model', {
                    sharedProgressRaw: Number(sharedProgressRaw.toFixed(4)),
                    sharedProgressEased: Number(sharedProgressEased.toFixed(4)),
                    easeType,
                    cameraProgress: Number(globalThis.__HERO_OVERVIEW_CAMERA_PROGRESS__ ?? 0),
                    fragmentTravelProgress: Number(resolvedTravelProgress.toFixed(4)),
                    cameraStarted: (globalThis.__HERO_OVERVIEW_CAMERA_PROGRESS__ ?? 0) > 0,
                    fragmentsStarted: resolvedTravelProgress > 0,
                    cameraComplete: (globalThis.__HERO_OVERVIEW_CAMERA_PROGRESS__ ?? 0) >= 1,
                    fragmentsComplete: resolvedTravelProgress >= 1,
                    cameraPosition: globalThis.__HERO_OVERVIEW_CAMERA_POSITION__ ?? null,
                    firstFacetPosition: finalPosition.toArray(),
                    monotonic,
                    overshoot,
                  });
                }
                const curveCheckpoints = [0.02, 0.05, 0.08, 0.10, 0.25, 0.50, 0.75, 1.00];
                const checkpoint = curveCheckpoints.find((cp) => Math.abs(fragmentVisualProgress - cp) <= 0.015);
                if (checkpoint != null && !heroOverviewFragmentCurveSampleLoggedRef.current.has(checkpoint)) {
                  heroOverviewFragmentCurveSampleLoggedRef.current.add(checkpoint);
                  const expectedRange = checkpoint === 0.08
                    ? 'near 0.76'
                    : checkpoint === 0.25
                      ? 'near 0.92'
                      : checkpoint === 0.5
                        ? '>0.92 and <1'
                        : checkpoint === 1
                          ? 'exactly 1.0'
                          : 'front-loaded monotonic crawl';
                  const activeTiming = runtimeSnapshot?.timing || config?.timing?.heroOverviewRuntime || {};
                  console.log('[hero-overview-sync] fragment curve sample', {
                    fragmentVisualProgress: Number(fragmentVisualProgress.toFixed(4)),
                    fragmentVisualPhase,
                    travelProgress: Number(resolvedTravelProgress.toFixed(4)),
                    targetExpectedRange: expectedRange,
                    configValuesUsed: {
                      fragmentBlastPortion: Number(activeTiming.fragmentBlastPortion ?? 0.08),
                      fragmentBlastTravel: Number(activeTiming.fragmentBlastTravel ?? 0.76),
                      fragmentMidPortionEnd: Number(activeTiming.fragmentMidPortionEnd ?? 0.25),
                      fragmentMidTravel: Number(activeTiming.fragmentMidTravel ?? 0.6),
                      fragmentSlowPortionEnd: Number(activeTiming.fragmentSlowPortionEnd ?? 0.25),
                      fragmentSlowTravelEnd: Number(activeTiming.fragmentSlowTravelEnd ?? 0.92),
                      fragmentTravelCurveStrength: Number(activeTiming.fragmentTravelCurveStrength ?? 2.8),
                      fragmentSettleCurveStrength: Number(activeTiming.fragmentSettleCurveStrength ?? 3.1),
                    },
                    monotonic,
                    overshoot,
                  });
                }

                if (!heroOverviewFragmentFinalTransformLoggedRef.current.has(fragmentVisualPhase)) {
                  heroOverviewFragmentFinalTransformLoggedRef.current.add(fragmentVisualPhase);
                  const actualMeshPositionAfterWrite = facetRef.current.position.toArray();
                  const actualMeshRotationAfterWriteEuler = new THREE.Euler().setFromQuaternion(facetRef.current.quaternion, 'XYZ');
                  const actualMeshRotationAfterWrite = [
                    actualMeshRotationAfterWriteEuler.x,
                    actualMeshRotationAfterWriteEuler.y,
                    actualMeshRotationAfterWriteEuler.z,
                  ];
                  const positionDifferenceFromIntended = facetRef.current.position.clone().sub(finalPosition).toArray();
                  const rotationDifferenceFromIntended = [
                    actualMeshRotationAfterWriteEuler.x - finalEuler.x,
                    actualMeshRotationAfterWriteEuler.y - finalEuler.y,
                    actualMeshRotationAfterWriteEuler.z - finalEuler.z,
                  ];
                  const overwritten = positionDifferenceFromIntended.some((v) => Math.abs(v) > 0.0001) ||
                    rotationDifferenceFromIntended.some((v) => Math.abs(v) > 0.0001);
                  console.log('[hero-overview-fragment-hook] final fragment transform check', {
                    facetKey,
                    fragmentVisualPhase,
                    intendedFinalPosition: finalPosition.toArray(),
                    actualMeshPositionAfterWrite,
                    positionDifferenceFromIntended,
                    intendedFinalRotation: [finalEuler.x, finalEuler.y, finalEuler.z],
                    actualMeshRotationAfterWrite,
                    rotationDifferenceFromIntended,
                    overwritten,
                  });
                }
              }
            }
          }
        });

        if (typeof globalThis !== 'undefined' && globalThis.__HERO_OVERVIEW_RUNTIME_DEBUG__) {
          const visibleCheckpoints = [0.02, 0.05, 0.10, 0.25, 0.50, 0.75, 1.00];
          const sampleCheckpoint = visibleCheckpoints.find((cp) => Math.abs(progress - cp) <= 0.015);
          const runtimeSnapshotForSample = heroOverviewRuntime?.getSnapshot?.() ?? null;
          const { travelProgress: currentTravelProgressRaw } = resolveHeroOverviewFragmentTravel(
            runtimeSnapshotForSample,
            config?.timing?.heroOverviewRuntime,
            progress,
          );
          const currentTravelProgress = progress >= 1 ? 1 : Number((currentTravelProgressRaw ?? 1).toFixed(4));
          let minStartEndDistance = Number.POSITIVE_INFINITY;
          let maxStartEndDistance = 0;
          let sumStartEndDistance = 0;
          let facetCount = 0;
          let largestMovingFacetKey = null;
          let largestMovingFacetDistance = -1;
          let smallestMovingFacetKey = null;
          let smallestMovingFacetDistance = Number.POSITIVE_INFINITY;
          let firstFacetStartEndDistance = 0;
          let firstFacetDistanceToFinal = 0;
          let largestFacetDistanceToFinal = 0;
          let fragmentAvgDistanceToFinal = 0;
          let firstFacetSample = null;
          let largestFacetSample = null;

          facetRefs.current.forEach((facetRef2, idx) => {
            const facetKey2 = facetKeys[idx];
            const end2 = crystalConfig?.positions?.[facetPlacementKeys[facetKey2] || facetKey2];
            if (!facetRef2?.current || !end2) return;
            const start2 = (crystalConfig?.fracturePositions?.[facetPlacementKeys[facetKey2] || facetKey2])
              || end2.clone().normalize().multiplyScalar(end2.length() * (crystalConfig?.fractureDistance ?? 0.3));
            const targetQuat2 = baseFacetTargetQuats[facetKey2] || neutralQuat;
            const adjustedStart2 = getAnchorAdjustedPosition(facetKey2, start2, targetQuat2);
            const adjustedEnd2 = getAnchorAdjustedPosition(facetKey2, end2, targetQuat2);
            const dist = adjustedStart2.distanceTo(adjustedEnd2);
            const currentPos = facetRef2.current.position.clone();
            const remaining = currentPos.distanceTo(adjustedEnd2);
            fragmentAvgDistanceToFinal += remaining;
            facetCount += 1;
            minStartEndDistance = Math.min(minStartEndDistance, dist);
            maxStartEndDistance = Math.max(maxStartEndDistance, dist);
            sumStartEndDistance += dist;
            if (dist > largestMovingFacetDistance) {
              largestMovingFacetDistance = dist;
              largestMovingFacetKey = facetKey2;
              largestFacetDistanceToFinal = remaining;
              largestFacetSample = {
                facetKey: facetKey2,
                startPosition: adjustedStart2.toArray(),
                endPosition: adjustedEnd2.toArray(),
                currentPosition: currentPos.toArray(),
                totalTravelDistance: Number(dist.toFixed(4)),
                remainingDistanceToEnd: Number(remaining.toFixed(4)),
                percentDistanceRemaining: dist > 0 ? Number((remaining / dist).toFixed(4)) : 0,
                actualWorldPosition: facetRef2.current.getWorldPosition(new THREE.Vector3()).toArray(),
                positionDifferenceFromIntended: currentPos.clone().sub(adjustedStart2.clone().lerp(adjustedEnd2, currentTravelProgress)).toArray(),
              };
            }
            if (dist < smallestMovingFacetDistance) {
              smallestMovingFacetDistance = dist;
              smallestMovingFacetKey = facetKey2;
            }
            if (idx === 0) {
              firstFacetStartEndDistance = dist;
              firstFacetDistanceToFinal = remaining;
              firstFacetSample = {
                facetKey: facetKey2,
                startPosition: adjustedStart2.toArray(),
                endPosition: adjustedEnd2.toArray(),
                currentPosition: currentPos.toArray(),
                totalTravelDistance: Number(dist.toFixed(4)),
                remainingDistanceToEnd: Number(remaining.toFixed(4)),
                percentDistanceRemaining: dist > 0 ? Number((remaining / dist).toFixed(4)) : 0,
                actualWorldPosition: facetRef2.current.getWorldPosition(new THREE.Vector3()).toArray(),
                positionDifferenceFromIntended: currentPos.clone().sub(adjustedStart2.clone().lerp(adjustedEnd2, currentTravelProgress)).toArray(),
              };
            }
          });
          fragmentAvgDistanceToFinal = facetCount > 0 ? fragmentAvgDistanceToFinal / facetCount : 0;
          if (!heroOverviewTravelDistanceAuditLoggedRef.current && facetCount > 0) {
            heroOverviewTravelDistanceAuditLoggedRef.current = true;
            console.log('[hero-overview-fragment-hook] travel distance audit', {
              facetCount,
              minStartEndDistance: Number(minStartEndDistance.toFixed(4)),
              maxStartEndDistance: Number(maxStartEndDistance.toFixed(4)),
              avgStartEndDistance: Number((sumStartEndDistance / facetCount).toFixed(4)),
              firstFacetStartEndDistance: Number(firstFacetStartEndDistance.toFixed(4)),
              largestMovingFacetKey,
              largestMovingFacetDistance: Number(largestMovingFacetDistance.toFixed(4)),
              smallestMovingFacetKey,
              smallestMovingFacetDistance: Number(smallestMovingFacetDistance.toFixed(4)),
            });
          }
          if (sampleCheckpoint != null && !heroOverviewVisibleTravelSampleLoggedRef.current.has(sampleCheckpoint)) {
            heroOverviewVisibleTravelSampleLoggedRef.current.add(sampleCheckpoint);
            const fragmentTravelProgress = currentTravelProgress;
            if (firstFacetSample) {
              console.log('[hero-overview-fragment-hook] visible travel sample', {
                ...firstFacetSample,
                fragmentVisualProgress: Number(progress.toFixed(4)),
                fragmentVisualPhase: deriveFragmentVisualTiming(runtimeSnapshotForSample, progress).fragmentVisualPhase,
                travelProgress: fragmentTravelProgress,
                overwritten: firstFacetSample.positionDifferenceFromIntended.some((v) => Math.abs(v) > 0.0001),
              });
            }
            if (largestFacetSample && largestFacetSample.facetKey !== firstFacetSample?.facetKey) {
              console.log('[hero-overview-fragment-hook] visible travel sample', {
                ...largestFacetSample,
                fragmentVisualProgress: Number(progress.toFixed(4)),
                fragmentVisualPhase: deriveFragmentVisualTiming(runtimeSnapshotForSample, progress).fragmentVisualPhase,
                travelProgress: fragmentTravelProgress,
                overwritten: largestFacetSample.positionDifferenceFromIntended.some((v) => Math.abs(v) > 0.0001),
              });
            }
            const cameraAppliedOffsetLength = Number(globalThis.__HERO_OVERVIEW_CAMERA_APPLIED_OFFSET_LENGTH__ ?? 0);
            console.log('[hero-overview-sync] camera vs fragment finish audit', {
              runtimeProgress: Number((runtimeSnapshotForSample?.progress ?? progress).toFixed(4)),
              fragmentVisualProgress: Number(progress.toFixed(4)),
              fragmentTravelProgress,
              cameraAppliedOffsetLength: Number(cameraAppliedOffsetLength.toFixed(4)),
              cameraDistanceToFinal: null,
              fragmentAvgDistanceToFinal: Number(fragmentAvgDistanceToFinal.toFixed(4)),
              firstFacetDistanceToFinal: Number(firstFacetDistanceToFinal.toFixed(4)),
              largestFacetDistanceToFinal: Number(largestFacetDistanceToFinal.toFixed(4)),
              cameraNearFinal: cameraAppliedOffsetLength <= 0.01,
              fragmentsNearFinal: fragmentAvgDistanceToFinal <= 0.01,
            });
          }
        }

        if (progress >= 1) {
          explosionStartRef.current = null; // Animation finished
          if (heroOverviewExplosionClockRef) heroOverviewExplosionClockRef.current = null;
          explosionCycleCompleteRef.current = true;
        }
        return;
      }

      const isReforming = animationData.crystalForm === 'whole' && showFacets;

      const speeds = {
        explosion: 0.04,
        reform: 0.12,
        projectFocus: 0.05,
        floating: 0.02
      };

      let lerpSpeed;
      if (animationData.focusedFacet) {
        lerpSpeed = speeds.projectFocus;
      } else {
        lerpSpeed = speeds.explosion;
      }

      let allFacetsAtCenter = true;
      let reformConvergenceProgress = 1;

      if (!isReforming) {
        reformClockRef.current = null;
      } else if (!reformClockRef.current) {
        reformClockRef.current = {
          start: now,
          positions: facetRefs.current.map((ref) => ref?.current?.position.clone() ?? null),
          quaternions: facetRefs.current.map((ref) => ref?.current?.quaternion.clone() ?? null),
        };
        markHeroReformStart(now);
      }
      const reformEased = isReforming
        ? THREE.MathUtils.clamp(
            HERO_OVERVIEW_EASING[HERO_RETURN_CINEMATIC.reformEase](
              (now - reformClockRef.current.start) / (HERO_RETURN_CINEMATIC.reformSeconds * 1000),
            ),
            0,
            1,
          )
        : 0;

      const facetMagnet = facetMagnetRef.current;
      if (isReforming) facetMagnet.offsets.length = 0;
      beginFacetMagnetFrame(
        facetMagnet,
        magnetEnabled &&
          floatAll &&
          animationData.currentZone === 'overview' &&
          animationData.crystalForm === 'exploded' &&
          !caseStudyEngaged,
        facetsGroupRef.current,
      );
      const magnetFrame = facetMagnetFrameRef.current;
      magnetFrame.camera = state.camera;
      magnetFrame.pointer = magnetPointerRef.current;
      magnetFrame.size = state.size;
      // DEV tuning: globalThis.__FACET_MAGNET__ = { strength: 0.4, radius: 0.35 }
      magnetFrame.config = import.meta.env.DEV && globalThis.__FACET_MAGNET__
        ? { ...effects.idle.magnet, ...globalThis.__FACET_MAGNET__ }
        : effects.idle.magnet;
      magnetFrame.deltaTime = deltaTime;

      facetRefs.current.forEach((facetRef, index) => {
        if (!facetRef || !facetRef.current) return;

        const facetKey = facetKeys[index];
        let targetPos = crystalConfig?.positions?.[facetPlacementKeys[facetKey] || facetKey];

        if (isReforming) {
          targetPos = origin;
        }

        if (targetPos) {
          if (isReforming) {
            const distanceToCenter = facetRef.current.position.length();
            const maxDistance = 3;
            const progress = Math.min(1 - (distanceToCenter / maxDistance), 1);
            const clampedProgress = Math.max(0, progress);
            reformConvergenceProgress = Math.min(reformConvergenceProgress, clampedProgress);

            const reformFrom = reformClockRef.current?.positions[index];
            if (reformFrom) {
              facetRef.current.position.lerpVectors(reformFrom, targetPos, reformEased);
            } else {
              const facetSpeed = 0.02 + (clampedProgress * clampedProgress * 0.16);
              facetRef.current.position.lerp(targetPos, frameEase(facetSpeed, deltaTime));
            }

            if (distanceToCenter > 0.05) {
              allFacetsAtCenter = false;
            }
          } else {
            let finalTarget = targetPos;
            if (floatAll || (floatFocused && animationData.focusedFacet === facetKey)) {
              const params = floatParamsRef.current[index];
              const amp = params.amp * (
                floatAll
                  ? floatConfig.overviewMultiplier
                  : focusedFloatBlendRef.current
              );
              const fx = Math.sin(elapsed * floatConfig.xFrequency + params.phaseX) * amp * floatConfig.xMultiplier;
              const fy = Math.sin(elapsed * floatConfig.yFrequency + params.phaseY) * amp;
              const fz = Math.sin(elapsed * floatConfig.zFrequency + params.phaseZ) * amp * floatConfig.zMultiplier;
              finalTarget = targetPos.clone().add(new THREE.Vector3(fx, fy, fz));
            }
            const baseQuat = baseFacetTargetQuats[facetKey] || neutralQuat;
            const selectedQuat = selectedFacetTargetQuats[facetKey] || baseQuat;
            const caseStudyQuat = caseStudyFacetTargetQuats[facetKey] || selectedQuat;
            const sceneKey = facetPlacementKeys[facetKey] || facetKey;
            const projectId = getProjectIdBySceneFacetKey(sceneKey);
            const isCaseStudyActiveProject =
              animationData?.viewMode === 'caseStudy' &&
              Boolean(projectId && animationData?.focusedProject && projectId === animationData.focusedProject) &&
              animationData?.cameraState === 'caseStudy';
            const isProjectFocusedFacet =
              animationData?.viewMode !== 'caseStudy' &&
              animationData?.focusedFacet === facetKey &&
              animationData?.cameraState === 'project';
            const focusRotationProgress = THREE.MathUtils.clamp(
              cameraMoveProgress / FOCUS_ROTATION_PROGRESS_LEAD,
              0,
              1
            );
            const projectFocusQuat = baseQuat.clone().slerp(selectedQuat, focusRotationProgress);
            const caseStudyFocusQuat = selectedQuat.clone().slerp(caseStudyQuat, focusRotationProgress);
            const targetQuat = animationData?.crystalForm === 'exploded'
              ? (routeTurnQuat(projectId, isProjectFocusedFacet, baseQuat, selectedQuat, caseStudyQuat, facetKey, facetRef.current.quaternion)
                  ?? (isCaseStudyActiveProject
                    ? caseStudyFocusQuat
                    : (isProjectFocusedFacet ? projectFocusQuat : baseQuat)))
              : neutralQuat;
            const useIsolatedFocusTransform =
              ISOLATE_FOCUSED_ROTATION_FROM_POSITION &&
              (isProjectFocusedFacet || isCaseStudyActiveProject);
            const targetPosition = useIsolatedFocusTransform
              ? finalTarget
              : (animationData?.crystalForm === 'exploded'
                  ? getAnchorAdjustedPosition(facetKey, finalTarget, targetQuat)
                  : finalTarget);

            const steerTarget = applyFacetMagnet(
              facetMagnet,
              index,
              facetRef.current,
              targetPosition,
              _facetMagnetTargetScratch,
              magnetFrame,
            );

            if (isProjectFocusedFacet || isCaseStudyActiveProject) {
              facetRef.current.position.copy(steerTarget);
            } else {
              facetRef.current.position.lerp(steerTarget, frameEase(lerpSpeed, deltaTime));
            }

          }
        }

        const baseQuat = baseFacetTargetQuats[facetKey] || neutralQuat;
        const selectedQuat = selectedFacetTargetQuats[facetKey] || baseQuat;
        const caseStudyQuat = caseStudyFacetTargetQuats[facetKey] || selectedQuat;
        const sceneKey = facetPlacementKeys[facetKey] || facetKey;
        const projectId = getProjectIdBySceneFacetKey(sceneKey);
        const isCaseStudyActiveProject =
          animationData?.viewMode === 'caseStudy' &&
          Boolean(projectId && animationData?.focusedProject && projectId === animationData.focusedProject) &&
          animationData?.cameraState === 'caseStudy';
        const isProjectFocusedFacet =
          animationData?.viewMode !== 'caseStudy' &&
          animationData?.focusedFacet === facetKey &&
          animationData?.cameraState === 'project';
        const focusRotationProgress = THREE.MathUtils.clamp(
          cameraMoveProgress / FOCUS_ROTATION_PROGRESS_LEAD,
          0,
          1
        );
        const projectFocusQuat = baseQuat.clone().slerp(selectedQuat, focusRotationProgress);
        const caseStudyFocusQuat = selectedQuat.clone().slerp(caseStudyQuat, focusRotationProgress);
        const targetQuat = animationData?.crystalForm === 'exploded'
          ? (routeTurnQuat(projectId, isProjectFocusedFacet, baseQuat, selectedQuat, caseStudyQuat, facetKey, facetRef.current.quaternion)
              ?? (isCaseStudyActiveProject
                ? caseStudyFocusQuat
                : (isProjectFocusedFacet ? projectFocusQuat : baseQuat)))
          : neutralQuat;

        if (import.meta.env.DEV && typeof globalThis !== 'undefined') {
          const isFocusedFacet = isProjectFocusedFacet || isCaseStudyActiveProject;
          if (isFocusedFacet) {
            const facetProgress = 1 - Math.min(facetRef.current.quaternion.angleTo(targetQuat) / Math.PI, 1);
            globalThis.__overviewProjectFacetDebug = {
              projectId,
              facetKey,
              focusRotationProgress,
              facetRotationProgressApprox: facetProgress,
              deltaMeshToProjectFocusQuat: Number(facetRef.current.quaternion.angleTo(targetQuat).toFixed(4)),
              cameraMoveProgress,
              viewMode: animationData?.viewMode ?? null,
              cameraState: animationData?.cameraState ?? null,
            };
          }
        }

        const reformFromQuat = isReforming ? reformClockRef.current?.quaternions[index] : null;
        if (reformFromQuat) {
          facetRef.current.quaternion.slerpQuaternions(reformFromQuat, targetQuat, reformEased);
        } else if (isProjectFocusedFacet || isCaseStudyActiveProject) {
          facetRef.current.quaternion.slerp(targetQuat, focusedRotationLerp);
        } else {
          facetRef.current.quaternion.slerp(targetQuat, rotationLerp);
        }
        if (
          index === 0 &&
          typeof globalThis !== 'undefined' &&
          globalThis.__HERO_OVERVIEW_RUNTIME_DEBUG__ &&
          animationData?.crystalForm === 'exploded' &&
          explosionCycleCompleteRef.current
        ) {
          const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
          const runtimePhase = runtimeSnapshot?.phase ?? 'idle';
          const { fragmentVisualPhase } = deriveFragmentVisualTiming(runtimeSnapshot, 1);
          const firstFacetPositionAfter = facetRef.current.position.clone();
          const resolvedFracture = crystalConfig?.fracturePositions?.[facetPlacementKeys[facetKey] || facetKey];
          const writerBranch = 'overviewIdle';
          const logBucket = `${runtimePhase}:${Math.round((animationData?.cameraMoveProgress ?? 1) * 10) / 10}`;
          if (!heroOverviewPostCompleteWriterLoggedRef.current.has(logBucket)) {
            heroOverviewPostCompleteWriterLoggedRef.current.add(logBucket);
            console.log('[hero-overview-fragment-hook] post-complete writer check', {
              crystalForm: animationData?.crystalForm,
              runtimePhase,
              fragmentVisualPhase,
              explosionStartRef: { active: Boolean(explosionStartRef.current), value: explosionStartRef.current },
              explosionProgress: 1,
              writerBranch,
              positionSource: 'overviewIdle',
              firstFacetPositionBefore: null,
              firstFacetPositionAfter: firstFacetPositionAfter.toArray(),
            });
          }
          if (resolvedFracture && firstFacetPositionAfter.distanceTo(resolvedFracture) < 0.05) {
            console.warn('[hero-overview-fragment-hook] duplicate explosion replay detected', {
              crystalForm: animationData?.crystalForm,
              runtimePhase,
              fragmentVisualPhase,
              explosionStartRef: { active: Boolean(explosionStartRef.current), value: explosionStartRef.current },
              writerBranch,
              positionSource: 'fracturePositionReset',
              firstFacetPositionBefore: null,
              firstFacetPositionAfter: firstFacetPositionAfter.toArray(),
              fracturePosition: resolvedFracture.toArray(),
            });
          }
        }
      });

      if (isReforming) {
        // On the reform's own clock: the glow builds into the final snap. (By
        // distance, it began at ~a sixth of the flare's peak, since the facets
        // start only ~2 units out, and held it through the slow gather, so the
        // fragments came back looking washed out.)
        const easedReformGlow = reformClockRef.current
          ? reformEased ** 2.5
          : Math.pow(THREE.MathUtils.clamp(reformConvergenceProgress, 0, 1), 1.8);
        const shouldHoldMaxReformGlow =
          allFacetsAtCenter || pendingReformSwapAtRef.current != null;
        const targetReformGlow = shouldHoldMaxReformGlow ? 1 : easedReformGlow;
        reformProgressGlowRef.current = targetReformGlow;
        applyReformFacetMaskGlow(targetReformGlow);
      } else if (reformGlowReleaseRef.current) {
        // A reversed reform: ease the facets' reform glow back off to rest.
        const released = reformProgressGlowRef.current * Math.exp(-6 * deltaTime);
        reformProgressGlowRef.current = released < 0.01 ? 0 : released;
        applyReformFacetMaskGlow(reformProgressGlowRef.current);
        if (reformProgressGlowRef.current === 0) reformGlowReleaseRef.current = false;
      } else if (reformProgressGlowRef.current > 0 && swapMaskGlowModeRef.current !== 'reform') {
        reformProgressGlowRef.current = 0;
      }

      if (isReforming && allFacetsAtCenter && !showWholeCrystal) {
        if (pendingReformSwapAtRef.current == null) {
          if (import.meta.env.DEV) {
            logger.debug('💎 Reform complete - starting masked swap to whole crystal');
          }
          triggerSwapMaskGlow('reform');
          pendingReformSwapAtRef.current = performance.now() + REFORM_PRE_SWAP_WINDOW_MS;
          // The fragments have gathered: the orb goes out over the swap
          // (ORB_FADE_OUT_SECONDS).
          setSphereVisible(false);
        }
      }
    }

    // Smooth color transitions for facet materials
    facetMaterialsRef.current.forEach((mat, idx) => {
      const { targetColor, startColor, progress = 1 } = mat.userData || {};
      if (targetColor && startColor && progress < 1) {
        // Standard rate keeps hover color active right as the camera settles; hover-out
        // transitions store a slower rate for a longer fade (see FACET_COLOR_* constants).
        const speed = mat.userData.colorTransitionSpeed ?? FACET_COLOR_TRANSITION_SPEED;
        const nextProgress = Math.min(progress + deltaTime * speed, 1);
        const easedProgress = easeFacetTransition(mat.userData.transitionEase, nextProgress);
        mat.userData.progress = nextProgress;
        mat.color.lerpColors(startColor, targetColor, easedProgress);
        mat.needsUpdate = true;
      }

      // Internal-glow transition (color + intensity), driven by glowProgress so it
      // runs to completion ONCE and then stops writing — leaving the uniforms static,
      // exactly like the resting glow (which never flickers). Hovered / selected facets
      // ramp intensity up to the active level; others ramp back to the resting base.
      // Mutates uniform values only; no needsUpdate, no touching material.emissive.
      const glowUniforms = mat.userData?.glowUniforms;
      const { glowStartColor, glowTargetColor, glowProgress = 1 } = mat.userData || {};
      if (glowUniforms && glowStartColor && glowTargetColor && glowProgress < 1) {
        const glowSpeed = mat.userData.glowTransitionSpeed ?? FACET_COLOR_TRANSITION_SPEED;
        const nextGlowProgress = Math.min(glowProgress + deltaTime * glowSpeed, 1);
        const easedGlow = easeFacetTransition(mat.userData.transitionEase, nextGlowProgress);
        mat.userData.glowProgress = nextGlowProgress;
        glowUniforms.uGlowColor.value.lerpColors(glowStartColor, glowTargetColor, easedGlow);

        const { glowStartIntensity, glowTargetIntensity } = mat.userData;
        if (
          glowUniforms.uGlowIntensity &&
          typeof glowStartIntensity === 'number' &&
          typeof glowTargetIntensity === 'number' &&
          !mat.userData?.isFading
        ) {
          glowUniforms.uGlowIntensity.value = THREE.MathUtils.lerp(
            glowStartIntensity,
            glowTargetIntensity,
            easedGlow
          );
        }
      }
    });

    if (overlaysReady) {
      const activeProjectId = animationData?.focusedProject ?? null;
      const activeFacetKey = activeProjectId
        ? getSceneFacetKeyByProjectId(activeProjectId)
        : null;
      const activeProjectSlot = activeFacetKey ? overlaySlots.get(activeFacetKey) : null;

      // The focused project's artwork is up; in its case study the face is cut
      // out so the fragment opens (useFacetOverlayGeometry does the fading).
      const isCaseStudyActiveProject = Boolean(
        activeProjectSlot?.mesh &&
        animationData?.viewMode === 'caseStudy' &&
        activeProjectId != null &&
        getProjectIdBySceneFacetKey(activeProjectSlot.facetKey) === activeProjectId
      );
      setOverlayCutout(isCaseStudyActiveProject ? activeFacetKey : null);
      if (activeProjectSlot?.mesh) {
        setOverlayVisibility(activeFacetKey, true);
      }

      updateOverlays(deltaTime, {
        forceHide:
          showFacets &&
          animationData.crystalForm === 'whole' &&
          (pendingReformSwapAtRef.current != null || pendingFacetHideAtRef.current != null)
      });
    }

    // Final authoritative pass for reform pending window:
    // if facets are still visible, keep them fully masked.
    if (
      showFacets &&
      animationData.crystalForm === 'whole' &&
      (
        pendingReformSwapAtRef.current != null
        || pendingFacetHideAtRef.current != null
        || swapMaskGlowModeRef.current === 'reform'
      )
    ) {
      applyReformFacetMaskGlow(1);
    }

  });

  useEffect(() => {
    if (!crystalMaterialRef.current) return;
    // Mid-intro the live value is the intro's dimmed one; read the undimmed base it
    // leaves on the material, or the swap/reform glows restore the crystal to ~0.
    // Mid-flare the live value is the flare's; read the rest it stashed.
    const rest = crystalMaterialRef.current.userData?.__wholeCrystalRest;
    wholeCrystalBaseEmissiveIntensityRef.current =
      rest?.intensity
      ?? crystalMaterialRef.current.userData?.introDimBase?.emissiveIntensity
      ?? crystalMaterialRef.current.emissiveIntensity
      ?? 0;
    wholeCrystalBaseEmissiveColorRef.current.copy(
      rest?.color || crystalMaterialRef.current.emissive || new THREE.Color('#000000')
    );
  }, [materialVersion]);

  // Single owner of the fresnel glow intensity / fresnelPower / glowBias uniforms.
  // Control-panel and performance-tier changes flow here and only mutate uniform
  // VALUES (no needsUpdate, never touching material.emissive), so they can't
  // cause the known material-blackout. Re-keyed on materialVersion so recreated
  // facet clones pick up the current tuning.
  const glowEmissiveIntensity = config?.materials?.crystal?.glow?.emissiveIntensity ?? 0;
  const glowActiveIntensity = config?.materials?.crystal?.glow?.activeIntensity ?? glowEmissiveIntensity;
  const glowFresnelPower = config?.materials?.crystal?.glow?.fresnelPower ?? 2.5;
  const glowBiasValue = config?.materials?.crystal?.glow?.glowBias ?? 0;
  const glowIntensityScale = performanceProfile?.glowIntensityScale ?? 1;
  const emissiveGlowBoost = performanceProfile?.emissiveGlowBoost ?? 1;
  useEffect(() => {
    // Keep the flare sites' runtime multiplier in sync with the active tier.
    emissiveGlowBoostRef.current = emissiveGlowBoost;
    const baseIntensity = glowEmissiveIntensity * glowIntensityScale;
    // Tier-scaled resting + active facet glow intensities for the hover/select ramp.
    // The active (hover/selected) level carries the extra event boost; the resting
    // base does not, so non-PBR tiers can punch the hover pop without lifting rest.
    facetGlowLevelsRef.current = {
      base: baseIntensity,
      active: glowActiveIntensity * glowIntensityScale * emissiveGlowBoost,
    };
    const params = {
      emissiveIntensity: baseIntensity,
      fresnelPower: glowFresnelPower,
      glowBias: glowBiasValue,
    };

    // Collect the whole-crystal glow materials so the useFrame hero pulse can drive
    // their uGlowIntensity without traversing every frame.
    const wholeMats = [];

    // For the whole crystal we must reach the material instance(s) actually on the
    // rendered meshes — on non-high tiers that differs from crystalMaterialRef.current
    // (same reason the scalar sync writes via wholeCrystal.scene). Attach the glow
    // injection if it isn't there yet, otherwise just update the uniform values.
    const ensureAndUpdate = (mat) => {
      if (!mat || typeof mat !== 'object') return;
      // Re-attach if the injection is missing OR was dropped (clone/copy keeps
      // userData but loses onBeforeCompile). attach uses a fresh unique program
      // key, forcing a recompile that re-runs the injection.
      if (!hasInternalGlow(mat)) {
        attachInternalGlow(mat, { color: glowDefaultColorRef.current, ...params });
      } else {
        updateInternalGlow(mat, params);
      }
      if (mat.userData?.glowUniforms && !wholeMats.includes(mat)) wholeMats.push(mat);
    };

    ensureAndUpdate(crystalMaterialRef.current);
    wholeCrystal?.scene?.traverse((child) => {
      if (!child.isMesh || child.userData?.isOverlay) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach(ensureAndUpdate);
    });

    wholeCrystalGlowMaterialsRef.current = wholeMats;
    wholeCrystalGlowBaseIntensityRef.current = baseIntensity;

    // Facets keep their per-facet glow color (driven by hover/focus). Update fresnel/
    // bias from params, but set intensity to the facet's OWN level (active when it's the
    // hovered/selected facet, else base) so a tier/config update doesn't clobber the
    // lifted active glow back to base (which snapped the hover/select ramp).
    const { emissiveIntensity: _paramsIntensity, ...paramsNoIntensity } = params;
    facetMaterialsRef.current.forEach((mat, idx) => {
      const key = facetKeys[idx];
      const active = hoveredFacetRef.current === key || animationData?.focusedFacet === key;
      // While a hover/select glow transition is in flight the frame loop owns the
      // intensity — writing active/base here would snap it mid-ramp (a visible dip).
      // Sync only fresnel/bias in that case and leave the intensity to the lerp.
      const transitionInFlight = (mat.userData?.glowProgress ?? 1) < 1;
      updateInternalGlow(mat, transitionInFlight
        ? paramsNoIntensity
        : { ...params, emissiveIntensity: active ? facetGlowLevelsRef.current.active : baseIntensity });
    });
  }, [glowEmissiveIntensity, glowActiveIntensity, glowFresnelPower, glowBiasValue, glowIntensityScale, emissiveGlowBoost, materialVersion, wholeCrystal]);

  // Beveled-edge wear. Reads a GLB's `edgeWear` vertex mask and shifts only roughness
  // + transmission on the bevels, injected into the EXISTING material (see
  // components/materials/edgeWear.js). Runs AFTER the glow effect so attachEdgeWear
  // chains onto the glow injection instead of replacing it.
  //
  // The whole crystal and the project facets are tuned independently:
  // materials.crystal.edgeWear and materials.facet.edgeWear. Nothing is inherited
  // between them — a value left out of one block falls back to the no-op default,
  // not to the other block — so a crystal tweak can never move the facets.
  const crystalEdgeWearSource = config?.materials?.crystal?.edgeWear;
  const facetEdgeWearSource = config?.materials?.facet?.edgeWear;
  const crystalEdgeWearEnabled = edgeWearSupported && (crystalEdgeWearSource?.enabled ?? false);
  const facetEdgeWearEnabled = edgeWearSupported && (facetEdgeWearSource?.enabled ?? false);
  // One signature per source, used as the effect's dependency. A string that changes
  // exactly when a value does, so a config object rebuilt with equal contents does
  // not re-run the pass — and so adding a knob later does not mean remembering to
  // add another dep.
  const crystalEdgeWearKey = JSON.stringify(crystalEdgeWearSource ?? null);
  const facetEdgeWearKey = JSON.stringify(facetEdgeWearSource ?? null);

  useEffect(() => {
    // Low tier: the -noWear crystal carries no mask and MeshPhong could not render
    // the effect anyway, so skip the whole pass — including the per-triangle
    // aEdgeDist build, which is the expensive half on exactly the weakest devices.
    // Nothing was ever attached there, so there is nothing to detach either.
    if (!edgeWearSupported) {
      edgeWearFacetAttachRef.current = null;
      return;
    }
    if (!wholeCrystal?.scene) return;

    // Read here rather than at render: the signature deps below already guarantee
    // the effect re-runs whenever either block's values change.
    const crystalParams = resolveEdgeWearParams(crystalEdgeWearSource);
    const facetParams = resolveEdgeWearParams(facetEdgeWearSource);

    // Republished on every param change, so a freshly cloned facet is born with the
    // values currently in force rather than whatever was set when it first loaded.
    edgeWearFacetAttachRef.current = (mat, scene) => {
      if (!supportsEdgeWear(mat) || !sceneHasEdgeWearMask(scene)) return;
      if (!facetEdgeWearEnabled) {
        if (hasEdgeWear(mat)) detachEdgeWear(mat);
        return;
      }
      const live = facetEdgeWearOverrideRef.current
        ? { ...facetParams, ...facetEdgeWearOverrideRef.current }
        : facetParams;
      if (hasEdgeWear(mat)) updateEdgeWear(mat, live);
      // Always a brand-new clone here, so the shared facet program key applies: one
      // compile for all six rather than one per re-clone. See attachEdgeWear.
      else attachEdgeWear(mat, { ...live, programKey: FACET_EDGE_WEAR_PROGRAM_KEY });
    };

    // The mask visualiser only ever draws the whole crystal, so it follows the
    // crystal's numbers.
    setEdgeWearDebugParams({
      falloff: crystalParams.falloff,
      noiseAmount: crystalParams.noiseAmount,
      noiseScale: crystalParams.noiseScale,
    });

    // The crystal and the six project facets carry independent masks, and the facets
    // are being masked one GLB at a time — so each target is tested on its own and
    // only a target that actually has a mask hands its materials over. An unmasked
    // facet is left exactly as it was.
    const targets = [
      { label: 'wholeCrystal', scene: wholeCrystal.scene, isCrystal: true },
      ...facetModels.map((model, i) => ({
        label: `facet${i}`,
        scene: model?.scene,
        isCrystal: false,
      })),
    ];

    // material -> the settings that own it. A Map rather than a Set because the two
    // groups are tuned separately now, so a material has to remember which block it
    // came from.
    const candidates = new Map();

    targets.forEach(({ label, scene, isCrystal }) => {
      if (!scene) return;

      // The crystal is already non-indexed via applyFlatNormals; the facets are not.
      if (!isCrystal) unshareForEdgeWear(scene, label);

      // Build the per-triangle edge-distance attribute that drives the soft falloff.
      // Must run AFTER applyFlatNormals (which swaps in the non-indexed geometry this
      // needs); it caches on the geometry, so the flat-normal A/B toggle keeps working.
      ensureEdgeWearGeometry(scene);

      // The effect is driven entirely by the vertex mask, so a GLB without one must
      // behave exactly as before.
      let hasMask = false;
      const meshMaterials = new Set();
      scene.traverse((child) => {
        if (!child.isMesh || child.userData?.isOverlay) return;
        if (child.geometry?.attributes?.color) hasMask = true;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => m && meshMaterials.add(m));
      });

      if (!hasMask) {
        // Only worth saying for the crystal: the facets are expected to be unmasked
        // until each one's GLB is re-exported, and six warnings a load is noise.
        if (import.meta.env.DEV && crystalEdgeWearEnabled && isCrystal) {
          logger.warn('edgeWear: crystal geometry has no `color` attribute — effect skipped');
        }
        return;
      }

      const owner = isCrystal
        ? { params: crystalParams, enabled: crystalEdgeWearEnabled, programKey: undefined }
        // No shared key on this path: these materials may already have rendered, and
        // reusing a key would hand back the old program with the old uniforms bound.
        // The clone-loop path above is the one that gets the shared key.
        : { params: facetParams, enabled: facetEdgeWearEnabled, programKey: undefined };

      // Every slot on a masked facet is fair game, the project-display slot included:
      // its artwork renders through the overlay's MeshBasicMaterial (which
      // supportsEdgeWear rejects), and the base material underneath has had its map
      // detached by the overlay system, so what wear reaches there is plain glass.
      meshMaterials.forEach((m) => candidates.set(m, owner));

      // crystalMaterialRef.current is the live tier material; include it explicitly so
      // the injection is still applied while the debug visualization has temporarily
      // swapped the mesh's material out.
      if (isCrystal && crystalMaterialRef.current) candidates.set(crystalMaterialRef.current, owner);
    });

    candidates.forEach(({ params, enabled, programKey }, mat) => {
      if (!supportsEdgeWear(mat)) return; // low tier (MeshPhong) + debug materials
      if (!enabled) {
        if (hasEdgeWear(mat)) detachEdgeWear(mat);
        return;
      }
      // attach compiles; update is a plain uniform write with no recompile.
      if (hasEdgeWear(mat)) updateEdgeWear(mat, params);
      else attachEdgeWear(mat, { ...params, programKey });
    });
    // crystalEdgeWearSource/facetEdgeWearSource are read inside, but the two
    // signature strings below are what actually decide when this re-runs — they
    // change exactly when a value in either block does.
  }, [
    wholeCrystal,
    ...facetModels,
    modelsLoaded,
    materialVersion,
    edgeWearSupported,
    crystalEdgeWearEnabled,
    facetEdgeWearEnabled,
    crystalEdgeWearKey,
    facetEdgeWearKey,
  ]);

  // DEV-only live tuning without a rebuild. The two groups are authored separately
  // (materials.crystal.edgeWear / materials.facet.edgeWear), so there is one setter
  // each — __setEdgeWear({ roughnessBoost: 0.3 }) moves the whole crystal only,
  // __setFacetEdgeWear(...) moves the six project facets only.
  useEffect(() => {
    if (!import.meta.env.DEV || typeof globalThis === 'undefined') return undefined;
    globalThis.__setEdgeWear = (params = {}) => {
      const mat = crystalMaterialRef.current;
      if (!hasEdgeWear(mat)) {
        console.warn('[edgeWear] crystal not attached (disabled, unsupported tier, or no mask)');
        return null;
      }
      updateEdgeWear(mat, params);
      const values = readEdgeWear(mat);
      // Keep the 'wear' debug visualisation showing what the crystal is really doing.
      setEdgeWearDebugParams(values);
      console.log('[edgeWear] crystal ->', values);
      return values;
    };

    globalThis.__setFacetEdgeWear = (params = {}) => {
      // Remembered so the next re-clone reapplies it — see facetEdgeWearOverrideRef.
      facetEdgeWearOverrideRef.current = {
        ...(facetEdgeWearOverrideRef.current || {}),
        ...params,
      };
      const mats = facetMaterialsRef.current.filter((m) => hasEdgeWear(m));
      if (!mats.length) {
        console.warn(
          '[edgeWear] no facet is attached yet (disabled, unsupported tier, or no GLB ' +
          'carries the mask). The values are stored and will apply to the next facet ' +
          'that does.',
        );
        return null;
      }
      mats.forEach((m) => updateEdgeWear(m, params));
      const values = readEdgeWear(mats[0]);
      console.log(`[edgeWear] facets (${mats.length} attached) ->`, values);
      return values;
    };

    // Clears the live facet overrides, so the next re-clone comes back to whatever
    // materials.facet.edgeWear says.
    globalThis.__resetFacetEdgeWear = () => {
      facetEdgeWearOverrideRef.current = null;
      console.log('[edgeWear] facet overrides cleared — reload or change focus to reapply config');
    };

    // __inspectEdgeWear() — the chain the effect has to get all the way through, per
    // model, so a silent miss is readable instead of just invisible. Every one of
    // these has to hold for wear to show: a mask in the GLB, a non-indexed geometry
    // carrying aEdgeDist (no aEdgeDist = hard mask, the `falloff` spill is gone), a
    // MeshPhysicalMaterial, and the injection actually live on the material instance
    // that is mounted right now. That last one is the one that bites: clone() drops
    // onBeforeCompile, and facet materials are re-cloned on focus and visibility
    // changes.
    globalThis.__inspectEdgeWear = () => {
      const rows = [];
      const inspect = (label, scene) => {
        scene?.traverse((child) => {
          if (!child.isMesh || child.userData?.isOverlay) return;
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          rows.push({
            model: label,
            mesh: child.name || 'mesh',
            mask: Boolean(child.geometry?.attributes?.color),
            indexed: Boolean(child.geometry?.index),
            aEdgeDist: Boolean(child.geometry?.attributes?.aEdgeDist),
            materials: mats.map((m) => ({
              name: m?.name || m?.type || '(none)',
              supported: supportsEdgeWear(m),
              attached: hasEdgeWear(m),
            })),
          });
        });
      };
      inspect('wholeCrystal', wholeCrystal?.scene);
      facetModels.forEach((model, i) => inspect(`facet${i}`, model?.scene));
      console.log('[edgeWear] supported =', edgeWearSupported,
        ' crystal enabled =', crystalEdgeWearEnabled,
        ' facets enabled =', facetEdgeWearEnabled);
      rows.forEach((r) => console.log('[edgeWear]', r.model, r.mesh, {
        mask: r.mask, indexed: r.indexed, aEdgeDist: r.aEdgeDist,
      }, r.materials));
      return rows;
    };

    return () => {
      delete globalThis.__setEdgeWear;
      delete globalThis.__setFacetEdgeWear;
      delete globalThis.__resetFacetEdgeWear;
      delete globalThis.__inspectEdgeWear;
    };
  }, [wholeCrystal, ...facetModels, crystalEdgeWearEnabled, facetEdgeWearEnabled, edgeWearSupported]);

  // TEMPORARY DIAGNOSTIC — edge-wear mask verification (src/debug/edgeWearMaskDebug.js).
  // Placed AFTER the material-application effect on purpose, for two reasons:
  //   1. the GLB's own MeshStandardMaterial ships vertexColors=true (GLTFLoader sets it
  //      whenever COLOR_0 exists), so inspecting earlier would warn about a material
  //      that has already been replaced by the time anything renders;
  //   2. it lets the debug material be re-asserted after applyMaterial has run.
  // The flat-normals geometry swap also runs earlier, so this doubles as a check that
  // the color attribute survives toNonIndexed(). Delete this block and the import.
  useEffect(() => {
    if (!import.meta.env.DEV || !edgeWearSupported) return undefined;
    const root = wholeCrystal?.scene;
    inspectEdgeWearAttributes(root, 'wholeCrystal');
    applyEdgeWearMaskDebug(root, getEdgeWearDebugMode());
    return installEdgeWearMaskDebug({
      getTargetRoot: () => wholeCrystal?.scene,
      getRootScene: () => r3fScene,
      getRenderer: () => r3fGl,
    });
  }, [wholeCrystal, modelsLoaded, materialVersion, edgeWearSupported, r3fScene, r3fGl]);

  // DEV-only: `__inspectCrystalGlow()` in the browser console dumps the live glow
  // state of the whole-crystal mesh materials + facets so we can see exactly which
  // material the whole crystal renders and whether the injection is bound to it.
  useEffect(() => {
    if (!import.meta.env.DEV || typeof globalThis === 'undefined') return undefined;
    globalThis.__inspectCrystalGlow = () => {
      const dump = (label, mat) => {
        if (!mat || typeof mat !== 'object') return console.log(label, '→ (none)');
        const gu = mat.userData?.glowUniforms;
        console.log(label, {
          type: mat.type,
          uuid: mat.uuid,
          injectionBound: Boolean(mat.onBeforeCompile?.__internalGlow),
          hasGlowUniforms: Boolean(gu),
          intensity: gu?.uGlowIntensity?.value,
          fresnelPower: gu?.uFresnelPower?.value,
          glowBias: gu?.uGlowBias?.value,
          color: gu?.uGlowColor?.value?.getHexString?.(),
          programKey: mat.userData?.__glowProgramKey,
          isCrystalMaterialRef: mat === crystalMaterialRef.current,
        });
      };
      dump('crystalMaterialRef.current', crystalMaterialRef.current);
      wholeCrystal?.scene?.traverse((child) => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m, i) => dump(`wholeCrystal mesh "${child.name}" mat[${i}]`, m));
      });
      facetMaterialsRef.current.forEach((m, idx) => dump(`facet[${idx}]`, m));
    };
    return () => {
      delete globalThis.__inspectCrystalGlow;
    };
  }, [wholeCrystal]);

  // Make the control-panel material sliders authoritative over the WHOLE crystal
  // (and facets), on every PBR tier. On medium/low the active material is built by
  // MaterialManager and hardcodes these scalars, so the high-tier CrystalMaterial
  // path doesn't reach them. We write the four tunable scalars directly to the
  // materials actually on the rendered meshes — but ONLY when the user has changed
  // a value from its crystalConfig default, so each tier's default look/perf is
  // preserved until the slider is touched.
  const DEFAULT_CRYSTAL = defaultCrystalMaterials.crystal;
  const liveTransmission = config?.materials?.crystal?.transmission;
  const liveIor = config?.materials?.crystal?.ior;
  const liveIridescence = config?.materials?.crystal?.iridescence;
  const liveRoughness = config?.materials?.crystal?.roughness;
  useEffect(() => {
    // Low tier uses MeshPhongMaterial, which has none of these properties.
    if (matPbrQuality === 'low') return;

    const overrides = [];
    if (typeof liveTransmission === 'number' && liveTransmission !== DEFAULT_CRYSTAL.transmission) {
      overrides.push(['transmission', liveTransmission]);
    }
    if (typeof liveIor === 'number' && liveIor !== DEFAULT_CRYSTAL.ior) {
      overrides.push(['ior', liveIor]);
    }
    if (typeof liveIridescence === 'number' && liveIridescence !== DEFAULT_CRYSTAL.iridescence) {
      overrides.push(['iridescence', liveIridescence]);
    }
    if (typeof liveRoughness === 'number' && liveRoughness !== DEFAULT_CRYSTAL.roughness) {
      overrides.push(['roughness', liveRoughness]);
    }
    if (overrides.length === 0) return;

    const applyOverrides = (mat) => {
      if (!mat || typeof mat !== 'object') return;
      let changed = false;
      overrides.forEach(([key, value]) => {
        if (key in mat) {
          mat[key] = value;
          changed = true;
        }
      });
      if (changed) mat.needsUpdate = true;
    };

    // Write directly to whatever material instance the whole-crystal meshes hold,
    // so this works regardless of tier-specific material wiring.
    wholeCrystal?.scene?.traverse((child) => {
      if (!child.isMesh || child.userData?.isOverlay) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach(applyOverrides);
    });
    facetMaterialsRef.current.forEach(applyOverrides);
  }, [
    liveTransmission,
    liveIor,
    liveIridescence,
    liveRoughness,
    matPbrQuality,
    materialVersion,
    wholeCrystal,
    DEFAULT_CRYSTAL,
  ]);

  useEffect(() => {
    return () => {
      cleanupOverlays();
      resetRenderedFacetMaskGlow();
      pendingExplodeSwapAtRef.current = null;
      pendingReformSwapAtRef.current = null;
      pendingFacetHideAtRef.current = null;
      swapMaskGlowStartRef.current = null;
      swapMaskGlowModeRef.current = null;
      reformProgressGlowRef.current = 0;
    };
  }, [cleanupOverlays, resetRenderedFacetMaskGlow]);

  return (
    <group ref={crystalGroupRef}>
      {/* Material Manager Component */}
      <MaterialManager
        materialVariant={materialVariant}
        config={mergedConfig}
        materialRef={crystalMaterialRef}
        performanceProfile={performanceProfile}
        onMaterialReady={handleMaterialReady}
      />

      {/* One-shot GPU warmup: pre-compiles the hero→overview effect shaders and
          uploads their textures while the crystal is idle, so the first fracture
          doesn't hitch. See SceneWarmup above. */}
      <SceneWarmup
        active={modelsLoaded && materialVersion > 0}
        geometryRoots={[
          ...facetModels.map((m) => m?.scene),
          ...crystalDebris.meshes,
        ]}
      />

      {/* Fracture expanding ring. Off in the explosion's look (look.ring) it is
          not mounted at all: switched off in place it still drew, a quad grown
          to most of the screen at opacity 0. */}
      {getExplosionLook('ring').enabled !== false && <FractureRingImage
        {...mergedConfig.fracture.image}
        {...(heroOverviewEffectsManualMode ? {
          duration: heroOverviewRingConfig.duration ?? mergedConfig.fracture.image?.duration,
          baseSize: heroOverviewRingConfig.startScale ?? mergedConfig.fracture.image?.baseSize,
          maxScale: heroOverviewRingConfig.endScale ?? mergedConfig.fracture.image?.maxScale,
          scaleEasing: heroOverviewRingConfig.easing ?? mergedConfig.fracture.image?.scaleEasing,
          triggerDelay: 0,
        } : {})}
        visible={ringVisible}
        animationData={animationData}
        // The scene always owns the ring trigger (heroOverviewRingTriggerId, fired
        // on the fracture effects clock). The ring's own crystalForm watcher would
        // fire a second, mistimed ring the moment the crystal starts exploding.
        manualTriggerMode
        triggerKey={heroOverviewEffectsManualMode ? heroOverviewRingTriggerId : null}
        simplifiedAnimations={simplifiedAnimations}
        debugMode={import.meta.env.DEV}
        warmup={modelsLoaded}
      />}

      {/* Crack-aligned energy rays — a short discharge just after the split
          (fracture.rays.mode 'explosion'), or the earlier build-up through the
          charge ('charge'). Gated on config.enabled so the
          scene never tries to load a missing FractureRays.glb. */}
      {!simplifiedAnimations && mergedConfig.fracture?.rays?.enabled && (
        <FractureRays
          modelUrl={mergedConfig.assets.models.fractureRays}
          rays={mergedConfig.fracture.rays}
          heroOverviewRuntime={heroOverviewRuntime}
          simplifiedAnimations={simplifiedAnimations}
        />
      )}

      {/* Backdrop halo glow — twice the spread, half the opacity, rendered
          behind the project facets (negative renderOrder) so the facets read as
          dramatic silhouettes against it. On a phone it spreads half as far, so
          it lights the cluster without washing out the whole background. */}
      <GlowingSphereImage
        blendStyle={BLEND_STYLES.ADDITIVE}
        enableDithering={true}
        enableAntialiasing={true}
        textureFiltering="enhanced"
        baseSize={isMobile ? 1000 : 2000}
        maxScale={isMobile ? 7500 : 15000}
        maxOpacity={0.55}
        explosionDuration={0.05}
        fadeInDuration={0.02}
        position={[0, 0, 0]}
        visible={sphereVisible}
        tuningKey="__BG_HALO__"
        lookName="halo"
        fadeOutSeconds={ORB_FADE_OUT_SECONDS}
        holdUntilHidden
        lookFromSplit
        renderOrder={-10}
        depthPush={8}
        animationData={animationData}
        simplifiedAnimations={simplifiedAnimations}
        debugMode={import.meta.env.DEV}
        warmup={modelsLoaded}
      />

      {/* Enhanced Glowing Sphere */}
      <GlowingSphereImage
        blendStyle={BLEND_STYLES.ADDITIVE}
        enableDithering={true}
        enableAntialiasing={true}
        textureFiltering="enhanced"
        baseSize={256}
        maxScale={5000}
        maxOpacity={0.45}
        lookName="glow"
        fadeOutSeconds={ORB_FADE_OUT_SECONDS}
        holdUntilHidden
        explosionDuration={0.05}
        fadeInDuration={0.02}
        position={[0, 0, 0]}
        visible={sphereVisible}
        animationData={animationData}
        simplifiedAnimations={simplifiedAnimations}
        debugMode={import.meta.env.DEV}
        warmup={modelsLoaded}
      />

      {/* Fine flickering energy motes swarming the orb */}
      <OrbEnergyParticles
        enabled={!simplifiedAnimations}
        visible={sphereVisible}
        position={[0, 0, 0]}
        warmup={modelsLoaded}
      />

      {/* Magical smoke — instanced camera-facing billboards fired at the same
          beat as the shimmering explosion burst (burstId). Slower/contained,
          untinted (color comes from the texture); disabled entirely under
          reduced motion (simplifiedAnimations). Normal-blended. It and both
          sparkle bursts clear (`active`) once the crystal reforms, so an
          interrupted explosion's debris can't drift in front of the next one. */}
      {!simplifiedAnimations && mergedConfig.fracture?.smoke?.enabled && (
        <FractureSmokePuff
          trigger={burstId}
          active={animationData?.crystalForm === 'exploded'}
          reducedMotion={simplifiedAnimations}
          position={[0, 0, 0]}
          {...mergedConfig.fracture.smoke}
          // The tier's share (deviceProfiles explosionSmoke), under the motion
          // profile's own overrides.
          {...(performanceProfile?.explosionSmoke || {})}
          {...HERO_OVERVIEW_CINEMATIC_RESOLVED.smoke}
        />
      )}

      {!simplifiedAnimations && heroOverviewEffectsManualMode && heroOverviewExplosionParticlesConfig.enabled && (
        <FractureBurstParticles
          trigger={heroOverviewExplosionBurstId}
          lookName="explosionSparkles"
          emitterPosition={[0, 0, 0]}
          {...heroOverviewExplosionParticlesConfig}
          active={animationData?.crystalForm === 'exploded'}
          delay={0}
          onBurstGenerated={(details) => {
            heroOverviewEffectsDiagnosticsRef.current = {
              ...heroOverviewEffectsDiagnosticsRef.current,
              explosionParticlesGenerationRanges: {
                count: details.generatedCount,
                speedMin: details.lastGeneratedSpeedMin,
                speedMax: details.lastGeneratedSpeedMax,
                lifetimeMin: details.lifetimeMin,
                lifetimeMax: details.lifetimeMax,
                velocityMin: details.velocityMin,
                velocityMax: details.velocityMax,
                spawnRadius: details.spawnRadius,
                spread: details.spread,
              },
            };
          }}
        />
      )}

      {!simplifiedAnimations && (
        <FractureBurstParticles
          trigger={burstId}
          lookName="sparkles"
          prominentShare={heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.prominentShare : 0}
          prominentSizeScale={heroOverviewParticlesConfig.prominentSizeScale ?? 1}
          secondaryOpacity={heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.secondaryOpacity : 1}
          prominentSpawnScale={heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.prominentSpawnScale ?? 1 : 1}
          prominentSpeedScale={heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.prominentSpeedScale ?? 1 : 1}
          emitterPosition={[0, 0, 0]}
          active={animationData?.crystalForm === 'exploded'}
          {...mergedConfig.fracture.particles}
          {...(heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.finalProps : {})}
          count={Math.max(1, Math.round(
            (heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.finalProps.count : mergedConfig.fracture.particles.count)
            * explosionParticleScale
          ))}
          spread={heroOverviewEffectsManualMode ? heroOverviewParticlesConfig.finalProps.spread : 0.5}
          onBurstGenerated={heroOverviewEffectsManualMode ? ((details) => {
            heroOverviewEffectsDiagnosticsRef.current = {
              ...heroOverviewEffectsDiagnosticsRef.current,
              particleTriggerValue: details.trigger,
              burstId: details.trigger,
              lastBurstGeneratedFrame: heroOverviewEffectsFrameRef.current,
              lastBurstGeneratedTime: performance.now(),
              lastGeneratedParticleCount: details.generatedCount,
              lastGeneratedParticleSpread: details.spread,
              lastGeneratedParticleSpawnRadius: details.spawnRadius,
              lastGeneratedEmitterScale: details.emitterScale,
              lastGeneratedEmitterPosition: details.emitterPosition,
              lastGeneratedInitialBoundsXMin: details.initialBoundsXMin,
              lastGeneratedInitialBoundsXMax: details.initialBoundsXMax,
              lastGeneratedInitialBoundsYMin: details.initialBoundsYMin,
              lastGeneratedInitialBoundsYMax: details.initialBoundsYMax,
              lastGeneratedInitialBoundsZMin: details.initialBoundsZMin,
              lastGeneratedInitialBoundsZMax: details.initialBoundsZMax,
              lastGeneratedInitialRadiusMin: details.initialRadiusMin,
              lastGeneratedInitialRadiusMax: details.initialRadiusMax,
              lastGeneratedTravelDistanceMin: details.travelDistanceMin,
              lastGeneratedTravelDistanceMax: details.travelDistanceMax,
              spreadAppliedToInitialPosition: details.spreadAppliedToInitialPosition,
              spreadAppliedToVelocityOrTravel: details.spreadAppliedToVelocityOrTravel,
              emitterScaleAppliedToInitialPosition: details.emitterScaleAppliedToInitialPosition,
              emitterScaleAppliedToVelocityOrTravel: details.emitterScaleAppliedToVelocityOrTravel,
              lastGeneratedLifetimeMin: details.lifetimeMin,
              lastGeneratedLifetimeMax: details.lifetimeMax,
              lastGeneratedVelocityMin: details.velocityMin,
              lastGeneratedVelocityMax: details.velocityMax,
              lastGeneratedSpeedMin: details.lastGeneratedSpeedMin,
              lastGeneratedSpeedMax: details.lastGeneratedSpeedMax,
              lastGeneratedSizeMin: details.lastGeneratedSizeMin,
              lastGeneratedSizeMax: details.lastGeneratedSizeMax,
              lastGeneratedOpacity: details.lastGeneratedOpacity,
              lifetimeMode: details.lifetimeMode,
              speedMode: details.speedMode,
              sizeMode: details.sizeMode,
              opacityMode: details.opacityMode,
              lifetimeSource: details.lifetimeSource,
              speedSource: details.speedSource,
              resolvedParticleBlending: details.resolvedParticleBlending,
              lifetimeWasFixed: details.lifetimeWasFixed,
              lifetimeWasRandomized: details.lifetimeWasRandomized,
              speedWasFixed: details.speedWasFixed,
              speedWasRandomized: details.speedWasRandomized,
              sizeWasFixed: details.sizeWasFixed,
              sizeWasDefaultRandomized: details.sizeWasDefaultRandomized,
              opacityWasConfigDriven: details.opacityWasConfigDriven,
              regeneratedThisFrame: details.regeneratedThisFrame,
              regenerationReason: details.regenerationReason,
              generationCountForCurrentTrigger: details.generationCountForCurrentTrigger,
              invalidParticleRuntimeValues: details.invalidParticleRuntimeValues,
              onBurstGeneratedCausedRegeneration: details.generationCountForCurrentTrigger > 1,
              particleCountAppliedDuringLastBurst: details.generatedCount === heroOverviewParticlesConfig.finalProps.count,
              particleSpreadAppliedDuringLastBurst: details.spread === heroOverviewParticlesConfig.finalProps.spread,
            };
            if (typeof globalThis !== 'undefined') {
              globalThis.__HERO_OVERVIEW_EFFECTS_TIMING_STATE__ = {
                ...(globalThis.__HERO_OVERVIEW_EFFECTS_TIMING_STATE__ || {}),
                particles: heroOverviewParticlesConfig,
                particleTriggerValue: details.trigger,
                burstId: details.trigger,
                lastBurstGeneratedFrame: heroOverviewEffectsFrameRef.current,
                lastBurstGeneratedTime: performance.now(),
                lastGeneratedParticleCount: details.generatedCount,
                lastGeneratedParticleSpread: details.spread,
                lastGeneratedParticleSpawnRadius: details.spawnRadius,
                lastGeneratedEmitterScale: details.emitterScale,
                lastGeneratedEmitterPosition: details.emitterPosition,
                lastGeneratedInitialBoundsXMin: details.initialBoundsXMin,
                lastGeneratedInitialBoundsXMax: details.initialBoundsXMax,
                lastGeneratedInitialBoundsYMin: details.initialBoundsYMin,
                lastGeneratedInitialBoundsYMax: details.initialBoundsYMax,
                lastGeneratedInitialBoundsZMin: details.initialBoundsZMin,
                lastGeneratedInitialBoundsZMax: details.initialBoundsZMax,
                lastGeneratedInitialRadiusMin: details.initialRadiusMin,
                lastGeneratedInitialRadiusMax: details.initialRadiusMax,
                lastGeneratedTravelDistanceMin: details.travelDistanceMin,
                lastGeneratedTravelDistanceMax: details.travelDistanceMax,
                spreadAppliedToInitialPosition: details.spreadAppliedToInitialPosition,
                spreadAppliedToVelocityOrTravel: details.spreadAppliedToVelocityOrTravel,
                emitterScaleAppliedToInitialPosition: details.emitterScaleAppliedToInitialPosition,
                emitterScaleAppliedToVelocityOrTravel: details.emitterScaleAppliedToVelocityOrTravel,
                lastGeneratedLifetimeMin: details.lifetimeMin,
                lastGeneratedLifetimeMax: details.lifetimeMax,
                lastGeneratedVelocityMin: details.velocityMin,
                lastGeneratedVelocityMax: details.velocityMax,
                lastGeneratedSpeedMin: details.lastGeneratedSpeedMin,
                lastGeneratedSpeedMax: details.lastGeneratedSpeedMax,
                lastGeneratedSizeMin: details.lastGeneratedSizeMin,
                lastGeneratedSizeMax: details.lastGeneratedSizeMax,
                lastGeneratedOpacity: details.lastGeneratedOpacity,
                lifetimeMode: details.lifetimeMode,
                speedMode: details.speedMode,
                sizeMode: details.sizeMode,
                opacityMode: details.opacityMode,
                lifetimeSource: details.lifetimeSource,
                speedSource: details.speedSource,
                resolvedParticleBlending: details.resolvedParticleBlending,
                lifetimeWasFixed: details.lifetimeWasFixed,
                lifetimeWasRandomized: details.lifetimeWasRandomized,
                speedWasFixed: details.speedWasFixed,
                speedWasRandomized: details.speedWasRandomized,
                sizeWasFixed: details.sizeWasFixed,
                sizeWasDefaultRandomized: details.sizeWasDefaultRandomized,
                opacityWasConfigDriven: details.opacityWasConfigDriven,
                regeneratedThisFrame: details.regeneratedThisFrame,
                regenerationReason: details.regenerationReason,
                generationCountForCurrentTrigger: details.generationCountForCurrentTrigger,
                invalidParticleRuntimeValues: details.invalidParticleRuntimeValues,
                onBurstGeneratedCausedRegeneration: details.generationCountForCurrentTrigger > 1,
                particleCountAppliedDuringLastBurst: details.generatedCount === heroOverviewParticlesConfig.finalProps.count,
                particleSpreadAppliedDuringLastBurst: details.spread === heroOverviewParticlesConfig.finalProps.spread,
              };
            }
          }) : undefined}
        />
      )}

      {/* Whole Crystal */}
      {showWholeCrystal && (
        <group ref={wholeCrystalRef}>
          <primitive object={wholeCrystal.scene} />
        </group>
      )}
      
      {showFacets && !simplifiedAnimations && (
        <group ref={facetsGroupRef} visible={!hideFacetMeshesDuringReformOverlap}>
          {facetModels.map((model, index) => {
            const facetKey = facetKeys[index];

            return (
              <primitive
                key={facetKey}
                ref={facetRefs.current[index]}
                object={model.scene}
                position={[0, 0, 0]} // Position will be animated via useFrame
                onPointerEnter={(event) => {
                  event.stopPropagation();
                  handleFacetHover(facetKey, true);
                }}
                onPointerLeave={(event) => {
                  event.stopPropagation();
                  handleFacetHover(facetKey, false);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  handleFacetClick(facetKey);
                }}
              />
            );
          })}
          {debrisEnabled && (
            <CrystalDebris
              debris={crystalDebris}
              debrisConfig={debrisConfig}
              crystalForm={animationData?.crystalForm}
              selectedFacetKey={
                animationData?.cameraState === 'project' || animationData?.cameraState === 'caseStudy'
                  ? (animationData?.focusedFacet ?? null)
                  : null
              }
              floatConfig={effects.idle.float}
              facetRefs={facetRefs}
              facetKeys={facetKeys}
              magnetRef={facetMagnetRef}
              crystalScene={wholeCrystal?.scene}
              emissiveSourceRef={facetMaterialsRef}
              emissiveRestColor={debrisRestEmissive}
              emissiveFlareColor={swapMaskGlowColor}
            />
          )}
        </group>
      )}

      {/* Touch has no pointer hand-off to the canvas, so taps are resolved here
          instead. See OverviewTouchPicker for why the canvas cannot simply take
          the input on a touch device. */}
      <OverviewTouchPicker
        enabled={inActiveOverview && !hoverCapable}
        facetRefs={facetRefs}
        facetKeys={facetKeys}
        onPickFacet={handleFacetClick}
      />

      {/* Clicking the background goes back a level: project → overview →
          hero. Off everywhere else (hero, About, an open case study). In a
          project, clicking its own fragment opens the case study instead. */}
      <SceneBackgroundClick
        level={
          inActiveOverview
            ? 'overview'
            : (animationData?.viewMode === 'project' &&
                animationData?.currentZone === 'projects' &&
                animationData?.focusedFacet)
              ? 'project'
              : null
        }
        focusedFacetKey={animationData?.focusedFacet ?? null}
        facetRefs={facetRefs}
        facetKeys={facetKeys}
        onBackgroundClick={onBackgroundClick}
        onFocusedFacetClick={onFocusedFacetClick}
      />

      {/* Clicking or tapping the whole crystal in the hero goes on to Work. Only
          a press the hero drag orbit never took as a drag counts. */}
      <HeroCrystalTap
        enabled={
          showWholeCrystal &&
          animationData?.cameraState === 'hero' &&
          animationData?.currentZone === 'hero' &&
          animationData?.crystalForm === 'whole'
        }
        crystalRef={wholeCrystalRef}
        onTap={onHeroCrystalTap}
      />

      <FacetLabels
        projects={projects}
        onSelectProject={selectProjectAndNavigate}
        onHoverChange={handleLabelHover}
        hoveredFacetKey={hoveredFacet}
        animationData={animationData}
        performanceProfile={performanceProfile}
        anchorOffsets={anchorOffsets}
        labelRevealReady={labelRevealReady && !holdOverviewLabels}
        facetRefs={facetRefs}
        facetKeys={facetKeys}
      />

      {!simplifiedAnimations && (
        <FacetHoverParticles
          enabled={inActiveOverview && cameraSettled}
          hoveredFacetKey={hoveredFacet}
          facetRefs={facetRefs}
          facetKeys={facetKeys}
          domKeyBySceneKey={domKeyBySceneKey}
          projectColors={projectColors}
        />
      )}

      {/* Debug visualization when enabled */}
      {showCrystalDebug && showFacets && !simplifiedAnimations && (
        <group name="anchor-debug-system">
          {facetKeys.map((facetKey, index) => {
            const facetRef = facetRefs.current[index];
            if (!facetRef?.current) return null;
            
            const anchorName = `anchor_${facetKey}`;
            const anchor = facetRef.current.getObjectByName(anchorName);
            
            if (!anchor) return null;
            
            const worldPos = new THREE.Vector3();
            anchor.getWorldPosition(worldPos);
            
            const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff'];
            const color = colors[index % colors.length];
            
            return (
              <group key={`anchor-debug-${facetKey}`} position={worldPos}>
                <mesh renderOrder={9999}>
                  <sphereGeometry args={[0.08, 16, 16]} />
                  <meshBasicMaterial 
                    color={color} 
                    depthTest={false}
                    depthWrite={false}
                    transparent={true}
                    opacity={0.8}
                  />
                </mesh>
                
                <Html
                  position={[0, 0.25, 0]}
                  center
                  style={{ pointerEvents: 'none', userSelect: 'none' }}
                >
                  <div style={{
                    background: 'rgba(0, 0, 0, 0.9)',
                    color: color,
                    padding: '6px 10px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    border: `2px solid ${color}`,
                    textAlign: 'center'
                  }}>
                    🎯 {facetKey.toUpperCase()}
                    <br />
                    <span style={{ fontSize: '10px', opacity: 0.8 }}>
                      [{worldPos.x.toFixed(2)}, {worldPos.y.toFixed(2)}, {worldPos.z.toFixed(2)}]
                    </span>
                  </div>
                </Html>
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
});

// Set display name for debugging
UnifiedCrystalScene.displayName = 'UnifiedCrystalScene';

export default React.memo(UnifiedCrystalScene);
