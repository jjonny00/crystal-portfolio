// src/App.jsx - UPDATED: Integration with V2 performance and loading system

import React, { useState, useCallback, useEffect, useLayoutEffect, useRef, useMemo, useSyncExternalStore } from 'react';
import './styles/scroll-snap.css';

// UPDATED: Import V2 systems
import { usePerformanceV2 } from './hooks/usePerformanceV2';
import {
  LOADER_COMPLETE_PULSE_MS,
  LOADER_OVERLAY_FADE_MS,
  LOADER_SCENE_REVEAL_DELAY_MS
} from './ui/LoaderV2';
import {
  forceSceneDone,
  getLoadProgress,
  setLoaderPresentation,
  subscribeLoadProgress,
} from './loader/loadProgress';
import { requestTieredDownloads } from './loader/sceneAssets';
import { releaseThreeCache, seedThreeCacheAll } from './loader/threeCache';
import { usePhoneGround } from './ui/phoneGround';

// Animation coordinator
import MasterAnimationCoordinator from './components/three/MasterAnimationCoordinator';
import { ANIMATION_CONFIG } from './hooks/useUnifiedAnimationController';
import { Euler, Quaternion, Vector3 } from 'three';

// Layout components
import ScrollablePortfolio from './components/layout/ScrollablePortfolio';
import Fixed3DCanvas from './components/layout/Fixed3DCanvas';

// UI components
import Navigation from './components/ui/Navigation';
import FacetMapNav from './components/facetMap/FacetMapNav';
import useFacetMapSelection from './components/facetMap/useFacetMapSelection';
import ControlsToggle from './components/ui/ControlsToggle';
import TabbedControlPanel from './components/ui/TabbedControlPanel';
import CrystalControls from './components/ui/CrystalControls';
import MaterialSelector from './components/ui/MaterialSelector';
import PostProcessingControls from './components/ui/PostProcessingControls';
import PerformanceControls from './components/ui/PerformanceControls';
import FpsDisplay, { PerformanceAlert } from './components/ui/FpsDisplay';
import VerticalEnergyLine from './components/ui/VerticalEnergyLine';
import NavScrim from './components/ui/NavScrim';
import './styles/legibility.css';
import './styles/glass-card.css';
import './styles/project-card.css';
import { clearBackdropInk, setBackdropInkSettled } from './legibility/backdropInk';

// Debug component
import PerformanceDebugPanel from './components/ui/PerformanceDebugPanel';

// Configuration and utilities
import * as defaultConfig from './crystalConfig';

// Case studies (lazy-loaded per project)
import CaseStudyOverlay, { OVERLAY_Z_INDEX, preloadCaseStudy } from './caseStudies/CaseStudyOverlay';
import ArtWallLayer from './artWall/ArtWallLayer';
import { backgroundColorForTone, foregroundColorForTone } from './caseStudies/system/caseStudyTheme';
import { CASE_STUDY_EXIT_MS, CASE_STUDY_RETURN_EXIT_MS, caseStudyOpaqueAtMs } from './caseStudies/transitionTiming';
import { keepCaseStudyExitChase } from './lib/projectRouteClock';
import { useAboutCopyReady } from './hooks/useAboutCopyReady';
import { PROJECT_ROUTES, RETROSPECTIVE_TO_DEVLOG_HOLD_MS } from './config/projectRouteTiming';
import { CATALOG_PROJECT } from './caseStudies/catalog/catalogProject';
import {
  DEVLOG_PROJECT_ID,
  LEARNING_TO_MAKE_GAMES,
  RETROSPECTIVE_ORIGINS,
  RETROSPECTIVE_SLUG,
  normalizeRetrospectiveOrigin,
  readArrivalOrigin,
} from './caseStudies/learning-to-make-games/learningToMakeGames';
import { getProjectByAnyKey, getProjectIdBySceneFacetKey } from './data/projects';

import { isMobileDevice } from './utils/isMobileDevice.js';
import {
  NAVIGATION_DESTINATIONS,
  createNavigationIntentRequester,
} from './navigation/navigationIntent';
import { parsePath, pathFor } from './navigation/routes';
import { routeToSectionId, useRouteSync } from './navigation/useRouteSync';
import { useDocumentHead } from './seo/useDocumentHead';
import { getPrerenderedScrollTop, removePrerenderedContent } from './seo/prerenderedContent';
import { ARRIVAL_EXIT_LABEL } from './caseStudies/system/caseStudyExit';
import { preloadFractureAssets } from './loader/preloadFractureAssets';
import { preloadOverlayImages } from './loader/preloadOverlayImages';
import { setProjectSectionsInFlow } from './navigation/projectSectionsFlow';
import { devShortcutsEnabled, setDevShortcutsRevealed } from './lib/devShortcuts';
import AccessibilityDialog from './keyboard/AccessibilityDialog';
import useSceneKeyboard, { findSectionLanding } from './keyboard/useSceneKeyboard';
import { focusWhenShown } from './keyboard/keyTargets';

const projectKeys = ['empathy', 'narrative', 'craft', 'system', 'leadership', 'exploration'];
const zoneKeys = ['intro', 'hero', 'overview', 'about'];

// How long the scene keeps rendering after a case study opens. It has to outlast
// the case study's colour wash — the crystal is visible through the layer until
// that is fully opaque, so freezing (and hiding) the canvas any earlier would
// blink it out mid-transition. Derived, not a second copy of the timing.
const SCENE_FREEZE_DELAY_MS = caseStudyOpaqueAtMs + 260;
// Home from a case study leaves the way Work does first, then carries on to the
// hero this long after: past the layer's fade, with the camera most of the way
// back out of the close-up (handleHomeClick).
const CASE_STUDY_HOME_HANDOFF_MS = 150;


// How the copy is kept legible over a scene that swings from near-black to
// blown-out. `adaptive` measures what the scene is doing behind each block and
// picks an ink that clears it; `difference` and `exclusion` blend the ink against
// the scene instead (both have a contrast hole where the backdrop sits near half
// the ink's value, which is what `adaptive` exists to avoid); `scrim` is the old
// treatment, a wash under the copy; `off` is none of them, for judging the rest
// against a bare scene. Cycled with L — see legibility.css and backdropInk.js.
const LEGIBILITY_MODES = ['adaptive', 'difference', 'exclusion', 'scrim', 'off'];

const toVecOrNull = (value) => (
  Array.isArray(value) && value.length === 3 && value.every((entry) => Number.isFinite(entry))
    ? [...value]
    : null
);

const vecChanged = (baseVec, nextVec) => {
  const base = toVecOrNull(baseVec);
  const next = toVecOrNull(nextVec);
  if (!base || !next) return false;
  return base.some((value, index) => value !== next[index]);
};


const getProjectRuntimeOverrides = (baseConfig, nextConfig) => {
  const overrides = {};

  projectKeys.forEach((project) => {
    if (vecChanged(baseConfig?.explodedPositions?.[project], nextConfig?.explodedPositions?.[project])) {
      overrides.explodedPositions = {
        ...(overrides.explodedPositions || {}),
        [project]: [...nextConfig.explodedPositions[project]]
      };
    }

    if (vecChanged(baseConfig?.facetRotationsEulerDeg?.[project], nextConfig?.facetRotationsEulerDeg?.[project])) {
      overrides.facetRotationsEulerDeg = {
        ...(overrides.facetRotationsEulerDeg || {}),
        [project]: [...nextConfig.facetRotationsEulerDeg[project]]
      };
    }

    if (vecChanged(
      baseConfig?.selectedFacetRotationsEulerDeg?.[project],
      nextConfig?.selectedFacetRotationsEulerDeg?.[project]
    )) {
      overrides.selectedFacetRotationsEulerDeg = {
        ...(overrides.selectedFacetRotationsEulerDeg || {}),
        [project]: [...nextConfig.selectedFacetRotationsEulerDeg[project]]
      };
    }
  });

  return overrides;
};

const getCameraRuntimeOverrides = (baseConfig, nextConfig) => {
  const overrides = {};

  zoneKeys.forEach((zone) => {
    if (vecChanged(baseConfig?.cameraPositions?.[zone], nextConfig?.cameraPositions?.[zone])) {
      overrides.positions = {
        ...(overrides.positions || {}),
        [zone]: [...nextConfig.cameraPositions[zone]]
      };
    }
  });

  projectKeys.forEach((project) => {
    if (vecChanged(baseConfig?.cameraPositions?.projects?.[project], nextConfig?.cameraPositions?.projects?.[project])) {
      overrides.positions = {
        ...(overrides.positions || {}),
        projects: {
          ...(overrides.positions?.projects || {}),
          [project]: [...nextConfig.cameraPositions.projects[project]]
        }
      };
    }
  });

  zoneKeys.forEach((zone) => {
    if (vecChanged(baseConfig?.cameraTargets?.[zone], nextConfig?.cameraTargets?.[zone])) {
      overrides.targets = {
        ...(overrides.targets || {}),
        [zone]: [...nextConfig.cameraTargets[zone]]
      };
    }
  });

  projectKeys.forEach((project) => {
    if (vecChanged(baseConfig?.cameraTargets?.projects?.[project], nextConfig?.cameraTargets?.projects?.[project])) {
      overrides.targets = {
        ...(overrides.targets || {}),
        projects: {
          ...(overrides.targets?.projects || {}),
          [project]: [...nextConfig.cameraTargets.projects[project]]
        }
      };
    }
  });

  ['position', 'target'].forEach((offsetKey) => {
    if (vecChanged(baseConfig?.cameraOffsets?.global?.[offsetKey], nextConfig?.cameraOffsets?.global?.[offsetKey])) {
      overrides.offsets = {
        ...(overrides.offsets || {}),
        global: {
          ...(overrides.offsets?.global || {}),
          [offsetKey]: [...nextConfig.cameraOffsets.global[offsetKey]]
        }
      };
    }
  });

  zoneKeys.forEach((zone) => {
    ['position', 'target'].forEach((offsetKey) => {
      if (vecChanged(baseConfig?.cameraOffsets?.zones?.[zone]?.[offsetKey], nextConfig?.cameraOffsets?.zones?.[zone]?.[offsetKey])) {
        overrides.offsets = {
          ...(overrides.offsets || {}),
          zones: {
            ...(overrides.offsets?.zones || {}),
            [zone]: {
              ...(overrides.offsets?.zones?.[zone] || {}),
              [offsetKey]: [...nextConfig.cameraOffsets.zones[zone][offsetKey]]
            }
          }
        };
      }
    });
  });

  projectKeys.forEach((project) => {
    ['position', 'target'].forEach((offsetKey) => {
      if (vecChanged(baseConfig?.cameraOffsets?.projects?.[project]?.[offsetKey], nextConfig?.cameraOffsets?.projects?.[project]?.[offsetKey])) {
        overrides.offsets = {
          ...(overrides.offsets || {}),
          projects: {
            ...(overrides.offsets?.projects || {}),
            [project]: {
              ...(overrides.offsets?.projects?.[project] || {}),
              [offsetKey]: [...nextConfig.cameraOffsets.projects[project][offsetKey]]
            }
          }
        };
      }
    });
  });

  // Debug-panel edits to the per-project selected/case-study cameras, kept per
  // device branch so Fixed3DCanvas only applies the branch its layout is using.
  Object.keys(baseConfig?.projectCameraSettings || {}).forEach((projectId) => {
    ['desktop', 'mobile'].forEach((device) => {
      ['selected', 'caseStudy'].forEach((mode) => {
        ['position', 'target', 'facetRotation'].forEach((field) => {
          const nextVec = nextConfig?.projectCameraSettings?.[projectId]?.[device]?.[mode]?.[field];
          if (!vecChanged(baseConfig.projectCameraSettings[projectId]?.[device]?.[mode]?.[field], nextVec)) return;
          const projectOverrides = overrides.projectCameraSettings?.[projectId] || {};
          overrides.projectCameraSettings = {
            ...(overrides.projectCameraSettings || {}),
            [projectId]: {
              ...projectOverrides,
              [device]: {
                ...(projectOverrides[device] || {}),
                [mode]: {
                  ...(projectOverrides[device]?.[mode] || {}),
                  [field]: [...nextVec]
                }
              }
            }
          };
        });
      });
    });
  });

  return overrides;
};

