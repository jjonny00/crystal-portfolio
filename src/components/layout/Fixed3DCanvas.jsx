// FIXED: src/components/layout/Fixed3DCanvas.jsx
// UPDATED: Enhanced MistyLayerStack positioning and render order

import React, { useRef, useState, useEffect, useLayoutEffect, forwardRef, useImperativeHandle, useCallback, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import { EffectComposer, Bloom, ChromaticAberration, Noise, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode, Effect } from 'postprocessing';
import * as THREE from 'three';
import { HalfFloatType, UnsignedByteType } from 'three';

// FIXED: Import enhanced camera controller from correct path
import UnifiedCameraController from '../three/UnifiedCameraController';
import UnifiedCrystalScene from '../three/UnifiedCrystalScene';
import PersistentDustSystem from '../three/PersistentDustSystem';
import SuspendedDust from '../three/SuspendedDust';
import { FPSCounter } from '../ui/FpsDisplay';

// ADDED: Import the debug panels component
import CrystalDebugPanels from '../ui/CrystalDebugPanels';
import GradientBackground from '../three/GradientBackground';
import WebGLContextWatch from '../three/WebGLContextWatch';
import EdgeVignette from '../three/EdgeVignette';
import LensDirt from '../three/LensDirt';
import { projectBackgrounds } from '../../data/projectBackgrounds';
import { fracture as fractureConfig, hdriPathForTier, dustStyle } from '../../crystalConfig';
import MistyLayerStack from '../MistyLayerStack';
import { isIOS26 } from '../../utils/isIOS26';
import { facetKeys as canonicalFacetKeys, getProjectIdBySceneFacetKey } from '../../data/projects';
import { useLayoutConfig } from '../../hooks/useLayoutConfig';
import { useHeroOverviewRuntime } from '../../hooks/useHeroOverviewRuntime';
import { resolveCameraDestination } from '../../camera/destinationResolver';
import { compareCameraPoses } from '../../camera/cameraPoseCompare';
import BackdropInkProbe from '../../legibility/BackdropInkProbe';
import { markScenePrep } from '../../loader/loadProgress';
import { getExplosionLookBlend, getExplosionLookScale } from '../../lib/explosionLook';

const DEFAULT_ENV_ROTATION = [0, Math.PI * 0.7, 0];

// How far the bottom mist climbs: a vertical stretch of the mist plane, pinned
// at its bottom edge. 1 is the solved, undistorted tile.
const MIST_RISE = 1.35;

// Memoized so drei's <Environment> only re-runs its (no-deps) layout effect when
// these props actually change — NOT on every unrelated re-render of Fixed3DCanvas.
// That layout effect re-asserts scene.environmentIntensity every commit, which would
// otherwise clobber the smooth per-frame intro reveal that UnifiedCameraController
// writes to scene.environmentIntensity (causing brightness flashes back to full).
const StableEnvironment = React.memo(function StableEnvironment({ files, rotation, intensity }) {
  return (
    <Environment
      files={files}
      background={false}
      environmentRotation={rotation}
      environmentIntensity={intensity}
    />
  );
});

// crystalConfig.postProcessing.toneMapping.mode → postprocessing's enum.
const TONE_MAPPING_MODES = {
  linear: ToneMappingMode.LINEAR,
  reinhard: ToneMappingMode.REINHARD,
  cineon: ToneMappingMode.CINEON,
  aces: ToneMappingMode.ACES_FILMIC,
  agx: ToneMappingMode.AGX,
  neutral: ToneMappingMode.NEUTRAL
};

// Guards the rest of the chain against bad HDR data: a NaN or a runaway value
// becomes white, and everything is held to 0–4. It was a ShaderPass of its own,
// a whole extra full-screen pass (~10% of the frame on an integrated GPU) that
// also split the effects after it into a separate pass. As an effect it runs at
// the head of the pass the lens dirt, tone mapping, grain and vignette share,
// on the same input they used to get. SRC blending hands its output on as is,
// so a NaN in the input can't leak through the blend. LensDirt's own downsample
// reads the pass's input buffer directly, so it applies the same guard there.
const SANITIZE_FRAGMENT = /* glsl */ `
bool isInvalidValue(float v) {
  return (v != v) || abs(v) > 100000.0;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  if (isInvalidValue(c.r) || isInvalidValue(c.g) || isInvalidValue(c.b)) {
    c = vec3(1.0);
  }
  outputColor = vec4(clamp(c, 0.0, 4.0), inputColor.a);
}
`;

class SanitizeEffect extends Effect {
  constructor() {
    super('SanitizeEffect', SANITIZE_FRAGMENT, { blendFunction: BlendFunction.SRC });
  }
}

// Holds the bloom back while the explosion plays (the look's bloom intensity,
// HERO_OVERVIEW_CINEMATIC_CONFIG.look.bloom): full for the impact, the look's
// share through the slowed-down orbit, back to full once the camera has landed.
// Everything additive in the explosion feeds the bloom, and at full strength
// (threshold 0.05, radius 1.9) it ran together into one luminous cloud.
const ExplosionBloomDriver = ({ bloomRef, intensity }) => {
  useFrame(() => {
    const bloom = bloomRef.current;
    if (!bloom) return;
    // From the split itself: the bloom is what spreads the impact's light over
    // the whole frame, so it is held back while the flash stays concentrated.
    bloom.intensity = intensity * getExplosionLookBlend('bloom', { fromSplit: true });
  });
  return null;
};

const PulsingOmniLight = ({ simplified = false }) => {
  const lightRef = useRef();

  useFrame((state) => {
    if (lightRef.current) {
      if (simplified) {
        lightRef.current.intensity = 1.0;
        return;
      }
      const time = state.clock.elapsedTime;
      const pulse = Math.sin(time * 2 + Math.sin(time * 0.7) * 0.5) * 0.3 + 1;
      lightRef.current.intensity = 1.0 * pulse;
    }
  });

  return (
    <pointLight
      ref={lightRef}
      position={[0, 0, 0]}
      intensity={1.0}
      color="#00ba7f"
      distance={100}
      decay={1}
      castShadow={false}
    />
  );
};


/**
 * Keeps the r3f clock continuous across a frameloop stop/start.
 *
 * Setting `frameloop="never"` is the cheapest way to freeze the scene — no
 * useFrame callbacks, no draw calls, no postprocessing — but r3f's
 * `setFrameloop()` zeroes `clock.elapsedTime` on both stop and restart.
 * Everything keyed off elapsed time would jump on resume: the `uTime` uniforms
 * driving dust, glow, rays and particles, and the camera controller's
 * transition bookkeeping (which stores `startedAt` as an elapsed time and would
 * compute a negative elapsed after a reset).
 *
 * So: record the last rendered time every frame, and put it back the moment the
 * loop restarts. `clock.start()` also resets `oldTime` to now, so the first
 * delta after resuming is ~0 and nothing lurches.
 *
 * Frames rendered while frozen are not recorded. In "never" mode r3f takes the
 * time it is handed as seconds, but its own rAF loop hands it the frame's
 * millisecond timestamp — so a stray frame there sets elapsedTime ~1000x too
 * high, with a delta to match. Fixed3DCanvas cancels the frame that would
 * otherwise slip through on the way into a freeze (see its `paused` effect);
 * this keeps a stray one from being carried across the resume if it ever does.
 *
 * Hands the store's `get` up through `storeRef` for that effect.
 */
const SceneFreezeGuard = ({ storeRef }) => {
  const clock = useThree((state) => state.clock);
  const frameloop = useThree((state) => state.frameloop);
  const get = useThree((state) => state.get);
  const lastElapsedRef = useRef(0);

  useLayoutEffect(() => {
    if (!storeRef) return undefined;
    storeRef.current = get;
    return () => {
      storeRef.current = null;
    };
  }, [get, storeRef]);

  useFrame((state) => {
    if (state.frameloop === 'never') return;
    lastElapsedRef.current = clock.elapsedTime;
  });

  // Layout effect, not passive: this has to land before the restarted rAF loop
  // renders its first frame.
  useLayoutEffect(() => {
    if (frameloop !== 'never' && lastElapsedRef.current > 0) {
      clock.elapsedTime = lastElapsedRef.current;
    }
  }, [clock, frameloop]);

  // A hidden tab is the same pause by another route: the browser stops rAF, but
  // the clock runs on, so the first frame back would carry the whole time away
  // as its delta and every useFrame would take one enormous step. Stop the clock
  // with the tab instead — a stopped clock reports a delta of 0, even if a frame
  // sneaks in before the visible event — and restart it keeping elapsed time.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        clock.stop();
      } else if (!clock.running && frameloop !== 'never') {
        const elapsed = clock.elapsedTime;
        clock.start();
        clock.elapsedTime = elapsed;
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [clock, frameloop]);

  return null;
};