// Convert UI config into animation config
const buildAnimationConfig = (uiConfig) => {
  const toVec = (arr) => new Vector3(...arr);
  const sumVec = (...arrs) =>
    arrs.reduce((acc, arr) => acc.add(new Vector3(...(arr ?? [0, 0, 0]))), new Vector3(0, 0, 0));
  const toQuatFromEulerDeg = (eulerDeg, fallback) => {
    if (!Array.isArray(eulerDeg)) return fallback.clone();
    const [x = 0, y = 0, z = 0] = eulerDeg;
    const euler = new Euler(
      x * (Math.PI / 180),
      y * (Math.PI / 180),
      z * (Math.PI / 180),
      'XYZ'
    );
    return new Quaternion().setFromEuler(euler);
  };
  if (!uiConfig?.cameraPositions) return ANIMATION_CONFIG;

  const globalOffsets = uiConfig.cameraOffsets?.global;
  const zoneOffsets = uiConfig.cameraOffsets?.zones;
  const projectOffsets = uiConfig.cameraOffsets?.projects;
  const cameraTargets = uiConfig.cameraTargets;

  return {
    ...ANIMATION_CONFIG,
    facetRotationsEulerDeg: uiConfig.facetRotationsEulerDeg ?? ANIMATION_CONFIG.facetRotationsEulerDeg ?? {},
    camera: {
      intro: {
        ...(ANIMATION_CONFIG.camera.intro || ANIMATION_CONFIG.camera.hero),
        position: toVec(uiConfig.cameraPositions.intro ?? uiConfig.cameraPositions.hero),
        target: toVec(cameraTargets?.intro ?? ANIMATION_CONFIG.camera.intro?.target?.toArray?.() ?? ANIMATION_CONFIG.camera.hero.target.toArray()),
        offsetPosition: sumVec(globalOffsets?.position, zoneOffsets?.intro?.position),
        offsetTarget: sumVec(globalOffsets?.target, zoneOffsets?.intro?.target)
      },
      hero: {
        ...ANIMATION_CONFIG.camera.hero,
        position: toVec(uiConfig.cameraPositions.hero),
        target: toVec(cameraTargets?.hero ?? ANIMATION_CONFIG.camera.hero.target.toArray()),
        offsetPosition: sumVec(globalOffsets?.position, zoneOffsets?.hero?.position),
        offsetTarget: sumVec(globalOffsets?.target, zoneOffsets?.hero?.target)
      },
      overview: {
        ...ANIMATION_CONFIG.camera.overview,
        position: toVec(uiConfig.cameraPositions.overview),
        target: toVec(cameraTargets?.overview ?? ANIMATION_CONFIG.camera.overview.target.toArray()),
        offsetPosition: sumVec(globalOffsets?.position, zoneOffsets?.overview?.position),
        offsetTarget: sumVec(globalOffsets?.target, zoneOffsets?.overview?.target)
      },
      about: {
        ...ANIMATION_CONFIG.camera.about,
        position: toVec(uiConfig.cameraPositions.about),
        target: toVec(cameraTargets?.about ?? ANIMATION_CONFIG.camera.about.target.toArray()),
        offsetPosition: sumVec(globalOffsets?.position, zoneOffsets?.about?.position),
        offsetTarget: sumVec(globalOffsets?.target, zoneOffsets?.about?.target)
      },
      projects: {
        empathy: {
          ...ANIMATION_CONFIG.camera.projects.empathy,
          position: toVec(uiConfig.cameraPositions.projects.empathy),
          target: toVec(cameraTargets?.projects?.empathy ?? ANIMATION_CONFIG.camera.projects.empathy.target.toArray()),
          offsetPosition: sumVec(globalOffsets?.position, projectOffsets?.empathy?.position),
          offsetTarget: sumVec(globalOffsets?.target, projectOffsets?.empathy?.target)
        },
        narrative: {
          ...ANIMATION_CONFIG.camera.projects.narrative,
          position: toVec(uiConfig.cameraPositions.projects.narrative),
          target: toVec(cameraTargets?.projects?.narrative ?? ANIMATION_CONFIG.camera.projects.narrative.target.toArray()),
          offsetPosition: sumVec(globalOffsets?.position, projectOffsets?.narrative?.position),
          offsetTarget: sumVec(globalOffsets?.target, projectOffsets?.narrative?.target)
        },
        craft: {
          ...ANIMATION_CONFIG.camera.projects.craft,
          position: toVec(uiConfig.cameraPositions.projects.craft),
          target: toVec(cameraTargets?.projects?.craft ?? ANIMATION_CONFIG.camera.projects.craft.target.toArray()),
          offsetPosition: sumVec(globalOffsets?.position, projectOffsets?.craft?.position),
          offsetTarget: sumVec(globalOffsets?.target, projectOffsets?.craft?.target)
        },
        system: {
          ...ANIMATION_CONFIG.camera.projects.system,
          position: toVec(uiConfig.cameraPositions.projects.system),
          target: toVec(cameraTargets?.projects?.system ?? ANIMATION_CONFIG.camera.projects.system.target.toArray()),
          offsetPosition: sumVec(globalOffsets?.position, projectOffsets?.system?.position),
          offsetTarget: sumVec(globalOffsets?.target, projectOffsets?.system?.target)
        },
        leadership: {
          ...ANIMATION_CONFIG.camera.projects.leadership,
          position: toVec(uiConfig.cameraPositions.projects.leadership),
          target: toVec(
            cameraTargets?.projects?.leadership ?? ANIMATION_CONFIG.camera.projects.leadership.target.toArray()
          ),
          offsetPosition: sumVec(globalOffsets?.position, projectOffsets?.leadership?.position),
          offsetTarget: sumVec(globalOffsets?.target, projectOffsets?.leadership?.target)
        },
        exploration: {
          ...ANIMATION_CONFIG.camera.projects.exploration,
          position: toVec(uiConfig.cameraPositions.projects.exploration),
          target: toVec(
            cameraTargets?.projects?.exploration ?? ANIMATION_CONFIG.camera.projects.exploration.target.toArray()
          ),
          offsetPosition: sumVec(globalOffsets?.position, projectOffsets?.exploration?.position),
          offsetTarget: sumVec(globalOffsets?.target, projectOffsets?.exploration?.target)
        }
      }
    },
    crystal: {
      ...ANIMATION_CONFIG.crystal,
      explodedPositions: {
        empathy: toVec(
          uiConfig.explodedPositions?.empathy ?? ANIMATION_CONFIG.crystal.explodedPositions.empathy.toArray()
        ),
        narrative: toVec(
          uiConfig.explodedPositions?.narrative ?? ANIMATION_CONFIG.crystal.explodedPositions.narrative.toArray()
        ),
        craft: toVec(
          uiConfig.explodedPositions?.craft ?? ANIMATION_CONFIG.crystal.explodedPositions.craft.toArray()
        ),
        system: toVec(
          uiConfig.explodedPositions?.system ?? ANIMATION_CONFIG.crystal.explodedPositions.system.toArray()
        ),
        leadership: toVec(
          uiConfig.explodedPositions?.leadership ?? ANIMATION_CONFIG.crystal.explodedPositions.leadership.toArray()
        ),
        exploration: toVec(
          uiConfig.explodedPositions?.exploration ?? ANIMATION_CONFIG.crystal.explodedPositions.exploration.toArray()
        )
      },
      explodedRotations: {
        empathy: toQuatFromEulerDeg(
          uiConfig.facetRotationsEulerDeg?.empathy,
          ANIMATION_CONFIG.crystal.explodedRotations.empathy
        ),
        narrative: toQuatFromEulerDeg(
          uiConfig.facetRotationsEulerDeg?.narrative,
          ANIMATION_CONFIG.crystal.explodedRotations.narrative
        ),
        craft: toQuatFromEulerDeg(
          uiConfig.facetRotationsEulerDeg?.craft,
          ANIMATION_CONFIG.crystal.explodedRotations.craft
        ),
        system: toQuatFromEulerDeg(
          uiConfig.facetRotationsEulerDeg?.system,
          ANIMATION_CONFIG.crystal.explodedRotations.system
        ),
        leadership: toQuatFromEulerDeg(
          uiConfig.facetRotationsEulerDeg?.leadership,
          ANIMATION_CONFIG.crystal.explodedRotations.leadership
        ),
        exploration: toQuatFromEulerDeg(
          uiConfig.facetRotationsEulerDeg?.exploration,
          ANIMATION_CONFIG.crystal.explodedRotations.exploration
        )
      }
    },
    timing: {
      ...(ANIMATION_CONFIG.timing || {}),
      ...(uiConfig.timing || {}),
      camera: {
        ...(ANIMATION_CONFIG.timing?.camera || {}),
        ...(uiConfig.timing?.camera || {}),
      },
      heroOverviewRuntime: {
        ...(ANIMATION_CONFIG.timing?.heroOverviewRuntime || {}),
        ...(uiConfig.timing?.heroOverviewRuntime || {}),
      },
    },
  };
};


const LOADER_EXIT_FADE_MS = LOADER_SCENE_REVEAL_DELAY_MS + LOADER_OVERLAY_FADE_MS;
// The loader's fade, which the phone ground's first move matches (usePhoneGround).
const PHONE_GROUND_HANDOFF = { delayMs: LOADER_SCENE_REVEAL_DELAY_MS, durationMs: LOADER_OVERLAY_FADE_MS };

function App() {
  // ========================================
  // Arrival: which URL the reader came in on
  // ========================================
  // Read once. /work/<slug> with a case study opens it straight away, readable
  // while the scene loads behind it (the "fast path"); /about, /work and a
  // project without a case study wait for the loader as usual, then land in place
  // without the intro. An unknown path is the hero (the host serves those a 404
  // page of its own; this only covers a dev server).
  const [initialRoute] = useState(
    () => parsePath(window.location.pathname) || parsePath('/')
  );
  const caseStudyDeepLink = initialRoute.destination === NAVIGATION_DESTINATIONS.CASE_STUDY;
  // /about/comics: the art wall, prerendered and on screen from the first paint,
  // with the scene loading behind it onto About (the same fast path).
  const artWallDeepLink = Boolean(initialRoute.artWall);
  // /about/learning-to-make-games: the same, for Learning to Make Games.
  const retrospectiveDeepLink = Boolean(initialRoute.retrospective);
  // Where the scene lands once it is up. Cleared when used.
  const pendingLandingRef = useRef(
    initialRoute.destination === NAVIGATION_DESTINATIONS.HERO ? null : initialRoute
  );
  // Where the reader will be once the scene is up: the arrival route, until
  // they navigate somewhere else first (the case-study fast path lets them, nav
  // clicks included, long before the scene exists). Drives the address bar and
  // the section the content layer mounts on; pendingLandingRef is the same
  // destination for the landing itself.
  const [preSceneRoute, setPreSceneRoute] = useState(initialRoute);
  const queueLanding = useCallback((route) => {
    pendingLandingRef.current = route.destination === NAVIGATION_DESTINATIONS.HERO ? null : route;
    setPreSceneRoute(route);
  }, []);
  // Read by handlers created before sceneMounted is known (requestNavigationIntent).
  const sceneMountedRef = useRef(false);

  // ========================================
  // UPDATED: V2 Performance and Asset Loading System
  // ========================================
  // The scene mounts behind the loader once its files are in and the device test
  // has picked a tier; the loader's last ring then follows it getting ready
  // (src/loader/loadProgress.js), and the loader hands off once it is.
  const [sceneRequested, setSceneRequested] = useState(false);
  const [exitLoader, setExitLoader] = useState(false);
  const [showLoader, setShowLoader] = useState(true);
  // The camera's intro and the hero copy wait behind the loader until the hand-off,
  // so they play as it uncovers the scene rather than out of sight while the scene
  // is being prepared.
  const [introReleased, setIntroReleased] = useState(false);
  // Only the two flags App acts on: subscribing to the whole store would re-render
  // the app on every chunk of every download.
  const sceneDone = useSyncExternalStore(subscribeLoadProgress, () => getLoadProgress().scene.done);
  const loadComplete = useSyncExternalStore(subscribeLoadProgress, () => getLoadProgress().complete);
  // The fracture textures the scene samples (bytes from the boot downloads).
  const [fractureReady, setFractureReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    preloadFractureAssets()
      .catch(() => {})
      .finally(() => { if (!cancelled) setFractureReady(true); });
    return () => { cancelled = true; };
  }, []);
  const loaderHideTimeoutRef = useRef(null);
  const loaderStartFadeTimeoutRef = useRef(null);
  const loaderRevealTimeoutRef = useRef(null);
  // Progress is now provided directly by hooks

  // UPDATED: Use V2 performance hook
  const {
    profile: performanceProfile,
    tier: performanceTier,
    isReady: performanceReady,
    error: performanceError,
    testResults,
    testStatus,
    updateProfile,
    forceRetest,
    clearCache,
    debugInfo
  } = usePerformanceV2();

  // The device test has settled the tier, so the tier's files can be requested
  // (a returning visitor's started at boot). Once every file is in, hand the bytes
  // to three's loaders and mount the scene behind the loader.
  const [sceneAssetUrls, setSceneAssetUrls] = useState(null);
  useEffect(() => {
    if (!performanceReady || !performanceProfile || sceneAssetUrls) return;
    setSceneAssetUrls(requestTieredDownloads(performanceProfile));
  }, [performanceReady, performanceProfile, sceneAssetUrls]);

  useEffect(() => {
    if (!sceneAssetUrls || !fractureReady || sceneRequested) return;
    let cancelled = false;
    // Resolves once every file is downloaded and handed to three.
    seedThreeCacheAll(sceneAssetUrls).then(() => {
      if (!cancelled) setSceneRequested(true);
    });
    return () => { cancelled = true; };
  }, [sceneAssetUrls, fractureReady, sceneRequested]);

  // The scene reports its own preparation (markScenePrep). Should a step never
  // report — a load error, a tier without some effect — don't hold the loader up
  // indefinitely: the scene is mounted and rendering by now either way.
  useEffect(() => {
    if (!sceneRequested || sceneDone) return undefined;
    const timeoutId = setTimeout(() => {
      if (import.meta.env.DEV) console.warn('[loader] scene preparation timed out; handing off anyway');
      forceSceneDone();
    }, 20000);
    return () => clearTimeout(timeoutId);
  }, [sceneRequested, sceneDone]);

  // Prepared: stop caching files for three, and start on the facet artwork, which
  // isn't needed until a project is focused.
  useEffect(() => {
    if (!sceneDone) return;
    releaseThreeCache();
    preloadOverlayImages();
  }, [sceneDone]);

  // Track when GLTF models have loaded via Fixed3DCanvas
  const fixedCanvasRef = useRef();
  
  // Basic state hooks
  const [hideAllUI, setHideAllUI] = useState(false);
  // How the copy is kept legible over the scene. L cycles the four treatments so
  // they can be compared on the same frame, which is the only way to judge them.
  const [legibilityMode, setLegibilityMode] = useState(LEGIBILITY_MODES[0]);
  const blendMode = legibilityMode === 'difference' || legibilityMode === 'exclusion';
  // Whether the development affordances are on screen: the Hide UI button, the
  // FPS counter and its performance alert, the settings gear and its panel, and
  // the keyboard-shortcuts launcher. Off by default so the site presents clean;
  // revealed by the corner tap target below. The single-letter shortcuts (U, P,
  // L, K, A, C) answer in a dev build, and in production only once this is
  // revealed: live for every reader they were a WCAG 2.1.4 failure
  // (lib/devShortcuts.js).
  const [devUiRevealed, setDevUiRevealed] = useState(false);
  useEffect(() => {
    setDevShortcutsRevealed(devUiRevealed);
  }, [devUiRevealed]);
  // Which top-nav item is highlighted, derived from the current scroll zone.
  const [activeNavLabel, setActiveNavLabel] = useState(null);
  // The section the scrollable content has settled on. Drives the About scrim so
  // it stays in sync with the section content on both scroll and nav clicks.
  const [settledSection, setSettledSection] = useState(() => routeToSectionId(initialRoute));
  // On phones the page and corner colour follows the section
  // (src/ui/phoneGround.js). Held at the loader's colour until the hand-off — on
  // any arrival, and again on a Restart — then eased into the section over the
  // loader's own fade, so the corners and Safari's bars arrive as it leaves.
  usePhoneGround({
    released: exitLoader,
    settledSection,
    handoff: PHONE_GROUND_HANDOFF,
  });
  // About's copy, its scrim and the nav's blur over it come in together, as the
  // camera settles into About's orbit rather than as the scroll lands.
  const aboutReady = useAboutCopyReady(exitLoader && settledSection === 'about');
  const [perfDebug, setPerfDebug] = useState(false);
  const [snapSpeed, setSnapSpeed] = useState('medium');
  const [config, setConfig] = useState({
    ...defaultConfig,
    timing: {
      ...defaultConfig.timing,
      camera: {
        ...defaultConfig.timing.camera,
        facetZoomDuration: 1000,
        facetReturnDuration: 1200
      }
    }
  });
  const [animationConfig, setAnimationConfig] = useState(buildAnimationConfig(defaultConfig));
  const [cameraRuntimeOverrides, setCameraRuntimeOverrides] = useState({});
  const [projectRuntimeOverrides, setProjectRuntimeOverrides] = useState({});
  const [sceneRestartToken, setSceneRestartToken] = useState(0);
  const [materialVariant, setMaterialVariant] = useState('default');
  const [showUI, setShowUI] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  // The control panel mounts the first time it's opened and then stays mounted,
  // so hiding it (the gear, Hide UI / U, or the dev reveal button) keeps its
  // tab, open sections and slider values for the next open instead of resetting.
  const controlPanelVisible = devUiRevealed && !hideAllUI && showUI;
  const [controlPanelMounted, setControlPanelMounted] = useState(false);
  if (controlPanelVisible && !controlPanelMounted) setControlPanelMounted(true);
  const [effectsEnabled, setEffectsEnabled] = useState({
    bloom: true,
    chromaticAberration: true,
    noise: true,
    vignette: true,
    lensDirt: true,
    toneMapping: true
  });
  const [postProcessingConfig, setPostProcessingConfig] = useState(config.postProcessing);
  const [viewMode, setViewMode] = useState(caseStudyDeepLink ? 'caseStudy' : 'overview');
  const [activeProjectId, setActiveProjectId] = useState(
    caseStudyDeepLink ? initialRoute.projectId : null
  );
  // The page within the open case study: a devlog entry ('devlog/<slug>'), or
  // null for the case study itself (the devlog's archive). Set on open, moved by
  // the case study's own links and by Back/Forward; it outlives a close, so the
  // layer does not change page while it fades.
  const [caseStudySubpath, setCaseStudySubpath] = useState(
    caseStudyDeepLink ? initialRoute.subpath ?? null : null
  );
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  // Case study overlay: the project whose case study is (or would be) open.
  const activeProject = useMemo(
    () => (activeProjectId ? getProjectByAnyKey(activeProjectId) : null),
    [activeProjectId]
  );
  const caseStudyOpen = viewMode === 'caseStudy';
  // The catalogue rides this same overlay rather than mounting a second one, so
  // there is only ever one full-screen layer, one scroll owner, one freeze rule.
  const [catalogOpen, setCatalogOpen] = useState(false);
  const overlayProject = catalogOpen ? CATALOG_PROJECT : activeProject;
  const overlayOpen = catalogOpen || caseStudyOpen;

  // The art wall (src/artWall): a layer of its own over About, outside
  // viewMode. Every nav destination closes it, as it does a case study.
  const [artWallOpen, setArtWallOpen] = useState(artWallDeepLink);
  const openArtWall = useCallback(() => setArtWallOpen(true), []);
  const closeArtWall = useCallback(() => setArtWallOpen(false), []);

  // Learning to Make Games (src/caseStudies/learning-to-make-games): a
  // case-study layer of its own, over About or over the devlog's case study,
  // which stays open (and inert) underneath it. Not a project and outside
  // viewMode; every nav destination closes it. `origin` is where it was opened
  // from, which its Back returns to.
  const [retrospectiveOpen, setRetrospectiveOpen] = useState(retrospectiveDeepLink);
  const [retrospectiveOrigin, setRetrospectiveOrigin] = useState(() =>
    retrospectiveDeepLink ? readArrivalOrigin() : RETROSPECTIVE_ORIGINS.ABOUT
  );
  const openRetrospective = useCallback((origin) => {
    setRetrospectiveOrigin(normalizeRetrospectiveOrigin(origin));
    setRetrospectiveOpen(true);
  }, []);
  const closeRetrospective = useCallback(() => setRetrospectiveOpen(false), []);
  const [retrospectiveNavTone, setRetrospectiveNavTone] = useState(null);
  // Tone of the case-study section currently under the fixed top nav; null once
  // the overlay has finished fading out. Driven by the overlay rather than by
  // `caseStudyOpen` so the nav keeps its case-study colour through the exit.
  const [caseStudyNavTone, setCaseStudyNavTone] = useState(null);
  // Learning to Make Games, when up, is the top layer, so its tone wins.
  const navTone = retrospectiveNavTone || caseStudyNavTone;
  const navColors = retrospectiveNavTone
    ? LEARNING_TO_MAKE_GAMES.caseStudyColors
    : overlayProject?.caseStudyColors;
  const navColor = navTone ? foregroundColorForTone(navTone, navColors) : null;
  // The active nav item sits on a pill in navColor, so its label takes the
  // section's own background.
  const navActiveInk = navTone ? backgroundColorForTone(navTone, navColors) : null;

  // The facet map (components/facetMap): which project it marks, derived from
  // the state above rather than tracked on its own.
  const facetMapSelection = useFacetMapSelection({
    viewMode,
    activeProjectId,
    settledSection,
    revealed: exitLoader,
    suppressed: hideAllUI || catalogOpen || retrospectiveOpen,
  });

  // Leaving a case study returns to the project view it was opened from; the
  // scroll position, crystal state, and camera underneath are untouched.
  const closeCaseStudy = useCallback(() => {
    setViewMode((prev) => (prev === 'caseStudy' ? 'project' : prev));
  }, []);

  // How long the layer takes to fade as it closes. Its own way out ("Close case
  // study") hands over to the camera settling back on the fragment and fades
  // a little longer; the nav's ways out keep the quick fade.
  const [overlayExitMs, setOverlayExitMs] = useState(CASE_STUDY_EXIT_MS);

  // Whichever layer is up. The catalogue is not part of viewMode, so it needs
  // clearing separately.
  const closeOverlay = useCallback(() => {
    setOverlayExitMs(CASE_STUDY_RETURN_EXIT_MS);
    setCatalogOpen(false);
    closeCaseStudy();
  }, [closeCaseStudy]);

  // Freeze-frame the 3D scene while a case study covers it. Where the crystal is
  // hidden behind opaque content, rendering it is pure waste — and a case study
  // is exactly where the browser needs its budget for images, scrolling, and the
  // lightbox. It stops on a finished frame and resumes from the same one (see
  // SceneFreezeGuard in Fixed3DCanvas for how the clock stays continuous).
  //
  // Two conditions have to hold. The entrance must have finished covering the
  // scene, and no on-screen section may be showing the scene through itself —
  // the overlay reports that second one, since a section can opt out of painting
  // a background entirely.
  const [caseStudyEntranceSettled, setCaseStudyEntranceSettled] = useState(false);
  const [caseStudySceneNeeded, setCaseStudySceneNeeded] = useState(false);
  // The art wall is opaque throughout, so it only has to finish fading in.
  const [artWallCovering, setArtWallCovering] = useState(false);
  useEffect(() => {
    if (!artWallOpen) {
      setArtWallCovering(false);
      return undefined;
    }
    const timeoutId = setTimeout(() => setArtWallCovering(true), 420);
    return () => clearTimeout(timeoutId);
  }, [artWallOpen]);
  // Learning to Make Games paints its own ground throughout, so the same.
  const [retrospectiveCovering, setRetrospectiveCovering] = useState(false);
  useEffect(() => {
    if (!retrospectiveOpen) {
      setRetrospectiveCovering(false);
      return undefined;
    }
    const timeoutId = setTimeout(() => setRetrospectiveCovering(true), SCENE_FREEZE_DELAY_MS);
    return () => clearTimeout(timeoutId);
  }, [retrospectiveOpen]);
  const sceneFrozen =
    (overlayOpen && caseStudyEntranceSettled && !caseStudySceneNeeded) ||
    artWallCovering ||
    retrospectiveCovering;

  useEffect(() => {
    if (!overlayOpen) {
      setCaseStudyEntranceSettled(false);
      return undefined;
    }
    const timeoutId = setTimeout(
      () => setCaseStudyEntranceSettled(true),
      SCENE_FREEZE_DELAY_MS
    );
    return () => clearTimeout(timeoutId);
  }, [overlayOpen]);

  // Initialize effects from the detected device profile
  useEffect(() => {
    if (performanceProfile?.postProcessing) {
      // Apply unified noise and vignette settings regardless of profile.
      // Bloom + CA come from the profile (enabled on every tier). Noise, the
      // vignette (EdgeVignette, values in crystalConfig.postProcessing.vignette)
      // and the lens dirt (LensDirt, crystalConfig.postProcessing.lensDirt) are on
      // for every tier; the profiles don't carry flags for them.
      const unifiedEffects = {
        ...performanceProfile.postProcessing,
        noise: true,        // Always enabled
        vignette: true,     // Always enabled
        lensDirt: true,     // Always enabled
        toneMapping: true   // Always enabled
      };

      setEffectsEnabled(unifiedEffects);

      // Apply unified configuration values
      setPostProcessingConfig({
        ...performanceProfile.postProcessing,
        noise: { opacity: 0.15 },      // Unified value
        vignette: { ...defaultConfig.postProcessing.vignette },   // Unified values
        lensDirt: { ...defaultConfig.postProcessing.lensDirt, ...performanceProfile.lensDirt }, // Per-tier overrides
        toneMapping: { ...defaultConfig.postProcessing.toneMapping } // Unified values
      });
    }
  }, [performanceProfile]);


  const beginLoaderFadeOut = useCallback((onReveal = null) => {
    setExitLoader(true);

    if (loaderHideTimeoutRef.current) {
      clearTimeout(loaderHideTimeoutRef.current);
    }
    if (loaderRevealTimeoutRef.current) {
      clearTimeout(loaderRevealTimeoutRef.current);
    }

    if (onReveal) {
      loaderRevealTimeoutRef.current = setTimeout(() => {
        loaderRevealTimeoutRef.current = null;
        onReveal();
      }, LOADER_SCENE_REVEAL_DELAY_MS);
    }

    loaderHideTimeoutRef.current = setTimeout(() => {
      setShowLoader(false);
      loaderHideTimeoutRef.current = null;
    }, LOADER_EXIT_FADE_MS);
  }, []);

  // Two different questions, and they disagree on a tablet.
  //
  // isMobileDevice() asks what the hardware is — a UA and touch test, which an
  // iPad answers yes to at any window size (iPadOS reports itself as a Mac, so
  // there is an explicit Mac-plus-touch branch for it). That is the right question
  // for the canvas, which cares about input and GPU budget.
  const isMobile = isMobileDevice();

  // ========================================
  // Hand-off: every ring full
  // ========================================
  // The last third of the diamond finishes filling first (LOADER_COMPLETE_PULSE_MS),
  // then the loader fades and, as it starts to uncover the scene, the intro is let
  // go. Once only: a debug Restart reuses the loader fade with its own timing.
  const handoffStartedRef = useRef(false);
  useEffect(() => {
    if (!loadComplete || handoffStartedRef.current) return undefined;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timeoutId = setTimeout(() => {
      handoffStartedRef.current = true;
      beginLoaderFadeOut(() => setIntroReleased(true));
    }, reducedMotion ? 0 : LOADER_COMPLETE_PULSE_MS);
    return () => clearTimeout(timeoutId);
  }, [loadComplete, beginLoaderFadeOut]);

  useEffect(() => () => {
    if (loaderHideTimeoutRef.current) {
      clearTimeout(loaderHideTimeoutRef.current);
      loaderHideTimeoutRef.current = null;
    }
    if (loaderStartFadeTimeoutRef.current) {
      clearTimeout(loaderStartFadeTimeoutRef.current);
      loaderStartFadeTimeoutRef.current = null;
    }
    if (loaderRevealTimeoutRef.current) {
      clearTimeout(loaderRevealTimeoutRef.current);
      loaderRevealTimeoutRef.current = null;
    }
  }, []);

  // ========================================
  // Enhanced callbacks with better logging
  // ========================================

  const handleSnapSpeedChange = useCallback((speed) => {
    if (import.meta.env.DEV) console.log('🎯 Changing snap speed to:', speed);
    setSnapSpeed(speed);
  }, []);

  const handleAnimationStateChange = useCallback((newState, prevState) => {
    if (import.meta.env.DEV) {
      console.log('🎬 Animation state change:', { prev: prevState, new: newState });
    }

    // Keep the top-nav highlight in sync with the section the user is actually in.
    // The controller passes its full animationState object; map its zone to a label.
    const zone = newState?.zoneInfo?.zone ?? newState?.state;
    let label = null;
    if (zone === 'overview' || zone === 'projects' || zone === 'project_focused') {
      label = 'WORK';
    } else if (zone === 'about') {
      label = 'ABOUT';
    }
    setActiveNavLabel(label);
  }, []);

  const scrollToSection = useCallback((sectionId, behavior = 'smooth') => {
    const target = document.getElementById(sectionId);
    if (!target) return;

    const scrollContainer = document.querySelector('.scroll-container');
    if (scrollContainer) {
      if (behavior === 'auto') {
        // Force a TRULY instant jump. The container has CSS scroll-behavior:smooth,
        // which makes even `scrollTop = ...` animate — that animation traverses every
        // snap-mandatory section, firing intermediate zone transitions that fight the
        // directSelectZone override (the "conflicting jumping") and snap-latches on an
        // adjacent section. `behavior: 'instant'` overrides the CSS and lands directly.
        scrollContainer.scrollTo({ top: target.offsetTop, behavior: 'instant' });
      } else {
        scrollContainer.scrollTo({ top: target.offsetTop, behavior });
      }
      return;
    }

    target.scrollIntoView({ behavior, block: 'start' });
  }, []);

  const requestNavigationIntent = useMemo(() => createNavigationIntentRequester({
    onDestinationChange: (nextDestination) => {
      if (!import.meta.env.DEV) return;
      console.log('[navigation-intent] destination', nextDestination);
    },
    onIntent: (intent) => {
      // Before the scene exists (a nav click from a deep-linked case study while
      // it loads) there is nothing to fly or scroll yet. Queue the destination
      // instead, so the scene lands where the reader asked to go rather than on
      // the case study's project it was arriving for.
      if (!sceneMountedRef.current) {
        queueLanding(parsePath(pathFor(intent.destination, intent.projectId)) || parsePath('/'));
        return;
      }

      // Hero ↔ Overview: drive the REAL scroll-driven transition rather than the
      // imperative directSelectZone override. A smooth scroll (the container's
      // default behavior) crosses the zone boundary gradually, which is exactly
      // what fires handleZoneTransition + the hero→overview explosion runtime. By
      // routing the click through the same scroll pipeline, clicking "Work" /
      // "Jon Shaw" runs identical code to scrolling — there is only one version
      // of the transition, so effects can't double-fire or drift.
      if (intent.destination === NAVIGATION_DESTINATIONS.HERO) {
        const scrollContainer = document.querySelector('.scroll-container');
        // Anywhere past the overview: a project or About (the sections after
        // the overview depend on whether the project sections are in the scroll).
        const overviewEl = document.getElementById('overview');
        const comingUpFromFar = Boolean(
          scrollContainer && overviewEl && scrollContainer.scrollTop >= overviewEl.offsetTop + overviewEl.offsetHeight - 1
        );
        if (comingUpFromFar) {
          // From projects/about: clear overrides and set the hero state directly,
          // then jump immediately, so the camera flies straight to hero. (A smooth
          // scroll up across scroll-snap-mandatory sections latched on the last
          // project — "Jon Shaw" from About never reached hero.)
          fixedCanvasRef.current?.directSelectZone?.('hero');
          scrollToSection('hero', 'auto');
        } else {
          // From overview (adjacent): smooth scroll so the overview→hero reform
          // cinematic plays via the gradual boundary crossing.
          scrollToSection('hero', 'smooth');
        }
        return;
      }

      if (intent.destination === NAVIGATION_DESTINATIONS.OVERVIEW) {
        const scrollContainer = document.querySelector('.scroll-container');
        const overviewEl = document.getElementById('overview');
        const comingUpFromBelow = Boolean(
          scrollContainer && overviewEl && scrollContainer.scrollTop > overviewEl.offsetTop + 1
        );
        if (comingUpFromBelow) {
          // From projects/about: clear any lingering project override and set the
          // overview state directly, then jump immediately, so the camera flies
          // straight to the canonical overview pose. (A smooth scroll across
          // scroll-snap-mandatory sections gets latched on an intermediate project,
          // and a bare jump left the project override fighting the move so it never
          // reached overview.)
          fixedCanvasRef.current?.directSelectZone?.('overview');
          scrollToSection('overview', 'auto');
        } else {
          // From hero: smooth scroll so the hero→overview explosion cinematic plays
          // via the gradual boundary crossing.
          scrollToSection('overview', 'smooth');
        }
        return;
      }

      if (intent.destination === NAVIGATION_DESTINATIONS.ABOUT) {
        fixedCanvasRef.current?.directSelectZone?.('about');
        scrollToSection('about', intent.behavior);
      }
    },
  }), [scrollToSection, queueLanding]);

  // Home from a case study, after its exit to Work (see handleHomeClick). While
  // it's pending the index's labels are held back, so the pass through the
  // index doesn't read as a stop at Work.
  const pendingCaseStudyHomeRef = useRef(null);
  const [caseStudyHomePending, setCaseStudyHomePending] = useState(false);
  const cancelPendingCaseStudyHome = useCallback(() => {
    if (pendingCaseStudyHomeRef.current) {
      clearTimeout(pendingCaseStudyHomeRef.current);
      pendingCaseStudyHomeRef.current = null;
    }
    setCaseStudyHomePending(false);
    keepCaseStudyExitChase(false);
  }, []);
  useEffect(() => cancelPendingCaseStudyHome, [cancelPendingCaseStudyHome]);
  // The logo's exit holds the camera's chase until it is out of the case study,
  // however late the canvas's first frame comes; any later case study leaves
  // by its own timed moves again.
  useEffect(() => {
    if (viewMode === 'caseStudy') keepCaseStudyExitChase(false);
  }, [viewMode]);

  // Top-nav destinations live in the portfolio underneath, so any nav click
  // dismisses an open case study before the usual intent runs.
  const handleHomeClick = useCallback(() => {
    cancelPendingCaseStudyHome();
    closeArtWall();
    closeRetrospective();
    if (viewModeRef.current === 'caseStudy') {
      // Out of a case study, leave exactly as Work does (the layer fades over
      // the fragment it was the background of while the camera draws back out
      // of the close-up to the index), then carry on to the hero once the
      // camera is clear of the fragments. The return picks up the camera's
      // remaining motion, so the two read as one move. Going straight to the
      // hero cut the case study away at once and dropped the fragment's colour
      // with the camera still inside the crystal. The camera keeps its plain
      // chase for that first part (Work's own exit is a slower timed move).
      keepCaseStudyExitChase(true);
      closeCaseStudy();
      requestNavigationIntent({
        destination: NAVIGATION_DESTINATIONS.OVERVIEW,
        source: 'top-nav-logo(case-study-exit)',
        behavior: 'auto',
        legacyAction: 'directSelectZone+scrollToSection',
      });
      setCaseStudyHomePending(true);
      pendingCaseStudyHomeRef.current = setTimeout(() => {
        pendingCaseStudyHomeRef.current = null;
        requestNavigationIntent({
          destination: NAVIGATION_DESTINATIONS.HERO,
          source: 'top-nav-logo',
          behavior: 'auto',
          legacyAction: 'directSelectZone+scrollToSection',
        });
        // Released once the hero has the zone, so the labels never get a frame.
        setTimeout(() => setCaseStudyHomePending(false), 300);
      }, CASE_STUDY_HOME_HANDOFF_MS);
      return;
    }
    closeCaseStudy();
    requestNavigationIntent({
      destination: NAVIGATION_DESTINATIONS.HERO,
      source: 'top-nav-logo',
      behavior: 'auto',
      legacyAction: 'directSelectZone+scrollToSection',
    });
  }, [cancelPendingCaseStudyHome, closeArtWall, closeRetrospective, closeCaseStudy, requestNavigationIntent]);

  const handleWorkClick = useCallback(() => {
    cancelPendingCaseStudyHome();
    closeArtWall();
    closeRetrospective();
    closeCaseStudy();
    requestNavigationIntent({
      destination: NAVIGATION_DESTINATIONS.OVERVIEW,
      source: 'top-nav-work',
      behavior: 'auto',
      legacyAction: 'directSelectZone+scrollToSection',
    });
  }, [cancelPendingCaseStudyHome, closeArtWall, closeRetrospective, closeCaseStudy, requestNavigationIntent]);

  const handleAboutClick = useCallback(() => {
    cancelPendingCaseStudyHome();
    closeArtWall();
    closeRetrospective();
    closeCaseStudy();
    requestNavigationIntent({
      destination: NAVIGATION_DESTINATIONS.ABOUT,
      source: 'top-nav-about',
      behavior: 'auto',
      legacyAction: 'directSelectZone+scrollToSection',
    });
  }, [cancelPendingCaseStudyHome, closeArtWall, closeRetrospective, closeCaseStudy, requestNavigationIntent]);

  const handleContactClick = useCallback(() => {}, []);

  // A click on the scene's background goes back up a level, exactly as the nav
  // would take it: a project to Work, Work to the hero.
  const handleSceneBackgroundClick = useCallback((level) => {
    if (viewModeRef.current === 'caseStudy') return;
    if (level === 'project') handleWorkClick();
    else if (level === 'overview') handleHomeClick();
  }, [handleHomeClick, handleWorkClick]);

  // A click or tap on the hero's crystal goes on to Work, exactly as the nav's
  // WORK link would. See HeroCrystalTap.
  const handleHeroCrystalTap = useCallback(() => {
    if (viewModeRef.current === 'caseStudy') return;
    requestNavigationIntent({
      destination: NAVIGATION_DESTINATIONS.OVERVIEW,
      source: 'hero-crystal-tap',
      behavior: 'auto',
      legacyAction: 'directSelectZone+scrollToSection',
    });
  }, [requestNavigationIntent]);

  const handleActiveProjectChange = useCallback((nextProjectId) => {
    // An open case study keeps its project. On a deep link the content layer
    // mounts underneath the open case study and reports its passing sections as
    // it settles; letting those through would swap the case study's project out
    // from under it (or null it, which closes the layer).
    if (viewModeRef.current !== 'caseStudy') setActiveProjectId(nextProjectId);
    setViewMode((prev) => {
      // Checked first: a passing null (the section between two settles) is no
      // reason to close a case study.
      if (prev === 'caseStudy') return prev;
      if (!nextProjectId) return 'overview';
      return 'project';
    });
  }, []);

  // `subpath` opens it on a page of its own (Forward onto a devlog entry); the
  // project's links and its fragment open the case study itself.
  const handleOpenCaseStudy = useCallback((projectId, subpath = null) => {
    if (!projectId) return;
    setOverlayExitMs(CASE_STUDY_EXIT_MS);
    setActiveProjectId(projectId);
    setCaseStudySubpath(subpath);
    setViewMode('caseStudy');
  }, []);

  // A project's case study is fetched while the project is up, so opening it
  // mounts the page at once and its entrance keeps time with the camera's push
  // in, rather than starting whenever the chunk happened to arrive. Not until
  // the camera has landed on the project, so the fetch stays off its move.
  const activeCaseStudySlug = viewMode === 'project' ? activeProject?.caseStudySlug : null;
  useEffect(() => {
    if (!activeCaseStudySlug) return undefined;
    const timeoutId = setTimeout(
      () => preloadCaseStudy(activeCaseStudySlug).catch(() => {}),
      PROJECT_ROUTES.overviewToProject.durationMs
    );
    return () => clearTimeout(timeoutId);
  }, [activeCaseStudySlug]);

  // A click or tap on the selected project's own fragment opens its case study,
  // as the project's case-study link does. See SceneBackgroundClick.
  const handleFocusedFacetClick = useCallback((sceneFacetKey) => {
    if (viewModeRef.current !== 'project') return;
    const projectId = getProjectIdBySceneFacetKey(sceneFacetKey);
    if (projectId) handleOpenCaseStudy(projectId);
  }, [handleOpenCaseStudy]);

  const handleBackToProject = closeCaseStudy;

  // A case study opened from its own URL: its way out leads into the rest of
  // the work rather than "back" to a project the reader has never seen. Only
  // while they stay on that first case study (the overlay drops it when the
  // layer first closes); one opened from the portfolio afterwards goes back to
  // its project as usual.
  const arrivalExit = useMemo(
    () => (caseStudyDeepLink ? { label: ARRIVAL_EXIT_LABEL, onExit: handleWorkClick } : null),
    [caseStudyDeepLink, handleWorkClick]
  );

  // ========================================
  // Deep links and history
  // ========================================
  // The scene and the content layer mount behind the loader once the scene's files
  // are in, so the loader can follow them getting ready; on the case-study fast
  // path they mount behind the case study the same way.
  const sceneMounted = sceneRequested || exitLoader;
  sceneMountedRef.current = sceneMounted;

  // Puts the scene on a project the way a facet click does: jump the content
  // layer to the project's section, then hold the camera on its facet.
  const landProjectInScene = useCallback((projectId) => {
    const scrollContainer = document.querySelector('.scroll-container');
    const scrollBefore = scrollContainer?.scrollTop ?? 0;
    // The project sections are in the scroll only while a project is up.
    const flowChanged = setProjectSectionsInFlow(true);
    const section = document.getElementById(`project-${projectId}`);
    if (section && scrollContainer) {
      scrollContainer.scrollTo({ top: section.offsetTop, behavior: 'instant' });
      // From About, the first project opens where About was (the sections come
      // back in above it), so the scroll ends where it started and no scroll
      // event comes: the content layer would stay settled on About, its copy
      // and scrim up over the project. Tell it the page moved under it.
      if (flowChanged && Math.abs(scrollContainer.scrollTop - scrollBefore) < 1) {
        scrollContainer.dispatchEvent(new Event('scroll'));
      }
    }
    fixedCanvasRef.current?.directSelectProject?.(projectId);
  }, []);

  // The prerendered copy of the page comes down once the app's own is showing.
  // Ahead of the landing below: the prerendered home page carries the same
  // section headings, and nothing should be found in it by mistake.
  useLayoutEffect(() => {
    if (caseStudyDeepLink || artWallDeepLink || retrospectiveDeepLink || sceneMounted) {
      removePrerenderedContent();
    }
  }, [caseStudyDeepLink, artWallDeepLink, retrospectiveDeepLink, sceneMounted]);

  // Arriving on /work, /about or /work/<slug>: land there directly, with no intro
  // and no hero -> overview cinematic. Both are keyed off the controller being in
  // the hero state when the camera mounts; setting the destination state here, in
  // the commit that mounts the content layer and before the canvas has rendered
  // its scene, means the camera never sees hero at all.
  useLayoutEffect(() => {
    if (!sceneMounted) return;
    const landing = pendingLandingRef.current;
    if (!landing) return;
    pendingLandingRef.current = null;

    switch (landing.destination) {
      case NAVIGATION_DESTINATIONS.PROJECT:
      case NAVIGATION_DESTINATIONS.CASE_STUDY:
        landProjectInScene(landing.projectId);
        break;
      case NAVIGATION_DESTINATIONS.OVERVIEW:
      case NAVIGATION_DESTINATIONS.ABOUT:
        fixedCanvasRef.current?.directSelectZone?.(landing.destination);
        scrollToSection(landing.destination, 'auto');
        break;
      default:
        break;
    }
  }, [sceneMounted, landProjectInScene, scrollToSection]);

  // Back / Forward onto an entry somewhere else on the page.
  const navigateFromHistory = useCallback((route) => {
    if (!sceneMounted) {
      queueLanding(route);
      return;
    }
    if (
      route.destination === NAVIGATION_DESTINATIONS.PROJECT ||
      route.destination === NAVIGATION_DESTINATIONS.CASE_STUDY
    ) {
      landProjectInScene(route.projectId);
      return;
    }
    requestNavigationIntent({
      destination: route.destination,
      source: 'history',
      behavior: 'auto',
      legacyAction: 'directSelectZone+scrollToSection',
    });
  }, [sceneMounted, queueLanding, landProjectInScene, requestNavigationIntent]);

  // The facet map's index: a project goes to its preview, the way an overview
  // label does. From a case study, the case study closes first and the scene
  // moves on from under it. (Before the scene exists, the landing is queued.)
  const handleFacetMapProjectSelect = useCallback((projectId) => {
    cancelPendingCaseStudyHome();
    closeRetrospective();
    closeCaseStudy();
    navigateFromHistory({ destination: NAVIGATION_DESTINATIONS.PROJECT, projectId });
  }, [cancelPendingCaseStudyHome, closeRetrospective, closeCaseStudy, navigateFromHistory]);

  // ----------------------------------------
  // Learning to Make Games: its ways out
  // ----------------------------------------
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const settledSectionRef = useRef(settledSection);
  settledSectionRef.current = settledSection;
  // How the page last closed, for where focus goes: 'follow' (the devlog's
  // own top), anything else the control it was opened by.
  const retrospectiveExitRef = useRef(null);
  const devlogUnderRetrospective = useCallback(
    () => viewModeRef.current === 'caseStudy' && activeProjectIdRef.current === DEVLOG_PROJECT_ID,
    []
  );

  // To the devlog's archive: the one under the page if it was opened from
  // there, otherwise opened on the scene's Second Sentence (or queued for the
  // scene to land on, before it is up), as its fragment would open it. With the
  // scene up, the page fades off and the camera turns on to Second Sentence
  // before the devlog comes in (RETROSPECTIVE_TO_DEVLOG_HOLD_MS); it opens then
  // only if the reader is still there.
  const devlogHoldRef = useRef(null);
  useEffect(() => () => clearTimeout(devlogHoldRef.current), []);
  // Second Sentence's preview copy stays down while the camera passes through.
  const [heldProjectId, setHeldProjectId] = useState(null);
  const openDevlogFromRetrospective = useCallback(() => {
    if (!DEVLOG_PROJECT_ID) return;
    clearTimeout(devlogHoldRef.current);
    setHeldProjectId(null);
    if (devlogUnderRetrospective()) {
      closeRetrospective();
      setCaseStudySubpath(null);
      return;
    }
    cancelPendingCaseStudyHome();
    closeArtWall();
    closeRetrospective();
    if (!sceneMountedRef.current) {
      queueLanding(parsePath(pathFor(NAVIGATION_DESTINATIONS.CASE_STUDY, DEVLOG_PROJECT_ID)));
      handleOpenCaseStudy(DEVLOG_PROJECT_ID);
      return;
    }
    landProjectInScene(DEVLOG_PROJECT_ID);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      handleOpenCaseStudy(DEVLOG_PROJECT_ID);
      return;
    }
    setHeldProjectId(DEVLOG_PROJECT_ID);
    devlogHoldRef.current = setTimeout(() => {
      devlogHoldRef.current = null;
      setHeldProjectId(null);
      const section = document.getElementById(`project-${DEVLOG_PROJECT_ID}`);
      const scrollContainer = document.querySelector('.scroll-container');
      const stillThere =
        section && scrollContainer && Math.abs(scrollContainer.scrollTop - section.offsetTop) < 2;
      if (stillThere && viewModeRef.current !== 'caseStudy') handleOpenCaseStudy(DEVLOG_PROJECT_ID);
    }, RETROSPECTIVE_TO_DEVLOG_HOLD_MS);
  }, [
    devlogUnderRetrospective,
    cancelPendingCaseStudyHome,
    closeArtWall,
    closeRetrospective,
    landProjectInScene,
    queueLanding,
    handleOpenCaseStudy,
  ]);

  // Its Back: to the devlog it was opened over, as it was left, or to About.
  const handleRetrospectiveBack = useCallback(() => {
    retrospectiveExitRef.current = 'back';
    if (retrospectiveOrigin === RETROSPECTIVE_ORIGINS.DEVLOG) {
      openDevlogFromRetrospective();
      return;
    }
    closeRetrospective();
    if (devlogUnderRetrospective()) closeCaseStudy();
    // Arrived on the page's own URL, the scene is already landing on About.
    if (!sceneMountedRef.current || pendingLandingRef.current) return;
    if (settledSectionRef.current !== 'about') {
      requestNavigationIntent({
        destination: NAVIGATION_DESTINATIONS.ABOUT,
        source: 'retrospective-back',
        behavior: 'auto',
        legacyAction: 'directSelectZone+scrollToSection',
      });
    }
  }, [
    retrospectiveOrigin,
    devlogUnderRetrospective,
    openDevlogFromRetrospective,
    closeRetrospective,
    closeCaseStudy,
    requestNavigationIntent,
  ]);

  // Follow Development: always the devlog's archive, from the top.
  const handleFollowDevelopment = useCallback(() => {
    retrospectiveExitRef.current = 'follow';
    const beneath = devlogUnderRetrospective();
    openDevlogFromRetrospective();
    if (beneath) {
      document
        .querySelector(`.cs-overlay:not([data-case-study="${RETROSPECTIVE_SLUG}"])`)
        ?.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [devlogUnderRetrospective, openDevlogFromRetrospective]);

  const retrospectiveNavigation = useMemo(
    () => ({ origin: retrospectiveOrigin, onFollowDevelopment: handleFollowDevelopment }),
    [retrospectiveOrigin, handleFollowDevelopment]
  );
  const openRetrospectiveFromAbout = useCallback(
    () => openRetrospective(RETROSPECTIVE_ORIGINS.ABOUT),
    [openRetrospective]
  );
  const openRetrospectiveFromDevlog = useCallback(
    () => openRetrospective(RETROSPECTIVE_ORIGINS.DEVLOG),
    [openRetrospective]
  );
  const openRetrospectiveFromHistory = useCallback(
    (origin) => openRetrospective(origin || readArrivalOrigin()),
    [openRetrospective]
  );

  // While it is up, what it covers is out of reach of the keyboard and
  // assistive tech (the devlog under it goes inert through its overlay's
  // `covered`). On the way out, focus goes back to the control it was opened
  // by, or to the top of the devlog for Follow Development.
  useEffect(() => {
    if (!retrospectiveOpen) return undefined;
    const portfolio = document.querySelector('.scroll-container');
    if (!portfolio) return undefined;
    portfolio.setAttribute('inert', '');
    return () => portfolio.removeAttribute('inert');
  }, [retrospectiveOpen, sceneMounted]);
  const retrospectiveWasOpenRef = useRef(retrospectiveOpen);
  useEffect(() => {
    const wasOpen = retrospectiveWasOpenRef.current;
    retrospectiveWasOpenRef.current = retrospectiveOpen;
    if (retrospectiveOpen || !wasOpen) return undefined;
    const exit = retrospectiveExitRef.current;
    retrospectiveExitRef.current = null;
    if (viewModeRef.current === 'caseStudy') {
      if (activeProjectIdRef.current !== DEVLOG_PROJECT_ID) return undefined;
      // Over the devlog's archive: its link, or the top of the page. A devlog
      // opened just now focuses itself.
      if (retrospectiveOrigin !== RETROSPECTIVE_ORIGINS.DEVLOG && exit === 'follow') return undefined;
      const devlog = document.querySelector(`.cs-overlay:not([data-case-study="${RETROSPECTIVE_SLUG}"])`);
      const target = devlog?.querySelector(exit === 'follow' ? '.cs-root' : '.dl-story__link');
      target?.focus({ preventScroll: true });
      return undefined;
    }
    // Back on About, its button. Not when a nav link took the reader on from
    // here (About is no longer settled by then, and its copy is inert).
    if (retrospectiveOrigin !== RETROSPECTIVE_ORIGINS.ABOUT) return undefined;
    const timeoutId = setTimeout(() => {
      const button = document.querySelector('.about-section__retrospective');
      if (settledSectionRef.current === 'about' && button && !button.closest('[inert]')) {
        button.focus({ preventScroll: true });
      }
    }, 80);
    return () => clearTimeout(timeoutId);
  }, [retrospectiveOpen, retrospectiveOrigin]);

  // The way on from the end of a case study (NextProjectSection): a project's
  // preview, as the facet map's index goes, or All Work, as the nav's Work.
  // ...and between the case study's own pages (a devlog's archive and entries).
  const caseStudyNavigation = useMemo(
    () => ({
      onSelectProject: handleFacetMapProjectSelect,
      onViewAllWork: handleWorkClick,
      onNavigateSubpath: setCaseStudySubpath,
      // The devlog's "Read the story": Learning to Make Games, over it.
      onOpenRetrospective: openRetrospectiveFromDevlog,
    }),
    [handleFacetMapProjectSelect, handleWorkClick, openRetrospectiveFromDevlog]
  );

  // ========================================
  // Keyboard (src/keyboard)
  // ========================================
  // The keys move through the same handlers as the nav and the facet map. They
  // need to know where the reader is: the settled section, or, while a key's
  // move is still under way, where that key sent them, so a second press
  // carries on from there.
  const keyDestinationRef = useRef(null);
  useEffect(() => {
    if (settledSection) keyDestinationRef.current = null;
  }, [settledSection]);
  const keyboardStateRef = useRef(null);
  keyboardStateRef.current = { viewMode, artWallOpen, retrospectiveOpen, catalogOpen, settledSection };
  const keysLive = exitLoader || caseStudyOpen || artWallOpen || retrospectiveOpen;

  useSceneKeyboard({
    enabled: keysLive,
    getState: () => {
      const current = keyboardStateRef.current;
      return {
        viewMode: current.viewMode,
        artWallOpen: current.artWallOpen,
        retrospectiveOpen: current.retrospectiveOpen,
        blocked: current.catalogOpen,
        location: keyDestinationRef.current ?? current.settledSection,
      };
    },
    actions: {
      goHome: handleHomeClick,
      goWork: handleWorkClick,
      goAbout: handleAboutClick,
      goProject: handleFacetMapProjectSelect,
      openCaseStudy: handleOpenCaseStudy,
    },
    onMove: (sectionId) => {
      keyDestinationRef.current = sectionId;
    },
  });

  // Out of a case study (Escape, its close button, Back), focus goes back to
  // the project it was opened from, rather than to the top of the page. Only if
  // focus is at rest: focusWhenShown leaves it alone if the reader moved it.
  const previousViewModeRef = useRef(viewMode);
  useEffect(() => {
    const previous = previousViewModeRef.current;
    previousViewModeRef.current = viewMode;
    // Not when a key is taking the reader somewhere else (1-6 from a case
    // study): that move's own focus stands.
    if (previous === 'caseStudy' && viewMode === 'project' && activeProjectId && !keyDestinationRef.current) {
      focusWhenShown(() => findSectionLanding(`project-${activeProjectId}`));
    }
  }, [viewMode, activeProjectId]);

  const routePath = useRouteSync({
    initialRoute,
    preSceneRoute,
    sceneMounted,
    settledSection,
    caseStudyOpen,
    activeProjectId,
    caseStudySubpath,
    onOpenCaseStudy: handleOpenCaseStudy,
    onCloseCaseStudy: closeCaseStudy,
    onCaseStudySubpathChange: setCaseStudySubpath,
    artWallOpen,
    onOpenArtWall: openArtWall,
    onCloseArtWall: closeArtWall,
    retrospectiveOpen,
    retrospectiveOrigin,
    onOpenRetrospective: openRetrospectiveFromHistory,
    onCloseRetrospective: closeRetrospective,
    onNavigate: navigateFromHistory,
  });

  useDocumentHead(parsePath(routePath));

  const handleConfigUpdate = useCallback((newConfig) => {
    setConfig(newConfig);
    setAnimationConfig(buildAnimationConfig(newConfig));
    setCameraRuntimeOverrides(getCameraRuntimeOverrides(defaultConfig, newConfig));
    setProjectRuntimeOverrides(getProjectRuntimeOverrides(defaultConfig, newConfig));
  }, []);


  const handleRestartScene = useCallback(() => {
    const scrollContainer = document.querySelector('.scroll-container');

    if (scrollContainer) {
      scrollContainer.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    if (loaderHideTimeoutRef.current) {
      clearTimeout(loaderHideTimeoutRef.current);
      loaderHideTimeoutRef.current = null;
    }
    if (loaderStartFadeTimeoutRef.current) {
      clearTimeout(loaderStartFadeTimeoutRef.current);
      loaderStartFadeTimeoutRef.current = null;
    }
    if (loaderRevealTimeoutRef.current) {
      clearTimeout(loaderRevealTimeoutRef.current);
      loaderRevealTimeoutRef.current = null;
    }

    setShowLoader(true);
    setExitLoader(false);

    loaderStartFadeTimeoutRef.current = setTimeout(() => {
      loaderStartFadeTimeoutRef.current = null;
      beginLoaderFadeOut(() => {
        setSceneRestartToken((prev) => prev + 1);
      });
    }, 60);
  }, [beginLoaderFadeOut]);

  const handleMaterialChange = useCallback((variant) => {
    if (import.meta.env.DEV) console.log("Changing material variant to:", variant);
    setMaterialVariant(variant);
  }, []);
  
  const handleToggleEffect = useCallback((effect, enabled, params = null) => {
    setEffectsEnabled(prev => ({
      ...prev,
      [effect]: enabled
    }));
    
    if (params) {
      setPostProcessingConfig(prev => ({
        ...prev,
        [effect]: {
          ...prev[effect],
          ...params
        }
      }));
    }
  }, []);
  
  // UPDATED: Performance config handler with V2 profile management
  const handlePerformanceConfigUpdate = useCallback((newConfig) => {
    if (import.meta.env.DEV) console.log("🔧 Performance config update:", newConfig);

    // Update performance profile through the V2 manager
    if (newConfig.pbrQuality && newConfig.pbrQuality !== performanceProfile.pbrQuality) {
      // This is a tier change, use the proper method
      let newTier = 'medium';
      if (newConfig.pbrQuality === 'high') newTier = 'high';
      else if (newConfig.pbrQuality === 'low') newTier = 'low';

      const overrides = {};
      if (newTier === 'low') overrides.simplifiedAnimations = false;
      if (typeof newConfig.useNormalMaps === 'boolean') overrides.useNormalMaps = newConfig.useNormalMaps;
      updateProfile(newTier, overrides);
    } else if (
      typeof newConfig.renderScale === 'number' &&
      newConfig.renderScale !== performanceProfile.renderScale
    ) {
      // Allow manual adjustment of render scale
      updateProfile(performanceTier, { renderScale: newConfig.renderScale });
    } else if (
      typeof newConfig.simplifiedAnimations === 'boolean' &&
      newConfig.simplifiedAnimations !== performanceProfile.simplifiedAnimations
    ) {
      updateProfile(performanceTier, { simplifiedAnimations: newConfig.simplifiedAnimations });
    } else if (
      typeof newConfig.useNormalMaps === 'boolean' &&
      newConfig.useNormalMaps !== performanceProfile.useNormalMaps
    ) {
      updateProfile(performanceTier, { useNormalMaps: newConfig.useNormalMaps });
    } else {
      // For other config changes, update local effects
      if (newConfig.postProcessing) {
        setEffectsEnabled(newConfig.postProcessing);
        setPostProcessingConfig(newConfig.postProcessing);
      }
    }
  }, [performanceProfile, performanceTier, updateProfile]);

  const toggleUI = useCallback(() => {
    setShowUI(!showUI);
  }, [showUI]);

  const togglePerfDebug = useCallback(() => {
    const next = !perfDebug;
    window.__PERF_DEBUG__ = next;
    setPerfDebug(next);
    if (import.meta.env.DEV) {
      console.log(`🛠️ Performance debug ${next ? 'enabled' : 'disabled'}`);
    }
  }, [perfDebug]);

  // The page itself never scrolls; the content layer's container does.
  useEffect(() => {
    document.body.style.overflow = 'hidden';
  }, []);

  // The blend treatment is published as one attribute on <html> rather than
  // threaded through ScrollablePortfolio into every section. The elements that
  // blend are spread across three components at different depths, and all any of
  // them needs is a class — prop-drilling a mode through the content layer would
  // put a rendering concern in components that have nothing else to say about it.
  useEffect(() => {
    document.documentElement.dataset.legibility = legibilityMode;
    // Leaving a measured ink published in a mode that does not measure would
    // hold whatever the last sample decided; clearing hands every block back to
    // the colour it was authored with.
    if (legibilityMode !== 'adaptive') clearBackdropInk();
  }, [legibilityMode]);

  // The performance tier, published the same way for CSS: the mobile glass cards
  // (glass-card.css) drop their blur on the low tier.
  useEffect(() => {
    document.documentElement.dataset.perfTier = performanceTier || '';
  }, [performanceTier]);

  // The ink is only measured on a scene that has arrived. `settledSection` goes
  // null the moment a scroll starts and comes back once it stops, which is
  // exactly the window in which the scene is not what the copy will end up
  // sitting on — hero → overview most of all, where the crystal detonates on the
  // crossing and the frame flares white for a moment on its way to a scene that
  // is not bright at all.
  useEffect(() => {
    setBackdropInkSettled(Boolean(settledSection));
  }, [settledSection]);

  // UI Hide Toggle Keyboard Listener
  useEffect(() => {
    const handleKeyDown = (e) => {
      const isInputField = e.target.tagName === 'INPUT' || 
                          e.target.tagName === 'TEXTAREA' || 
                          e.target.isContentEditable;
      
      if (isInputField || !devShortcutsEnabled()) return;
      
      if (e.key === 'u' || e.key === 'U') {
        if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          setHideAllUI(prev => {
            const newState = !prev;
            if (import.meta.env.DEV) console.log(`🎨 UI Hidden: ${newState ? 'ON' : 'OFF'}`);
            return newState;
          });
        }
      }

      if (e.key === 'p' || e.key === 'P') {
        if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          const next = !window.__PERF_DEBUG__;
          window.__PERF_DEBUG__ = next;
          setPerfDebug(next);
          if (import.meta.env.DEV) console.log(`🛠️ Performance debug ${next ? 'enabled' : 'disabled'}`);
        }
      }

      if (e.key === 'l' || e.key === 'L') {
        if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          setLegibilityMode((prev) => {
            const next = LEGIBILITY_MODES[(LEGIBILITY_MODES.indexOf(prev) + 1) % LEGIBILITY_MODES.length];
            if (import.meta.env.DEV) console.log(`🫥 Legibility mode: ${next}`);
            return next;
          });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Get canvas props based on performance profile
  const getOptimalCanvasProps = useCallback(() => {
    if (!performanceProfile) return {};
    
    return {
      gl: {
        antialias: performanceProfile.antialiasing !== false,
        powerPreference: performanceTier === 'high' ? 'high-performance' : 'default'
      },
      dpr: [
        1,
        Math.min(performanceProfile.maxPixelRatio || 2, window.devicePixelRatio) *
          (performanceProfile.renderScale || 1)
      ]
    };
  }, [performanceProfile, performanceTier]);

  const getOptimalEnvironmentProps = useCallback(() => {
    if (!performanceProfile) return {};
    
    return {
      files: defaultConfig.hdriPathForTier(performanceProfile.hdriQuality || 'medium')
    };
  }, [performanceProfile]);

  // The loader is mounted once, by main.jsx, outside App: it is on screen before
  // this chunk has arrived, and stays the same element until it goes. App decides
  // when it shows and when it leaves.
  //
  // On the case-study fast path it stays out of sight while the case study is up —
  // the reader is reading, and the scene loads quietly behind. It shows only if
  // they close the case study before the scene is ready, and then hands off
  // exactly as it would on a normal arrival.
  const loaderShown =
    showLoader &&
    !(caseStudyDeepLink && caseStudyOpen) &&
    !(artWallDeepLink && artWallOpen) &&
    !(retrospectiveDeepLink && retrospectiveOpen);
  useLayoutEffect(() => {
    setLoaderPresentation({ shown: loaderShown, exiting: exitLoader });
  }, [loaderShown, exitLoader]);

  // The case-study fast path renders the full tree from the start (the overlay
  // has to keep one place in it, or it would remount, and lose its scroll, the
  // moment the scene arrives), with the scene's own layers held back until it
  // has loaded. Every other arrival keeps the loader-only first screen.
  if (!sceneMounted && !caseStudyDeepLink && !artWallDeepLink && !retrospectiveDeepLink) return null;

  return (
    <>
      {/* TEMPORARY — DELETE BEFORE PRODUCTION.
          Invisible tap target in the top-right corner that reveals the dev
          affordances. Fixed and fully transparent, so it contributes nothing to
          layout and nothing to paint; removing this block and the `devUiRevealed`
          gates is all that ships-to-prod requires. Sized to the nav's own 32px
          right gutter so it sits beside the nav items rather than over them, and
          kept out of the tab order and the accessibility tree — it is scaffolding,
          not UI. */}
      <button
        type="button"
        onClick={() => setDevUiRevealed((prev) => !prev)}
        aria-hidden="true"
        tabIndex={-1}
        title={devUiRevealed ? 'Hide dev UI' : 'Reveal dev UI'}
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          width: '36px',
          height: '36px',
          zIndex: 100001,
          padding: 0,
          border: 'none',
          background: 'transparent',
          opacity: 0,
          cursor: 'default',
          appearance: 'none',
          WebkitTapHighlightColor: 'transparent'
        }}
      />

      {/* UI Hide Toggle Button */}
      {devUiRevealed && (
        <button
          onClick={() => setHideAllUI(!hideAllUI)}
          style={{
            position: 'fixed',
            top: '10px',
            left: '10px',
            zIndex: 99999,
            backgroundColor: hideAllUI ? '#64ffda' : 'rgba(0, 0, 0, 0.7)',
            color: hideAllUI ? '#000' : 'white',
            border: 'none',
            padding: '8px 12px',
            borderRadius: '4px',
            fontSize: '12px',
            cursor: 'pointer',
            fontWeight: 'bold'
          }}
        >
          {hideAllUI ? 'Show UI (U)' : 'Hide UI (U)'}
        </button>
      )}

      {/* Component catalogue — every section component and variation with dummy
         copy, for choosing a layout while building a case study. Dev-only, and
         its own lazy chunk, so it never reaches a reader. */}
      {devUiRevealed && (
        <button
          onClick={() => setCatalogOpen(true)}
          style={{
            position: 'fixed',
            top: '46px',
            left: '10px',
            zIndex: 99999,
            backgroundColor: catalogOpen ? '#64ffda' : 'rgba(0, 0, 0, 0.7)',
            color: catalogOpen ? '#000' : 'white',
            border: 'none',
            padding: '8px 12px',
            borderRadius: '4px',
            fontSize: '12px',
            cursor: 'pointer',
            fontWeight: 'bold'
          }}
        >
          Components
        </button>
      )}

      {/* Nav scrim — blurs the case study's own content, and About's copy, as
          they scroll up under the fixed bar. Sits between those layers and the
          nav, so the bar itself stays sharp. Nothing for it to do on the rest of
          the portfolio, where the nav reads the scene and picks an ink instead.
          The case study's delay waits for its colour wash; About comes up with
          its own scrim. */}
      {!hideAllUI && (
        <NavScrim
          active={overlayOpen || retrospectiveOpen || aboutReady}
          zIndex={OVERLAY_Z_INDEX + 1}
          scroller={
            retrospectiveOpen
              ? `.cs-overlay[data-case-study="${RETROSPECTIVE_SLUG}"]`
              : caseStudyOpen
                ? '.cs-overlay'
                : '.scroll-container'
          }
          fadeInDelayMs={overlayOpen || retrospectiveOpen ? caseStudyOpaqueAtMs : 0}
        />
      )}

      {/* Navigation Bar */}
      {!hideAllUI && (
        <Navigation
          // Learning to Make Games is an About page, whatever the scroll under
          // it is on (over the devlog, that is a project, which reads WORK).
          activeLabel={retrospectiveOpen ? 'ABOUT' : activeNavLabel}
          onHomeClick={handleHomeClick}
          onWorkClick={handleWorkClick}
          onAboutClick={handleAboutClick}
          onContactClick={handleContactClick}
          color={navColor}
          activeInk={navActiveInk}
          // Not while a case study is up: that layer paints its own ground and
          // hands the nav a colour picked against it, so there is nothing for a
          // blend to adapt to and it would only fight the palette.
          blend={blendMode && !overlayOpen && !retrospectiveOpen}
        />
      )}

      <FacetMapNav
        selection={facetMapSelection}
        onSelectProject={handleFacetMapProjectSelect}
        onSelectOverview={handleWorkClick}
      />

      {/* UPDATED: FPS Display with V2 performance tier info */}
      {devUiRevealed && !hideAllUI && (
        <FpsDisplay
          visible={true}
          position="top-right"
          showDetails={false}
        />
      )}
      
      {/* UPDATED: Performance alerts with V2 tier-appropriate thresholds */}
      {devUiRevealed && !hideAllUI && (
        <PerformanceAlert
          visible={true}
          onPerformanceIssue={(data) => {
            if (import.meta.env.DEV) console.warn('Performance issue detected:', data);
          }}
        />
      )}

      {/* Master Animation Coordinator */}
      {sceneMounted && (
      <MasterAnimationCoordinator
        debugMode={import.meta.env.DEV}
        onAnimationStateChange={handleAnimationStateChange}
        config={animationConfig}
        restartToken={sceneRestartToken}
        viewMode={viewMode}
        activeProjectId={activeProjectId}
      >
        {/* Fixed 3D Canvas */}
        {/* Restart remounts this (key includes sceneRestartToken) so the camera
            controller re-mounts fresh and replays the FULL intro from the authored
            intro pose — exactly like a page reload. The animation controller's
            introReplay effect resets controller state to a clean hero (it must NOT
            cycle through a separate 'intro' cameraState, or that becomes a SECOND
            intro trigger racing the remount — the old "plays twice" bug). */}
        <Fixed3DCanvas
          holdOverviewLabels={caseStudyHomePending}
          key={`${performanceProfile?.renderScale ?? 'default'}-${sceneRestartToken}`}
          ref={fixedCanvasRef}
          restartToken={sceneRestartToken}
          materialVariant={materialVariant}
          effectsEnabled={effectsEnabled}
          postProcessingConfig={postProcessingConfig}
          performanceProfile={performanceProfile}
          config={config}
          cameraRuntimeOverrides={cameraRuntimeOverrides}
          projectRuntimeOverrides={projectRuntimeOverrides}
          canvasProps={getOptimalCanvasProps()}
          environmentProps={getOptimalEnvironmentProps()}
          isMobile={isMobile}
          onBackgroundClick={handleSceneBackgroundClick}
          onHeroCrystalTap={handleHeroCrystalTap}
          onFocusedFacetClick={handleFocusedFacetClick}
          paused={sceneFrozen}
          // Arrived somewhere other than the hero: no intro now, and none later
          // either. Not after a Restart, which replays it on purpose.
          introAlreadyPlayed={
            initialRoute.destination !== NAVIGATION_DESTINATIONS.HERO && sceneRestartToken === 0
          }
          // Mounted behind the loader while it prepares; the intro waits for the
          // hand-off. (A Restart remounts after it, so nothing holds the replay.)
          introHold={!introReleased}
        />
      </MasterAnimationCoordinator>
      )}

      {/* About scrim — fixed viewport layer sitting in the band between the 3D
          canvas and the scrollable content. Fades in with About's copy, as the
          camera settles into About (aboutReady), out as the scroll leaves, and
          never scrolls, so the copy stays legible over the scene without the
          scrim ever appearing to move.

          About is deliberately the one place that keeps a scrim rather than
          adapting to the scene: it reads as a page, not as a caption over the
          crystal, and its copy should be able to stay a flat white without ever
          reacting to what is behind it.

          The opacity is derived, not picked by eye. Against the worst frame the
          scene can produce — a fully blown-out white — a black wash at this alpha
          leaves the backdrop at sRGB 0.38, which every colour in the section
          clears: the title and paragraphs at 6.0:1, the stat labels at 4.6:1, the
          accent stat values at 5.0:1. Lower it and the stat labels are the first
          to fall below 4.5:1. Every real frame is darker than that, so those are
          floors rather than estimates; re-derive them if the About palette moves.
          Dropped only in `off`, which exists to show the bare scene. */}
      {legibilityMode !== 'off' && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            background: 'rgba(6, 8, 12, 0.62)',
            opacity: aboutReady ? 1 : 0,
            transition: 'opacity 450ms ease'
          }}
        />
      )}

      {/* Vertical energy line — one continuous 1px rail from the hero CTA
          through the full work overview. Fixed layer between the 3D canvas and
          the scrollable content; decorative and pointer-transparent. */}
      {sceneMounted && !hideAllUI && <VerticalEnergyLine />}

      {/* Scrollable Content */}
      {sceneMounted && (
      <ScrollablePortfolio
        initialSettledSectionId={routeToSectionId(preSceneRoute)}
        snapSpeed={snapSpeed}
        hideContent={hideAllUI}
        viewMode={viewMode}
        activeProjectId={activeProjectId}
        onActiveProjectChange={handleActiveProjectChange}
        onOpenCaseStudy={handleOpenCaseStudy}
        onBackToProject={handleBackToProject}
        onSettledSectionChange={setSettledSection}
        onOpenArtWall={openArtWall}
        onOpenRetrospective={openRetrospectiveFromAbout}
        heldProjectId={heldProjectId}
        aboutReady={aboutReady}
        // Its sections animate in when they become visible; behind the loader
        // that would happen unseen, so they wait for the hand-off.
        revealed={exitLoader}
      />
      )}

      {/* Case study — a self-contained layer over the portfolio. Sits below the
          top nav so the site navigation stays available while reading. */}
      <CaseStudyOverlay
        project={overlayProject}
        open={overlayOpen}
        onClose={closeOverlay}
        onToneChange={setCaseStudyNavTone}
        onSceneNeededChange={setCaseStudySceneNeeded}
        initiallyOpen={caseStudyDeepLink}
        initialScrollTop={caseStudyDeepLink ? getPrerenderedScrollTop() : 0}
        arrivalExit={arrivalExit}
        exitMs={overlayExitMs}
        navigation={caseStudyNavigation}
        subpath={catalogOpen ? null : caseStudySubpath}
        covered={retrospectiveOpen}
      />

      {/* Learning to Make Games — the same kind of layer, over About or over
          the devlog above. Its Back returns to whichever it was opened from. */}
      <CaseStudyOverlay
        project={LEARNING_TO_MAKE_GAMES}
        open={retrospectiveOpen}
        onClose={handleRetrospectiveBack}
        onToneChange={setRetrospectiveNavTone}
        initiallyOpen={retrospectiveDeepLink}
        initialScrollTop={retrospectiveDeepLink ? getPrerenderedScrollTop() : 0}
        navigation={retrospectiveNavigation}
      />

      {/* The art wall — Comics & Other Bad Ideas — over About. Back to About,
          Escape and Back all close it; the portfolio underneath never moved. */}
      <ArtWallLayer open={artWallOpen} initiallyOpen={artWallDeepLink} onBack={closeArtWall} />


      {/* UI Controls */}
      {devUiRevealed && !hideAllUI && (
        <ControlsToggle
          showUI={showUI}
          toggleUI={toggleUI}
          disabled={false}
        />
      )}

      {controlPanelMounted && (
        <TabbedControlPanel
          visible={controlPanelVisible}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          tabs={[
            { label: 'Crystal' },
            { label: 'Materials' },
            { label: 'Effects' },
            { label: 'Performance' },
            { label: 'Scroll' }
          ]}
        >
          <CrystalControls config={config} onUpdate={handleConfigUpdate} onRestartScene={handleRestartScene} />
          
          <div>
            <MaterialSelector currentVariant={materialVariant} onChange={handleMaterialChange} />
          </div>
          
          <PostProcessingControls 
            effectsEnabled={effectsEnabled}
            onToggleEffect={handleToggleEffect}
            visible={true}
            config={config}
            postProcessingConfig={postProcessingConfig}
          />
          
          <PerformanceControls
            performanceConfig={performanceProfile}
            onConfigUpdate={handlePerformanceConfigUpdate}
            visible={true}
            onToggleDebug={togglePerfDebug}
            debugEnabled={perfDebug}
          />

          <div>
            <h2 style={{ margin: '0 0 15px 0', fontSize: '16px', display: 'flex', alignItems: 'center' }}>
              <span role="img" aria-label="Scroll" style={{ marginRight: '8px' }}>📜</span>
              Scroll Settings
            </h2>
            
            <div style={{ marginBottom: '15px' }}>
              <label style={{ 
                fontSize: '14px', 
                marginBottom: '10px', 
                display: 'block',
                color: 'rgba(255, 255, 255, 0.9)'
              }}>
                Snap Speed:
              </label>
              
              <div style={{ 
                display: 'grid', 
                gridTemplateColumns: 'repeat(2, 1fr)', 
                gap: '8px',
                marginBottom: '10px'
              }}>
                {['fast', 'medium', 'slow', 'extra-slow', 'no-snap'].map((speed) => (
                  <button
                    key={speed}
                    onClick={() => handleSnapSpeedChange(speed)}
                    style={{
                      backgroundColor: snapSpeed === speed ? '#64ffda' : 'rgba(255, 255, 255, 0.1)',
                      color: snapSpeed === speed ? '#000' : 'white',
                      border: `1px solid ${snapSpeed === speed ? '#64ffda' : 'rgba(255, 255, 255, 0.2)'}`,
                      padding: '8px 12px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontSize: '12px',
                      fontWeight: snapSpeed === speed ? 'bold' : 'normal',
                      textTransform: 'capitalize',
                      transition: 'all 0.2s ease',
                      minHeight: '36px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    {speed.replace('-', ' ')}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </TabbedControlPanel>
      )}
      
      {/* The accessibility dialog: the nav's button, or `?`. Its shortcut list
          is for where the reader is (and names the dev keys while they answer). */}
      <AccessibilityDialog
        mode={
          artWallOpen
            ? 'artWall'
            : retrospectiveOpen
              ? 'retrospective'
              : caseStudyOpen
                ? 'caseStudy'
                : 'scene'
        }
      />

      {/* UPDATED: Enhanced Debug Panel with V2 performance system info */}
      {perfDebug && (
        <PerformanceDebugPanel
          performanceConfig={performanceProfile}
          hasInitialized={performanceReady}
          initialProfileApplied={!!performanceProfile}
          tier={performanceTier}
          testResults={testResults}
          debugInfo={debugInfo}
          onForceRetest={forceRetest}
          onClearCache={clearCache}
        />
      )}

      {/* The loader and the app frame (rounded corners and their glass rim on
          iPhones) come after App in main.jsx, so both are up from the first
          paint. */}
    </>
  );
}

export default App;