const HeroOverviewRuntimeTicker = ({ runtime }) => {
  useFrame(() => {
    runtime?.update?.();
  });

  return null;
};

const InitialCameraLookAt = ({ target }) => {
  const { camera } = useThree();

  useEffect(() => {
    if (!Array.isArray(target) || target.length !== 3) return;

    camera.lookAt(target[0], target[1], target[2]);
    camera.updateMatrixWorld();
  }, []);

  return null;
};

/**
 * UPDATED: Fixed3DCanvas with enhanced MistyLayerStack render order
 */
const Fixed3DCanvas = forwardRef(({
  // Animation data from MasterAnimationCoordinator
  animationData,
  restartToken = 0,
  
  // Material and effects (unchanged)
  materialVariant = 'default',
  effectsEnabled,
  postProcessingConfig,
  performanceProfile,
  config,
  canvasProps = {},
  environmentProps = {},
  isMobile = false,
  scrollToProgress,
  scrollToProject,
  onDirectProjectSelect,
  onDirectZoneSelect,
  // A click on the scene's background: 'project' or 'overview', the level it
  // goes back up from. See SceneBackgroundClick.
  onBackgroundClick = null,
  // A click or tap on the hero's whole crystal. See HeroCrystalTap.
  onHeroCrystalTap = null,
  // A click or tap on the focused project's fragment, with its scene facet key.
  // See SceneBackgroundClick.
  onFocusedFacetClick = null,
  cameraRuntimeOverrides = null,
  projectRuntimeOverrides = null,
  // Stops the render loop entirely while the scene is hidden behind a
  // full-screen layer (the case study). See SceneFreezeGuard below.
  paused = false,
  // Hold the overview labels back (a case study on its way to the hero passes
  // through the index; see App's handleHomeClick).
  holdOverviewLabels = false,
  // A deep-link arrival landed in place; the camera's arrival intro is done.
  // See UnifiedCameraController.
  introAlreadyPlayed = false,
  // The scene is being prepared behind the loader: hold the intro at its start.
  introHold = false
}, ref) => {
  // NEW: Ref to access crystal scene for debug panels
  const crystalSceneRef = useRef();
  const explosionBloomRef = useRef(null);
  const backgroundRef = useRef();
  const r3fGetRef = useRef(null);
  const lastZoneRef = useRef(null);

  // Going into a freeze, cancel any frame r3f still has queued. The Canvas has
  // just switched to frameloop "never" in its own layout effect, but its rAF loop
  // is already scheduled, and it still renders a root whose `frames` counter is
  // non-zero — which it usually is, since anything that invalidates during a
  // frame leaves it set. In "never" mode that frame reads the rAF timestamp
  // (milliseconds) as seconds: elapsedTime jumps ~1000x and every useFrame gets a
  // delta of hours, which threw the camera, facets and shaders far off and left
  // them to ease back after the case study resumed the scene. A parent layout
  // effect runs after the Canvas's in the same commit, so this lands before
  // that frame can.
  useLayoutEffect(() => {
    if (!paused) return;
    const state = r3fGetRef.current?.();
    if (state) state.internal.frames = 0;
  }, [paused]);
  const cameraMoveProgressRef = useRef(1);
  // Continuous 0→1 intro reveal, written per-frame by UnifiedCameraController and
  // read by UnifiedCrystalScene (glow). 1 = full/not-in-intro. A ref (not React
  // state) keeps the ramp smooth without per-frame re-renders.
  const introRevealRef = useRef(1);

  const handleFractureStart = useCallback(() => {
    // Background white-flash on fracture. Defaults live in
    // crystalConfig.js `fracture.backgroundFlash`; a globalThis.__BG_FLASH__
    // object (same shape) overrides them at runtime for live tuning.
    const cfg = fractureConfig.backgroundFlash || {};
    const t = (typeof globalThis !== 'undefined' && globalThis.__BG_FLASH__) || {};
    const intensity = (t.intensity ?? cfg.intensity ?? 0.5) * getExplosionLookScale('backgroundFlash');
    const duration = t.duration ?? cfg.duration ?? 0.8;
    const delay = t.delay ?? cfg.delay ?? 0.4;
    const ease = t.ease ?? cfg.ease ?? 'sine'; // 'sine' | 'smooth' | 'cubic' | 'quad' | 'expo' | 'linear'
    if (intensity <= 0) return;
    // The delay runs on the background's frame clock, so the flash lands on the
    // split even through a stalled frame.
    backgroundRef.current?.flash(intensity, duration, ease, Math.max(0, delay));
  }, []);

  // Expose internal state to parent components
  useImperativeHandle(ref, () => ({
    modelsLoaded: crystalSceneRef.current?.modelsLoaded || false,
    updateBackground: (key) => backgroundRef.current?.updateBackground(key),
    directSelectZone: (zoneKey) => onDirectZoneSelect?.(zoneKey),
    // Same override a facet click uses; deep links (/work/<slug>) land with it.
    directSelectProject: (projectKey) => onDirectProjectSelect?.(projectKey)
  }), [onDirectZoneSelect, onDirectProjectSelect, crystalSceneRef.current?.modelsLoaded]);
  
  // NEW: State for debug data
  const [debugData, setDebugData] = useState({
    facetKeys: [...canonicalFacetKeys],
    facetModels: [],
    facetRefs: { current: [] },
    showWholeCrystal: true,
    showFacets: false,
    sphereVisible: false,
    showCrystalDebug: false,
    lastCrystalForm: 'whole'
  });
  const lastDebugSignatureRef = useRef('');

  const simplifiedAnimations = performanceProfile?.simplifiedAnimations;
  const dustEnabled = !performanceProfile?.reducedParticles;
  const particleCount = performanceProfile?.particleCount;
  // Post-process MSAA sample count, tier-scaled (falls back to 4 if profile omits it)
  const msaaSamples = performanceProfile?.msaaSamples ?? 4;
  const [ios26, setIos26] = useState(() => {
    if (typeof navigator === 'undefined') {
      return false;
    }
    return isIOS26();
  });

  const sanitizeEffect = useMemo(() => new SanitizeEffect(), []);
  const { layout, variant } = useLayoutConfig();

  // Camera/scene config is keyed off the *viewport* variant, not the device's
  // touch capability. The layout JSON above is merged into
  // projectCameraSettings[projectId][variant === 'mobile' ? 'mobile' : 'desktop'],
  // so anything reading those branches must use the same key or it reads a
  // branch the layout never wrote to. An iPad is a touch device (isMobile) but
  // is >= 768px wide, so it loads desktop.json and must read the desktop branch.
  // isMobile stays touch-based and is only used for touch-specific behaviour
  // (canvas pointer events).
  const isCompactLayout = variant === 'mobile';
  const heroOverviewRuntimeTimingConfig = useMemo(
    () => ({
      ...(layout?.timing?.heroOverviewRuntime || {}),
      ...(config?.timing?.heroOverviewRuntime || {}),
    }),
    [config?.timing?.heroOverviewRuntime, layout?.timing?.heroOverviewRuntime],
  );
  const heroOverviewRuntime = useHeroOverviewRuntime(heroOverviewRuntimeTimingConfig);
  // The same clock for the crystal scene's fracture effects (rays, ring, particles,
  // shard burst, facet travel). It runs on every explosion, including hero→about,
  // while the camera's clock above only runs into the overview, so the About
  // camera never sees an active cinematic.
  const fractureEffectsRuntime = useHeroOverviewRuntime(heroOverviewRuntimeTimingConfig);
  const heroOverviewExplosionClockRef = useRef(null);
  const lastHeroOverviewStartRef = useRef('');
  const lastHeroOverviewZoneRef = useRef(null);
  const lastHeroOverviewFormRef = useRef('whole');

  const cameraMergedConfig = useMemo(() => {
    const nextConfig = { ...config };
    const layoutProjects = layout?.projects;
    const deviceKey = variant === 'mobile' ? 'mobile' : 'desktop';

    const mergeCameraLayer = (cameraLayer, sourceWins = true) => {
      if (!cameraLayer) return;

      if (cameraLayer.positions) {
        nextConfig.cameraPositions = sourceWins
          ? {
            ...(nextConfig.cameraPositions || {}),
            ...cameraLayer.positions,
            projects: {
              ...(nextConfig.cameraPositions?.projects || {}),
              ...(cameraLayer.positions.projects || {}),
            },
          }
          : {
            ...cameraLayer.positions,
            ...(nextConfig.cameraPositions || {}),
            projects: {
              ...(cameraLayer.positions.projects || {}),
              ...(nextConfig.cameraPositions?.projects || {}),
            },
          };
      }

      if (cameraLayer.targets) {
        nextConfig.cameraTargets = sourceWins
          ? {
            ...(nextConfig.cameraTargets || {}),
            ...cameraLayer.targets,
            projects: {
              ...(nextConfig.cameraTargets?.projects || {}),
              ...(cameraLayer.targets.projects || {}),
            },
          }
          : {
            ...cameraLayer.targets,
            ...(nextConfig.cameraTargets || {}),
            projects: {
              ...(cameraLayer.targets.projects || {}),
              ...(nextConfig.cameraTargets?.projects || {}),
            },
          };
      }

      if (cameraLayer.composition) {
        nextConfig.cameraComposition = sourceWins
          ? {
              ...(nextConfig.cameraComposition || {}),
              ...cameraLayer.composition,
            }
          : {
              ...cameraLayer.composition,
              ...(nextConfig.cameraComposition || {}),
            };
      }

      if (cameraLayer.heroTuning) {
        nextConfig.cameraHeroTuning = sourceWins
          ? {
              ...(nextConfig.cameraHeroTuning || {}),
              ...cameraLayer.heroTuning,
            }
          : {
              ...cameraLayer.heroTuning,
              ...(nextConfig.cameraHeroTuning || {}),
            };
      }

      if (cameraLayer.offsets) {
        nextConfig.cameraOffsets = sourceWins
          ? {
            ...(nextConfig.cameraOffsets || {}),
            ...cameraLayer.offsets,
            global: {
              ...(nextConfig.cameraOffsets?.global || {}),
              ...(cameraLayer.offsets.global || {}),
            },
            zones: {
              ...(nextConfig.cameraOffsets?.zones || {}),
              ...(cameraLayer.offsets.zones || {}),
            },
            projects: {
              ...(nextConfig.cameraOffsets?.projects || {}),
              ...(cameraLayer.offsets.projects || {}),
            },
          }
          : {
            ...cameraLayer.offsets,
            ...(nextConfig.cameraOffsets || {}),
            global: {
              ...(cameraLayer.offsets.global || {}),
              ...(nextConfig.cameraOffsets?.global || {}),
            },
            zones: {
              ...(cameraLayer.offsets.zones || {}),
              ...(nextConfig.cameraOffsets?.zones || {}),
            },
            projects: {
              ...(cameraLayer.offsets.projects || {}),
              ...(nextConfig.cameraOffsets?.projects || {}),
            },
          };
      }

      if (cameraLayer.projects) {
        const nextProjectCameraSettings = { ...(nextConfig.projectCameraSettings || {}) };
        Object.entries(cameraLayer.projects).forEach(([sceneKey, projectCameraModes]) => {
          const projectId = getProjectIdBySceneFacetKey(sceneKey);
          if (!projectId) return;
          const existingDeviceConfig = nextProjectCameraSettings[projectId]?.[deviceKey] || {};
          const incomingSelected = projectCameraModes?.selected || {};
          const incomingCaseStudy = projectCameraModes?.caseStudy || {};
          const mergedDeviceConfig = sourceWins
            ? {
              ...existingDeviceConfig,
              ...(projectCameraModes || {}),
              selected: {
                ...(existingDeviceConfig.selected || {}),
                ...incomingSelected,
              },
              caseStudy: {
                ...(existingDeviceConfig.caseStudy || {}),
                ...incomingCaseStudy,
              },
            }
            : {
              ...(projectCameraModes || {}),
              ...existingDeviceConfig,
              selected: {
                ...incomingSelected,
                ...(existingDeviceConfig.selected || {}),
              },
              caseStudy: {
                ...incomingCaseStudy,
                ...(existingDeviceConfig.caseStudy || {}),
              },
            };
          nextProjectCameraSettings[projectId] = {
            ...(nextProjectCameraSettings[projectId] || {}),
            [deviceKey]: mergedDeviceConfig,
          };
        });
        nextConfig.projectCameraSettings = nextProjectCameraSettings;
      }
    };

    mergeCameraLayer(layout?.camera, true);
    mergeCameraLayer(cameraRuntimeOverrides, true);

    // Debug-panel project camera edits come keyed by project and device, so a
    // mobile edit never lands on the desktop branch (or vice versa) if the
    // viewport crosses the breakpoint. Applied after the layout so they win.
    if (cameraRuntimeOverrides?.projectCameraSettings) {
      const nextProjectCameraSettings = { ...(nextConfig.projectCameraSettings || {}) };
      Object.entries(cameraRuntimeOverrides.projectCameraSettings).forEach(([projectId, devices]) => {
        const branch = devices?.[deviceKey];
        if (!branch) return;
        const existing = nextProjectCameraSettings[projectId]?.[deviceKey] || {};
        nextProjectCameraSettings[projectId] = {
          ...(nextProjectCameraSettings[projectId] || {}),
          [deviceKey]: {
            ...existing,
            selected: { ...(existing.selected || {}), ...(branch.selected || {}) },
            caseStudy: { ...(existing.caseStudy || {}), ...(branch.caseStudy || {}) },
          },
        };
      });
      nextConfig.projectCameraSettings = nextProjectCameraSettings;
    }

    if (layoutProjects?.explodedPositions) {
      nextConfig.explodedPositions = {
        ...(nextConfig.explodedPositions || {}),
        ...Object.fromEntries(
          Object.entries(layoutProjects.explodedPositions).map(([key, value]) => [key, value.toArray()]),
        ),
      };
    }

    if (layoutProjects?.facetRotationsEulerDeg) {
      nextConfig.facetRotationsEulerDeg = {
        ...(nextConfig.facetRotationsEulerDeg || {}),
        ...layoutProjects.facetRotationsEulerDeg,
      };
    }

    if (layoutProjects?.selectedFacetRotationsEulerDeg) {
      nextConfig.selectedFacetRotationsEulerDeg = {
        ...(nextConfig.selectedFacetRotationsEulerDeg || {}),
        ...layoutProjects.selectedFacetRotationsEulerDeg,
      };
    }

    if (projectRuntimeOverrides?.explodedPositions) {
      nextConfig.explodedPositions = {
        ...(nextConfig.explodedPositions || {}),
        ...projectRuntimeOverrides.explodedPositions,
      };
    }

    if (projectRuntimeOverrides?.facetRotationsEulerDeg) {
      nextConfig.facetRotationsEulerDeg = {
        ...(nextConfig.facetRotationsEulerDeg || {}),
        ...projectRuntimeOverrides.facetRotationsEulerDeg,
      };
    }

    if (projectRuntimeOverrides?.selectedFacetRotationsEulerDeg) {
      nextConfig.selectedFacetRotationsEulerDeg = {
        ...(nextConfig.selectedFacetRotationsEulerDeg || {}),
        ...projectRuntimeOverrides.selectedFacetRotationsEulerDeg,
      };
    }

    if (layout?.timing?.heroOverviewRuntime) {
      nextConfig.timing = {
        ...(nextConfig.timing || {}),
        heroOverviewRuntime: {
          ...(nextConfig.timing?.heroOverviewRuntime || {}),
          ...layout.timing.heroOverviewRuntime,
        },
      };
    }

    if (import.meta.env.DEV) {
      const deviceKey = variant === 'mobile' ? 'mobile' : 'desktop';
      console.log('[camera-merge] runtime config fields', {
        variant,
        'camera.positions.hero': nextConfig?.cameraPositions?.hero ?? null,
        'camera.projects.leadership.selected.position':
          nextConfig?.projectCameraSettings?.project01?.[deviceKey]?.selected?.position ?? null,
        'camera.projects.leadership.caseStudy.target':
          nextConfig?.projectCameraSettings?.project01?.[deviceKey]?.caseStudy?.target ?? null
      });
    }

    return nextConfig;
  }, [cameraRuntimeOverrides, config, layout?.camera, layout?.projects, layout?.timing, projectRuntimeOverrides, variant]);

  const runtimeOverrideLogShownRef = useRef(false);

  useEffect(() => {
    if (!import.meta.env.DEV) return;

    const hasRuntimeOverrides = Boolean(
      cameraRuntimeOverrides?.positions ||
      cameraRuntimeOverrides?.targets ||
      cameraRuntimeOverrides?.offsets ||
      cameraRuntimeOverrides?.projectCameraSettings
    );

    if (hasRuntimeOverrides && !runtimeOverrideLogShownRef.current) {
      runtimeOverrideLogShownRef.current = true;
      console.log('[camera] runtime overrides active');
    }

    if (!hasRuntimeOverrides) {
      runtimeOverrideLogShownRef.current = false;
    }
  }, [cameraRuntimeOverrides]);

  // r3f 8 writes a primitive’s props onto its object, so dispose={null} would
  // replace the effect’s dispose() with null (and primitives are never
  // disposed for us anyway): the cleanup below is what disposes it.
  useEffect(() => () => {
    sanitizeEffect.dispose();
  }, [sanitizeEffect]);

  useEffect(() => {
    let isMounted = true;

    async function refineIOSDetection() {
      if (typeof navigator === 'undefined') {
        return;
      }

      const uaData = navigator.userAgentData;

      if (!uaData || typeof uaData.getHighEntropyValues !== 'function') {
        return;
      }

      try {
        const entropy = await uaData.getHighEntropyValues(['platformVersion', 'architecture', 'model']);
        if (!isMounted) return;

        if (isIOS26(entropy)) {
          setIos26(true);
        }
      } catch (error) {
        console.debug('[Fixed3DCanvas] Failed to refine iOS 26 detection', error);
      }
    }

    if (!ios26) {
      refineIOSDetection();
    }

    return () => {
      isMounted = false;
    };
  }, [ios26]);

  useEffect(() => {
    console[ios26 ? 'warn' : 'log'](
      ios26
        ? '⚠️  iOS 26 / A18 detected — disabling MSAA in composer to prevent Safari 26 artifact.'
        : '✅  Full 8× MSAA composer enabled.'
    );
  }, [ios26]);

  // Keep debug data in sync with scene state (including keyboard toggles inside the scene)
  useEffect(() => {
    const syncDebugData = () => {
      if (!crystalSceneRef.current) return;

      const sceneDebugState = crystalSceneRef.current.getDebugSnapshot?.()
        || crystalSceneRef.current.debugState;
      const debugMethods = crystalSceneRef.current.debugMethods;

      if (!sceneDebugState) return;

      const signature = JSON.stringify({
        showWholeCrystal: sceneDebugState.showWholeCrystal,
        showFacets: sceneDebugState.showFacets,
        sphereVisible: sceneDebugState.sphereVisible,
        showCrystalDebug: sceneDebugState.showCrystalDebug,
        lastCrystalForm: sceneDebugState.lastCrystalForm,
        focusedSceneFacetKey: sceneDebugState.focusedSceneFacetKey,
        focusedProjectKey: sceneDebugState.focusedProjectKey,
      });

      if (signature === lastDebugSignatureRef.current) return;
      lastDebugSignatureRef.current = signature;

      setDebugData((prev) => ({
        ...prev,
        ...sceneDebugState,
        debugMethods,
      }));
    };

    syncDebugData();
    const debugVisible = Boolean(debugData.showCrystalDebug);
    if (!debugVisible) {
      return undefined;
    }

    const intervalId = window.setInterval(syncDebugData, 120);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [debugData.showCrystalDebug]);

  // Update gradient background based on project focus or zone changes
  const bg = backgroundRef.current;
  useEffect(() => {
    if (!bg || !animationData) return;

    const zone = animationData.currentZone;

    // Overview zone always uses its own gradient
    if (zone === 'overview') {
      if (lastZoneRef.current !== zone) {
        lastZoneRef.current = zone;
        bg.updateBackground('overview');
      }
      return;
    }

    // Project-specific backgrounds only apply inside the projects zone
    if (zone === 'projects' && (animationData.focusedProject || animationData.focusedFacet)) {
      const projectKey = animationData.focusedProject
        || getProjectIdBySceneFacetKey(animationData.focusedFacet)
        || animationData.focusedFacet;
      bg.updateBackground(projectKey);
      lastZoneRef.current = zone;
      return;
    }

    // General projects area uses overview background
    if (zone === 'projects') {
      if (lastZoneRef.current !== zone) {
        lastZoneRef.current = zone;
        bg.updateBackground('overview');
      }
      return;
    }

    // All other zones fall back to default
    if (lastZoneRef.current !== zone) {
      lastZoneRef.current = zone;
      bg.updateBackground('default');
    }
  }, [
    animationData?.focusedProject,
    animationData?.focusedFacet,
    animationData?.currentZone,
    bg
  ]);

  useEffect(() => {
    // Drive the hero→overview cinematic clock (camera pushback + fragment/ray/particle
    // timing) off the actual crystal-form change, NOT the raw scroll zone. The zone
    // crosses immediately on scroll, but the explosion can be deferred by the
    // overview→hero interruption queue — keying on the zone made the rays fire ~1.6s
    // ahead of the explosion. A whole→exploded transition uniquely marks an explosion
    // out of hero (projects/about→overview keep the crystal exploded), so this stays
    // aligned whether or not the explosion was queued. The effects clock starts on
    // every one; the camera's only when the explosion lands in the overview.
    const prevForm = lastHeroOverviewFormRef.current;
    const form = animationData?.crystalForm ?? null;

    const explodingIntoOverview =
      animationData?.state === 'overview' || animationData?.currentZone === 'overview';
    if (form === 'whole') {
      heroOverviewRuntime.resetToIdle({ reason: 'crystal-reformed' });
      fractureEffectsRuntime.resetToIdle({ reason: 'crystal-reformed' });
      lastHeroOverviewStartRef.current = '';
    } else if (prevForm === 'whole' && form === 'exploded' && animationData?.formReversal) {
      // A reform reversed back out (see applyZoneTransition) is not an explosion:
      // no fracture effects, no camera cinematic.
      lastHeroOverviewStartRef.current = 'exploded';
    } else if (prevForm === 'whole' && form === 'exploded') {
      if (lastHeroOverviewStartRef.current !== 'exploded') {
        lastHeroOverviewStartRef.current = 'exploded';
        const startedAt = performance.now();
        fractureEffectsRuntime.start({ startedAt, source: 'crystal-whole-to-exploded' });
        if (explodingIntoOverview) {
          heroOverviewRuntime.start({ startedAt, source: 'crystal-whole-to-exploded' });
        }
      }
    }

    lastHeroOverviewFormRef.current = form;
  }, [animationData?.crystalForm, fractureEffectsRuntime, heroOverviewRuntime]);


  const destinationCompareStoreRef = useRef({ byKey: {}, order: [] });

  const resolveLegacyDestinationPose = useCallback((destination, projectId, mode) => {
    const globalOffsetPos = cameraMergedConfig?.cameraOffsets?.global?.position || [0, 0, 0];
    const globalOffsetTarget = cameraMergedConfig?.cameraOffsets?.global?.target || [0, 0, 0];
    const add = (a = [0, 0, 0], b = [0, 0, 0]) => [
      (a[0] || 0) + (b[0] || 0),
      (a[1] || 0) + (b[1] || 0),
      (a[2] || 0) + (b[2] || 0),
    ];

    if (destination === 'project' || destination === 'caseStudy') {
      const deviceKey = isCompactLayout ? 'mobile' : 'desktop';
      const branchMode = destination === 'caseStudy' ? 'caseStudy' : mode;
      const branch = cameraMergedConfig?.projectCameraSettings?.[projectId]?.[deviceKey]?.[branchMode];
      if (!branch?.position || !branch?.target) {
        return {
          available: false,
          legacySource: 'projectCameraSettings (missing branch)',
          unresolvedReason: 'legacy-destination-pose-unavailable',
        };
      }
      return {
        available: true,
        legacySource: `projectCameraSettings.${deviceKey}.${branchMode}`,
        pose: {
          position: add(branch.position, globalOffsetPos),
          lookAt: add(branch.target, globalOffsetTarget),
          fov: 45,
          filmOffset: cameraMergedConfig?.cameraComposition?.hero?.filmOffsetX ?? 0,
        },
      };
    }

    const position = cameraMergedConfig?.cameraPositions?.[destination];
    const lookAt = cameraMergedConfig?.cameraTargets?.[destination];
    if (!position || !lookAt) {
      return {
        available: false,
        legacySource: 'cameraPositions/cameraTargets (missing zone pose)',
        unresolvedReason: 'legacy-destination-pose-unavailable',
      };
    }

    const zoneOffsetPos = cameraMergedConfig?.cameraOffsets?.zones?.[destination]?.position || [0, 0, 0];
    const zoneOffsetTarget = cameraMergedConfig?.cameraOffsets?.zones?.[destination]?.target || [0, 0, 0];

    return {
      available: true,
      legacySource: `cameraPositions/cameraTargets.zone.${destination}`,
      pose: {
        position: add(add(position, globalOffsetPos), zoneOffsetPos),
        lookAt: add(add(lookAt, globalOffsetTarget), zoneOffsetTarget),
        fov: 45,
        filmOffset: cameraMergedConfig?.cameraComposition?.hero?.filmOffsetX ?? 0,
      },
    };
  }, [cameraMergedConfig, isCompactLayout]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;

    const destination = animationData?.cameraState === 'caseStudy'
      ? 'caseStudy'
      : (animationData?.cameraState === 'project' ? 'project' : animationData?.cameraState);

    if (!destination) return;

    const compareKey = `${destination}|${animationData?.focusedProject || 'none'}|${animationData?.viewMode || 'none'}|${isCompactLayout ? 'mobile' : 'desktop'}`;
    if (destinationCompareStoreRef.current.byKey[compareKey]) return;

    const legacyResolution = resolveLegacyDestinationPose(
      destination,
      animationData?.focusedProject || null,
      animationData?.viewMode === 'caseStudy' ? 'caseStudy' : 'selected',
    );
    const legacyPose = legacyResolution?.pose || null;

    const compareContext = {
      destination,
      activeCameraState: animationData?.cameraState || null,
      activeViewMode: animationData?.viewMode || null,
      focusedProject: animationData?.focusedProject || null,
      device: isCompactLayout ? 'mobile' : 'desktop',
    };

    const destinationMatchesActiveContext = destination === compareContext.activeCameraState;
    const destinationCompatibleWithViewMode =
      destination === 'caseStudy'
        ? compareContext.activeViewMode === 'caseStudy'
        : destination === 'project'
          ? (compareContext.activeViewMode === 'project' || compareContext.activeViewMode === 'caseStudy')
          : compareContext.activeViewMode !== 'caseStudy';

    const resolvedPose = resolveCameraDestination({
      destination,
      projectId: animationData?.focusedProject || null,
      mode: animationData?.viewMode === 'caseStudy' ? 'caseStudy' : 'selected',
      config: cameraMergedConfig,
      animationData,
      isMobile: isCompactLayout,
    });

    const compareValid = destinationMatchesActiveContext && destinationCompatibleWithViewMode && Boolean(legacyResolution?.available);
    const compareOptions = (!destinationMatchesActiveContext || !destinationCompatibleWithViewMode)
      ? { skip: true, reason: 'context-mismatch' }
      : (!legacyResolution?.available
        ? { skip: false }
        : {});

    const result = legacyResolution?.available
      ? compareCameraPoses(legacyPose, resolvedPose, {}, compareOptions)
      : {
        status: 'unresolved',
        invalidSide: 'legacy',
        reason: legacyResolution?.unresolvedReason || 'legacy-destination-pose-unavailable',
        positionDelta: 0,
        lookAtDelta: 0,
        fovDelta: 0,
        filmOffsetDelta: 0,
        mismatchedFields: 'none',
      };
    const entry = {
      compareKey,
      destination,
      projectId: animationData?.focusedProject || null,
      result,
      legacySource: legacyResolution?.legacySource || 'legacy-pose-unavailable',
      legacySourceIsDestinationSpecific: Boolean(legacyResolution?.available),
      resolverSource: resolvedPose.meta?.source || 'resolver',
      compareValid,
      compareContext,
      destinationMatchesActiveContext,
      destinationCompatibleWithViewMode,
      activeViewMode: animationData?.viewMode || null,
      currentState: animationData?.state || null,
      currentZone: animationData?.currentZone || null,
      skipReason: result.status === 'skipped' ? (result.reason || 'context-mismatch') : '',
      unresolvedReason: result.status === 'unresolved' ? (result.reason || 'legacy-destination-pose-unavailable') : '',
      resolvedMeta: resolvedPose.meta,
    };
    destinationCompareStoreRef.current.byKey[compareKey] = entry;
    destinationCompareStoreRef.current.order.push(compareKey);

    if (globalThis.__CAMERA_DESTINATION_COMPARE_VERBOSE__ === true) {
      console.log('[camera-destination-compare]', entry);
    }

    if (!globalThis.__printCameraDestinationCompareSummary) {
      globalThis.__printCameraDestinationCompareSummary = () => {
        const list = destinationCompareStoreRef.current.order.map((k) => destinationCompareStoreRef.current.byKey[k]);
        console.table(list.map((row) => ({ key: row.compareKey, destination: row.destination, projectId: row.projectId, status: row.result.status, mismatchedFields: row.result.mismatchedFields, positionDelta: row.result.positionDelta, lookAtDelta: row.result.lookAtDelta, fovDelta: row.result.fovDelta, filmOffsetDelta: row.result.filmOffsetDelta })));
      };
    }

    if (!globalThis.__printCameraDestinationCompareDetails) {
      globalThis.__printCameraDestinationCompareDetails = () => {
        const list = destinationCompareStoreRef.current.order.map((k) => destinationCompareStoreRef.current.byKey[k]);
        const summary = {
          total: list.length,
          validCompared: list.filter((r) => r.compareValid).length,
          matches: list.filter((r) => r.result.status === 'match').length,
          mismatches: list.filter((r) => r.result.status === 'mismatch').length,
          unresolved: list.filter((r) => r.result.status === 'unresolved').length,
          skippedInvalidContext: list.filter((r) => r.result.status === 'skipped').length,
        };
        console.log('[camera-destination-compare:summary]', summary);
        console.log('[camera-destination-compare:details]', list);
      };
    }
  }, [animationData?.cameraState, animationData?.focusedProject, animationData?.viewMode, animationData?.cameraConfig, cameraMergedConfig, isCompactLayout]);
  // The composer's children, kept as one stable element. The composer is
  // memoized, but fresh JSX children on every render of this component defeated
  // that: each render removed and rebuilt all of its EffectPasses (new
  // materials, the old ones never disposed), several times a second.
  const inOverview = animationData?.currentZone === 'overview';
  const anyEffectEnabled = Object.values(effectsEnabled || {}).some(Boolean);
  const composerChildren = useMemo(() => (
          <>
            {/* Minimal bloom, only when every effect is off: the composer needs
                something to render. It used to stay mounted at intensity 0
                beside the real bloom, and still ran its whole luminance and blur
                chain every frame. */}
            {!anyEffectEnabled && (
              <Bloom
                intensity={0.0001}
                luminanceThreshold={1.0}
                luminanceSmoothing={0.9}
                radius={0.5}
              />
            )}
            
            {effectsEnabled?.bloom && (
              <Bloom
                ref={explosionBloomRef}
                luminanceThreshold={postProcessingConfig?.bloom?.luminanceThreshold || 0.05}
                luminanceSmoothing={postProcessingConfig?.bloom?.luminanceSmoothing || 0.9} 
                intensity={postProcessingConfig?.bloom?.intensity || 1.0} 
                radius={postProcessingConfig?.bloom?.radius || 1.9} 
              />
            )}
            {effectsEnabled?.chromaticAberration && (
              <ChromaticAberration
                offset={postProcessingConfig?.chromaticAberration?.offset || [0.003, 0.003]}
                radialModulation={postProcessingConfig?.chromaticAberration?.radialModulation !== false}
                modulationOffset={postProcessingConfig?.chromaticAberration?.modulationOffset || 0.5}
              />
            )}

            {/* Sanitize HDR data before any full-screen overlays */}
            <primitive object={sanitizeEffect} />

            {/* Ahead of the grain and vignette, so they sit over it like the rest
                of the image. Reads the camera's explosion clock for the boost
                into Work, sits out the intro's fade-up, and rests a little
                higher in the overview. */}
            {effectsEnabled?.lensDirt && (
              <LensDirt
                {...postProcessingConfig?.lensDirt}
                runtime={heroOverviewRuntime}
                introRevealRef={introRevealRef}
                inOverview={inOverview}
              />
            )}

            {/* HDR to display range. After everything that works on scene light
                (bloom, aberration, lens dirt), before the grain and vignette,
                which are display-space overlays. */}
            {effectsEnabled?.toneMapping && (
              <ToneMapping
                mode={TONE_MAPPING_MODES[postProcessingConfig?.toneMapping?.mode] ?? ToneMappingMode.CINEON}
              />
            )}

            {effectsEnabled?.noise && (
              <Noise
                opacity={postProcessingConfig?.noise?.opacity || 0.1}
                blendFunction={BlendFunction.OVERLAY}
              />
            )}
            {effectsEnabled?.vignette && (
              <EdgeVignette {...postProcessingConfig?.vignette} />
            )}
          </>
  ), [anyEffectEnabled, effectsEnabled, postProcessingConfig, sanitizeEffect, heroOverviewRuntime, introRevealRef, inOverview]);

  // FIXED: Function to get facet refs from crystal scene with proper access
  const initialCameraPosition =
    cameraMergedConfig?.cameraPositions?.intro || config?.camera?.startingPosition || [0, 0, 4.5];
  const initialCameraTarget =
    cameraMergedConfig?.cameraTargets?.intro || cameraMergedConfig?.cameraTargets?.hero || [0, 0, 0];

  const getFacetRefs = () => {
    if (crystalSceneRef.current && crystalSceneRef.current.facetRefs) {
      return crystalSceneRef.current.facetRefs; // Access the exposed refs directly
    }
    return null;
  };

  return (
    <>
      {/* Main 3D Canvas */}
      <div style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        // No z-index on purpose. This used to be 1, above the page and below the
        // z-index 10 content layer — but a z-index makes this a stacking context,
        // and copy in the content layer blending against the scene has to be able
        // to see through to it. The canvas is the first of the fixed layers in
        // App's tree, so DOM order alone puts it behind the scrims, the energy
        // line and the content, which is the order it had. See legibility.css.
        pointerEvents: 'none', // Don't block scrolling
        // While frozen the canvas is fully covered anyway, so skip compositing
        // it too. `visibility` (not `display`) keeps the WebGL context and its
        // drawing buffer intact, so unfreezing reveals the same frame.
        visibility: paused ? 'hidden' : 'visible',
      }}>
        <Canvas
          key={Array.isArray(canvasProps.dpr) ? canvasProps.dpr.join('-') : canvasProps.dpr}
          camera={{
            position: initialCameraPosition,
            fov: config?.camera?.fov || 45
          }}
          {...canvasProps}
          // After the spread so a perf profile can never override the freeze.
          frameloop={paused ? 'never' : 'always'}
          // First step of the loader's "Preparing scene" ring: a WebGL context.
          onCreated={(state) => {
            canvasProps.onCreated?.(state);
            markScenePrep('canvas');
          }}
          gl={{
            // Tone mapping is the composer's ToneMapping effect (below), not the
            // renderer's: the composer forces the renderer's off anyway. The
            // exposure still lives here because three feeds it to that effect.
            toneMapping: THREE.NoToneMapping,
            toneMappingExposure: postProcessingConfig?.toneMapping?.exposure ?? 1.0,
            outputColorSpace: THREE.SRGBColorSpace,
            // UPDATED: Ensure depth sorting is enabled for proper render order
            sortObjects: true,
            ...canvasProps.gl
          }}
          style={{ 
            width: '100%', 
            height: '100%',
            // Allow pointer events only for 3D interactions (disabled on mobile)
            pointerEvents: isMobile ? 'none' : 'auto',
          }}
        >
          <InitialCameraLookAt target={initialCameraTarget} />

          <SceneFreezeGuard storeRef={r3fGetRef} />

          {/* A context lost and never given back hands the reader Simple view. */}
          <WebGLContextWatch />

          {/* Reads the finished frame so the copy over it can pick an ink that
              clears it. Renders nothing; see BackdropInkProbe.jsx. */}
          <BackdropInkProbe introRevealRef={introRevealRef} />

          <FPSCounter />

          {/* FIXED: Pass backgrounds to GradientBackground and use 'default' as initial */}
          <GradientBackground 
            ref={backgroundRef} 
            backgrounds={projectBackgrounds} 
            initialKey="default"
          />

          {/* Dust: suspended motes, or the rising vortex (crystalConfig.dustStyle). */}
          {dustEnabled && dustStyle === 'suspended' && (
            <SuspendedDust
              count={performanceProfile?.dustMoteCount ?? 400}
              introRevealRef={introRevealRef}
              expanded={animationData?.crystalForm === 'exploded'}
              explosionRuntime={fractureEffectsRuntime}
            />
          )}
          {dustEnabled && dustStyle !== 'suspended' && (
            <PersistentDustSystem count={particleCount} enabled={dustEnabled} />
          )}
          
          {/* UPDATED: Enhanced lighting setup with bottom directional light.
              Each light is gated by its debug.lights.<type> flag (Scene tab) so it
              can be toggled off live to isolate its contribution. Undefined => on. */}
          {config?.debug?.lights?.ambient !== false && (
            <ambientLight intensity={config?.lighting?.ambient?.intensity || 0.4} />
          )}

          {/* Main directional light (from above/side) */}
          {config?.debug?.lights?.directional !== false && (
            <directionalLight
              position={config?.lighting?.directional?.position || [10, 8, 5]}
              intensity={config?.lighting?.directional?.intensity || 1.0}
              color={config?.lighting?.directional?.color || "#FFFFFF"}
              castShadow={false}
            />
          )}

          {/* ADDED: Bottom directional light pointing upward */}
          {config?.debug?.lights?.directionalBottom !== false && config?.lighting?.directionalBottom && (
            <directionalLight
              position={config.lighting.directionalBottom.position || [0, -5, 0]}
              target-position={config.lighting.directionalBottom.target || [0, 0, 0]}
              intensity={config.lighting.directionalBottom.intensity || 0.2}
              color={config.lighting.directionalBottom.color || "#e75c25ff"}
              castShadow={false}
            />
          )}

          {/* Point lights */}
          {config?.debug?.lights?.point !== false && config?.lighting?.pointLights
            ?.slice(0, performanceProfile?.maxLights || config?.lighting?.pointLights.length)
            .map((light, index) => (
              <pointLight
                key={index}
                position={light.position}
                intensity={light.intensity}
                color={light.color}
                castShadow={false}
              />
            ))}

          {config?.debug?.lights?.pulsingOmni !== false && (
            <PulsingOmniLight simplified={simplifiedAnimations} />
          )}

          {/* Spot light */}
          {config?.debug?.lights?.spot !== false && (
            <spotLight
              position={config?.lighting?.spotLight?.position || [0, 0, 10]}
              intensity={config?.lighting?.spotLight?.intensity || 1.0}
              angle={config?.lighting?.spotLight?.angle || Math.PI / 4}
              penumbra={config?.lighting?.spotLight?.penumbra || 0.2}
              color={config?.lighting?.spotLight?.color || "#ffffffff"}
              castShadow={false}
            />
          )}
          
          <HeroOverviewRuntimeTicker runtime={heroOverviewRuntime} />
          <HeroOverviewRuntimeTicker runtime={fractureEffectsRuntime} />

          {/* UPDATED: Enhanced Camera Controller with facet refs */}
          <UnifiedCameraController
            animationData={animationData}
            config={cameraMergedConfig}
            restartToken={restartToken}
            isMobile={isCompactLayout}
            simplifiedAnimations={simplifiedAnimations}
            facetRefs={getFacetRefs()} // FIXED: Pass exposed facet refs for anchor targeting
            sharedCameraMoveProgressRef={cameraMoveProgressRef}
            introRevealRef={introRevealRef}
            heroOverviewRuntime={heroOverviewRuntime}
            heroOverviewExplosionClockRef={heroOverviewExplosionClockRef}
            introAlreadyPlayed={introAlreadyPlayed}
            introHold={introHold}
          />
          
          {/* UPDATED: Crystal Scene with ref for accessing debug state */}
          <UnifiedCrystalScene
            holdOverviewLabels={holdOverviewLabels}
            sharedCameraMoveProgressRef={cameraMoveProgressRef}
            introRevealRef={introRevealRef}
            ref={crystalSceneRef} // NEW: Ref to access debug state and methods
            animationData={animationData}
            config={cameraMergedConfig}
            materialVariant={materialVariant}
            performanceProfile={performanceProfile}
            isMobile={isCompactLayout}
            simplifiedAnimations={simplifiedAnimations}
            scrollToProgress={scrollToProgress}
            scrollToProject={scrollToProject}
            onDirectProjectSelect={onDirectProjectSelect}
            onFractureStart={handleFractureStart}
            onBackgroundClick={onBackgroundClick}
            onHeroCrystalTap={onHeroCrystalTap}
            onFocusedFacetClick={onFocusedFacetClick}
            heroOverviewRuntime={fractureEffectsRuntime}
            heroOverviewExplosionClockRef={heroOverviewExplosionClockRef}
          />

          {/* UPDATED: Enhanced MistyLayerStack with highest render order */}
          {/* The plane is billboarded and the texture maps once across it, so what
              makes the mist read is the frustum covering a good fraction of that
              single tile — desktop's overview sees about 70% of it.

              Mobile's overview camera sits further back and higher to fit the
              crystal into a narrow portrait frame (camera y 1.02, z 11.26, looking
              at y 0.05; desktop's is y 0.6, z 8.5), so its frame spans a different
              band of world space: y -4.4 to 4.5 at the mist, where desktop's spans
              -3.0 to 3.6.

              So mobile gets its own plane, scaled UNIFORMLY from desktop's tile
              (24x10 -> 32.5x13.5, both by 1.35) and placed lower. Uniform is the
              point: scaling height alone stretches the texture, and tiling it
              instead seams, because mist05 does not tile down Y.

              The placement is solved, not guessed. Desktop's overview frame covers
              the (risen) plane from 4% to 53% of its height: the dense base of the
              mist and the plumes above it. Mobile's plane is sized and placed so
              its overview frame covers the same 4% to 53%, which is what makes the
              mist read the same rather than merely be present. Measured in the
              running app (2026-10-09); an earlier solve, made for a mobile camera
              pulled much further back, left the bottom fifth of the mist under the
              frame.

              These follow the mobile overview camera in layout/mobile.json; if that
              is retuned substantially, re-solve against it.

              MIST_RISE then stretches that tile up from its bottom edge, which
              stays where the solve put it. This one is a deliberate stretch: the
              glow lives in the texture's lower half, so stretching Y is what makes
              the plumes climb higher, and soft mist hides the distortion. */}
          <MistyLayerStack
            y={(isCompactLayout ? -5.1 : -3.5) + ((isCompactLayout ? 13.5 : 10) * MIST_RISE) / 2}
            width={isCompactLayout ? 32.5 : 24}
            height={(isCompactLayout ? 13.5 : 10) * MIST_RISE}
            layers={3}         // Multiple layers for depth
            opacity={0.1}      // Semi-transparent
            drift={{ x: 0.002, y: 0.0 }}  // Gentle drift
            pulseAmp={0.007}   // Subtle pulsing
            pulseFreq={0.1}    // Slow pulse frequency
            renderOrder={3000} // UPDATED: Highest render order to be on top
          />

          {/* Environment used for reflections only. Memoized (StableEnvironment) so
              its layout effect doesn't clobber the smooth per-frame intro reveal on
              unrelated re-renders. Baseline/full value only; the reveal ramp is applied
              by UnifiedCameraController writing scene.environmentIntensity per-frame.
              The Scene-tab debug toggle (debug.envMapEnabled) forces it to 0 for A/B —
              a prop change that intentionally re-runs the effect. */}
          <StableEnvironment
            files={environmentProps.files || config?.environment?.hdri || hdriPathForTier('low')}
            rotation={config?.environment?.rotation || DEFAULT_ENV_ROTATION}
            intensity={config?.debug?.envMapEnabled === false ? 0 : (config?.environment?.intensity ?? 7.0)}
          />
          
          {effectsEnabled?.bloom && (
            <ExplosionBloomDriver bloomRef={explosionBloomRef} intensity={postProcessingConfig?.bloom?.intensity || 1.0} />
          )}
          {/* Post-processing effects (unchanged) */}
          <EffectComposer
            key={ios26 ? 'ios26-no-msaa' : `msaa-${msaaSamples}`}
            enabled={true}
            multisampling={ios26 ? 0 : msaaSamples}
            frameBufferType={ios26 ? UnsignedByteType : HalfFloatType}
          >
            {composerChildren}
          </EffectComposer>

          {/* Orbit controls - explicitly disabled to prevent camera conflicts */}
          {/* eslint-disable-next-line no-constant-binary-expression */}
          {false && !isMobile && (
            <OrbitControls
              makeDefault
              enabled={false}
              enableZoom={false}
              enablePan={false}
              enableRotate={false}
            />
          )}
        </Canvas>
      </div>

      {/* ADDED: External Debug Panels - Rendered outside Canvas */}
      {crystalSceneRef.current?.debugState && (
        <CrystalDebugPanels
          showCrystalDebug={debugData.showCrystalDebug}
          animationData={animationData}
          facetKeys={debugData.facetKeys}
          facetModels={[]} // Will be populated by the crystal scene
          facetRefs={{ current: crystalSceneRef.current.facetRefs || [] }}
          showWholeCrystal={debugData.showWholeCrystal}
          showFacets={debugData.showFacets}
          sphereVisible={debugData.sphereVisible}
          onForceShowFacets={debugData.debugMethods?.forceShowFacets}
          onForceShowWhole={debugData.debugMethods?.forceShowWhole}
          onInspectModels={debugData.debugMethods?.inspectModels}
          lastCrystalForm={debugData.lastCrystalForm}
          focusedSceneFacetKey={debugData.focusedSceneFacetKey}
          focusedProjectKey={debugData.focusedProjectKey}
          focusedFacetSlot={debugData.focusedFacetSlot}
        />
      )}
    </>
  );
});

export default Fixed3DCanvas;
