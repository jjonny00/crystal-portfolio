// FIXED: src/components/three/UnifiedCameraController.jsx
// Fixed hero orbit jump by adding stricter orbit initiation conditions

import { useRef, useEffect } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { facetKeys as canonicalFacetKeys, getSceneFacetKeyByProjectId } from '../../data/projects';
import { createLogger } from '../../utils/logger';
import { beginCameraFrame, recordCameraWrite } from '../../camera/cameraWriteGuard';
import { createCameraDirectorPilotTransition, updateCameraDirectorPilotTransition } from '../../camera/CameraDirector';
import { resolveCameraDestination } from '../../camera/destinationResolver';
import { createProjectRouteMove, sampleProjectRouteMove } from '../../camera/projectRouteMove';
import { PROJECT_ROUTES, projectRouteBetween } from '../../config/projectRouteTiming';
import { getAboutArrival, getProjectRouteMove, isCaseStudyExitChaseKept, markAboutArrival, markProjectRouteMove } from '../../lib/projectRouteClock';
import { ABOUT_ENTRY_CINEMATIC, HERO_OVERVIEW_CINEMATIC_RESOLVED, HERO_OVERVIEW_EASING, HERO_RETURN_CINEMATIC, heroOverviewSpiralShare } from '../../config/heroOverviewCinematicConfig';
import { getExplosionSplitSeconds, setExplosionMoveDuration } from '../../lib/explosionTime';
import { getExplosionLookScale } from '../../lib/explosionLook';
import { MQ_REDUCED_MOTION } from '../../config/breakpoints';
import { MQ_HOVER_CAPABLE } from '../../config/breakpoints';
import { HERO_ORBIT_COASTING_RAD_PER_S, heroOrbitPress } from './heroOrbitPress';
import { INTRO_DURATION_MS as INTRO_TIMELINE_DURATION_MS, getIntroTimeline, setIntroTimeline } from '../../lib/introTimeline';

const logger = createLogger('unified-camera-controller');

// ─────────────────────────────────────────────────────────────────────────────
// MOUSE INTERACTION TUNING — the single place to adjust how the camera reacts to
// the mouse in each zone. All angles are in radians (0.105 ≈ 6°, 0.16 ≈ 9°).
//   maxAzimuth : horizontal swing toward the cursor at full mouse extent (bigger = more sway)
//   maxPolar   : vertical tilt toward the cursor at full mouse extent
//   easeK      : follow speed (higher = snappier/lighter, lower = heavier/laggier)
// `about` has no mouse tracking — only a constant slow drift in radians/second.
// (Disabled automatically on touch devices.)
// ─────────────────────────────────────────────────────────────────────────────
const MOUSE_INTERACTION = {
  hero:            { maxAzimuth: 0.26,  maxPolar: 0.1,  easeK: 0.005 }, // weightiest / most pronounced
  overviewProject: { maxAzimuth: 0.1, maxPolar: 0.04, easeK: 1 }, // overview only (selected projects no longer track the mouse)
  aboutOrbitSpeed: 0.01,                                            // rad/sec constant auto-orbit
  // A horizontal drag in the hero takes direct control of the orbit angle — a
  // finger on touch, a left-button drag with the mouse (on top of the sway).
  // Unlike the sway this is unbounded — the auto-orbit already sweeps the full
  // circle, so every angle is a valid pose.
  //   touchTurnsPerScreenWidth : a full-width swipe rotates this fraction of a revolution
  //   mouseTurnsPerScreenWidth : the same for a mouse drag (desktop screens are wider)
  //   flingDamping             : e-folding rate (1/s) of the spin left over after release
  //   maxFlingTurnsPerSec      : ceiling on release velocity, so a flick cannot whip
  // A mouse drag can tilt as well (touch can't: vertical is its scroll). Unlike the
  // orbit, tilt is not free — the hero is composed level and the crystal's base runs
  // off the bottom of the frame — so it eases into soft limits and settles back to
  // level once released.
  //   maxTiltUp / maxTiltDown  : soft limits (rad) on the camera rising / dropping
  //   tiltReturnRate           : e-folding rate (1/s) back to level after release (0 holds)
  heroDragOrbit: {
    touchTurnsPerScreenWidth: 0.25,
    mouseTurnsPerScreenWidth: 0.3,
    flingDamping: 2.6,
    maxFlingTurnsPerSec: 0.35,
    maxTiltUp: 0.4,
    maxTiltDown: 0.25,
    tiltReturnRate: 1.5,
  },
};
// Raw drag tilt → applied tilt: near-linear for small drags, stiffening into the
// limit and never passing it, so the edge of the range reads as resistance rather
// than a wall. Negative tilt raises the camera (see getAuthoritativeHeroCameraSnapshot).
const heroDragTiltLimit = (tilt) =>
  tilt < 0 ? MOUSE_INTERACTION.heroDragOrbit.maxTiltUp : MOUSE_INTERACTION.heroDragOrbit.maxTiltDown;
const softHeroDragTilt = (tilt) => {
  const limit = heroDragTiltLimit(tilt);
  return limit * Math.tanh(tilt / limit);
};

// ─────────────────────────────────────────────────────────────────────────────
// INTRO REVEAL — the camera's opening move (see computeIntroPose). It starts close
// beside the crystal and just below it, out of shot (the layout's
// camera.positions.intro: only its distance from the crystal's axis and its height
// are used), climbs up the crystal while turning round it, so the crystal drops
// into frame in close-up, then pulls back to the hero framing. It faces the
// crystal's axis throughout (the layout's camera.targets.intro gives only the
// start look's height), so the view never pans sideways; it only rises, turns and
// pulls back. Phases are shares of the intro's time, each a smootherstep.
//   orbitSweep : extra turn (rad) round the crystal on top of the hero auto-orbit,
//                spent by the landing so the hero orbit carries on seamlessly
//   rise       : [start, end] of the climb (and the look rising with it)
//   dolly      : [start, end] of the pull back to the hero distance
const INTRO_REVEAL = {
  orbitSweep: 1.6,
  rise: [0, 0.75],
  dolly: [0.3, 1],
};
const introSmootherstep = ([start, end], x) => {
  const t = THREE.MathUtils.clamp((x - start) / Math.max(end - start, 1e-6), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const HERO_OVERVIEW_DIRECTOR_ENV_FORCE_PILOT =
  typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_CAMERA_DIRECTOR_HERO_OVERVIEW_PILOT != null
    ? String(import.meta.env.VITE_CAMERA_DIRECTOR_HERO_OVERVIEW_PILOT).toLowerCase() === 'true'
    : false;
const PROJECT_OVERVIEW_POSITION_SETTLE_EPSILON = 0.01;
const PROJECT_OVERVIEW_LOOKAT_SETTLE_EPSILON = 0.01;
const PROJECT_OVERVIEW_FOV_SETTLE_EPSILON = 0.02;
const PROJECT_OVERVIEW_PROGRESS_SETTLE_MIN = 0.99;
const HERO_OVERVIEW_PHASE_ORDER = ['fractureCharge', 'explosionImpulse', 'bulletTimeSlowdown', 'overviewTravel', 'overviewSettle', 'complete'];
const HERO_OVERVIEW_PILOT_PHASES = ['fractureCharge', 'explosionImpulse', 'bulletTimeSlowdown', 'overviewTravel', 'overviewSettle', 'complete'];
const HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG = HERO_OVERVIEW_CINEMATIC_RESOLVED;
const HERO_OVERVIEW_PILOT_CAMERA_TIMELINE = HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.derivedTimeline;
const HERO_OVERVIEW_CAMERA_FORCE = HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.cameraForce;
// The hero → index look target. The camera aims at the explosion (`focus`),
// turned by `share` of the index pose's own aim off it: the yaw and pitch
// between the explosion and the index's look target, as seen from the index
// camera. Interpolating that angle, rather than the look target's world
// position, moves the fragments steadily across the frame whatever the
// camera's distance; a world-space lerp swings the view further when the
// camera is close than when it is far. At share 1 at the index position it is
// exactly the index's look target.
// DEV: where the fragments' mean position (the scene's composition snapshot)
// lands on screen, in NDC (−1…1, film offset included), for the hero → index
// framing trace in the pilot samples.
const fragmentClusterNdcTemp = new THREE.Vector3();
const projectFragmentClusterForDiagnostics = (camera) => {
  if (!import.meta.env.DEV) return null;
  const centroid = globalThis.__crystalSceneVisibleCompositionSnapshot?.facetCentroid;
  if (!centroid) return null;
  camera.updateMatrixWorld();
  fragmentClusterNdcTemp.set(centroid.x, centroid.y, centroid.z).project(camera);
  return { x: Number(fragmentClusterNdcTemp.x.toFixed(4)), y: Number(fragmentClusterNdcTemp.y.toFixed(4)) };
};
const yawPitchDistance = (from, to) => {
  const dx = to.x - from.x; const dy = to.y - from.y; const dz = to.z - from.z;
  const flat = Math.hypot(dx, dz);
  return [Math.atan2(dx, dz), Math.atan2(dy, flat), Math.hypot(flat, dy)];
};
const composeHeroOverviewLookAt = (out, position, focus, toPose, share) => {
  if (share <= 0) return out.copy(focus);
  const [yawFocusEnd, pitchFocusEnd] = yawPitchDistance(toPose.position, focus);
  const [yawTargetEnd, pitchTargetEnd, distanceTargetEnd] = yawPitchDistance(toPose.position, toPose.lookAt);
  const [yawFocus, pitchFocus, distanceFocus] = yawPitchDistance(position, focus);
  const yawOffset = Math.atan2(Math.sin(yawTargetEnd - yawFocusEnd), Math.cos(yawTargetEnd - yawFocusEnd));
  const yaw = yawFocus + yawOffset * share;
  const pitch = pitchFocus + (pitchTargetEnd - pitchFocusEnd) * share;
  const distance = THREE.MathUtils.lerp(distanceFocus, distanceTargetEnd, share);
  return out.set(
    position.x + Math.sin(yaw) * Math.cos(pitch) * distance,
    position.y + Math.sin(pitch) * distance,
    position.z + Math.cos(yaw) * Math.cos(pitch) * distance,
  );
};
const resolveHeroOverviewCameraForceState = (elapsedSeconds) => {
  const cfg = HERO_OVERVIEW_CAMERA_FORCE;
  if (!cfg?.enabled || elapsedSeconds == null || elapsedSeconds < cfg.triggerAt) {
    return { active: false, phase: 'idle', offset: 0, shake: 0, triggerAt: cfg?.triggerAt ?? null };
  }
  const local = Math.max(0, elapsedSeconds - cfg.triggerAt);
  const pushEnd = cfg.pushbackDuration;
  const catchEnd = pushEnd + cfg.catchDuration;
  let phase = 'resolved';
  let offset = 0;
  if (local <= pushEnd) {
    phase = 'pushback';
    const t = (HERO_OVERVIEW_EASING[cfg.pushbackEase] || HERO_OVERVIEW_EASING.easeOutExpo)(local / Math.max(0.0001, pushEnd));
    offset = cfg.pushbackDistance * t;
  } else if (local <= catchEnd) {
    phase = 'catch';
    const t = (HERO_OVERVIEW_EASING[cfg.catchEase] || HERO_OVERVIEW_EASING.smoothSettle)((local - pushEnd) / Math.max(0.0001, cfg.catchDuration));
    offset = cfg.pushbackDistance * (1 - t);
  }
  const shakeActive = cfg.shakeAmplitude > 0 && local <= cfg.shakeDuration;
  const shakeEnvelope = shakeActive ? 1 - (local / Math.max(0.0001, cfg.shakeDuration)) : 0;
  const shake = cfg.shakeAmplitude * shakeEnvelope * Math.sin(local * cfg.shakeFrequency * Math.PI * 2);
  return { active: phase !== 'resolved' || shakeActive, phase, offset, shake, triggerAt: cfg.triggerAt, elapsedSinceTrigger: local };
};
const HERO_OVERVIEW_PILOT_CAMERA_MOTION = {
  fractureCharge: {
    punchDistance: 0,
    driftAmount: 0,
    notes: 'Camera remains locked to the first-write live Hero orbit pose.',
  },
  explosionImpulse: {
    punchDistance: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.explosionPunchDistance,
    punchDirection: 'toward-lookAt',
    driftAmount: 0,
    returnCompleteAt: 0.72,
    notes: 'Tiny push-in along the captured camera forward axis; lookAt/up/FOV/filmOffset stay stable and the punch resolves before bullet time begins.',
  },
  bulletTimeSlowdown: {
    punchDistance: 0,
    driftAmount: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.bulletTimeDriftDistance,
    driftDirection: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.bulletTimeDriftDistance > 0 ? 'away-from-lookAt' : 'none',
    notes: 'No camera drift by default; the suspended beat stays locked after impact so travel starts cleanly.',
  },
  overviewTravel: {
    punchDistance: 0,
    driftAmount: 0,
    notes: 'Position/lookAt/FOV/filmOffset interpolate only from held Hero pose to resolved Overview pose.',
  },
  overviewSettle: {
    punchDistance: 0,
    driftAmount: 0,
    notes: 'Final pose lock uses exact resolved Overview target with canonical up.',
  },
};
const HERO_OVERVIEW_PILOT_HOLD_PHASES = ['fractureCharge', 'explosionImpulse', 'bulletTimeSlowdown'];
const HERO_OVERVIEW_PILOT_PHASE_BEHAVIORS = {
  fractureCharge: { cameraOwner: 'pilot', behavior: 'hold-live-captured-hero-pose', writesCamera: true },
  explosionImpulse: { cameraOwner: 'pilot', behavior: 'baseline-equivalent-fracture-influence-or-hold', writesCamera: true },
  bulletTimeSlowdown: { cameraOwner: 'pilot', behavior: 'controlled-handoff-from-impact-to-travel', writesCamera: true },
  overviewTravel: { cameraOwner: 'pilot', behavior: 'interpolate-to-resolved-overview-pose', writesCamera: true },
  overviewSettle: { cameraOwner: 'pilot', behavior: 'settle-exact-resolved-overview-pose', writesCamera: true },
  complete: { cameraOwner: 'none', behavior: 'clear-ownership-and-handoff', writesCamera: false },
};

const isUccVerboseLogsEnabled = () => Boolean(globalThis?.__UCC_VERBOSE_LOGS__);

const UnifiedCameraController = ({
  animationData,
  config,
  restartToken = 0,
  isMobile = false,
  simplifiedAnimations = false,
  facetRefs = null,
  sharedCameraMoveProgressRef = null,
  introRevealRef = null,
  heroOverviewRuntime = null,
  heroOverviewExplosionClockRef = null,
  /**
   * The visit began on a deep link (/work, /about, /work/<slug>) that landed in
   * place, so the arrival intro is over before it started. Without this the
   * intro stays pending, and the first visit to the hero afterwards fired it:
   * a jump to the intro's dark close-up start pose, and the intro-dim held the
   * crystal's materials down. Read at mount only; a restart remount passes
   * false and replays the intro as usual.
   */
  introAlreadyPlayed = false,
  /**
   * The scene is mounted behind the loader while it is prepared. The intro still
   * arms as usual, but its clock is held at zero — camera on the authored start
   * pose, reveal dark — so it plays from the top once the loader hands off.
   */
  introHold = false,
}) => {
  const { camera } = useThree();
  const introHoldRef = useRef(introHold);
  introHoldRef.current = introHold;
  // Verbose per-frame/mount logging is off by default. Enable in the console:
  //   globalThis.__UCC_VERBOSE__ = true
  if (globalThis.__UCC_VERBOSE__) console.log('[UnifiedCameraController] mounted/rendered');

  // Input context
  const isTouchDeviceRef = useRef(false);

  // Orbit tracking
  const lastPointerRef = useRef({ x: 0, y: 0, time: 0 });
  const orbitVelocityRef = useRef(new THREE.Vector2(0, 0));
  const targetOrbitVelocityRef = useRef(new THREE.Vector2(0, 0));
  const userControlStrengthRef = useRef(0);
  const lastPointerMoveTimeRef = useRef(0);
  const pointerDirectionRef = useRef(new THREE.Vector2(0, 0));
  const pointerDirectionDistanceRef = useRef(0);
  const pointerSwitchDistanceRef = useRef(0);

  // Orbit angles
  const heroPolarAngleRef = useRef(0);
  const orbitDistanceRef = useRef(0);
  const heroOrbitCenterRef = useRef(new THREE.Vector3());

  // Track orbital rotation around the crystal during hero state
  const heroOrbitAngle = useRef(0);
  // Added to the hero orbit's angle (rad): where the intro lands it, relative
  // to tuning.baseAngle (see introIndexOffsetDegrees). Every return to the
  // hero lands there too.
  const heroOrbitAzimuthOffsetRef = useRef(0);
  // The camera's position at the start of the last two frames, so a move can
  // pick up the motion the camera already has.
  const cameraMotionSampleRef = useRef({ prev: null, last: null });
  // The timed project moves (config/projectRouteTiming.js; see
  // driveProjectRouteMove): the one running, the target the last frame aimed at,
  // and the pose the camera was at as that frame began.
  const projectRouteMoveRef = useRef(null);
  const projectRouteTargetRef = useRef(null);
  const projectRouteSampleRef = useRef({ position: new THREE.Vector3(), lookAt: new THREE.Vector3(), time: null, frame: -1 });
  const projectRoutePoseRef = useRef({ position: new THREE.Vector3(), lookAt: new THREE.Vector3(), fov: 0 });
  const projectRouteLookTempRef = useRef(new THREE.Vector3());
  const projectRouteVelocityTempRef = useRef(new THREE.Vector3());
  const projectRouteLookVelocityTempRef = useRef(new THREE.Vector3());
  // Frames the camera has been held waiting for a return to the hero to start
  // (see heroReturnPending at the end of useFrame).
  const heroReturnHoldFramesRef = useRef(0);
  // The hero → About orbit running, if any (driveHeroToAboutMove).
  const heroToAboutMoveRef = useRef(null);
  const impactBackTempRef = useRef(new THREE.Vector3());
  // Reduced motion turns the camera's impact reaction off.
  const reducedMotionRef = useRef(typeof window !== 'undefined' && Boolean(window.matchMedia?.(MQ_REDUCED_MOTION).matches));
  const isOrbitingRef = useRef(false);
  const orbitRadiusRef = useRef(0);
  const orbitHeightRef = useRef(0);

  // Subtle mouse parallax (overview/project) + slow auto-orbit (about) layered on the
  // settled fallback camera. Eased angle refs persist between frames; temp vectors are
  // reused each frame to avoid allocations.
  const parallaxAzimuthRef = useRef(0);
  const parallaxPolarRef = useRef(0);
  const parallaxOffsetTempRef = useRef(new THREE.Vector3());
  const parallaxRightTempRef = useRef(new THREE.Vector3());
  const parallaxAimTempRef = useRef(new THREE.Vector3());
  // Normalized [-1,1] mouse position from a window listener. The canvas has
  // pointerEvents:none (PerformanceManagerV2), so r3f's state.pointer never updates — the
  // hero orbit listens on window for the same reason.
  const parallaxPointerRef = useRef(new THREE.Vector2(0, 0));
  // Latch: once the camera has settled in a zone, keep parallax active even though applying
  // the offset momentarily un-settles the camera. Without this the offset toggles on/off
  // every frame and the camera jumps. Reset on zone change.
  const parallaxLatchRef = useRef(false);
  // Hero orbit under a finger or a mouse drag. `offset` is folded into the orbit
  // angle; `velocity` (rad/s) is the fling left after release, decaying back to the
  // plain auto-orbit; `dragging` freezes that decay while the drag is still held.
  // `tilt` is the mouse drag's raw vertical travel (rad, + drops the camera); what
  // reaches the camera is that run through the soft limits (softHeroDragTilt).
  const heroDragOrbitRef = useRef({ offset: 0, velocity: 0, dragging: false, tilt: 0 });
  // The hero's eased mouse sway toward the cursor, kept apart from the drag offset
  // so the two can be summed (and the sway held still while a drag is in hand).
  const heroMouseSwayRef = useRef({ azimuth: 0, polar: 0 });
  
  // Current camera target tracking
  const currentTarget = useRef({
    position: new THREE.Vector3(),
    lookAt: new THREE.Vector3(), 
    fov: 45
  });
  
  // Adaptive animation speeds based on distance
  const animationSpeed = useRef({
    position: 0.03,
    lookAt: 0.03,
    fov: 0.03
  });

  // Track last camera config to detect changes
  const lastCameraConfig = useRef(null);
  const cameraMoveBaselineRef = useRef({ position: 0, lookAt: 0, fov: 0 });
  const cameraMoveProgressRef = useRef(1);
  const projectTargetLockRef = useRef({
    facetKey: null,
    target: null,
    source: 'config'
  });

  // Track when camera has reached its target
  const settleFrameCount = useRef(0);
  const cameraSettledRef = useRef(false);
  const SETTLE_EPSILON = 0.01;
  const SETTLE_FRAMES = 5;

  // ADDED: Additional tracking for orbit initiation
  const orbitInitDelayRef = useRef(0);
  const ORBIT_DELAY_FRAMES = 30; // Wait 30 frames after settling before starting orbit
  const FORCE_AUTHORITATIVE_HERO_TO_OVERVIEW_TRANSITION = true;
  const FORCE_AUTHORITATIVE_OVERVIEW_TO_HERO_TRANSITION = true;
  // Longest the camera holds still waiting for a return to the hero to start
  // (~0.5s at 60fps); in practice it is a frame or two.
  const HERO_RETURN_HOLD_MAX_FRAMES = 30;
  const FORCE_LOCK_HERO_TO_OVERVIEW_CAMERA = false;
  const HERO_TO_OVERVIEW_PRE_DELAY = 0;
  const MAX_FORCED_TRANSITION_DELTA = 1 / 60;
  const TRACE_HERO_TO_OVERVIEW_CAMERA_STATE = true;
  const DEFAULT_HERO_TUNING = {
    radius: 7,
    height: 0.8,
    orbitSpeed: 0.08,
    baseAngle: 0,
    lookAtYOffset: 0,
    // Where the intro lands the hero camera: this many degrees round from the
    // index camera's azimuth, + the way the auto-orbit turns. null lands it on
    // baseAngle.
    introIndexOffsetDegrees: null,
  };
  const FORCE_STABLE_HERO_CAMERA = false;
  const lastCameraStateRef = useRef(null);
  // Seeded from `introAlreadyPlayed` on a deep-link arrival (see the prop).
  const introStartedRef = useRef(introAlreadyPlayed);
  const introPlayedRef = useRef(introAlreadyPlayed);
  const introActiveRef = useRef(false);
  const introStartTimeRef = useRef(0);
  // Publish the intro's clock for the DOM (lib/introTimeline): a fresh mount (the
  // first load, or a Restart) waits for its intro; a deep-link arrival has none.
  useEffect(() => {
    setIntroTimeline(introAlreadyPlayed ? 'done' : 'pending');
  }, [introAlreadyPlayed]);
  const introFromRef = useRef({
    position: new THREE.Vector3(),
    lookAt: new THREE.Vector3(),
    fov: 45
  });
  const introToRef = useRef({
    position: new THREE.Vector3(),
    lookAt: new THREE.Vector3(),
    fov: 45
  });
  const POINTER_IDLE_MS = 400;
  const POINTER_RETURN_DELAY = 0.25;
  const POINTER_RETURN_FADE = 0.7;
  const POINTER_DECAY = 0.992;
  const POINTER_DEADZONE = 0.00008;
  const POINTER_DIRECTION_DISTANCE = 0.00055;
  const POINTER_DIRECTION_DOT = 0.48;
  const POINTER_MAX_SPEED = 0.0021;
  // Mouse interaction feel — tune these in MOUSE_INTERACTION at the top of this file.
  const PARALLAX_MAX_AZIMUTH = MOUSE_INTERACTION.overviewProject.maxAzimuth;
  const PARALLAX_MAX_POLAR = MOUSE_INTERACTION.overviewProject.maxPolar;
  const PARALLAX_EASE_K = MOUSE_INTERACTION.overviewProject.easeK;
  const ABOUT_AUTO_ORBIT_SPEED = MOUSE_INTERACTION.aboutOrbitSpeed;
  const HERO_PARALLAX_MAX_AZIMUTH = MOUSE_INTERACTION.hero.maxAzimuth;
  const HERO_PARALLAX_MAX_POLAR = MOUSE_INTERACTION.hero.maxPolar;
  const HERO_PARALLAX_EASE_K = MOUSE_INTERACTION.hero.easeK;
  const HERO_DRAG_ORBIT_TOUCH_TURNS_PER_SCREEN_WIDTH = MOUSE_INTERACTION.heroDragOrbit.touchTurnsPerScreenWidth;
  const HERO_DRAG_ORBIT_MOUSE_TURNS_PER_SCREEN_WIDTH = MOUSE_INTERACTION.heroDragOrbit.mouseTurnsPerScreenWidth;
  const HERO_DRAG_ORBIT_FLING_DAMPING = MOUSE_INTERACTION.heroDragOrbit.flingDamping;
  const HERO_DRAG_ORBIT_MAX_FLING = MOUSE_INTERACTION.heroDragOrbit.maxFlingTurnsPerSec * Math.PI * 2;
  const HERO_DRAG_TILT_RETURN_RATE = MOUSE_INTERACTION.heroDragOrbit.tiltReturnRate;
  // Shared with the DOM (lib/introTimeline), which times the hero copy against it.
  const INTRO_DURATION_MS = INTRO_TIMELINE_DURATION_MS;
  // Reveal easing exponent. The reveal = smoothstep(progress) ** this. >1 biases the
  // curve toward dark values — the crystal crawls through the low/dark range for
  // longer before blooming. smoothstep keeps both ends' slope at 0, so raising the
  // exponent lengthens the dark phase without making the start or landing abrupt.
  const INTRO_REVEAL_GAMMA = 3;
  // Crystal materials with an EXPLICIT envMap (medium/low/mobile tiers) whose
  // envMapIntensity we scale during the intro. High tier's crystal has no explicit
  // envMap (reads scene.environment), so it is handled by the scene-intensity prop
  // instead and is intentionally excluded here to avoid double-dimming.
  const introDimMaterialsRef = useRef([]);
  const introDimCapturedRef = useRef(false);
  // The intro's pose at `elapsedMs` (see INTRO_REVEAL). Position: the hero's
  // continuous auto-orbit, running from the first frame at the hero's own
  // `orbitSpeed` (rad/sec) and phased to reach the hero azimuth exactly as the intro
  // completes, where the hero branch picks the orbit up (its clock is seeded on
  // completion), plus the extra sweep, which eases out to nothing by then; so the
  // rotation carries straight through the landing. The climb (height) and the pull
  // back (distance from the axis) run on their own phases from the authored start's
  // height and distance; its angle is ignored. Look: a point on the crystal's axis,
  // rising with the climb from the authored start look's height to the hero's.
  const computeIntroPose = (outPosition, outLookAt, startPos, startLook, heroPos, heroLook, orbitCenter, elapsedMs, orbitSpeed) => {
    const sdx = startPos.x - orbitCenter.x, sdz = startPos.z - orbitCenter.z;
    const hdx = heroPos.x - orbitCenter.x, hdz = heroPos.z - orbitCenter.z;
    const startRadius = Math.hypot(sdx, sdz);
    const heroRadius = Math.hypot(hdx, hdz);
    const startHeight = startPos.y - orbitCenter.y;
    const heroHeight = heroPos.y - orbitCenter.y;
    const heroAz = Math.atan2(hdx, hdz);
    const clampedMs = THREE.MathUtils.clamp(elapsedMs, 0, INTRO_DURATION_MS);
    const progress = clampedMs / INTRO_DURATION_MS;
    const remainingSec = (INTRO_DURATION_MS - clampedMs) / 1000;
    const speed = Number.isFinite(orbitSpeed) ? orbitSpeed : DEFAULT_HERO_TUNING.orbitSpeed;
    const sweepLeft = INTRO_REVEAL.orbitSweep * (1 - introSmootherstep([0, 1], progress));
    const az = heroAz - remainingSec * speed - sweepLeft;
    const rise = introSmootherstep(INTRO_REVEAL.rise, progress);
    const dolly = introSmootherstep(INTRO_REVEAL.dolly, progress);

    const radius = startRadius + (heroRadius - startRadius) * dolly;
    const height = startHeight + (heroHeight - startHeight) * rise;

    outPosition.set(
      orbitCenter.x + Math.sin(az) * radius,
      orbitCenter.y + height,
      orbitCenter.z + Math.cos(az) * radius,
    );
    outLookAt.set(
      heroLook.x,
      startLook.y + (heroLook.y - startLook.y) * rise,
      heroLook.z,
    );
    return outPosition;
  };
  const HERO_VERTICAL_FRAMING_SCALE = 0; // Temporary isolate: disable authored Y framing
  const HERO_VERTICAL_FRAMING_SIGN = 1;
  const FRACTURE_TILT_RADIANS = 0.045;
  const FRACTURE_PITCH_UP_RADIANS = -0.012;
  const FRACTURE_TILT_RELEASE_DISTANCE = 0.015;
  const fractureTiltRef = useRef(0);
  const fractureTiltActiveRef = useRef(false);
  const fractureTiltAnchorPositionRef = useRef(new THREE.Vector3());
  const fractureTiltAnchorLookAtRef = useRef(new THREE.Vector3());
  const introLookAtTempRef = useRef(new THREE.Vector3());
  const currentDirectionTempRef = useRef(new THREE.Vector3());
  const targetDirectionTempRef = useRef(new THREE.Vector3());
  const heroCompositionOffsetRef = useRef(new THREE.Vector3());
  const heroCompositionLateralRef = useRef(0);
  const heroVerticalOffsetRef = useRef(0);
  const newLookAtTempRef = useRef(new THREE.Vector3());
  const lastCrystalFormRef = useRef(animationData?.crystalForm ?? 'whole');
  const fractureJumpFrameRef = useRef(false);
  const lastDebugSecondRef = useRef(-1);
  const lastHeroOrbitDebugSecondRef = useRef(-1);
  const lastBranchDebugSecondRef = useRef(-1);
  const introFinalTargetDebugRef = useRef(new THREE.Vector3());
  const authoritativeHeroIntroToRef = useRef({
    position: new THREE.Vector3(),
    lookAtTarget: new THREE.Vector3(),
    filmOffsetX: 0,
    angle: 0,
    elapsed: 0,
  });
  const authoritativeHeroIntroCapturedRef = useRef(false);
  const heroOrbitStartTimeRef = useRef(0);
  const explosionSyncStartRef = useRef(null);
  const explosionFirstFrameLoggedRef = useRef(false);
  const explosionCameraTraceUntilRef = useRef(0);
  const firstPostHeroExplosionWriteLoggedRef = useRef(false);
  const lastAuthoritativeHeroSnapshotRef = useRef(null);
  const latestAuthoritativeHeroSnapshotRef = useRef(null);
  const heroExitSnapshotRef = useRef(null);
  const previousWasPlainHeroRef = useRef(false);
  // The hero has been left since the last return to it began (see the forced
  // overview → hero transition).
  const heroLeftSinceReturnRef = useRef(false);
  const fractureTiltLockSeededRef = useRef(false);
  const fractureTiltAnchorSeededFromLiveHeroRef = useRef(false);
  const heroExplosionTransitionRef = useRef({
    active: false,
    startedAt: 0,
    duration: 0.7,
    startPosition: new THREE.Vector3(),
    startLookAt: new THREE.Vector3(),
    destinationPosition: new THREE.Vector3(),
    destinationLookAt: new THREE.Vector3(),
    startFilmOffset: 0,
    destinationFilmOffset: 0,
  });
  const authoritativeHeroToOverviewTransitionRef = useRef({
    active: false,
    progress: 0,
    divergenceWarned: false,
    delayElapsed: 0,
    delayStartLogged: false,
    startTime: 0,
    duration: 1.0,
    from: null,
    to: null,
  });
  const authoritativeOverviewToHeroTransitionRef = useRef({
    active: false,
    progress: 0,
    divergenceWarned: false,
    startTime: 0,
    duration: 1.0,
    from: null,
    to: null,
  });
  const HERO_TO_OVERVIEW_HANDOFF_LOCK_FRAMES = 2;
  const heroToOverviewHandoffPendingRef = useRef(null);
  const heroToOverviewHandoffLockFramesRef = useRef(0);
  const heroToOverviewSharedProgressMaxRef = useRef(0);
  const heroToOverviewTransitionStartedForExitRef = useRef(false);
  const heroToOverviewLastForcedFinalRef = useRef(null);
  const heroToOverviewAwaitFirstNormalFrameRef = useRef(false);
  const heroToOverviewForcedCompleteFrameRef = useRef(null);
  const heroToOverviewHandoffSeamRowsRef = useRef([]);
  const heroToOverviewFullTimelineRef = useRef({
    rows: [],
    markers: [],
    maxRows: 400,
    active: false,
    runId: null,
    lastPhase: null,
    lastWriter: null,
    lastStateKey: null,
    forcedCompleteFrame: null,
  });
  const heroToOverviewTraceRef = useRef([]);
  const heroToOverviewTraceMetaRef = useRef({ active: false, endTime: 0, forcedFinal: null, prevSample: null });
  const heroToOverviewPhaseBoundaryTraceRef = useRef([]);
  const heroToOverviewPhaseBoundaryMetaRef = useRef({ switchIndex: null, printed: false });
  const heroOverviewCameraHookBranchLoggedRef = useRef(false);
  const heroOverviewCameraHookPhaseLoggedRef = useRef(new Set());
  const heroOverviewCameraTimingResolvedLoggedRef = useRef(false);
  const heroOverviewCameraCurveSampleLoggedRef = useRef(new Set());
  const lastCameraWriteSecondRef = useRef(-1);
  const lastCameraWriterRef = useRef('none');
  const lastCameraWriteReasonRef = useRef('none');
  const prevStateRef = useRef(animationData?.state ?? null);
  const prevCameraStateRef = useRef(animationData?.cameraState ?? null);
  const configCheckLoggedRef = useRef(false);
  const stableHeroPositionRef = useRef(new THREE.Vector3(0, 0.8, 7));
  const cameraDirectorPilotRef = useRef({
    active: false,
    transition: null,
    fromState: null,
    toState: null,
    selectedProject: null,
    completedLogged: false,
  });
  const heroOverviewPilotRef = useRef({
    active: false,
    key: null,
    blockedReason: null,
    transition: null,
  });
  const heroOverviewPilotDiagnosticsRef = useRef({
    samples: [],
    maxSamples: 80,
    lastSummary: null,
  });
  const lastHeroOverviewPilotAttemptKeyRef = useRef(null);
  const heroOverviewPilotBadTargetWarnedRef = useRef(false);
  const projectOverviewPilotParityRef = useRef({
    runs: [],
    activeRun: null,
    maxRuns: 20,
  });
  const lastProjectToOverviewSourceProjectIdRef = useRef(null);
  const lastOverviewToProjectKeyRef = useRef(null);
  const blockedOverviewToProjectKeyRef = useRef(null);
  const lastProjectToProjectHandledKeyRef = useRef(null);
  const blockedProjectToProjectKeyRef = useRef(null);
  const blockedProjectToProjectStartKeyRef = useRef(null);
  const projectProjectCurveLogKeyRef = useRef(null);
  const projectProjectProgressMetaRef = useRef({
    rawProgress: null,
    easedProgress: null,
    cameraPositionProgress: null,
    facetProgressSource: 'unknown',
  });
  const startPoseLogKeyRef = useRef(null);
  const preStartContinuityLogKeyRef = useRef(null);
  const startContinuityLogKeyRef = useRef(null);
  const projectOverviewTargetParityLogKeyRef = useRef(null);
  const overviewProjectShadowRef = useRef({
    active: false,
    transitionId: null,
    startedAt: null,
    startedFrame: null,
    completedAt: null,
    completedFrame: null,
    startSample: null,
    completionSample: null,
    samples: [],
    timeline: [],
    maxSamples: 120,
    maxTimelineRows: 240,
    printedStartForTransition: null,
    printedCompletionForTransition: null,
    lastSkipReason: null,
    frameDeltaAccum: 0,
    eventMarks: {
      state: null,
      cameraState: null,
      viewMode: null,
      focusedProject: null,
      selectedProject: null,
    },
    intentEdgeKey: null,
    suppressedIntentRepeatCount: 0,
    truePreTransitionCaptured: false,
    earliestCapturedAfterStateFlip: null,
  });
  const overviewProjectPilotParityRef = useRef({
    runs: [],
    activeRun: null,
    maxRuns: 20,
  });
  const projectProjectPilotParityRef = useRef({
    runs: [],
    activeRun: null,
    maxRuns: 20,
  });
  const pilotHandoffDebugRef = useRef({
    pending: null,
  });
  const projectProjectActivationLogKeyRef = useRef(null);
  const projectProjectActivationMatchedLogKeyRef = useRef(null);
  const projectProjectIdSnapshotLogKeyRef = useRef(null);
  const previousSelectedProjectRef = useRef(null);
  const lastStableProjectIdRef = useRef(null);
  const previousFramePoseRef = useRef({
    position: null,
    lookAt: null,
    fov: null,
    filmOffset: null,
    state: null,
    cameraState: null,
    viewMode: null,
    focusedProject: null,
  });
  const lastVisibleHeroPoseRef = useRef(null);
  const lastHeroOrbitRenderedPoseRef = useRef(null);
  const lastAuthoritativeHeroRenderedPoseRef = useRef(null);
  const heroOverviewPrePilotHeroTraceRef = useRef({
    rows: [],
    maxRows: 180,
    pilotActivationFrame: null,
    pilotFirstWriteFrame: null,
  });
  const heroOverviewVisibleCompositionTraceRef = useRef({
    rows: [],
    maxRows: 240,
    pilotActivationFrame: null,
    pilotFirstWriteFrame: null,
  });
  const cameraFrameIndexRef = useRef(0);

  const getCameraDirectorRouteMode = ({ modeGlobalName, legacyEnableGlobalName, envForcePilot = false, defaultMode = 'pilot' }) => {
    if (import.meta.env.DEV) {
      const explicitMode = typeof globalThis?.[modeGlobalName] === 'string'
        ? globalThis[modeGlobalName].toLowerCase()
        : null;
      if (explicitMode === 'legacy') return 'legacy';
      if (explicitMode === 'pilot' || explicitMode === 'director') return 'pilot';

      // Backwards-compatible DEV shim for old enable flags. New tests should prefer
      // the explicit `__*_CAMERA_MODE__ = 'legacy'` fallback controls below.
      if (typeof globalThis?.[legacyEnableGlobalName] === 'boolean') {
        return globalThis[legacyEnableGlobalName] ? 'pilot' : 'legacy';
      }
      if (envForcePilot) return 'pilot';
    }
    return defaultMode;
  };
  // overview→project defaults to LEGACY: the legacy exponential-settle path is the
  // perfectly-tuned transition the CLICK uses (clicks miss pilot activation because
  // focusedProject lags the cameraState edge, so they fall to legacy). Scrolling in
  // aligns focusedProject on the edge and DID fire the pilot, producing a different,
  // worse transition. Forcing legacy makes scroll match the click and leaves clicks
  // unchanged. DEV can still opt into the pilot with __OVERVIEW_PROJECT_CAMERA_MODE__ = 'pilot'.
  const isOverviewToProjectPilotEnabled = () =>
    getCameraDirectorRouteMode({
      modeGlobalName: '__OVERVIEW_PROJECT_CAMERA_MODE__',
      legacyEnableGlobalName: '__ENABLE_CAMERA_DIRECTOR_OVERVIEW_TO_PROJECT__',
      defaultMode: 'legacy',
    }) === 'pilot';
  // project→overview and project→project default to LEGACY: the legacy
  // exponential-settle path is preemptible (it lerps toward a target that updates
  // with cameraState/focusedProject), so scrolling DURING a transition smoothly
  // re-targets instead of breaking. The pilot captures a fixed toPose and blocks
  // re-activation while active, so a mid-flight scroll left it finishing to a stale
  // target = the halfway/broken state. Legacy also matches the tuned click path.
  // DEV can still opt into the pilot per route via __*_CAMERA_MODE__ = 'pilot'.
  const isProjectToOverviewPilotEnabled = () =>
    getCameraDirectorRouteMode({
      modeGlobalName: '__PROJECT_OVERVIEW_CAMERA_MODE__',
      legacyEnableGlobalName: '__ENABLE_CAMERA_DIRECTOR_PROJECT_TO_OVERVIEW__',
      defaultMode: 'legacy',
    }) === 'pilot';
  const isProjectToProjectPilotEnabled = () =>
    getCameraDirectorRouteMode({
      modeGlobalName: '__PROJECT_PROJECT_CAMERA_MODE__',
      legacyEnableGlobalName: '__ENABLE_CAMERA_DIRECTOR_PROJECT_TO_PROJECT__',
      defaultMode: 'legacy',
    }) === 'pilot';
  const isHeroToOverviewPilotEnabled = () =>
    getCameraDirectorRouteMode({
      modeGlobalName: '__HERO_OVERVIEW_CAMERA_MODE__',
      legacyEnableGlobalName: '__ENABLE_CAMERA_DIRECTOR_HERO_OVERVIEW__',
      envForcePilot: HERO_OVERVIEW_DIRECTOR_ENV_FORCE_PILOT,
    }) === 'pilot';
  const isHeroOverviewDiagnosticsEnabled = () =>
    import.meta.env.DEV && Boolean(globalThis?.__HERO_OVERVIEW_PILOT_DIAGNOSTICS__);

  const heroOverviewDirectorRef = useRef({
    active: false,
    transitionId: null,
    startedFrame: 0,
    releasedFrame: 0,
    directorActivatedCount: 0,
    totalDirectorActivatedCount: 0,
    directorCameraFrames: 0,
    directorFragmentFrames: 0,
    blockedLegacyCameraFrames: 0,
    blockedLegacyFragmentFrames: 0,
    cameraCaptureCount: 0,
    cameraEndResolveCount: 0,
    fragmentCaptureCount: 0,
    fragmentEndResolveCount: 0,
    cameraStart: null,
    cameraEnd: null,
    lastCameraProgress: 0,
    cameraProgressMonotonic: true,
    cameraFramesHeldAtFinal: 0,
    touchedGlobalCameraSettledState: false,
    touchedGlobalCameraProgressState: false,
    clearedDirectorRefsOnRelease: false,
  });
  const frameCounterRef = useRef(0);

  const heroOverviewHandoffRef = useRef({
    pendingFirstNormalFrameLog: false,
    logged: false,
    expectedOverviewPosition: null,
    expectedOverviewLookAt: null,
    expectedFilmOffset: 0,
    expectedFov: 44,
    expectedZoom: 1,
    firstNormalWriterAfterRelease: null,
    firstNormalFrameCameraDelta: null,
    firstNormalFrameLookAtDelta: null,
    firstNormalFrameFilmOffsetDelta: null,
    firstNormalFrameFovDelta: null,
    firstNormalFrameZoomDelta: null,
    firstNormalFrameWasNoOp: null,
    normalOverviewStateSeededOnRelease: false,
  });


  const overviewPrewarmRef = useRef({
    overviewPrewarmRan: false,
    overviewPrewarmFrame: null,
    overviewPrewarmHadLayoutData: false,
    overviewPrewarmConfigSource: 'unresolved',
    position: null,
    lookAt: null,
    filmOffset: 0,
    fov: 44,
    zoom: 1,
    usedPrewarmedOverviewStateAtDirectorRelease: false,
    firstHeroOverviewHadPrewarmedOverviewState: false,
    firstHeroOverviewUsedLazyOverviewInit: false,
    firstRunBlipRisk: true,
    firstTransitionSeen: false,
  });
  const applyFractureTilt = () => {
    if (!fractureTiltActiveRef.current) return;

    if (
      Math.abs(fractureTiltRef.current) > 0.00001 ||
      Math.abs(FRACTURE_PITCH_UP_RADIANS) > 0.00001
    ) {
      camera.rotateX(FRACTURE_PITCH_UP_RADIANS);
      camera.rotateZ(fractureTiltRef.current);
    }

    if (animationData?.cameraState !== 'hero') {
      const movedDistance = camera.position.distanceTo(fractureTiltAnchorPositionRef.current);
      if (movedDistance > FRACTURE_TILT_RELEASE_DISTANCE) {
        fractureTiltActiveRef.current = false;
        fractureTiltRef.current = 0;
      }
    }
  };

  const resolveHeroOverviewCameraOffset = (runtimeState, runtimeSettings, basePosition, lookAtTarget) => {
    const zeroOffset = new THREE.Vector3(0, 0, 0);
    if (!runtimeState || !runtimeState.active) return zeroOffset;

    const phase = runtimeState.phase;
    const progress = THREE.MathUtils.clamp(runtimeState.progress ?? 0, 0, 1);
    const timing = runtimeState.timing || runtimeSettings || {};
    const pushbackDistance = Math.max(0, Number(timing.cameraPushbackDistance ?? 0));
    const pushbackStrength = Math.max(0, Number(timing.cameraPushbackStrength ?? 0));
    const decayStart = THREE.MathUtils.clamp(Number(timing.cameraPushbackDecayStart ?? 0.18), 0, 1);
    const decayEnd = THREE.MathUtils.clamp(Number(timing.cameraPushbackDecayEnd ?? 0.68), decayStart, 1);

    if (pushbackDistance <= 0 || pushbackStrength <= 0) return zeroOffset;
    if (phase !== 'explosionImpulse' && phase !== 'bulletTimeSlowdown') return zeroOffset;

    const smoothstep = (v) => {
      const p = THREE.MathUtils.clamp(v, 0, 1);
      return p * p * (3 - 2 * p);
    };

    let phaseAmount = 1;
    if (phase === 'explosionImpulse') {
      const phaseStart = THREE.MathUtils.clamp(timing.fractureChargeEnd ?? 0, 0, 1);
      const phaseEnd = THREE.MathUtils.clamp(timing.explosionImpulseEnd ?? phaseStart, phaseStart, 1);
      const local = phaseEnd > phaseStart ? (progress - phaseStart) / (phaseEnd - phaseStart) : 1;
      phaseAmount = Math.max(0.6, smoothstep(local));
    } else if (progress >= decayStart) {
      const decayT = decayEnd > decayStart ? (progress - decayStart) / (decayEnd - decayStart) : 1;
      phaseAmount = 1 - smoothstep(decayT);
    }

    const pushbackAmount = Math.max(0, pushbackDistance * pushbackStrength * phaseAmount);
    if (pushbackAmount <= 0.000001) return zeroOffset;

    const viewDirection = new THREE.Vector3().subVectors(lookAtTarget, basePosition);
    if (viewDirection.lengthSq() <= 0.0000001) return zeroOffset;
    const pushbackDirection = viewDirection.normalize().multiplyScalar(-1);
    return pushbackDirection.multiplyScalar(pushbackAmount);
  };

  const deriveExplosionClockRuntimeState = (explosionClock, runtimeTiming) => {
    if (!explosionClock?.active) return null;
    const timing = runtimeTiming || {};
    const fractureChargeEnd = THREE.MathUtils.clamp(timing.fractureChargeEnd ?? 0.0933333333, 0, 1);
    const explosionImpulseEnd = THREE.MathUtils.clamp(timing.explosionImpulseEnd ?? 0.24, fractureChargeEnd, 1);
    const bulletTimeSlowdownEnd = THREE.MathUtils.clamp(timing.bulletTimeSlowdownEnd ?? 0.72, explosionImpulseEnd, 1);
    const overviewSettleEnd = THREE.MathUtils.clamp(timing.overviewSettleEnd ?? 1, bulletTimeSlowdownEnd, 1);
    const progress = THREE.MathUtils.clamp(explosionClock.progress ?? 0, 0, 1);
    const mappedMainProgress = THREE.MathUtils.lerp(fractureChargeEnd, 1, progress);
    let phase = 'complete';
    if (mappedMainProgress < explosionImpulseEnd) phase = 'explosionImpulse';
    else if (mappedMainProgress < bulletTimeSlowdownEnd) phase = 'bulletTimeSlowdown';
    else if (mappedMainProgress < overviewSettleEnd) phase = 'overviewSettle';
    return { active: true, progress, phase, timing, startedAt: explosionClock.startedAt, elapsedMs: explosionClock.elapsedMs };
  };

  const syncFractureTiltState = (elapsedSeconds = 0) => {
    const currentCrystalForm = animationData?.crystalForm ?? 'whole';
    const previousCrystalForm = lastCrystalFormRef.current;

    if (previousCrystalForm !== 'exploded' && currentCrystalForm === 'exploded') {
      const shouldApplyHeroFractureTilt = animationData?.cameraState === 'hero';

      if (shouldApplyHeroFractureTilt) {
        const isPlainHero =
          animationData?.state === 'hero' &&
          animationData?.cameraState === 'hero' &&
          !animationData?.focusedProject &&
          !animationData?.focusedFacet;
        let seededFromAuthoritative = false;
        let authoritativeSnapshot = null;
        if (isPlainHero) {
          const beforeSyncPosition = camera.position.clone();
          const center = getHeroOrbitCenter();
          const { tuning } = resolveHeroTuning(config);
          const filmOffsetX = resolveHeroFilmOffsetX(center).value;
          authoritativeSnapshot = getCurrentAuthoritativeHeroSnapshot({
            elapsed: elapsedSeconds,
            center,
            tuning,
            filmOffsetX,
            orbitStartTime: heroOrbitStartTimeRef.current,
          });
          const orbitElapsed = elapsedSeconds - heroOrbitStartTimeRef.current;
          const seedPositionDelta = beforeSyncPosition.distanceTo(authoritativeSnapshot.position);
          const fractureStartSource = heroExitSnapshotRef.current
            || latestAuthoritativeHeroSnapshotRef.current
            || null;
          const sourceType = heroExitSnapshotRef.current
            ? 'heroExitSnapshot'
            : (latestAuthoritativeHeroSnapshotRef.current ? 'latestAuthoritativeHeroSnapshot' : 'currentCameraFallback');
          const sourcePosition = fractureStartSource?.position || beforeSyncPosition;
          const sourceLookAt = fractureStartSource?.lookAtTarget || authoritativeSnapshot.lookAtTarget;
          const sourceFilmOffset = Number.isFinite(fractureStartSource?.filmOffsetX)
            ? fractureStartSource.filmOffsetX
            : filmOffsetX;
          fractureTiltAnchorPositionRef.current.copy(sourcePosition);
          fractureTiltAnchorLookAtRef.current.copy(sourceLookAt);
          camera.position.copy(beforeSyncPosition);
          camera.lookAt(sourceLookAt);
          camera.filmOffset = sourceFilmOffset;
          camera.updateProjectionMatrix();
          currentTarget.current.position.copy(beforeSyncPosition);
          currentTarget.current.lookAt.copy(authoritativeSnapshot.lookAtTarget);
          seededFromAuthoritative = true;
          fractureTiltLockSeededRef.current = true;
          fractureTiltAnchorSeededFromLiveHeroRef.current = true;
          explosionSyncStartRef.current = {
            startPosition: beforeSyncPosition.clone(),
            startLookAt: authoritativeSnapshot.lookAtTarget.clone(),
            destinationPosition: currentTarget.current.position.clone(),
            destinationLookAt: currentTarget.current.lookAt.clone(),
          };
          explosionFirstFrameLoggedRef.current = false;
          explosionCameraTraceUntilRef.current = elapsedSeconds + 1.5;
          firstPostHeroExplosionWriteLoggedRef.current = false;
          console.log('[UCC EXPLOSION SYNC START]', {
            state: animationData?.state,
            cameraState: animationData?.cameraState,
            focusedProject: animationData?.focusedProject ?? null,
            focusedFacet: animationData?.focusedFacet ?? null,
            cameraPositionBeforeSync: beforeSyncPosition.toArray(),
            authoritativeSnapshotPosition: authoritativeSnapshot.position.toArray(),
            authoritativeSnapshotLookAtTarget: authoritativeSnapshot.lookAtTarget.toArray(),
            authoritativeSnapshotFilmOffsetX: authoritativeSnapshot.filmOffsetX,
            transitionStartPositionAfterSync: camera.position.toArray(),
            transitionStartLookAtAfterSync: currentTarget.current.lookAt.toArray(),
            transitionDestinationPosition: currentTarget.current.position.toArray(),
            transitionDestinationLookAt: currentTarget.current.lookAt.toArray(),
            legacyHeroStartUsed: false,
          });
          console.log('[UCC FRACTURE LIVE HERO START]', {
            elapsed: elapsedSeconds,
            cameraPositionBeforeSeed: beforeSyncPosition.toArray(),
            liveAuthoritativeSnapshotPosition: authoritativeSnapshot.position.toArray(),
            seededFractureAnchorPosition: fractureTiltAnchorPositionRef.current.toArray(),
            previousLatestAuthoritativeSnapshotPosition:
              lastAuthoritativeHeroSnapshotRef.current?.position?.toArray?.() || null,
            deltaCameraBeforeVsSeed: beforeSyncPosition.distanceTo(fractureTiltAnchorPositionRef.current),
            deltaAuthoritativeVsSeed: authoritativeSnapshot.position.distanceTo(fractureTiltAnchorPositionRef.current),
            lookAtTarget: fractureTiltAnchorLookAtRef.current.toArray(),
            filmOffset: camera.filmOffset,
            orbitElapsed,
            angle: authoritativeSnapshot.angle,
          });
          console.log('[UCC FRACTURE START SOURCE]', {
            sourceUsed: sourceType,
            sourceAge: fractureStartSource?.elapsed !== undefined
              ? Math.max(0, elapsedSeconds - fractureStartSource.elapsed)
              : null,
            sourcePosition: sourcePosition.toArray(),
            sourceLookAt: sourceLookAt.toArray(),
            sourceFilmOffset,
            currentCameraPositionAtFractureStart: beforeSyncPosition.toArray(),
            deltaSourceVsCurrentCamera: sourcePosition.distanceTo(beforeSyncPosition),
          });
          if (seedPositionDelta > 0.001) {
            console.warn('[UCC FRACTURE LIVE HERO START] Seed differs from live authoritative snapshot', {
              delta: seedPositionDelta,
            });
          }
        }
        if (!seededFromAuthoritative) {
          // Snap to the current target immediately when fracture starts so the off-kilter pose is instant.
          camera.position.copy(currentTarget.current.position);
          camera.lookAt(currentTarget.current.lookAt);
        }
        fractureTiltRef.current = FRACTURE_TILT_RADIANS;
        fractureTiltActiveRef.current = true;
        fractureTiltAnchorPositionRef.current.copy(camera.position);
        fractureTiltAnchorLookAtRef.current.copy(currentTarget.current.lookAt);
        fractureJumpFrameRef.current = true;
      } else {
        fractureTiltActiveRef.current = false;
        fractureTiltRef.current = 0;
        fractureJumpFrameRef.current = false;
      }
    } else if (currentCrystalForm === 'whole') {
      fractureTiltActiveRef.current = false;
      fractureTiltRef.current = 0;
      fractureJumpFrameRef.current = false;
      fractureTiltLockSeededRef.current = false;
      fractureTiltAnchorSeededFromLiveHeroRef.current = false;
    }

    lastCrystalFormRef.current = currentCrystalForm;
  };

  const findAnchorInFacet = (facetKey) => {
    if (!facetRefs) {
      if (import.meta.env.DEV) {
        console.warn('⚠️ Camera Controller: No facet refs available for anchor search');
      }
      return null;
    }
    
    const facetIndex = canonicalFacetKeys.indexOf(facetKey);
    
    if (facetIndex === -1) {
      if (import.meta.env.DEV) {
        console.warn(`⚠️ Camera Controller: Unknown facet key: ${facetKey}`);
      }
      return null;
    }
    
    const facetRef = facetRefs[facetIndex];
    
    if (!facetRef || !facetRef.current) {
      if (import.meta.env.DEV) {
        console.warn(`⚠️ Camera Controller: Facet ref not available for ${facetKey} (index ${facetIndex})`);
      }
      return null;
    }
    
    const anchorName = `anchor_${facetKey}`;
    let anchorObject = null;
    
    anchorObject = facetRef.current.getObjectByName(anchorName);
    
    if (!anchorObject) {
      facetRef.current.traverse((child) => {
        if (child.name === anchorName) {
          anchorObject = child;
        }
      });
    }
    
    if (anchorObject) {
      const worldPosition = new THREE.Vector3();
      anchorObject.getWorldPosition(worldPosition);
      
      if (import.meta.env.DEV) {
        logger.debug(`🎯 Camera Controller: Fresh anchor position for ${facetKey}:`, {
          anchorName,
          worldPosition: worldPosition.toArray(),
          facetPosition: facetRef.current.position.toArray(),
          time: Date.now()
        });
      }
      
      return worldPosition;
    } else {
      if (import.meta.env.DEV) {
        console.warn(`⚠️ Camera Controller: Anchor "${anchorName}" not found in facet ${facetKey}`);
      }
      return null;
    }
  };

  const getCameraTarget = (cameraConfig, focusedFacet, cameraState, focusedProjectId) => {
    const deviceKey = isMobile ? 'mobile' : 'desktop';
    const projectModeKey = cameraState === 'caseStudy' ? 'caseStudy' : 'selected';
    const authoredTarget =
      config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.[projectModeKey]?.target;
    const hasAuthoredTarget = authoredTarget !== undefined && authoredTarget !== null;
    if ((cameraState === 'project' || cameraState === 'caseStudy') && hasAuthoredTarget) {
      projectTargetLockRef.current = {
        facetKey: null,
        target: null,
        source: 'config'
      };

      return {
        ...cameraConfig,
        target: toVector3(authoredTarget),
        description: `${focusedFacet} ${cameraState} (authored target)`
      };
    }

    if ((cameraState === 'project' || cameraState === 'caseStudy') && focusedFacet && facetRefs) {
      const lockedTarget = projectTargetLockRef.current;
      const canRetargetFromConfig = !(
        lockedTarget.source === 'config' &&
        lockedTarget.facetKey === focusedFacet &&
        !cameraSettledRef.current
      );
      const shouldRefreshProjectTarget =
        lockedTarget.facetKey !== focusedFacet ||
        !lockedTarget.target ||
        (lockedTarget.source === 'config' && canRetargetFromConfig);

      if (shouldRefreshProjectTarget) {
        const anchorPosition = findAnchorInFacet(focusedFacet);

        if (anchorPosition) {
          projectTargetLockRef.current = {
            facetKey: focusedFacet,
            target: anchorPosition.clone(),
            source: 'anchor'
          };
        } else {
          const canSafelyFallbackToConfig = animationData?.crystalForm === 'exploded';

          if (canSafelyFallbackToConfig) {
            if (import.meta.env.DEV) {
              console.warn(`⚠️ Camera Controller: No anchor found for ${focusedFacet}, freezing config target for this move`);
            }

            projectTargetLockRef.current = {
              facetKey: focusedFacet,
              target: cameraConfig?.target ? cameraConfig.target.clone() : null,
              source: 'config'
            };
          } else {
            // During whole->exploded transitions, avoid freezing a config target.
            // Keep retrying anchor lookup until facets are in exploded state.
            projectTargetLockRef.current = {
              facetKey: focusedFacet,
              target: null,
              source: 'pending'
            };
          }
        }
      }

      if (projectTargetLockRef.current.target) {
        return {
          ...cameraConfig,
          target: projectTargetLockRef.current.target.clone(),
          description: `${focusedFacet} project (${projectTargetLockRef.current.source} locked)` 
        };
      }

      return {
        ...cameraConfig,
        description: `${focusedFacet} project (default target)`
      };
    }

    projectTargetLockRef.current = {
      facetKey: null,
      target: null,
      source: 'config'
    };
    
    return cameraConfig;
  };

  const toVector3 = (value) => {
    if (!value) {
      return new THREE.Vector3();
    }
    if (value.isVector3) {
      return value;
    }
    if (Array.isArray(value) && value.length >= 3) {
      return new THREE.Vector3(value[0], value[1], value[2]);
    }
    return new THREE.Vector3();
  };

  const getHeroOrbitCenter = () => {
    const centerValue = animationData?.crystalConfig?.positions?.center;
    if (Array.isArray(centerValue) && centerValue.length >= 3) {
      return new THREE.Vector3(centerValue[0], centerValue[1], centerValue[2]);
    }
    if (centerValue?.isVector3) {
      return centerValue.clone();
    }
    return heroOrbitCenterRef.current.clone();
  };


  const getHeroVerticalOffset = (center) => {
    const authoredHeroTarget = toVector3(config?.cameraTargets?.hero);
    const rawVerticalOffsetY = authoredHeroTarget.y - center.y;
    return rawVerticalOffsetY * HERO_VERTICAL_FRAMING_SCALE * HERO_VERTICAL_FRAMING_SIGN;
  };

  const resolveHeroTuning = (cameraConfig) => {
    const configured = cameraConfig?.cameraHeroTuning || cameraConfig?.camera?.heroTuning;
    const tuning = { ...DEFAULT_HERO_TUNING };
    let source = 'defaults';

    if (configured && typeof configured === 'object') {
      Object.keys(DEFAULT_HERO_TUNING).forEach((key) => {
        const value = configured[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
          tuning[key] = value;
          source = 'camera.heroTuning';
        }
      });
    }

    return { tuning, source };
  };

  const resolveHeroFilmOffsetX = (center) => {
    const configuredFilmOffsetX = config?.cameraComposition?.hero?.filmOffsetX;
    if (typeof configuredFilmOffsetX === "number" && Number.isFinite(configuredFilmOffsetX)) {
      return { value: configuredFilmOffsetX, source: "composition.hero.filmOffsetX", legacyFallbackRan: false };
    }

    if (import.meta.env.DEV) {
      console.warn("[UCC HERO FILM OFFSET] Missing composition.hero.filmOffsetX; forcing 0 for test");
    }
    return { value: 0, source: "composition.hero.filmOffsetX missing (forced 0)", legacyFallbackRan: false };
  };

  const applyHeroFilmOffset = (center, branch = "hero") => {
    const resolved = resolveHeroFilmOffsetX(center);
    camera.filmOffset = resolved.value;
    if (import.meta.env.DEV) {
      console.log("[UCC HERO FILM OFFSET]", {
        branch,
        resolvedHeroFilmOffsetX: resolved.value,
        source: resolved.source,
        heroOrbitCenter: heroOrbitCenterRef.current.toArray(),
        heroLookAtTarget: center.toArray(),
        ignoreHeroTargetXForHorizontal: resolved.source === "composition.hero.filmOffsetX",
        finalFilmOffset: camera.filmOffset,
        legacyFallbackRan: resolved.legacyFallbackRan,
      });
    }
  };


  const updateAuthoritativeHeroCamera = ({ elapsed, center, filmOffsetX = 0, tuning, azimuthOffset = 0, polarOffset = 0 }) => {
    const orbitElapsed = elapsed - heroOrbitStartTimeRef.current;
    const snapshot = getAuthoritativeHeroCameraSnapshot({
      elapsed: orbitElapsed,
      center,
      tuning,
      filmOffsetX,
      azimuthOffset,
      polarOffset,
    });
    camera.position.copy(snapshot.position);
    camera.lookAt(snapshot.lookAtTarget);
    camera.filmOffset = snapshot.filmOffsetX;
    camera.updateProjectionMatrix();
    return snapshot;
  };

  const getAuthoritativeHeroCameraSnapshot = ({ elapsed = 0, center, tuning, filmOffsetX, angleOverride, azimuthOffset = 0, polarOffset = 0 }) => {
    // azimuthOffset folds the mouse sway straight into the orbit angle (horizontal);
    // polarOffset tilts the camera vertically around the look target. Both default to 0 so
    // the exit-continuity / diagnostic callers get the un-swayed pose.
    const baseAngle = Number.isFinite(angleOverride)
      ? angleOverride
      : tuning.baseAngle + heroOrbitAzimuthOffsetRef.current + elapsed * tuning.orbitSpeed;
    const angle = baseAngle + azimuthOffset;
    const lookAtTarget = new THREE.Vector3(center.x, center.y + tuning.lookAtYOffset, center.z);
    const position = new THREE.Vector3(
      center.x + Math.sin(angle) * tuning.radius,
      center.y + tuning.height,
      center.z + Math.cos(angle) * tuning.radius,
    );
    if (polarOffset) {
      const off = position.clone().sub(lookAtTarget);
      const up = new THREE.Vector3(0, 1, 0);
      const right = up.clone().cross(off).normalize();
      off.applyAxisAngle(right, polarOffset);
      position.copy(lookAtTarget).add(off);
    }
    return {
      position,
      lookAtTarget,
      filmOffsetX: Number.isFinite(filmOffsetX) ? filmOffsetX : 0,
      angle,
      elapsed,
    };
  };

  // Where the intro lands the hero orbit, relative to tuning.baseAngle (rad):
  // tuning.introIndexOffsetDegrees round from the index camera's azimuth, or
  // baseAngle itself when that is not set.
  const resolveIntroLandingOffset = (center, tuning) => {
    if (!Number.isFinite(tuning.introIndexOffsetDegrees)) return 0;
    const indexPosition = toVector3(config?.cameraPositions?.overview)
      .add(toVector3(config?.cameraOffsets?.global?.position))
      .add(toVector3(config?.cameraOffsets?.zones?.overview?.position));
    const indexAzimuth = Math.atan2(indexPosition.x - center.x, indexPosition.z - center.z);
    return indexAzimuth + THREE.MathUtils.degToRad(tuning.introIndexOffsetDegrees) - tuning.baseAngle;
  };

  // The intro's first pose (computeIntroPose at 0, onto the landing angle), so a
  // camera held there before the intro arms is already where it begins; the
  // authored intro position gives only its distance and height.
  const getIntroFirstPose = (outPosition, outLookAt) => {
    const center = getHeroOrbitCenter();
    const { tuning } = resolveHeroTuning(config);
    const landing = getAuthoritativeHeroCameraSnapshot({
      center,
      tuning,
      filmOffsetX: 0,
      angleOverride: tuning.baseAngle + resolveIntroLandingOffset(center, tuning),
    });
    return computeIntroPose(
      outPosition,
      outLookAt,
      toVector3(config.cameraPositions.intro),
      toVector3(config.cameraTargets.intro),
      landing.position,
      landing.lookAtTarget,
      center,
      0,
      tuning.orbitSpeed,
    );
  };

  const getCurrentAuthoritativeHeroSnapshot = ({ elapsed, center, tuning, filmOffsetX, orbitStartTime }) => {
    const orbitElapsed = elapsed - orbitStartTime;
    return getAuthoritativeHeroCameraSnapshot({
      elapsed: orbitElapsed,
      center,
      tuning,
      filmOffsetX,
    });
  };

  const syncHeroCameraRefs = (reason, { resetPosition = false } = {}) => {
    const heroCenter = getHeroOrbitCenter();
    const heroPosition = toVector3(config?.cameraPositions?.hero)
      .add(toVector3(config?.cameraOffsets?.global?.position))
      .add(toVector3(config?.cameraOffsets?.zones?.hero?.position));
    const heroTargetOffset = toVector3(config?.cameraOffsets?.global?.target)
      .add(toVector3(config?.cameraOffsets?.zones?.hero?.target));
    const authoredHeroTarget = toVector3(config?.cameraTargets?.hero)
      .add(heroTargetOffset);

    heroOrbitCenterRef.current.copy(heroCenter);
    heroCompositionOffsetRef.current.copy(heroTargetOffset);
    heroCompositionLateralRef.current = heroCompositionOffsetRef.current.x;
    heroVerticalOffsetRef.current = getHeroVerticalOffset(heroCenter);

    const heroLookAt = newLookAtTempRef.current.copy(heroCenter);
    heroLookAt.y += heroVerticalOffsetRef.current;
    currentTarget.current.lookAt.copy(heroLookAt);

    if (resetPosition) {
      currentTarget.current.position.copy(heroPosition);
      camera.position.copy(heroPosition);
      camera.lookAt(heroLookAt);
      camera.fov = currentTarget.current.fov ?? camera.fov;
      camera.updateProjectionMatrix();
    }

    if (import.meta.env.DEV) {
      console.log('[UCC HERO SYNC]', {
        reason,
        resetPosition,
        heroCenter: heroCenter.toArray(),
        heroPosition: heroPosition.toArray(),
        authoredHeroTarget: authoredHeroTarget.toArray(),
        heroLookAt: heroLookAt.toArray(),
        compositionLateral: heroCompositionLateralRef.current,
      });
    }
  };

  const vectorsEqual = (left, right) => {
    if (!left && !right) return true;
    if (!left || !right) return false;
    return left.equals(right);
  };

  const getConfigCameraState = (cameraState, focusedFacet, focusedProjectId) => {
    if (!config?.cameraPositions) return null;
    const deviceKey = isMobile ? 'mobile' : 'desktop';
    const resolveProjectViewSettings = () => {
      const selectedFromConfig = config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.selected;
      const caseStudyFromConfig = config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.caseStudy;
      const hasSelectedAuthoredPosition =
        Array.isArray(selectedFromConfig?.position) && selectedFromConfig.position.length === 3;
      const hasSelectedAuthoredTarget =
        Array.isArray(selectedFromConfig?.target) && selectedFromConfig.target.length === 3;
      const shouldUseLegacyEmergencyFallback =
        !hasSelectedAuthoredPosition || !hasSelectedAuthoredTarget;

      const selectedFallbackPosition = shouldUseLegacyEmergencyFallback
        ? toVector3(config.cameraPositions?.projects?.[focusedFacet])
        : null;
      const selectedFallbackTarget = shouldUseLegacyEmergencyFallback
        ? toVector3(config.cameraTargets?.projects?.[focusedFacet])
        : null;

      const selectedPosition = toVector3(selectedFromConfig?.position || selectedFallbackPosition);
      const selectedTarget = toVector3(selectedFromConfig?.target || selectedFallbackTarget);

      const authoredCaseStudyPosition = caseStudyFromConfig?.position
        ? toVector3(caseStudyFromConfig.position)
        : null;
      const authoredCaseStudyTarget = caseStudyFromConfig?.target
        ? toVector3(caseStudyFromConfig.target)
        : null;

      // Temporary debug behavior: force caseStudy noticeably closer unless clearly authored.
      const selectedDirection = new THREE.Vector3().subVectors(selectedPosition, selectedTarget);
      const selectedDistance = Math.max(selectedDirection.length(), 0.0001);
      const shouldForceCloserCaseStudy =
        !authoredCaseStudyPosition ||
        !authoredCaseStudyTarget;

      let caseStudyPosition = authoredCaseStudyPosition;
      let caseStudyTarget = authoredCaseStudyTarget;

      if (shouldForceCloserCaseStudy) {
        const closerDistance = Math.max(selectedDistance * 0.42, 0.55);
        const direction = selectedDirection.normalize();
        caseStudyTarget = selectedTarget.clone();
        caseStudyPosition = selectedTarget.clone().add(direction.multiplyScalar(closerDistance));
      }

      return {
        selected: {
          position: selectedPosition,
          target: selectedTarget
        },
        caseStudy: {
          position: caseStudyPosition || selectedPosition.clone(),
          target: caseStudyTarget || selectedTarget.clone()
        }
      };
    };

    if (cameraState === 'intro') {
      return {
        position: toVector3(config.cameraPositions.intro),
        target: toVector3(config.cameraTargets?.intro),
        fov: animationData?.cameraConfig?.fov,
        description: 'intro (layout/config)'
      };
    }

    if (cameraState === 'hero') {
      return {
        position: toVector3(config.cameraPositions.hero),
        target: toVector3(config.cameraTargets?.hero),
        fov: animationData?.cameraConfig?.fov,
        description: 'hero (layout/config)'
      };
    }

    if (cameraState === 'overview') {
      return {
        position: toVector3(config.cameraPositions.overview),
        target: toVector3(config.cameraTargets?.overview),
        fov: animationData?.cameraConfig?.fov,
        description: 'overview (layout/config)'
      };
    }

    if (cameraState === 'about') {
      return {
        position: toVector3(config.cameraPositions.about),
        target: toVector3(config.cameraTargets?.about),
        fov: animationData?.cameraConfig?.fov,
        description: 'about (layout/config)'
      };
    }

    if (cameraState === 'project' && focusedFacet) {
      if (isMobile) {
        const mobileSelected = config?.projectCameraSettings?.[focusedProjectId]?.mobile?.selected;
        if (mobileSelected?.position && mobileSelected?.target) {
          if (import.meta.env.DEV) {
            logger.debug('📹 [ProjectCamera Resolve]', {
              focusedProjectId,
              deviceKey,
              cameraState,
              selectedBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.selected || null,
              caseStudyBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.caseStudy || null,
              finalPosition: toVector3(mobileSelected.position).toArray(),
              finalTarget: toVector3(mobileSelected.target).toArray()
            });
          }
          return {
            position: toVector3(mobileSelected.position),
            target: toVector3(mobileSelected.target),
            fov: animationData?.cameraConfig?.fov,
            description: `${focusedFacet} project.selected (mobile authored)`
          };
        }
      }

      const projectViewSettings = resolveProjectViewSettings();
      if (import.meta.env.DEV) {
        logger.debug('📹 [ProjectCamera Resolve]', {
          focusedProjectId,
          deviceKey,
          cameraState,
          selectedBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.selected || null,
          caseStudyBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.caseStudy || null,
          finalPosition: projectViewSettings.selected.position?.toArray?.() || null,
          finalTarget: projectViewSettings.selected.target?.toArray?.() || null
        });
      }

      return {
        position: projectViewSettings.selected.position,
        target: projectViewSettings.selected.target,
        fov: animationData?.cameraConfig?.fov,
        description: `${focusedFacet} project.selected (projectCameraSettings)`
      };
    }

    if (cameraState === 'caseStudy' && focusedFacet) {
      if (isMobile) {
        const mobileCaseStudy = config?.projectCameraSettings?.[focusedProjectId]?.mobile?.caseStudy;
        if (mobileCaseStudy?.position && mobileCaseStudy?.target) {
          if (import.meta.env.DEV) {
            logger.debug('📹 [ProjectCamera Resolve]', {
              focusedProjectId,
              deviceKey,
              cameraState,
              selectedBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.selected || null,
              caseStudyBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.caseStudy || null,
              finalPosition: toVector3(mobileCaseStudy.position).toArray(),
              finalTarget: toVector3(mobileCaseStudy.target).toArray()
            });
          }
          return {
            position: toVector3(mobileCaseStudy.position),
            target: toVector3(mobileCaseStudy.target),
            fov: animationData?.cameraConfig?.fov,
            description: `${focusedFacet} caseStudy (mobile authored)`
          };
        }
      }

      const projectViewSettings = resolveProjectViewSettings();
      if (import.meta.env.DEV) {
        logger.debug('📹 [ProjectCamera Resolve]', {
          focusedProjectId,
          deviceKey,
          cameraState,
          selectedBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.selected || null,
          caseStudyBranch: config?.projectCameraSettings?.[focusedProjectId]?.[deviceKey]?.caseStudy || null,
          finalPosition: projectViewSettings.caseStudy.position?.toArray?.() || null,
          finalTarget: projectViewSettings.caseStudy.target?.toArray?.() || null
        });
      }

      return {
        position: projectViewSettings.caseStudy.position,
        target: projectViewSettings.caseStudy.target,
        fov: animationData?.cameraConfig?.fov,
        description: `${focusedFacet} caseStudy (projectCameraSettings)`
      };
    }

    return null;
  };

  useEffect(() => {
    currentTarget.current.position.copy(camera.position);
    currentTarget.current.fov = camera.fov;
    
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    currentTarget.current.lookAt.copy(camera.position).add(direction);
  }, [camera]);

  useEffect(() => {
    if (
      introActiveRef.current &&
      (animationData?.state !== 'hero' || animationData?.cameraState !== 'hero')
    ) {
      introActiveRef.current = false;
    }
  }, [animationData?.cameraState, animationData?.state]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    isTouchDeviceRef.current = coarsePointer || 'ontouchstart' in window;
  }, []);

  // NOTE: Restart Scene is NOT handled here. A restart remounts <Fixed3DCanvas>
  // (its key includes the restart token) so this controller re-mounts fresh, and
  // the animation controller's introReplay effect drives cameraState 'intro'→'hero'
  // — the exact same path as an initial page load, which fires the real intro once
  // (see `shouldRunIntro`). A previous effect here fired a SECOND intro on the
  // restart token that flew to a stale `currentTarget` (default pose, not the real
  // hero landing), causing the "plays twice / lands in the wrong spot" bug. Removed.


  useEffect(() => {
    if (typeof window === 'undefined' || isTouchDeviceRef.current) return undefined;

    const handlePointerMove = (event) => {
      if (animationData?.state !== 'hero' || animationData?.cameraState !== 'hero') {
        return;
      }

      if (!lastPointerRef.current.time) {
        lastPointerRef.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
        return;
      }

      const dx = event.clientX - lastPointerRef.current.x;
      const dy = event.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };

      const azimuthDelta = dx * 0.00044;
      const polarDelta = dy * 0.0003;

      const targetVelocity = targetOrbitVelocityRef.current;
      const nextVelocity = new THREE.Vector2(-azimuthDelta, polarDelta);
      const magnitude = nextVelocity.length();

      if (magnitude > POINTER_DEADZONE) {
        const nextDirection = nextVelocity.clone().normalize();
        const currentDirection = pointerDirectionRef.current;
        const hasDirection = currentDirection.lengthSq() > 1e-6;
        const dot = hasDirection ? currentDirection.dot(nextDirection) : 1;

        if (!hasDirection || dot >= POINTER_DIRECTION_DOT) {
          currentDirection.copy(nextDirection);
          pointerDirectionDistanceRef.current = 0;
        } else {
          pointerDirectionDistanceRef.current += magnitude;
          if (pointerDirectionDistanceRef.current >= POINTER_DIRECTION_DISTANCE) {
            currentDirection.copy(nextDirection);
            pointerDirectionDistanceRef.current = 0;
          }
        }

        const speed = Math.min(magnitude, POINTER_MAX_SPEED);
        targetVelocity.copy(currentDirection).multiplyScalar(speed);
        pointerSwitchDistanceRef.current = 0;
      } else {
        pointerSwitchDistanceRef.current += magnitude;
      }

      targetVelocity.clampLength(0, POINTER_MAX_SPEED);
      lastPointerMoveTimeRef.current = event.timeStamp;
      userControlStrengthRef.current = 1;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, [animationData?.cameraState, animationData?.state]);

  // Track normalized mouse position for the settled-camera parallax (overview/project).
  // Separate from the hero handler because it must run in non-hero zones and only needs a
  // position, not velocity. Skipped on touch devices.
  useEffect(() => {
    if (typeof window === 'undefined' || isTouchDeviceRef.current) return undefined;

    const handleParallaxPointer = (event) => {
      const nx = (event.clientX / window.innerWidth) * 2 - 1;
      const ny = -((event.clientY / window.innerHeight) * 2 - 1);
      parallaxPointerRef.current.set(
        THREE.MathUtils.clamp(nx, -1, 1),
        THREE.MathUtils.clamp(ny, -1, 1)
      );
    };

    window.addEventListener('pointermove', handleParallaxPointer, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handleParallaxPointer);
    };
  }, []);

  // Hero drag orbit: a horizontal drag turns the orbit — a finger on touch, a
  // left-button drag with the mouse. Only the hero listens; every other zone
  // belongs to the scroll.
  //
  // Touch: vertical is the page scroll and must stay untouched, so the gesture is
  // axis-locked on the first few pixels of travel and a vertical lock hands the
  // whole gesture back. `.scroll-container` is touch-action: pan-y on coarse
  // pointers, which is what makes this safe: the browser owns vertical panning
  // (and sends pointercancel when it takes over) and leaves horizontal to us.
  //
  // Mouse: nothing else claims a left-button drag, so there is no axis lock — the
  // drag orbits and tilts together — just a few pixels of slop so a click stays a
  // click. Text keeps its own drag (the hero
  // copy stays selectable) and controls keep theirs. `html.hero-orbit-drag` shows a
  // grab cursor over the rest of the hero, and `html.hero-orbit-dragging` holds a
  // grabbing cursor and suspends text selection for the length of a drag
  // (hero-section.css).
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (animationData?.cameraState !== 'hero') return undefined;

    const AXIS_LOCK_TRAVEL_PX = 8;
    const MOUSE_DRAG_SLOP_PX = 4;
    // A drag that comes to rest before release should land, not fling: the last
    // move event's velocity is stale once the pointer has been still this long.
    const FLING_STALE_MS = 80;
    const INTERACTIVE_SELECTOR =
      'a, button, input, select, textarea, [role="button"], [data-no-hero-orbit-drag]';
    const TEXT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li';
    const root = document.documentElement;
    const spin = heroDragOrbitRef.current;
    let gesture = null;

    const mouseCapable = window.matchMedia?.(MQ_HOVER_CAPABLE)?.matches ?? false;
    if (mouseCapable) root.classList.add('hero-orbit-drag');

    const radiansPerPixel = (turnsPerScreenWidth) =>
      (turnsPerScreenWidth * Math.PI * 2) / Math.max(window.innerWidth, 1);

    const endGesture = (event) => {
      if (!gesture) return;
      // Only a press released where it began can be a tap (see heroOrbitPress).
      if (event?.type !== 'pointerup' && heroOrbitPress.current) heroOrbitPress.current.moved = true;
      if (
        spin.dragging &&
        event?.type === 'pointerup' &&
        event.timeStamp - gesture.lastTime > FLING_STALE_MS
      ) {
        spin.velocity = 0;
      }
      gesture = null;
      spin.dragging = false;
      root.classList.remove('hero-orbit-dragging');
    };

    const handleDown = (event) => {
      // Any new press (a second finger included) clears the last one's record, so
      // only a press this drag would have taken can count as a tap.
      heroOrbitPress.current = null;
      if (gesture) return;
      const isMouse = event.pointerType === 'mouse';
      if (isMouse && event.button !== 0) return;
      if (event.target?.closest?.(INTERACTIVE_SELECTOR)) return;
      if (isMouse && event.target?.closest?.(TEXT_SELECTOR)) return;
      heroOrbitPress.current = {
        time: event.timeStamp,
        mouse: isMouse,
        moved: false,
        coasting: Math.abs(spin.velocity) > HERO_ORBIT_COASTING_RAD_PER_S,
        intro: Boolean(introActiveRef.current || introHoldRef.current),
      };
      gesture = {
        id: event.pointerId,
        mouse: isMouse,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        lastTime: event.timeStamp,
        axis: null,
      };
    };

    const handleMove = (event) => {
      if (!gesture || event.pointerId !== gesture.id) return;
      // Released somewhere we never heard the pointerup from.
      if (gesture.mouse && (event.buttons & 1) === 0) {
        endGesture();
        return;
      }

      if (!gesture.axis) {
        const travelX = event.clientX - gesture.startX;
        const travelY = event.clientY - gesture.startY;
        const travel = Math.hypot(travelX, travelY);
        if (gesture.mouse ? travel < MOUSE_DRAG_SLOP_PX : travel < AXIS_LOCK_TRAVEL_PX) return;
        // Past the slop it is a drag or a scroll, never a tap.
        if (heroOrbitPress.current) heroOrbitPress.current.moved = true;
        if (gesture.mouse) {
          gesture.axis = 'xy';
          root.classList.add('hero-orbit-dragging');
          window.getSelection?.()?.removeAllRanges();
        } else {
          gesture.axis = Math.abs(travelX) > Math.abs(travelY) ? 'x' : 'y';
          if (gesture.axis === 'y') {
            // The scroll owns this one.
            endGesture();
            return;
          }
        }
        // Take over from any fling still coasting, so the crystal lands under
        // the hand instead of fighting it.
        spin.dragging = true;
        spin.velocity = 0;
        gesture.lastX = event.clientX;
        gesture.lastY = event.clientY;
        gesture.lastTime = event.timeStamp;
        return;
      }

      const dx = event.clientX - gesture.lastX;
      const dy = event.clientY - gesture.lastY;
      const dtMs = Math.max(event.timeStamp - gesture.lastTime, 1);
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
      gesture.lastTime = event.timeStamp;

      // Negated, and deliberately the opposite sign to the mouse sway. The sway
      // swings TOWARD the cursor: move right, the camera swings right. A drag is
      // direct manipulation and has to behave like every other 3D viewer — the
      // crystal follows the hand. Increasing the orbit angle walks the camera
      // toward +X, which slides the crystal LEFT on screen (verified against
      // getAuthoritativeHeroCameraSnapshot: a marker at +Z projects to ndc.x -0.40
      // at +10deg and +0.40 at -10deg), so dragging right must decrease it.
      const turnsPerScreenWidth = gesture.mouse
        ? HERO_DRAG_ORBIT_MOUSE_TURNS_PER_SCREEN_WIDTH
        : HERO_DRAG_ORBIT_TOUCH_TURNS_PER_SCREEN_WIDTH;
      const deltaAngle = -dx * radiansPerPixel(turnsPerScreenWidth);
      spin.offset += deltaAngle;
      spin.velocity = THREE.MathUtils.clamp(
        (deltaAngle / dtMs) * 1000,
        -HERO_DRAG_ORBIT_MAX_FLING,
        HERO_DRAG_ORBIT_MAX_FLING,
      );

      if (gesture.axis === 'xy') {
        // Same rate as the orbit so a diagonal drag tracks evenly. Dragging down
        // raises the camera, tipping the crystal's top toward the viewer — the
        // same convention as the orbit (and every other 3D viewer): the crystal
        // follows the hand. The raw value runs on past the limit (to twice it,
        // where the soft curve has flattened) so pushing harder reads as
        // resistance and the way back is not a dead zone.
        const tilt = spin.tilt - dy * radiansPerPixel(turnsPerScreenWidth);
        const limit = heroDragTiltLimit(tilt);
        spin.tilt = THREE.MathUtils.clamp(tilt, -2 * limit, 2 * limit);
      }
    };

    window.addEventListener('pointerdown', handleDown, { passive: true });
    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerup', endGesture, { passive: true });
    window.addEventListener('pointercancel', endGesture, { passive: true });
    window.addEventListener('blur', endGesture);

    return () => {
      window.removeEventListener('pointerdown', handleDown);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', endGesture);
      window.removeEventListener('pointercancel', endGesture);
      window.removeEventListener('blur', endGesture);
      endGesture();
      root.classList.remove('hero-orbit-drag');
    };
  }, [
    HERO_DRAG_ORBIT_MAX_FLING,
    HERO_DRAG_ORBIT_MOUSE_TURNS_PER_SCREEN_WIDTH,
    HERO_DRAG_ORBIT_TOUCH_TURNS_PER_SCREEN_WIDTH,
    animationData?.cameraState,
  ]);

  useEffect(() => {
    // FIXED: Reset orbit state when camera state changes
    if (animationData?.cameraState !== lastCameraStateRef.current) {
      const previousCameraState = lastCameraStateRef.current;
      isOrbitingRef.current = false;
      orbitInitDelayRef.current = 0;
      lastCameraStateRef.current = animationData?.cameraState;
      lastPointerRef.current = { x: 0, y: 0, time: 0 };
      lastPointerMoveTimeRef.current = 0;
      pointerDirectionRef.current.set(0, 0);
      pointerDirectionDistanceRef.current = 0;
      pointerSwitchDistanceRef.current = 0;
      targetOrbitVelocityRef.current.set(0, 0);
      orbitVelocityRef.current.set(0, 0);
      // Reset settled-camera parallax so re-entering a zone (esp. about) starts at angle 0
      parallaxAzimuthRef.current = 0;
      parallaxPolarRef.current = 0;
      parallaxLatchRef.current = false;
      if (animationData?.cameraState !== 'about') markAboutArrival(null);
      // Same reasoning for the hero drag orbit and sway: re-entering hero starts
      // from the plain auto-orbit rather than wherever a previous visit was left.
      heroDragOrbitRef.current.offset = 0;
      heroDragOrbitRef.current.velocity = 0;
      heroDragOrbitRef.current.dragging = false;
      heroDragOrbitRef.current.tilt = 0;
      heroMouseSwayRef.current.azimuth = 0;
      heroMouseSwayRef.current.polar = 0;

      if (animationData?.cameraState === 'hero' && previousCameraState !== 'hero') {
        syncHeroCameraRefs('cameraState-transition-to-hero', { resetPosition: false });
      }

      if (animationData?.cameraState === 'intro' && config?.cameraPositions?.intro && config?.cameraTargets?.intro) {
        // Hold on the intro's first pose, so arming it does not move the camera.
        const introPosition = new THREE.Vector3();
        const introTarget = new THREE.Vector3();
        getIntroFirstPose(introPosition, introTarget);
        const introFov = animationData?.cameraConfig?.fov ?? currentTarget.current.fov ?? camera.fov;

        introStartedRef.current = false;
        introPlayedRef.current = false;
        introActiveRef.current = false;
        lastCameraConfig.current = null;
        cameraSettledRef.current = false;
        settleFrameCount.current = 0;
        cameraMoveProgressRef.current = 0;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 0;
        animationData?.setCameraMoveProgress?.(0);
        animationData?.setCameraSettled?.(false);

        camera.position.copy(introPosition);
        camera.lookAt(introTarget);
        camera.fov = introFov;
        camera.updateProjectionMatrix();
        currentTarget.current.position.copy(introPosition);
        currentTarget.current.lookAt.copy(introTarget);
        currentTarget.current.fov = introFov;
        const heroOrbitCenter = getHeroOrbitCenter();
        heroOrbitCenterRef.current.copy(heroOrbitCenter);
        heroCompositionOffsetRef.current.copy(currentTarget.current.lookAt).sub(heroOrbitCenter);
        heroCompositionLateralRef.current = heroCompositionOffsetRef.current.x;
        heroVerticalOffsetRef.current = getHeroVerticalOffset(heroOrbitCenter);
      }
      
      if (import.meta.env.DEV) {
        logger.debug('📹 Camera state changed, resetting orbit:', animationData?.cameraState);
      }
    }

    // During fracture pauses, hold camera at its current position
    if (
      (animationData?.state === 'overview' && animationData?.cameraState === 'hero') ||
      (animationData?.state === 'hero' && animationData?.cameraState === 'overview')
    ) {
      isOrbitingRef.current = false;
      return;
    }

    if (!animationData?.cameraConfig && !config?.cameraPositions) return;

    if (import.meta.env.DEV) {
      const deviceKey = isMobile ? 'mobile' : 'desktop';
      logger.debug('[controller-preuse] config fields', {
        deviceKey,
        'camera.positions.hero': config?.cameraPositions?.hero ?? null,
        'camera.projects.leadership.selected.position':
          config?.projectCameraSettings?.project01?.[deviceKey]?.selected?.position ?? null,
        'camera.projects.leadership.caseStudy.target':
          config?.projectCameraSettings?.project01?.[deviceKey]?.caseStudy?.target ?? null
      });
    }

    const focusedProject = animationData.focusedProject ?? null;
    const focusedFacet = animationData.focusedFacet;
    const previousFramePose = previousFramePoseRef.current;
    previousFramePoseRef.current = {
      position: camera.position.clone(),
      lookAt: (currentTarget.current?.lookAt?.clone?.() || getCameraLookAtFromTransform()),
      fov: Number.isFinite(camera.fov) ? camera.fov : null,
      filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : null,
      state: animationData?.state ?? null,
      cameraState: animationData?.cameraState ?? null,
      viewMode: animationData?.viewMode ?? null,
      focusedProject,
    };
    const resolvedFocusedFacet = focusedProject
      ? (getSceneFacetKeyByProjectId(focusedProject) || focusedFacet)
      : focusedFacet;
    const cameraState = animationData.cameraState;
    const configCameraState = getConfigCameraState(cameraState, resolvedFocusedFacet, focusedProject);
    const baseConfig = configCameraState || animationData.cameraConfig;
    if (!baseConfig) return;
    
    const isProjectLikeCameraState = (cameraState === 'project' || cameraState === 'caseStudy');
    const shouldBypassProjectTargetProcessing =
      isMobile &&
      isProjectLikeCameraState &&
      Boolean(focusedProject) &&
      baseConfig?.position &&
      baseConfig?.target;
    const enhancedConfig = shouldBypassProjectTargetProcessing
      ? baseConfig
      : getCameraTarget(baseConfig, resolvedFocusedFacet, cameraState, focusedProject);
    const configuredOffsetPosition = isProjectLikeCameraState && resolvedFocusedFacet
      ? (isMobile ? null : config?.cameraOffsets?.projects?.[resolvedFocusedFacet]?.position)
      : config?.cameraOffsets?.zones?.[cameraState]?.position;
    const configuredOffsetTarget = isProjectLikeCameraState && resolvedFocusedFacet
      ? (isMobile ? null : config?.cameraOffsets?.projects?.[resolvedFocusedFacet]?.target)
      : config?.cameraOffsets?.zones?.[cameraState]?.target;

    const offsetPosition = toVector3(configuredOffsetPosition ?? enhancedConfig?.offsetPosition);
    const offsetTarget = toVector3(configuredOffsetTarget ?? enhancedConfig?.offsetTarget);
    offsetPosition.add(toVector3(config?.cameraOffsets?.global?.position));
    offsetTarget.add(toVector3(config?.cameraOffsets?.global?.target));
    const basePosition = enhancedConfig?.position ? enhancedConfig.position.clone() : null;
    const baseTarget = enhancedConfig?.target ? enhancedConfig.target.clone() : null;
    const finalPosition = basePosition ? basePosition.add(offsetPosition) : null;
    const finalTarget = baseTarget ? baseTarget.add(offsetTarget) : null;
    const orbitCenterTarget = baseTarget
      ? baseTarget.clone().add(toVector3(config?.cameraOffsets?.global?.target))
      : null;

    if (!enhancedConfig) {
      if (import.meta.env.DEV) {
        console.warn('📹 Camera Controller: No camera configuration available');
      }
      return;
    }

    // About arrives via the legacy path, but coming from hero the hero writers can
    // leave currentTarget on a stale hero pose while lastCameraConfig already reads
    // 'about', so the normal configChanged check below misses it and the about pose
    // is never applied (camera settles at the hero pose with the wrong fov/filmOffset).
    // For about specifically, also re-apply when currentTarget has drifted off the
    // resolved about pose. Scoped to 'about' so the hero orbit and project pilots —
    // which legitimately drive currentTarget themselves — are untouched.
    const aboutTargetDrifted =
      cameraState === 'about' &&
      finalPosition &&
      !vectorsEqual(currentTarget.current.position, finalPosition);
    const configChanged = !lastCameraConfig.current ||
      !vectorsEqual(finalPosition, lastCameraConfig.current.position) ||
      !vectorsEqual(finalTarget, lastCameraConfig.current.target) ||
      enhancedConfig.fov !== lastCameraConfig.current.fov ||
      enhancedConfig.description !== lastCameraConfig.current.description ||
      aboutTargetDrifted;

    if (configChanged) {
      if (import.meta.env.DEV) {
        const deviceMode = isMobile ? 'mobile' : 'desktop';
        const selectedConfigPosition =
          config?.projectCameraSettings?.[focusedProject]?.[deviceMode]?.selected?.position
          || null;
        const caseStudyConfigPosition =
          config?.projectCameraSettings?.[focusedProject]?.[deviceMode]?.caseStudy?.position
          || null;
        logger.debug('📹 Camera Controller: Enhanced camera target updated:', {
          state: animationData.state,
          cameraState: cameraState,
          viewMode: animationData?.viewMode ?? cameraState,
          activeProjectId: animationData?.focusedProject ?? null,
          deviceMode,
          focusedFacet: resolvedFocusedFacet,
          selectedPosition: selectedConfigPosition,
          caseStudyPosition: caseStudyConfigPosition,
          position: finalPosition?.toArray(),
          target: finalTarget?.toArray(),
          finalDestination: finalPosition?.toArray(),
          fov: enhancedConfig.fov,
          description: enhancedConfig.description 
        });
        logger.debug('📷 Effective hero/overview from config:', {
          hero: {
            position: config?.cameraPositions?.hero,
            target: config?.cameraTargets?.hero,
          },
          overview: {
            position: config?.cameraPositions?.overview,
            target: config?.cameraTargets?.overview,
          },
        });
      }

      if (finalPosition) {
        currentTarget.current.position.copy(finalPosition);
      }
      
      if (finalTarget) {
        currentTarget.current.lookAt.copy(finalTarget);
        if (cameraState === 'hero') {
          console.log('[UCC HERO CONFIG SOURCE]', {
            baseTarget: baseTarget?.toArray?.() || null,
            offsetTarget: offsetTarget?.toArray?.() || null,
            finalTarget: finalTarget?.toArray?.() || null,
            desktopHeroTarget: config?.cameraTargets?.hero ?? null,
            usingHeroCenterAsPivot: true,
          });
          syncHeroCameraRefs('config-changed-hero', { resetPosition: false });
        }
      }
      
      if (enhancedConfig.fov !== undefined) {
        currentTarget.current.fov = enhancedConfig.fov;
      }

      const shouldRunIntro =
        !introStartedRef.current &&
        !introPlayedRef.current &&
        !introActiveRef.current &&
        animationData?.state === 'hero' &&
        cameraState === 'hero' &&
        config?.cameraPositions?.intro &&
        config?.cameraTargets?.intro &&
        finalPosition &&
        finalTarget;

      if (shouldRunIntro) {
        const currentDirection = new THREE.Vector3();
        camera.getWorldDirection(currentDirection);

        introStartedRef.current = true;
        introActiveRef.current = true;
        authoritativeHeroIntroCapturedRef.current = false;
        introStartTimeRef.current = performance.now();
        if (config?.cameraPositions?.intro) {
          introFromRef.current.position.copy(toVector3(config.cameraPositions.intro));
        } else {
          introFromRef.current.position.copy(camera.position);
        }
        // Seed the start look from the AUTHORED intro target rather than the
        // camera's live direction. The legacy (!isAuthoritativePlainHero) intro
        // branch lerps from this value, and the live direction is racy on load:
        // if InitialCameraLookAt hasn't oriented the camera yet, it's straight-on,
        // giving the "moves up, no orbit" bug. The authoritative branch reseeds
        // this deterministically too (see the :6809 capture).
        // (Only its height is used: the intro faces the crystal's axis throughout,
        // see computeIntroPose.)
        if (config?.cameraTargets?.intro) {
          introFromRef.current.lookAt.copy(toVector3(config.cameraTargets.intro));
        } else {
          introFromRef.current.lookAt.copy(camera.position).add(currentDirection);
        }
        introFromRef.current.fov = camera.fov;
        const heroOrbitCenter = getHeroOrbitCenter();
        introToRef.current.position.copy(finalPosition);
        introToRef.current.lookAt.copy(heroOrbitCenter);
        introToRef.current.lookAt.y += getHeroVerticalOffset(heroOrbitCenter);
        introFinalTargetDebugRef.current.copy(finalTarget);
        heroOrbitCenterRef.current.copy(heroOrbitCenter);
        heroCompositionOffsetRef.current.copy(finalTarget).sub(heroOrbitCenter);
        heroCompositionLateralRef.current = heroCompositionOffsetRef.current.x;
        heroVerticalOffsetRef.current = getHeroVerticalOffset(heroOrbitCenter);
        introToRef.current.fov = enhancedConfig.fov ?? camera.fov;
        if (import.meta.env.DEV) console.log('[UCC INTRO] set active true', { reason: 'config-change shouldRunIntro', finalTarget: finalTarget?.toArray?.(), heroOrbitCenter: heroOrbitCenter.toArray() });
      }

      const positionDistance = camera.position.distanceTo(currentTarget.current.position);
      
      if (animationData.state === 'hero' && positionDistance > 3) {
        animationSpeed.current.position = 0.025;
        animationSpeed.current.lookAt = 0.025;
        animationSpeed.current.fov = 0.025;
      } else if (animationData.state === 'overview' && positionDistance > 2) {
        animationSpeed.current.position = 0.035;
        animationSpeed.current.lookAt = 0.035;
        animationSpeed.current.fov = 0.035;
      } else if (animationData.state === 'about' && positionDistance > 2) {
        animationSpeed.current.position = 0.02;
        animationSpeed.current.lookAt = 0.02;
        animationSpeed.current.fov = 0.02;
      } else if (isProjectLikeCameraState && resolvedFocusedFacet) {
        animationSpeed.current.position = 0.05;
        animationSpeed.current.lookAt = 0.05;
        animationSpeed.current.fov = 0.05;
        
        if (import.meta.env.DEV) {
          logger.debug(`📹 Camera Controller: Project focus camera update: ${resolvedFocusedFacet}, distance: ${positionDistance.toFixed(2)}, using anchor: ${enhancedConfig.description?.includes('anchor')}`);
        }
      } else {
        animationSpeed.current.position = 0.03;
        animationSpeed.current.lookAt = 0.03;
        animationSpeed.current.fov = 0.03;
      }

      const currentViewDirection = new THREE.Vector3();
      camera.getWorldDirection(currentViewDirection);
      const targetViewDirection = finalTarget
        ? new THREE.Vector3().subVectors(finalTarget, camera.position).normalize()
        : currentViewDirection.clone();

      cameraMoveBaselineRef.current = {
        position: finalPosition ? camera.position.distanceTo(finalPosition) : 0,
        lookAt: currentViewDirection.angleTo(targetViewDirection),
        fov: Math.abs((enhancedConfig.fov ?? camera.fov) - camera.fov)
      };

      lastCameraConfig.current = {
        position: finalPosition ? finalPosition.clone() : null,
        target: finalTarget ? finalTarget.clone() : null,
        fov: enhancedConfig.fov,
        description: enhancedConfig.description
      };

      orbitVelocityRef.current.set(0, 0);
      userControlStrengthRef.current = 0;
      isOrbitingRef.current = false;

      // FIXED: Reset settle tracking when new config is applied
      settleFrameCount.current = 0;
      cameraSettledRef.current = false;
      orbitInitDelayRef.current = 0; // ADDED: Reset orbit delay
      if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 0;
      animationData?.setCameraMoveProgress?.(0);
      if (animationData?.cameraSettled) {
        animationData.setCameraSettled(false);
      }
    }

    // Reset orbit when switching camera states and derive starting angle for hero
    if (cameraState === 'hero' && finalPosition) {
      heroOrbitAngle.current = Math.atan2(
        finalPosition.x,
        finalPosition.z
      );
      const relativeToCenter = new THREE.Vector3().subVectors(
        finalPosition,
        heroOrbitCenterRef.current
      );

      const horizontalRadius = Math.sqrt(
        relativeToCenter.x * relativeToCenter.x +
        relativeToCenter.z * relativeToCenter.z
      );
      const totalRadius = Math.sqrt(
        relativeToCenter.x * relativeToCenter.x +
        relativeToCenter.y * relativeToCenter.y +
        relativeToCenter.z * relativeToCenter.z
      );
      orbitRadiusRef.current = horizontalRadius;
      orbitHeightRef.current = relativeToCenter.y;
      orbitDistanceRef.current = totalRadius;
      heroPolarAngleRef.current = Math.atan2(
        relativeToCenter.y,
        horizontalRadius || 0.0001
      );
      // FIXED: Don't immediately set isOrbitingRef here
    } else {
      isOrbitingRef.current = false;
    }
  }, [
    animationData?.cameraConfig,
    animationData?.state,
    animationData?.cameraState,
    animationData?.focusedFacet,
    animationData?.focusedProject,
    config?.cameraPositions,
    config?.cameraTargets,
    config?.cameraOffsets,
    config?.projectCameraSettings,
    facetRefs,
    isMobile,
    camera
  ]);


  const guardRecord = (writerId, writes, phase, reason) => {
    recordCameraWrite({
      writerId,
      ownerGroup: 'UnifiedCameraController',
      writes,
      phase,
      reason,
      state: animationData?.state ?? null,
      cameraState: animationData?.cameraState ?? null,
      viewMode: animationData?.state ?? null,
      selectedProject: animationData?.focusedProject ?? null,
    });
  };

  const logCameraWrite = (state, branch, reason, lookAtTarget = null, projectionUpdated = false, returns = false) => {
    const writesByBranch = {
      AUTHORITATIVE_HERO: ["position", "lookAt", "filmOffset"],
      HERO_ORBIT: ["position", "lookAt", "filmOffset"],
      FORCED_HERO_TO_OVERVIEW: ["position", "lookAt", "filmOffset", "currentTarget"],
      FORCED_OVERVIEW_TO_HERO: ["position", "lookAt", "filmOffset", "currentTarget"],
      TRANSITION: ["position", "lookAt", "filmOffset", "currentTarget"],
      INTRO: ["position", "lookAt", "fov", "currentTarget"],
      PROJECT: ["position", "lookAt", "fov", "filmOffset", "currentTarget"],
      ABOUT: ["position", "lookAt", "fov", "filmOffset", "currentTarget"],
      FALLBACK: ["position", "lookAt", "fov", "currentTarget"],
    };
    guardRecord(branch, writesByBranch[branch] || ["position", "lookAt"], animationData?.cameraState || animationData?.state || "unknown", reason);
    const forcedHeroToOverviewActive = authoritativeHeroToOverviewTransitionRef.current.active;
    const forcedOverviewToHeroActive = authoritativeOverviewToHeroTransitionRef.current.active;
    if ((forcedHeroToOverviewActive || forcedOverviewToHeroActive) &&
      branch !== 'FORCED_HERO_TO_OVERVIEW' &&
      branch !== 'FORCED_OVERVIEW_TO_HERO') {
      if (isUccVerboseLogsEnabled()) console.warn('[UCC FORCED TRANSITION EXCLUSIVITY]', {
        activeForcedTransition: forcedHeroToOverviewActive ? 'hero_to_overview' : 'overview_to_hero',
        attemptedWriterBranch: branch,
        reason,
        cameraPosition: camera.position.toArray(),
        filmOffset: camera.filmOffset,
        state: animationData?.state,
        cameraState: animationData?.cameraState,
      });
    }
    lastCameraWriterRef.current = branch;
    lastCameraWriteReasonRef.current = reason || 'unknown';
    if (!configCheckLoggedRef.current) {
      configCheckLoggedRef.current = true;
      const filmOffsetX = config?.cameraComposition?.hero?.filmOffsetX;
      console.log('[UCC CONFIG CHECK]', {
        cameraComposition: config?.cameraComposition ?? null,
        cameraDotComposition: config?.camera?.composition ?? null,
        heroComposition: config?.cameraComposition?.hero ?? null,
        heroFilmOffsetX: filmOffsetX,
        heroFilmOffsetXIsFinite: Number.isFinite(filmOffsetX),
        layoutVariant: config?.layoutVariant ?? null,
        desktopFilmOffsetPresent: config?.cameraComposition?.hero?.filmOffsetX ?? null,
      });
    }

    const debugSecond = Math.floor(state.clock.elapsedTime);
    if (debugSecond % 2 !== 0 || debugSecond === lastCameraWriteSecondRef.current) return;
    lastCameraWriteSecondRef.current = debugSecond;
    if (globalThis.__UCC_VERBOSE__) console.log(`[UCC CAMERA WRITE] ${branch}`, {
      elapsed: state.clock.elapsedTime,
      reason,
      state: animationData?.state,
      cameraState: animationData?.cameraState,
      focusedProject: animationData?.focusedProject ?? null,
      focusedFacet: animationData?.focusedFacet ?? null,
      introActive: introActiveRef.current,
      introStarted: introStartedRef.current,
      introPlayed: introPlayedRef.current,
      cameraPosition: camera.position.toArray(),
      lookAtTarget: lookAtTarget?.toArray?.() || null,
      filmOffset: camera.filmOffset,
      fov: camera.fov,
      projectionUpdated,
      returns
    });

    const inExplosionTraceWindow = state.clock.elapsedTime <= explosionCameraTraceUntilRef.current;
    if (inExplosionTraceWindow) {
      console.log('[UCC EXPLOSION CAMERA WRITE TRACE]', {
        elapsed: state.clock.elapsedTime,
        branch,
        reason,
        state: animationData?.state,
        cameraState: animationData?.cameraState,
        focusedProject: animationData?.focusedProject ?? null,
        focusedFacet: animationData?.focusedFacet ?? null,
        crystalForm: animationData?.crystalForm ?? null,
        cameraPositionAfter: camera.position.toArray(),
        lookAtTargetUsed: lookAtTarget?.toArray?.() || null,
        filmOffset: camera.filmOffset,
        fov: camera.fov,
        transitionProgress: cameraMoveProgressRef.current,
        sourceRefs: {
          currentTargetPosition: currentTarget.current?.position?.toArray?.() || null,
          currentTargetLookAt: currentTarget.current?.lookAt?.toArray?.() || null,
          fractureTiltAnchorPosition: fractureTiltAnchorPositionRef.current?.toArray?.() || null,
          fractureTiltAnchorLookAt: fractureTiltAnchorLookAtRef.current?.toArray?.() || null,
          explosionSyncStartPosition: explosionSyncStartRef.current?.startPosition?.toArray?.() || null,
          explosionSyncStartLookAt: explosionSyncStartRef.current?.startLookAt?.toArray?.() || null,
          explosionSyncDestinationPosition: explosionSyncStartRef.current?.destinationPosition?.toArray?.() || null,
          explosionSyncDestinationLookAt: explosionSyncStartRef.current?.destinationLookAt?.toArray?.() || null,
          finalTarget: lastCameraConfig.current?.target?.toArray?.() || null,
          baseTarget: config?.cameraTargets?.hero ?? null,
          offsetTarget: config?.cameraOffsets?.zones?.hero?.target ?? null,
        },
      });

      if (!firstPostHeroExplosionWriteLoggedRef.current && branch !== 'AUTHORITATIVE_HERO') {
        firstPostHeroExplosionWriteLoggedRef.current = true;
        console.log('[UCC FIRST POST-HERO EXPLOSION CAMERA WRITE]', {
          branch,
          reason,
          previousAuthoritativeHeroSnapshotPosition:
            lastAuthoritativeHeroSnapshotRef.current?.position?.toArray?.() || null,
          previousAuthoritativeHeroSnapshotLookAt:
            lastAuthoritativeHeroSnapshotRef.current?.lookAtTarget?.toArray?.() || null,
          cameraPositionImmediatelyAfterWrite: camera.position.toArray(),
          lookAtAfterWrite: lookAtTarget?.toArray?.() || null,
          sourceCurrentTargetPosition: currentTarget.current?.position?.toArray?.() || null,
          sourceCurrentTargetLookAt: currentTarget.current?.lookAt?.toArray?.() || null,
        });
      }
    }
  };
  const round4 = (n) => (Number.isFinite(n) ? Number(n.toFixed(4)) : null);
  const vectorToPlain = (v) => ({ x: round4(v?.x), y: round4(v?.y), z: round4(v?.z) });
  const flattenVector = (prefix, v) => ({
    [`${prefix}X`]: round4(v?.x),
    [`${prefix}Y`]: round4(v?.y),
    [`${prefix}Z`]: round4(v?.z),
  });
  const quaternionToPlain = (q) => ({ x: round4(q?.x), y: round4(q?.y), z: round4(q?.z), w: round4(q?.w) });
  const safeDistance = (a, b) => (a && b ? round4(a.distanceTo(b)) : null);
  const quaternionAngleDelta = (q1, q2) => (q1 && q2 ? round4(q1.angleTo(q2)) : null);
  const cloneHeroOverviewLiveCameraPose = (source = 'live-camera-transform', meta = {}) => {
    const lookAt = getCameraLookAtFromTransform();
    return {
      position: camera.position.clone(),
      lookAt,
      fov: Number.isFinite(camera.fov) ? camera.fov : (currentTarget.current?.fov ?? 45),
      filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      up: camera.up.clone(),
      quaternion: camera.quaternion.clone(),
      source,
      ...meta,
    };
  };
  const cloneHeroOverviewStoredPose = (pose, source = pose?.source ?? 'stored-hero-pose') => (pose ? {
    ...pose,
    position: pose.position?.clone?.() ?? null,
    lookAt: pose.lookAt?.clone?.() ?? null,
    up: pose.up?.clone?.() ?? null,
    quaternion: pose.quaternion?.clone?.() ?? null,
    source,
  } : null);
  const heroOverviewPoseToPlain = (pose) => (pose ? {
    source: pose.source ?? null,
    writerId: pose.writerId ?? null,
    writerReason: pose.writerReason ?? null,
    frame: pose.frame ?? null,
    t: round4(pose.t),
    position: vectorToPlain(pose.position),
    lookAt: vectorToPlain(pose.lookAt),
    fov: round4(pose.fov),
    filmOffset: round4(pose.filmOffset),
    heroOrbitAngle: round4(pose.heroOrbitAngle),
    heroPolarAngle: round4(pose.heroPolarAngle),
  } : null);
  const distanceBetweenHeroOverviewPoses = (a, b) => (a?.position && b?.position ? a.position.distanceTo(b.position) : null);
  const getCanonicalCameraUp = () => new THREE.Vector3(0, 1, 0);
  const getUpDeltaFromWorldUp = (up = camera.up) => (up ? round4(up.clone().normalize().distanceTo(getCanonicalCameraUp())) : null);
  const getRollDeltaFromWorldUp = (up = camera.up) => {
    if (!up) return null;
    const normalizedUp = up.clone().normalize();
    return round4(normalizedUp.angleTo(getCanonicalCameraUp()));
  };
  const applyCanonicalCameraUp = () => {
    const beforeUp = camera.up.clone();
    const beforeDelta = getUpDeltaFromWorldUp(beforeUp);
    const corrected = (beforeDelta ?? 0) > 0.0001;
    camera.up.copy(getCanonicalCameraUp());
    return { beforeUp, beforeDelta, corrected };
  };
  const getCameraOrientationDiagnostics = ({ expectedUp = getCanonicalCameraUp(), targetUp = getCanonicalCameraUp(), rollCorrectedThisFrame = false, rollCorrectionReason = null, orientationSource = 'unknown', upSource = 'unknown', previousFramePoseUp = null, currentTargetUp = null, handoffUp = null, firstNormalOverviewUp = null } = {}) => ({
    ...flattenVector('cameraUp', camera.up),
    ...flattenVector('targetUp', targetUp),
    ...flattenVector('expectedUp', expectedUp),
    rollDeltaFromWorldUp: getRollDeltaFromWorldUp(camera.up),
    upDeltaFromWorldUp: getUpDeltaFromWorldUp(camera.up),
    orientationSource,
    upSource,
    cameraQuaternionX: round4(camera.quaternion?.x),
    cameraQuaternionY: round4(camera.quaternion?.y),
    cameraQuaternionZ: round4(camera.quaternion?.z),
    cameraQuaternionW: round4(camera.quaternion?.w),
    previousFramePoseUp: previousFramePoseUp ? vectorToPlain(previousFramePoseUp) : null,
    currentTargetUp: currentTargetUp ? vectorToPlain(currentTargetUp) : null,
    handoffUp: handoffUp ? vectorToPlain(handoffUp) : null,
    firstNormalOverviewUp: firstNormalOverviewUp ? vectorToPlain(firstNormalOverviewUp) : null,
    rollCorrectedThisFrame,
    rollCorrectionReason,
  });
  const getCameraLookAtFromTransform = (distance = 10) => {
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    return camera.position.clone().addScaledVector(forward, distance);
  };
  const getOverviewProjectResolvedPose = (destination, projectId = null) => {
    const resolved = resolveCameraDestination({ destination, projectId, mode: 'selected', config, animationData, isMobile });
    if (!resolved || resolved?.meta?.unresolved) return null;
    return {
      position: new THREE.Vector3(...resolved.position),
      lookAt: new THREE.Vector3(...resolved.lookAt),
      fov: Number.isFinite(resolved.fov) ? resolved.fov : null,
      filmOffset: Number.isFinite(resolved.filmOffset) ? resolved.filmOffset : 0,
      meta: resolved.meta ?? null,
    };
  };
  const getHeroOverviewLegacyFinalPose = () => {
    const rawPosition = config?.cameraPositions?.overview;
    const rawLookAt = config?.cameraTargets?.overview;
    if (!rawPosition || !rawLookAt) return null;
    const position = toVector3(rawPosition)
      .add(toVector3(config?.cameraOffsets?.global?.position))
      .add(toVector3(config?.cameraOffsets?.zones?.overview?.position));
    const lookAt = toVector3(rawLookAt)
      .add(toVector3(config?.cameraOffsets?.global?.target))
      .add(toVector3(config?.cameraOffsets?.zones?.overview?.target));
    return {
      position,
      lookAt,
      fov: 44,
      filmOffset: 0,
      meta: {
        source: 'hero-overview-legacy-final-pose',
        positionSource: 'config.cameraPositions.overview+offsets',
        lookAtSource: 'config.cameraTargets.overview+offsets',
        fovSource: 'ANIMATION_CONFIG.camera.overview.fov',
        filmOffsetSource: 'legacy-forced-hero-overview-to.filmOffsetX',
      },
    };
  };
  const flattenPilotPoseFields = ({ cameraPosition, lookAt, targetPosition, targetLookAt, fromPosition, fromLookAt }) => ({
    ...flattenVector('camera', cameraPosition),
    ...flattenVector('lookAt', lookAt),
    ...flattenVector('target', targetPosition),
    ...flattenVector('targetLookAt', targetLookAt),
    ...flattenVector('from', fromPosition),
    ...flattenVector('fromLookAt', fromLookAt),
  });
  const getPoseParityDeltas = (a, b) => ({
    positionDelta: safeDistance(a?.position, b?.position),
    lookAtDelta: safeDistance(a?.lookAt, b?.lookAt),
    fovDelta: Number.isFinite(a?.fov) && Number.isFinite(b?.fov) ? round4(Math.abs(a.fov - b.fov)) : null,
    filmOffsetDelta: Number.isFinite(a?.filmOffset) && Number.isFinite(b?.filmOffset) ? round4(Math.abs(a.filmOffset - b.filmOffset)) : null,
  });
  const isHeroOverviewLegacyFinalPose = (pose) => (
    pose &&
    Number.isFinite(pose.fov) && Math.abs(pose.fov - 44) <= 0.001 &&
    Number.isFinite(pose.filmOffset) && Math.abs(pose.filmOffset) <= 0.001 &&
    pose.meta?.source === 'hero-overview-legacy-final-pose'
  );
  const ensureHeroOverviewPilotCameraWriteTarget = (transition) => {
    const legacyFinalPose = getHeroOverviewLegacyFinalPose();
    const currentToPose = transition?.toPose ?? null;
    const targetWasOverwritten = Boolean(legacyFinalPose && !isHeroOverviewLegacyFinalPose(currentToPose));
    const targetOverwriteReason = targetWasOverwritten
      ? `active-toPose-not-legacy-final:fov=${round4(currentToPose?.fov)}:filmOffset=${round4(currentToPose?.filmOffset)}:source=${currentToPose?.meta?.source ?? transition?.targetPoseSource ?? 'unknown'}`
      : null;
    if (targetWasOverwritten) {
      if (import.meta.env.DEV && !heroOverviewPilotBadTargetWarnedRef.current) {
        heroOverviewPilotBadTargetWarnedRef.current = true;
        console.warn('[hero-overview-pilot] corrected stale active camera-write target before pilot write', {
          targetOverwriteReason,
          previousTargetSource: currentToPose?.meta?.source ?? transition?.targetPoseSource ?? null,
          previousTargetFov: round4(currentToPose?.fov),
          previousTargetFilmOffset: round4(currentToPose?.filmOffset),
          correctedTargetSource: legacyFinalPose.meta.source,
          correctedTargetFov: round4(legacyFinalPose.fov),
          correctedTargetFilmOffset: round4(legacyFinalPose.filmOffset),
        });
      }
      transition.toPose = legacyFinalPose;
      transition.targetPoseSource = legacyFinalPose.meta.source;
      transition.targetWasOverwritten = true;
      transition.targetOverwriteReason = targetOverwriteReason;
      transition.targetPoseRecalculated = false;
    } else if (transition) {
      transition.targetWasOverwritten = Boolean(transition.targetWasOverwritten);
      transition.targetOverwriteReason = transition.targetOverwriteReason ?? null;
    }
    const activeToPose = transition?.toPose ?? legacyFinalPose ?? currentToPose;
    if (
      import.meta.env.DEV &&
      isHeroToOverviewPilotEnabled() &&
      activeToPose &&
      (!Number.isFinite(activeToPose.fov) || Math.abs(activeToPose.fov - 44) > 0.001 || !Number.isFinite(activeToPose.filmOffset) || Math.abs(activeToPose.filmOffset) > 0.001) &&
      !heroOverviewPilotBadTargetWarnedRef.current
    ) {
      heroOverviewPilotBadTargetWarnedRef.current = true;
      console.warn('[hero-overview-pilot] active camera-write target is not legacy overview final pose', {
        activeToPoseSource: activeToPose.meta?.source ?? transition?.targetPoseSource ?? null,
        activeToPoseFov: round4(activeToPose.fov),
        activeToPoseFilmOffset: round4(activeToPose.filmOffset),
        resolverPoseFov: round4(transition?.resolverOverviewPose?.fov),
        resolverPoseFilmOffset: round4(transition?.resolverOverviewPose?.filmOffset),
        legacyFinalPoseFov: round4(legacyFinalPose?.fov),
        legacyFinalPoseFilmOffset: round4(legacyFinalPose?.filmOffset),
      });
    }
    return { activeToPose, legacyFinalPose, targetWasOverwritten, targetOverwriteReason };
  };



  const getHeroOverviewPilotPhaseMetrics = () => HERO_OVERVIEW_PILOT_PHASES.reduce((acc, phase) => {
    acc[phase] = 0;
    return acc;
  }, {});
  const getHeroOverviewPilotTimelinePhase = (progress) => {
    const clampedProgress = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    const phaseName = HERO_OVERVIEW_PILOT_PHASES.find((name) => {
      if (name === 'complete') return clampedProgress >= 1;
      const phase = HERO_OVERVIEW_PILOT_CAMERA_TIMELINE[name];
      if (!phase) return false;
      return clampedProgress >= phase.start && clampedProgress < phase.end;
    }) ?? (clampedProgress >= 1 ? 'complete' : 'overviewSettle');
    const phase = HERO_OVERVIEW_PILOT_CAMERA_TIMELINE[phaseName] ?? { start: 1, end: 1, cameraMode: 'complete' };
    const phaseLocalProgress = phase.end > phase.start
      ? THREE.MathUtils.clamp((clampedProgress - phase.start) / (phase.end - phase.start), 0, 1)
      : 1;
    return { phaseName, phase, phaseLocalProgress };
  };
  const easeHeroOverviewPilotProgress = (progress, easing = 'linear') => {
    const t = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    const easingFn = HERO_OVERVIEW_EASING[easing] || HERO_OVERVIEW_EASING.linear;
    return THREE.MathUtils.clamp(easingFn(t), 0, 1);
  };
  // The hero → overview orbit, fixed when the move starts. `turn` is the
  // shortest signed angle from the hero camera's angle to the index's. The
  // path is the shortest way round that is at least camera.orbitMinArcDegrees
  // (180–360° at 180: a full turn when the camera is already at the index
  // angle); a tie (that full turn, or exactly opposite) goes the way the hero
  // orbit is turning. That turning speed (auto-orbit plus a coasting drag
  // fling) carries into the start when it is the same way round. Longer paths
  // get proportionally more time, so a full turn is not twice as fast.
  const planHeroOverviewOrbit = (turn) => {
    const cameraConfig = HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera;
    const spin = heroDragOrbitRef.current;
    const heroSpeed = (latestAuthoritativeHeroSnapshotRef.current?.tuning?.orbitSpeed ?? 0)
      + (spin.dragging ? 0 : spin.velocity);
    const heroDirection = heroSpeed < 0 ? -1 : 1;
    const minArc = THREE.MathUtils.degToRad(cameraConfig.orbitMinArcDegrees ?? 0) - 1e-4;
    let path = null;
    for (let k = -2; k <= 2; k += 1) {
      const candidate = turn + k * Math.PI * 2;
      if (Math.abs(candidate) < minArc) continue;
      const shorter = path == null || Math.abs(candidate) < Math.abs(path) - 1e-3;
      const tiedHeroWay = path != null && Math.abs(Math.abs(candidate) - Math.abs(path)) <= 1e-3 && Math.sign(candidate) === heroDirection;
      if (shorter || tiedHeroWay) path = candidate;
    }
    const direction = path < 0 ? -1 : 1;
    const entrySpeed = Math.sign(heroSpeed) === direction
      ? direction * Math.min(Math.abs(heroSpeed), cameraConfig.orbitEntrySpeedCap ?? 0)
      : 0;
    const extraHalfTurns = Math.max(0, Math.abs(path) - Math.PI) / Math.PI;
    const duration = HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationSeconds
      + (cameraConfig.orbitSecondsPerExtraHalfTurn ?? 0) * extraHalfTurns;
    // How much of the orbit ease to give over to one that leaves at the hero
    // orbit's speed (1 − (1 − u)³ leaves at 3 per unit of the move).
    const entryShare = Math.abs(path) > 1e-4
      ? THREE.MathUtils.clamp((entrySpeed * duration) / (3 * path), 0, 0.5)
      : 0;
    return { direction, plannedPath: path, entrySpeed, entryShare, duration };
  };
  // The plan's path for this frame's turn (which can drift by a hair if the
  // index pose is re-resolved mid-move): always the plan's way round, taken a
  // full turn further only when it is clearly short of the minimum, so a drift
  // across the tie never flips the orbit to the other way or a turn over.
  const resolveHeroOverviewOrbitPath = (turn, plan) => {
    const minArc = THREE.MathUtils.degToRad(HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.orbitMinArcDegrees ?? 0);
    let path = turn;
    if (path * plan.direction < 0) path += plan.direction * Math.PI * 2;
    while (Math.abs(path) < minArc - Math.PI / 2) path += plan.direction * Math.PI * 2;
    return path;
  };
  // The camera's reaction to the crystal splitting (camera.impact): the recoil
  // (world units, straight back along the view: a share of the distance to the
  // look target) and the roll (rad, the orbit's way round) for this frame. It
  // jumps into motion at the split (easing out to its peak) and eases back to
  // nothing, with no overshoot; nothing outside that quarter second, before
  // the split, or under reduced motion.
  // The shudder (camera.impact.shudder) adds a sideways knock in the camera's
  // own right/up (world units) and a twitch to the roll: one shaped pulse,
  // (1 − u)²·sin(2.5πu) over its duration, scaled to peak at 1 (u ≈ 0.16), with
  // a −28% kick back (u ≈ 0.54) and nothing, at rest, at u = 1.
  const NO_IMPACT = { recoil: 0, roll: 0, shudderX: 0, shudderY: 0 };
  const SHUDDER_PULSE_PEAK = 0.6712;
  const SHUDDER_DIRECTION = new THREE.Vector2(0.92, 0.38).normalize();
  const getCameraImpact = (position, lookAt, direction, fov, aspect) => {
    const cfg = HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.impact;
    const t = getExplosionSplitSeconds();
    if (!cfg || t == null || t < 0 || simplifiedAnimations || reducedMotionRef.current) return NO_IMPACT;
    const peak = Math.max(cfg.peakSeconds, 1e-3);
    const recovery = Math.max(cfg.recoverySeconds, 1e-3);
    const shudderCfg = cfg.shudder;
    const shudderScale = shudderCfg?.enabled ? getExplosionLookScale('cameraShudder') : 0;
    const shudderDuration = Math.max(shudderCfg?.durationSeconds ?? 0, 1e-3);
    if (t >= peak + recovery && (shudderScale <= 0 || t >= shudderDuration)) return NO_IMPACT;
    const envelope = t >= peak + recovery ? 0 : t < peak
      ? 1 - (1 - t / peak) ** 3
      : 1 - THREE.MathUtils.smootherstep(t - peak, 0, recovery);
    // While the shudder is on, the roll gives up part of its share to it.
    const rollScale = 1 + ((shudderCfg?.rollScale ?? 1) - 1) * Math.min(shudderScale, 1);
    const distance = position.distanceTo(lookAt);
    let shudderX = 0;
    let shudderY = 0;
    let shudderRoll = 0;
    if (shudderScale > 0 && t < shudderDuration) {
      const u = t / shudderDuration;
      const pulse = ((1 - u) ** 2 * Math.sin(2.5 * Math.PI * u)) / SHUDDER_PULSE_PEAK;
      const strength = pulse * shudderScale * (isMobile ? shudderCfg.mobileScale ?? 1 : 1) * direction;
      // Pixels on a 1080-line screen, measured on its short side, as world
      // units at the look target's distance.
      const shortSide = 2 * distance * Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.min(1, aspect || 1);
      const lateral = ((shudderCfg.translationPixels ?? 0) / 1080) * shortSide * strength;
      shudderX = lateral * SHUDDER_DIRECTION.x;
      shudderY = lateral * SHUDDER_DIRECTION.y;
      shudderRoll = THREE.MathUtils.degToRad(shudderCfg.angularDegrees ?? 0) * strength;
    }
    return {
      recoil: cfg.recoil * distance * envelope * getExplosionLookScale('cameraRecoil'),
      roll: THREE.MathUtils.degToRad(cfg.rollDegrees) * envelope * getExplosionLookScale('cameraRoll') * rollScale * direction
        + shudderRoll,
      shudderX,
      shudderY,
    };
  };
  // Index → hero (and back out again if that is interrupted): an orbit round the
  // crystal from the live camera to `to` (at `toAzimuth` round the orbit
  // center), on HERO_RETURN_CINEMATIC's eases. As in the forward orbit, the move
  // in and the reframing are worked out with the start pose turned onto the
  // destination's angle, and the whole pose is then turned back by the part of
  // the orbit still to come. The camera's current motion (its spin round the
  // axis, in and out, up and down) is carried into the start and handed back by
  // the end (u(1−u)²), so a moving camera is turned round, not stopped dead; it
  // arrives turning at `endSpin` (rad/s; u²(u−1) leaves only that end speed).
  // `cinematic` is HERO_RETURN_CINEMATIC unless given (hero → About passes its
  // own); one with secondsPerHalfTurn takes longer the further it turns.
  const planCameraReturn = ({ to, toAzimuth, endSpin, startTime, cinematic = HERO_RETURN_CINEMATIC }) => {
    const cfg = cinematic;
    const center = getHeroOrbitCenter();
    const azimuthOf = (v) => Math.atan2(v.x - center.x, v.z - center.z);
    const radiusOf = (v) => Math.hypot(v.x - center.x, v.z - center.z);
    const from = {
      position: camera.position.clone(),
      lookAtTarget: getCameraLookAtFromTransform(),
      filmOffsetX: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      fov: camera.fov,
      source: 'live-camera',
    };
    let spin = 0;
    let radial = 0;
    let vertical = 0;
    const { prev, last } = cameraMotionSampleRef.current;
    const sampleDt = prev && last ? last.time - prev.time : 0;
    if (sampleDt > 1e-4) {
      const turned = azimuthOf(last.position) - azimuthOf(prev.position);
      spin = THREE.MathUtils.clamp(Math.atan2(Math.sin(turned), Math.cos(turned)) / sampleDt, -cfg.carryAngularSpeedCap, cfg.carryAngularSpeedCap);
      radial = THREE.MathUtils.clamp((radiusOf(last.position) - radiusOf(prev.position)) / sampleDt, -cfg.carryLinearSpeedCap, cfg.carryLinearSpeedCap);
      vertical = THREE.MathUtils.clamp((last.position.y - prev.position.y) / sampleDt, -cfg.carryLinearSpeedCap, cfg.carryLinearSpeedCap);
    }
    // The shortest way round, unless that turns against a camera already
    // spinning the other way and the other way is not much longer.
    let turn = toAzimuth - azimuthOf(from.position);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const otherWay = Math.abs(turn) > 1e-4 ? turn - Math.sign(turn) * Math.PI * 2 : turn;
    const cost = (path) => Math.abs(path) + (path * spin < 0 ? Math.abs(spin) * cfg.directionPenaltySeconds : 0);
    const path = cost(otherWay) < cost(turn) ? otherWay : turn;
    return {
      from,
      to,
      path,
      spin,
      radial,
      vertical,
      endSpin,
      startTime,
      cinematic: cfg,
      duration: cfg.durationSeconds + (cfg.secondsPerHalfTurn ?? 0) * (Math.abs(path) / Math.PI),
    };
  };
  // Writes the return's pose `elapsed` seconds in; returns its progress (0–1).
  const writeCameraReturn = (t, elapsed) => {
    const cfg = t.cinematic ?? HERO_RETURN_CINEMATIC;
    const center = getHeroOrbitCenter();
    const axis = new THREE.Vector3(0, 1, 0);
    const turnAboutCenter = (v, angle) => v.sub(center).applyAxisAngle(axis, angle).add(center);
    const u = THREE.MathUtils.clamp(elapsed / t.duration, 0, 1);
    const dolly = easeHeroOverviewPilotProgress(u, cfg.dollyEase);
    const framing = easeHeroOverviewPilotProgress(u, cfg.framingEase);
    const orbit = easeHeroOverviewPilotProgress(u, cfg.orbitEase);
    const carry = t.duration * u * (1 - u) ** 2;
    const travelled = u >= 1 ? t.path : t.path * orbit + t.spin * carry + t.endSpin * t.duration * u * u * (u - 1);
    const position = new THREE.Vector3().lerpVectors(turnAboutCenter(t.from.position.clone(), t.path), t.to.position, dolly);
    const lookAt = introLookAtTempRef.current.lerpVectors(turnAboutCenter(t.from.lookAtTarget.clone(), t.path), t.to.lookAtTarget, framing);
    turnAboutCenter(position, travelled - t.path);
    turnAboutCenter(lookAt, travelled - t.path);
    if (u < 1) {
      const horizontal = new THREE.Vector3(position.x - center.x, 0, position.z - center.z);
      const radius = horizontal.length();
      if (radius > 1e-4 && t.radial) {
        horizontal.multiplyScalar(Math.max(0.5, radius + t.radial * carry) / radius);
        position.x = center.x + horizontal.x;
        position.z = center.z + horizontal.z;
      }
      position.y += t.vertical * carry;
    }
    camera.position.copy(position);
    camera.lookAt(lookAt);
    camera.filmOffset = THREE.MathUtils.lerp(t.from.filmOffsetX, t.to.filmOffsetX, framing);
    // The lens too (the hero's ~45 from wherever the camera came from), or a
    // return kept the project's or the index's field of view.
    if (Number.isFinite(t.to.fov) && Number.isFinite(t.from.fov)) {
      camera.fov = THREE.MathUtils.lerp(t.from.fov, t.to.fov, framing);
    }
    camera.updateProjectionMatrix();
    return u;
  };
  // Hero → About as an orbit round the crystal from the live camera
  // (ABOUT_ENTRY_CINEMATIC, on the index → hero return's machinery) instead of
  // the chase's straight line to About's pose. Started on the frame About
  // arrives from the hero; given up if anywhere else is picked before it lands,
  // whose own move then starts from the live pose. Reduced motion keeps the
  // chase. True when it wrote the camera.
  const driveHeroToAboutMove = (state, prevCameraState) => {
    if (animationData?.cameraState !== 'about' || reducedMotionRef.current) {
      heroToAboutMoveRef.current = null;
      return false;
    }
    if (!heroToAboutMoveRef.current) {
      if (prevCameraState !== 'hero') return false;
      const center = getHeroOrbitCenter();
      const position = toVector3(config?.cameraPositions?.about)
        .add(toVector3(config?.cameraOffsets?.global?.position))
        .add(toVector3(config?.cameraOffsets?.zones?.about?.position));
      const lookAtTarget = toVector3(config?.cameraTargets?.about)
        .add(toVector3(config?.cameraOffsets?.global?.target))
        .add(toVector3(config?.cameraOffsets?.zones?.about?.target));
      heroToAboutMoveRef.current = planCameraReturn({
        to: {
          position,
          lookAtTarget,
          filmOffsetX: 0,
          fov: Number.isFinite(animationData?.cameraConfig?.fov) ? animationData.cameraConfig.fov : camera.fov,
          source: 'about (layout/config)',
        },
        toAzimuth: Math.atan2(position.x - center.x, position.z - center.z),
        endSpin: 0,
        startTime: state.clock.elapsedTime,
        cinematic: ABOUT_ENTRY_CINEMATIC,
      });
      markAboutArrival({ landsAt: performance.now() + heroToAboutMoveRef.current.duration * 1000, settled: false });
    }
    const move = heroToAboutMoveRef.current;
    const progress = writeCameraReturn(move, state.clock.elapsedTime - move.startTime);
    if (cameraSettledRef.current) {
      cameraSettledRef.current = false;
      animationData?.setCameraSettled?.(false);
    }
    settleFrameCount.current = 0;
    logCameraWrite(state, 'ABOUT', 'hero-to-about-orbit', introLookAtTempRef.current, true, true);
    // Landed on About's pose: the chase takes over from exactly its target.
    if (progress >= 1) heroToAboutMoveRef.current = null;
    return true;
  };
  // Index → project, project → project, project ↔ case study, project →
  // index, project → About and About → index, as timed moves
  // (config/projectRouteTiming.js) instead of the open-ended chase that ends
  // useFrame, which left at full speed and crept in for a second and a half. A
  // new destination mid-move (scrolling on to the next project, Work part-way
  // in) starts the next move from the live pose and carries its motion, so the
  // moves stay as interruptible as the chase was. Anything else keeps the
  // chase. Runs only where the chase would have, so every other writer keeps
  // its frames. True when it wrote the camera.
  const driveProjectRouteMove = (state) => {
    const target = currentTarget.current;
    const cameraState = animationData?.cameraState ?? null;
    const now = performance.now();
    const frame = cameraFrameIndexRef.current;
    const sample = projectRouteSampleRef.current;
    const pose = projectRoutePoseRef.current;
    let move = projectRouteMoveRef.current;

    // Only a camera this branch also had last frame has a motion to carry; a gap
    // means another writer had it (or the scene was frozen), so a move is over.
    const continuous = sample.frame === frame - 1 && sample.time != null && now > sample.time;
    if (move && !continuous) {
      move = null;
      projectRouteMoveRef.current = null;
      markProjectRouteMove(null);
    }
    // The target the last frame aimed at, only if this branch had that frame.
    // Across a gap (the hero, the hero → overview move) it is stale: coming back
    // to the index that way read as project → index, and turned the fragment
    // left before the hero as if it were being drawn back out of its project.
    const seen = continuous ? projectRouteTargetRef.current : null;
    // Where the camera is looking: exactly, mid-move; otherwise along its view
    // at the distance of the target it has been heading for.
    const look = move
      ? projectRouteLookTempRef.current.copy(pose.lookAt)
      : camera.getWorldDirection(projectRouteLookTempRef.current)
        .multiplyScalar(Math.max(0.5, camera.position.distanceTo(seen?.lookAt ?? target.lookAt)))
        .add(camera.position);
    const dt = continuous ? (now - sample.time) / 1000 : 0;
    const velocity = projectRouteVelocityTempRef.current;
    const lookVelocity = projectRouteLookVelocityTempRef.current;
    if (continuous) {
      // Capped, against a stalled frame or a pose set from elsewhere between two.
      velocity.subVectors(camera.position, sample.position).divideScalar(dt).clampLength(0, 8);
      lookVelocity.subVectors(look, sample.lookAt).divideScalar(dt).clampLength(0, 12);
    } else {
      velocity.set(0, 0, 0);
      lookVelocity.set(0, 0, 0);
    }
    sample.position.copy(camera.position);
    sample.lookAt.copy(look);
    sample.time = now;
    sample.frame = frame;

    const targetChanged = !seen ||
      seen.position.distanceToSquared(target.position) > 1e-8 ||
      seen.lookAt.distanceToSquared(target.lookAt) > 1e-8 ||
      Math.abs(seen.fov - target.fov) > 1e-4;
    if (targetChanged) {
      // The state is the one the target was set in, so a state that flips a
      // frame before its target arrives still reads as the move between them.
      projectRouteTargetRef.current = {
        position: target.position.clone(),
        lookAt: target.lookAt.clone(),
        fov: target.fov,
        cameraState,
        projectId: animationData?.focusedProject ?? null,
      };
    }

    const enabled = !reducedMotionRef.current && !(import.meta.env.DEV && globalThis.__PROJECT_ROUTE_MOVES__ === false);
    if (targetChanged && seen) {
      // A new target in the state the running move was heading for is the same
      // route re-aimed (the next project, or the focused project arriving a
      // frame after the state did); otherwise it is the move between the states.
      const fromState = move ? PROJECT_ROUTES[move.route].to : seen.cameraState;
      let route = !enabled ? null : (move && cameraState === fromState ? move.route : projectRouteBetween(fromState, cameraState));
      // Home from a case study keeps the chase into its hero hand-off.
      if ((route === 'caseStudyToOverview' || route === 'caseStudyToAbout') && isCaseStudyExitChaseKept()) route = null;
      if (!route) {
        if (move || getProjectRouteMove()) markProjectRouteMove(null);
        projectRouteMoveRef.current = null;
        return false;
      }
      // The project the move is about: the one arrived at, or, leaving for the
      // index or About, the one left.
      const arrivesAtProject = PROJECT_ROUTES[route].to === 'project' || PROJECT_ROUTES[route].to === 'caseStudy';
      const projectId = arrivesAtProject
        ? (animationData?.focusedProject ?? null)
        : (move?.projectId ?? seen.projectId ?? null);
      // Project to project: the one being left, which turns home over the move.
      const fromProjectId = route === 'projectToProject'
        ? (move ? move.projectId : seen.projectId) ?? null
        : null;
      // Re-aimed right as it began: a correction, not a new move, so it keeps
      // the time it was given and the clock the copy is waiting on.
      const correction = Boolean(move) && move.route === route && now - move.startedAt < 150;
      const startedAt = correction ? move.startedAt : now;
      // Out of a case study, the project whose case study it was. Closing it
      // aims the move back at that project; the facet map's index re-aims it a
      // frame later at another, which is the longer way (projectRouteTiming).
      const caseStudyProjectId = route === 'caseStudyToProject'
        ? (move?.route === 'caseStudyToProject' ? move.caseStudyProjectId : seen.projectId) ?? null
        : null;
      const toOtherProject = Boolean(caseStudyProjectId && projectId && projectId !== caseStudyProjectId);
      const durationMs = toOtherProject
        ? PROJECT_ROUTES[route].otherProjectDurationMs
        : PROJECT_ROUTES[route].durationMs;
      move = createProjectRouteMove({
        route,
        projectId,
        from: { position: camera.position, lookAt: look, fov: camera.fov },
        to: target,
        velocity,
        lookVelocity,
        startedAt: now,
        durationMs: Math.max(1, startedAt + durationMs - now),
      });
      move.caseStudyProjectId = caseStudyProjectId;
      projectRouteMoveRef.current = move;
      if (!correction || getProjectRouteMove()?.projectId !== projectId) {
        markProjectRouteMove({ route, projectId, fromProjectId, startedAt, durationMs });
      }
      if (PROJECT_ROUTES[route].to === 'about') {
        markAboutArrival({ landsAt: startedAt + durationMs, settled: false });
      }
    }
    if (!move) return false;

    const step = sampleProjectRouteMove(move, now, pose);
    camera.position.copy(pose.position);
    camera.lookAt(pose.lookAt);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    cameraMoveProgressRef.current = step.dolly;
    if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = step.dolly;
    animationData?.setCameraMoveProgress?.(step.dolly);
    if (cameraSettledRef.current) {
      cameraSettledRef.current = false;
      animationData?.setCameraSettled?.(false);
    }
    settleFrameCount.current = 0;
    logCameraWrite(state, 'PROJECT', `project-route:${move.route}`, pose.lookAt, true, true);
    // Landed: the chase takes over from exactly the target, where it has
    // nothing left to do but settle.
    if (step.done) projectRouteMoveRef.current = null;
    return true;
  };
  const getHeroOverviewPilotCameraProgress = (globalProgress) => {
    const { phaseName, phase, phaseLocalProgress } = getHeroOverviewPilotTimelinePhase(globalProgress);
    const travelPhase = HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel;
    let cameraTravelProgress = 0;
    let cameraTravelEasedProgress = 0;
    let cameraTravelEasing = phase.easing ?? 'none';
    if (phaseName === 'overviewTravel') {
      cameraTravelProgress = phaseLocalProgress;
      cameraTravelEasedProgress = easeHeroOverviewPilotProgress(cameraTravelProgress, phase.easing ?? 'expoOut');
    } else if (phaseName === 'overviewSettle' || phaseName === 'complete' || globalProgress >= travelPhase.end) {
      cameraTravelProgress = 1;
      cameraTravelEasedProgress = 1;
      cameraTravelEasing = phase.easing ?? 'smoothSettle';
    }
    const motion = HERO_OVERVIEW_PILOT_CAMERA_MOTION[phaseName] ?? {};
    return {
      phaseName,
      cameraMode: phase.cameraMode ?? 'unknown',
      phaseStart: phase.start ?? null,
      phaseEnd: phase.end ?? null,
      phaseLocalProgress,
      phaseEasing: phase.easing ?? 'none',
      cameraTravelProgress,
      cameraTravelEasedProgress,
      cameraTravelEasing,
      isHoldingCamera: HERO_OVERVIEW_PILOT_HOLD_PHASES.includes(phaseName),
      punchDistance: Number.isFinite(motion.punchDistance) ? motion.punchDistance : 0,
      driftAmount: Number.isFinite(motion.driftAmount) ? motion.driftAmount : 0,
      returnCompleteAt: Number.isFinite(motion.returnCompleteAt) ? motion.returnCompleteAt : 1,
      travelStartProgress: travelPhase.start,
      travelDuration: travelPhase.end - travelPhase.start,
      settleStartProgress: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewSettle.start,
    };
  };

  const getOverviewProjectShadowStore = () => {
    if (typeof globalThis === 'undefined') return overviewProjectShadowRef.current;
    if (!globalThis.__overviewProjectShadowStore) {
      globalThis.__overviewProjectShadowStore = overviewProjectShadowRef.current;
    }
    if (globalThis.__overviewProjectShadowStore !== overviewProjectShadowRef.current) {
      globalThis.__overviewProjectShadowStore = overviewProjectShadowRef.current;
    }
    return globalThis.__overviewProjectShadowStore;
  };
  const getOverviewProjectPilotParityStore = () => {
    if (typeof globalThis === 'undefined') return overviewProjectPilotParityRef.current;
    if (!globalThis.__overviewProjectPilotParityStore) {
      globalThis.__overviewProjectPilotParityStore = overviewProjectPilotParityRef.current;
    }
    if (globalThis.__overviewProjectPilotParityStore !== overviewProjectPilotParityRef.current) {
      globalThis.__overviewProjectPilotParityStore = overviewProjectPilotParityRef.current;
    }
    return globalThis.__overviewProjectPilotParityStore;
  };
  const getProjectOverviewPilotParityStore = () => {
    if (typeof globalThis === 'undefined') return projectOverviewPilotParityRef.current;
    if (!globalThis.__projectOverviewPilotParityStore) {
      globalThis.__projectOverviewPilotParityStore = projectOverviewPilotParityRef.current;
    }
    if (globalThis.__projectOverviewPilotParityStore !== projectOverviewPilotParityRef.current) {
      globalThis.__projectOverviewPilotParityStore = projectOverviewPilotParityRef.current;
    }
    return globalThis.__projectOverviewPilotParityStore;
  };
  const getProjectProjectPilotParityStore = () => {
    if (typeof globalThis === 'undefined') return projectProjectPilotParityRef.current;
    if (!globalThis.__projectProjectPilotParityStore) {
      globalThis.__projectProjectPilotParityStore = projectProjectPilotParityRef.current;
    }
    if (globalThis.__projectProjectPilotParityStore !== projectProjectPilotParityRef.current) {
      globalThis.__projectProjectPilotParityStore = projectProjectPilotParityRef.current;
    }
    return globalThis.__projectProjectPilotParityStore;
  };
  const getHeroOverviewDiagnosticStore = () => {
    if (typeof globalThis === 'undefined') return heroToOverviewTraceRef.current;
    if (!globalThis.__heroOverviewDiagnosticStore) {
      globalThis.__heroOverviewDiagnosticStore = heroToOverviewTraceRef.current;
    }
    if (globalThis.__heroOverviewDiagnosticStore !== heroToOverviewTraceRef.current) {
      globalThis.__heroOverviewDiagnosticStore = heroToOverviewTraceRef.current;
    }
    return globalThis.__heroOverviewDiagnosticStore;
  };
  const getHeroOverviewHandoffSeamStore = () => {
    if (typeof globalThis === 'undefined') return heroToOverviewHandoffSeamRowsRef.current;
    if (!globalThis.__heroOverviewHandoffSeamStore) {
      globalThis.__heroOverviewHandoffSeamStore = heroToOverviewHandoffSeamRowsRef.current;
    }
    if (globalThis.__heroOverviewHandoffSeamStore !== heroToOverviewHandoffSeamRowsRef.current) {
      globalThis.__heroOverviewHandoffSeamStore = heroToOverviewHandoffSeamRowsRef.current;
    }
    return globalThis.__heroOverviewHandoffSeamStore;
  };
  const getHeroOverviewFullTimelineStore = () => {
    if (typeof globalThis === 'undefined') return heroToOverviewFullTimelineRef.current;
    if (!globalThis.__heroOverviewFullTimelineStore) {
      globalThis.__heroOverviewFullTimelineStore = heroToOverviewFullTimelineRef.current;
    }
    if (globalThis.__heroOverviewFullTimelineStore !== heroToOverviewFullTimelineRef.current) {
      globalThis.__heroOverviewFullTimelineStore = heroToOverviewFullTimelineRef.current;
    }
    return globalThis.__heroOverviewFullTimelineStore;
  };
  const getHeroOverviewPilotDiagnosticsStore = () => {
    if (typeof globalThis === 'undefined') return heroOverviewPilotDiagnosticsRef.current;
    if (!globalThis.__heroOverviewPilotDiagnosticsStore) {
      globalThis.__heroOverviewPilotDiagnosticsStore = heroOverviewPilotDiagnosticsRef.current;
    }
    if (globalThis.__heroOverviewPilotDiagnosticsStore !== heroOverviewPilotDiagnosticsRef.current) {
      globalThis.__heroOverviewPilotDiagnosticsStore = heroOverviewPilotDiagnosticsRef.current;
    }
    return globalThis.__heroOverviewPilotDiagnosticsStore;
  };
  const pushHeroOverviewPilotSample = (sample) => {
    if (!import.meta.env.DEV) return;
    const store = getHeroOverviewPilotDiagnosticsStore();
    store.samples.push(sample);
    if (store.samples.length > store.maxSamples) store.samples.shift();
  };

  const getHeroOverviewPrePilotHeroTraceStore = () => {
    if (typeof globalThis === 'undefined') return heroOverviewPrePilotHeroTraceRef.current;
    if (!globalThis.__heroOverviewPrePilotHeroTraceStore) {
      globalThis.__heroOverviewPrePilotHeroTraceStore = heroOverviewPrePilotHeroTraceRef.current;
    }
    if (globalThis.__heroOverviewPrePilotHeroTraceStore !== heroOverviewPrePilotHeroTraceRef.current) {
      globalThis.__heroOverviewPrePilotHeroTraceStore = heroOverviewPrePilotHeroTraceRef.current;
    }
    return globalThis.__heroOverviewPrePilotHeroTraceStore;
  };
  const pushHeroOverviewPrePilotHeroTrace = (row) => {
    if (!import.meta.env.DEV) return;
    const store = getHeroOverviewPrePilotHeroTraceStore();
    store.rows.push({ sampleIndex: store.rows.length, ...row });
    if (store.rows.length > store.maxRows) {
      const overflow = store.rows.length - store.maxRows;
      store.rows.splice(0, overflow);
      store.rows.forEach((entry, index) => { entry.sampleIndex = index; });
    }
  };

  const getHeroOverviewVisibleCompositionTraceStore = () => {
    if (typeof globalThis === 'undefined') return heroOverviewVisibleCompositionTraceRef.current;
    if (!globalThis.__heroOverviewVisibleCompositionTraceStore) {
      globalThis.__heroOverviewVisibleCompositionTraceStore = heroOverviewVisibleCompositionTraceRef.current;
    }
    if (globalThis.__heroOverviewVisibleCompositionTraceStore !== heroOverviewVisibleCompositionTraceRef.current) {
      globalThis.__heroOverviewVisibleCompositionTraceStore = heroOverviewVisibleCompositionTraceRef.current;
    }
    return globalThis.__heroOverviewVisibleCompositionTraceStore;
  };
  const pushHeroOverviewVisibleCompositionTrace = (row) => {
    if (!import.meta.env.DEV) return;
    const store = getHeroOverviewVisibleCompositionTraceStore();
    store.rows.push({ sampleIndex: store.rows.length, ...row });
    if (store.rows.length > store.maxRows) {
      const overflow = store.rows.length - store.maxRows;
      store.rows.splice(0, overflow);
      store.rows.forEach((entry, index) => { entry.sampleIndex = index; });
    }
  };

  const getCameraWorldCompositionPose = () => {
    camera.updateMatrixWorld?.(true);
    const worldPosition = new THREE.Vector3();
    const worldQuaternion = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    camera.matrixWorld.decompose(worldPosition, worldQuaternion, worldScale);
    const worldForward = new THREE.Vector3(0, 0, -1).applyQuaternion(worldQuaternion).normalize();
    return {
      position: worldPosition,
      lookAt: worldPosition.clone().addScaledVector(worldForward, 10),
      quaternion: worldQuaternion,
      scale: worldScale,
      fov: camera.fov,
      filmOffset: camera.filmOffset,
      up: camera.up.clone(),
      source: 'camera-world',
    };
  };
  const getObjectWorldTransformPlain = (object) => {
    if (!object) return null;
    object.updateMatrixWorld?.(true);
    const worldPosition = new THREE.Vector3();
    const worldQuaternion = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    object.matrixWorld.decompose(worldPosition, worldQuaternion, worldScale);
    return {
      name: object.name || object.type || null,
      worldPosition: vectorToPlain(worldPosition),
      worldQuaternion: quaternionToPlain(worldQuaternion),
      worldScale: vectorToPlain(worldScale),
      localPosition: vectorToPlain(object.position),
      localQuaternion: quaternionToPlain(object.quaternion),
      localScale: vectorToPlain(object.scale),
    };
  };
  const pushHeroOverviewVisibleCompositionSample = ({ eventType, state, phase = null, writerId = null, writerReason = null, pilotHoldPose = null } = {}) => {
    if (!import.meta.env.DEV) return;
    const frameId = cameraFrameIndexRef.current || state?.clock?.frame || null;
    const rawPose = cloneHeroOverviewLiveCameraPose('rawCamera', { frame: frameId, t: state?.clock?.elapsedTime });
    const worldPose = getCameraWorldCompositionPose();
    const previousPose = previousFramePoseRef.current?.position ? {
      position: previousFramePoseRef.current.position.clone(),
      lookAt: previousFramePoseRef.current.lookAt?.clone?.() ?? null,
      fov: previousFramePoseRef.current.fov,
      filmOffset: previousFramePoseRef.current.filmOffset,
      quaternion: previousFramePoseRef.current.quaternion?.clone?.() ?? null,
      source: 'previousFramePose',
    } : null;
    const currentTargetPose = currentTarget.current?.position ? {
      position: currentTarget.current.position.clone(),
      lookAt: currentTarget.current.lookAt?.clone?.() ?? null,
      fov: currentTarget.current.fov,
      filmOffset: currentTarget.current.filmOffset,
      source: 'currentTarget',
    } : null;
    const heroOrbitStatePose = lastVisibleHeroPoseRef.current ? cloneHeroOverviewStoredPose(lastVisibleHeroPoseRef.current, 'heroOrbitState') : null;
    const candidates = {
      rawCamera: rawPose,
      worldCamera: worldPose,
      currentTarget: currentTargetPose,
      previousFramePose: previousPose,
      heroOrbitState: heroOrbitStatePose,
    };
    let bestVisibleHeroPoseCandidate = null;
    let distancePilotHoldToBestCandidate = null;
    if (pilotHoldPose?.position) {
      Object.entries(candidates).forEach(([name, candidate]) => {
        const distance = candidate?.position ? pilotHoldPose.position.distanceTo(candidate.position) : null;
        if (Number.isFinite(distance) && (distancePilotHoldToBestCandidate == null || distance < distancePilotHoldToBestCandidate)) {
          bestVisibleHeroPoseCandidate = name;
          distancePilotHoldToBestCandidate = distance;
        }
      });
    }
    const sceneSnapshot = typeof globalThis !== 'undefined' ? globalThis.__crystalSceneVisibleCompositionSnapshot : null;
    pushHeroOverviewVisibleCompositionTrace({
      eventType,
      frame: frameId,
      t: round4(state?.clock?.elapsedTime),
      state: animationData?.state ?? null,
      cameraState: animationData?.cameraState ?? null,
      viewMode: animationData?.viewMode ?? null,
      phase,
      selectedProject: animationData?.selectedProject ?? null,
      writerId,
      writerReason,
      rawCameraX: round4(rawPose.position.x), rawCameraY: round4(rawPose.position.y), rawCameraZ: round4(rawPose.position.z),
      rawLookAtX: round4(rawPose.lookAt.x), rawLookAtY: round4(rawPose.lookAt.y), rawLookAtZ: round4(rawPose.lookAt.z),
      rawQuatX: round4(rawPose.quaternion.x), rawQuatY: round4(rawPose.quaternion.y), rawQuatZ: round4(rawPose.quaternion.z), rawQuatW: round4(rawPose.quaternion.w),
      rawUpX: round4(rawPose.up.x), rawUpY: round4(rawPose.up.y), rawUpZ: round4(rawPose.up.z),
      rawFov: round4(rawPose.fov), rawFilmOffset: round4(rawPose.filmOffset),
      cameraParentName: camera.parent?.name || camera.parent?.type || null,
      cameraParentWorldPosition: getObjectWorldTransformPlain(camera.parent)?.worldPosition ?? null,
      cameraParentWorldQuaternion: getObjectWorldTransformPlain(camera.parent)?.worldQuaternion ?? null,
      cameraParentWorldScale: getObjectWorldTransformPlain(camera.parent)?.worldScale ?? null,
      worldCameraX: round4(worldPose.position.x), worldCameraY: round4(worldPose.position.y), worldCameraZ: round4(worldPose.position.z),
      worldQuatX: round4(worldPose.quaternion.x), worldQuatY: round4(worldPose.quaternion.y), worldQuatZ: round4(worldPose.quaternion.z), worldQuatW: round4(worldPose.quaternion.w),
      currentTargetX: round4(currentTargetPose?.position?.x), currentTargetY: round4(currentTargetPose?.position?.y), currentTargetZ: round4(currentTargetPose?.position?.z),
      currentTargetLookAtX: round4(currentTargetPose?.lookAt?.x), currentTargetLookAtY: round4(currentTargetPose?.lookAt?.y), currentTargetLookAtZ: round4(currentTargetPose?.lookAt?.z),
      currentTargetFov: round4(currentTargetPose?.fov), currentTargetFilmOffset: round4(currentTargetPose?.filmOffset),
      previousFrameX: round4(previousPose?.position?.x), previousFrameY: round4(previousPose?.position?.y), previousFrameZ: round4(previousPose?.position?.z),
      previousFrameLookAtX: round4(previousPose?.lookAt?.x), previousFrameLookAtY: round4(previousPose?.lookAt?.y), previousFrameLookAtZ: round4(previousPose?.lookAt?.z),
      sceneRootPosition: sceneSnapshot?.crystalGroup?.worldPosition ?? null,
      sceneRootQuaternion: sceneSnapshot?.crystalGroup?.worldQuaternion ?? null,
      sceneRootScale: sceneSnapshot?.crystalGroup?.worldScale ?? null,
      crystalGroupPosition: sceneSnapshot?.wholeCrystal?.worldPosition ?? null,
      crystalGroupQuaternion: sceneSnapshot?.wholeCrystal?.worldQuaternion ?? null,
      crystalGroupScale: sceneSnapshot?.wholeCrystal?.worldScale ?? null,
      heroGroupPosition: sceneSnapshot?.facetsGroup?.worldPosition ?? null,
      heroGroupQuaternion: sceneSnapshot?.facetsGroup?.worldQuaternion ?? null,
      heroGroupScale: sceneSnapshot?.facetsGroup?.worldScale ?? null,
      sceneSnapshotState: sceneSnapshot?.state ?? null,
      sceneSnapshotCrystalForm: sceneSnapshot?.crystalForm ?? null,
      sceneShowWholeCrystal: sceneSnapshot?.showWholeCrystal ?? null,
      sceneShowFacets: sceneSnapshot?.showFacets ?? null,
      heroOrbitAngle: round4(heroOrbitAngle.current),
      heroPolarAngle: round4(heroPolarAngleRef.current),
      heroOrbitActive: Boolean(isOrbitingRef.current),
      compositionOffsetX: round4(heroCompositionOffsetRef.current?.x),
      compositionOffsetY: round4(heroCompositionOffsetRef.current?.y),
      compositionOffsetZ: round4(heroCompositionOffsetRef.current?.z),
      heroVerticalOffset: round4(heroVerticalOffsetRef.current),
      pilotHoldX: round4(pilotHoldPose?.position?.x), pilotHoldY: round4(pilotHoldPose?.position?.y), pilotHoldZ: round4(pilotHoldPose?.position?.z),
      pilotHoldLookAtX: round4(pilotHoldPose?.lookAt?.x), pilotHoldLookAtY: round4(pilotHoldPose?.lookAt?.y), pilotHoldLookAtZ: round4(pilotHoldPose?.lookAt?.z),
      distancePilotHoldToRawCamera: round4(pilotHoldPose?.position ? pilotHoldPose.position.distanceTo(rawPose.position) : null),
      distancePilotHoldToWorldCamera: round4(pilotHoldPose?.position ? pilotHoldPose.position.distanceTo(worldPose.position) : null),
      distancePilotHoldToCurrentTarget: round4(pilotHoldPose?.position && currentTargetPose?.position ? pilotHoldPose.position.distanceTo(currentTargetPose.position) : null),
      distancePilotHoldToPreviousFramePose: round4(pilotHoldPose?.position && previousPose?.position ? pilotHoldPose.position.distanceTo(previousPose.position) : null),
      distancePilotHoldToHeroOrbitState: round4(pilotHoldPose?.position && heroOrbitStatePose?.position ? pilotHoldPose.position.distanceTo(heroOrbitStatePose.position) : null),
      lookAtDeltaPilotHoldToRawCamera: round4(pilotHoldPose?.lookAt ? pilotHoldPose.lookAt.distanceTo(rawPose.lookAt) : null),
      lookAtDeltaPilotHoldToCurrentTarget: round4(pilotHoldPose?.lookAt && currentTargetPose?.lookAt ? pilotHoldPose.lookAt.distanceTo(currentTargetPose.lookAt) : null),
      lookAtDeltaPilotHoldToPreviousFramePose: round4(pilotHoldPose?.lookAt && previousPose?.lookAt ? pilotHoldPose.lookAt.distanceTo(previousPose.lookAt) : null),
      bestVisibleHeroPoseCandidate,
      distancePilotHoldToBestCandidate: round4(distancePilotHoldToBestCandidate),
      pilotHoldMatchesBestCandidate: Number.isFinite(distancePilotHoldToBestCandidate) ? distancePilotHoldToBestCandidate <= 0.001 : null,
    });
  };
  const markHeroOverviewPilotActivationTrace = (frame) => {
    if (!import.meta.env.DEV) return;
    getHeroOverviewPrePilotHeroTraceStore().pilotActivationFrame = frame;
    getHeroOverviewVisibleCompositionTraceStore().pilotActivationFrame = frame;
  };
  const markHeroOverviewPilotFirstWriteTrace = (frame) => {
    if (!import.meta.env.DEV) return;
    const store = getHeroOverviewPrePilotHeroTraceStore();
    if (store.pilotFirstWriteFrame == null) store.pilotFirstWriteFrame = frame;
    const visibleStore = getHeroOverviewVisibleCompositionTraceStore();
    if (visibleStore.pilotFirstWriteFrame == null) visibleStore.pilotFirstWriteFrame = frame;
  };
  const captureHeroOverviewRenderedHeroPose = ({ source, writerId, writerReason, state, lookAt = null, phase = 'hero' }) => {
    const frameId = cameraFrameIndexRef.current || state.clock.frame || null;
    const pose = cloneHeroOverviewLiveCameraPose(source, {
      writerId,
      writerReason,
      frame: frameId,
      t: state.clock.elapsedTime,
      phase,
      heroOrbitAngle: heroOrbitAngle.current,
      heroPolarAngle: heroPolarAngleRef.current,
      heroOrbitActive: Boolean(isOrbitingRef.current),
      authoritativeHeroActive: writerId === 'AUTHORITATIVE_HERO',
    });
    if (lookAt?.isVector3) pose.lookAt = lookAt.clone();
    if (writerId === 'AUTHORITATIVE_HERO') {
      lastAuthoritativeHeroRenderedPoseRef.current = cloneHeroOverviewStoredPose(pose, source);
    }
    if (writerId === 'HERO_ORBIT' || writerId === 'AUTHORITATIVE_HERO') {
      lastHeroOrbitRenderedPoseRef.current = cloneHeroOverviewStoredPose(pose, source);
      lastVisibleHeroPoseRef.current = cloneHeroOverviewStoredPose(pose, source);
    }
    pushHeroOverviewPrePilotHeroTrace({
      eventType: 'hero-writer-after-write',
      frame: frameId,
      t: round4(state.clock.elapsedTime),
      state: animationData?.state ?? null,
      cameraState: animationData?.cameraState ?? null,
      viewMode: animationData?.viewMode ?? null,
      phase,
      selectedProject: animationData?.selectedProject ?? null,
      writerId,
      writerReason,
      cameraPosition: vectorToPlain(pose.position),
      cameraLookAt: vectorToPlain(pose.lookAt),
      fov: round4(pose.fov),
      filmOffset: round4(pose.filmOffset),
      authoritativeHeroPose: heroOverviewPoseToPlain(lastAuthoritativeHeroRenderedPoseRef.current),
      heroOrbitPose: heroOverviewPoseToPlain(lastHeroOrbitRenderedPoseRef.current),
      finalCameraPoseAtEndOfFrame: heroOverviewPoseToPlain(pose),
      distanceBetweenHeroOrbitAndAuthoritativeHero: round4(distanceBetweenHeroOverviewPoses(lastHeroOrbitRenderedPoseRef.current, lastAuthoritativeHeroRenderedPoseRef.current)),
      heroOrbitAngle: round4(heroOrbitAngle.current),
      heroPolarAngle: round4(heroPolarAngleRef.current),
      heroOrbitActive: Boolean(isOrbitingRef.current),
      authoritativeHeroActive: writerId === 'AUTHORITATIVE_HERO',
    });
    pushHeroOverviewVisibleCompositionSample({ eventType: 'hero-writer-after-write', state, phase, writerId, writerReason });
    return pose;
  };

  const installOverviewProjectShadowHelpers = () => {
    if (!import.meta.env.DEV || typeof globalThis === 'undefined') return;
    if (globalThis.__overviewProjectShadowHelpersInstalled) return;
    globalThis.__printOverviewProjectTimingSummary = () => {
      const shadow = getOverviewProjectShadowStore();
      console.log('[overview-project-shadow] summary', {
        active: shadow.active,
        transitionId: shadow.transitionId,
        startedAt: shadow.startedAt,
        completedAt: shadow.completedAt,
        startedFrame: shadow.startedFrame,
        completedFrame: shadow.completedFrame,
        durationSecondsApprox: (shadow.startedAt != null && shadow.completedAt != null) ? round4(shadow.completedAt - shadow.startedAt) : null,
        durationFramesApprox: (shadow.startedFrame != null && shadow.completedFrame != null) ? shadow.completedFrame - shadow.startedFrame : null,
        sampleCount: shadow.samples.length,
        startSample: shadow.startSample,
        completionSample: shadow.completionSample,
        lastSkipReason: shadow.lastSkipReason ?? null,
        suppressedIntentRepeatCount: shadow.suppressedIntentRepeatCount ?? 0,
        truePreTransitionCaptured: shadow.truePreTransitionCaptured ?? false,
        earliestCapturedAfterStateFlip: shadow.earliestCapturedAfterStateFlip ?? null,
      });
    };
    globalThis.__printOverviewProjectTimingSamples = () => {
      const shadow = getOverviewProjectShadowStore();
      if (!shadow.samples.length) {
        console.log('[overview-project-shadow] samples', []);
        return;
      }
      console.table(shadow.samples);
    };
    globalThis.__clearOverviewProjectTimingSamples = () => {
      const shadow = getOverviewProjectShadowStore();
      shadow.samples = [];
      shadow.timeline = [];
      shadow.frameDeltaAccum = 0;
      shadow.intentEdgeKey = null;
      shadow.suppressedIntentRepeatCount = 0;
      shadow.truePreTransitionCaptured = false;
      shadow.earliestCapturedAfterStateFlip = null;
      console.log('[overview-project-shadow] samples-cleared');
    };
    globalThis.__printOverviewProjectTimingTimeline = () => {
      const shadow = getOverviewProjectShadowStore();
      if (!shadow.timeline.length) {
        console.log('[overview-project-shadow] timeline', []);
        return;
      }
      const tableRows = shadow.timeline.map((row) => ({
        eventType: row.eventType ?? null,
        timestamp: row.timestamp ?? null,
        frameId: row.frameId ?? null,
        state: row.state ?? null,
        cameraState: row.cameraState ?? null,
        viewMode: row.viewMode ?? null,
        focusedProject: row.focusedProject ?? null,
        selectedProject: row.selectedProject ?? null,
        isTruePreTransition: row.isTruePreTransition ?? null,
        liveFov: row.liveFov ?? null,
        currentTargetFov: row.currentTargetFov ?? null,
        resolvedProjectFov: row.resolvedProjectFov ?? null,
        legacyProjectFovCandidate: row.legacyProjectFovCandidate ?? null,
        fovDeltaToCurrentTarget: row.fovDeltaToCurrentTarget ?? null,
        fovDeltaToResolvedProject: row.fovDeltaToResolvedProject ?? null,
        targetFovMismatch: row.targetFovMismatch ?? null,
        liveDistanceToProjectTarget: row.liveDistanceToProjectTarget ?? null,
        liveFilmOffsetDeltaToProjectTarget: row.liveFilmOffsetDeltaToProjectTarget ?? null,
        cameraMoveProgress: row.cameraMoveProgress ?? null,
        frameDeltaAccum: row.frameDeltaAccum ?? null,
      }));
      console.table(tableRows);
    };
    globalThis.__overviewProjectShadowHelpersInstalled = true;
    globalThis.__clearOverviewProjectPilotParity = () => {
      const store = getOverviewProjectPilotParityStore();
      store.runs = [];
      store.activeRun = null;
      console.log('[overview-project-pilot-parity] cleared');
    };
    globalThis.__printOverviewProjectPilotParitySamples = () => {
      const store = getOverviewProjectPilotParityStore();
      const rows = store.runs.flatMap((run) =>
        run.rows.map((row) => ({
          runId: run.id,
          mode: run.mode,
          sampleType: row.sampleType,
          projectId: row.projectId,
          elapsed: row.elapsed,
          state: row.state,
          cameraState: row.cameraState,
          viewMode: row.viewMode,
          liveDistanceToResolvedProjectPosition: row.liveDistanceToResolvedProjectPosition,
          liveLookAtDeltaToResolvedProject: row.liveLookAtDeltaToResolvedProject,
          liveFovDeltaToResolvedProject: row.liveFovDeltaToResolvedProject,
          liveFilmOffsetDeltaToResolvedProject: row.liveFilmOffsetDeltaToResolvedProject,
          cameraMoveProgress: row.cameraMoveProgress,
          facetRotationProgress: row.facetRotationProgress,
          facetRotationProgressApprox: row.facetRotationProgressApprox,
          activeWriter: row.activeWriter,
          routeModeUsed: row.routeModeUsed,
          targetProjectId: row.targetProjectId,
          transitionDuration: row.transitionDuration,
          facetRotationDuration: row.facetRotationDuration,
          cameraEasing: row.cameraEasing,
          facetEasing: row.facetEasing,
        }))
      );
      if (!rows.length) return console.log('[overview-project-pilot-parity] samples', []);
      console.table(rows);
    };
    globalThis.__printOverviewProjectPilotParitySummary = () => {
      const store = getOverviewProjectPilotParityStore();
      const legacyRun = [...store.runs].reverse().find((run) => run.mode === 'legacy' && run.completed);
      const pilotRun = [...store.runs].reverse().find((run) => run.mode === 'pilot' && run.completed);
      const latestLegacy = [...store.runs].reverse().find((run) => run.mode === 'legacy') ?? null;
      const latestPilot = [...store.runs].reverse().find((run) => run.mode === 'pilot') ?? null;
      const finalOf = (run) => run?.rows?.find((r) => r.sampleType === 'complete') ?? run?.rows?.[run.rows.length - 1] ?? null;
      const legacyFinal = finalOf(legacyRun);
      const pilotFinal = finalOf(pilotRun);
      const gaps = [];
      if (legacyFinal && pilotFinal) {
        if (Math.abs((pilotFinal.liveLookAtDeltaToResolvedProject ?? 0) - (legacyFinal.liveLookAtDeltaToResolvedProject ?? 0)) > 0.02) gaps.push('lookAt');
        if (Math.abs((pilotFinal.liveFovDeltaToResolvedProject ?? 0) - (legacyFinal.liveFovDeltaToResolvedProject ?? 0)) > 0.2) gaps.push('fov');
        if (Math.abs((pilotFinal.liveFilmOffsetDeltaToResolvedProject ?? 0) - (legacyFinal.liveFilmOffsetDeltaToResolvedProject ?? 0)) > 0.1) gaps.push('filmOffset');
        if (Math.abs((pilotFinal.facetRotationProgress ?? 0) - (legacyFinal.facetRotationProgress ?? 0)) > 0.08) gaps.push('facet-rotation-timing');
      }
      console.log('[overview-project-pilot-parity] summary', {
        runCount: store.runs.length,
        legacyRunId: latestLegacy?.id ?? null,
        pilotRunId: latestPilot?.id ?? null,
        legacyCompleted: latestLegacy?.completed ?? false,
        pilotCompleted: latestPilot?.completed ?? false,
        legacyCompletionReason: latestLegacy?.completionReason ?? 'not-detected',
        pilotCompletionReason: latestPilot?.completionReason ?? 'not-detected',
        legacyDurationSeconds: latestLegacy?.durationSeconds ?? null,
        pilotDurationSeconds: latestPilot?.durationSeconds ?? null,
        legacySampleCount: latestLegacy?.sampleCount ?? 0,
        pilotSampleCount: latestPilot?.sampleCount ?? 0,
        legacyFinalPositionDelta: legacyFinal?.liveDistanceToResolvedProjectPosition ?? null,
        pilotFinalPositionDelta: pilotFinal?.liveDistanceToResolvedProjectPosition ?? null,
        legacyFinalLookAtDelta: legacyFinal?.liveLookAtDeltaToResolvedProject ?? null,
        pilotFinalLookAtDelta: pilotFinal?.liveLookAtDeltaToResolvedProject ?? null,
        legacyFinalFovDelta: legacyFinal?.liveFovDeltaToResolvedProject ?? null,
        pilotFinalFovDelta: pilotFinal?.liveFovDeltaToResolvedProject ?? null,
        legacyFinalFilmOffsetDelta: legacyFinal?.liveFilmOffsetDeltaToResolvedProject ?? null,
        pilotFinalFilmOffsetDelta: pilotFinal?.liveFilmOffsetDeltaToResolvedProject ?? null,
        legacyFacetRotationCompletionEstimate: legacyFinal?.facetRotationProgress ?? null,
        pilotFacetRotationCompletionEstimate: pilotFinal?.facetRotationProgress ?? null,
        pilotCameraCompleteFrame: latestPilot?.cameraCompleteFrame ?? null,
        pilotFacetRotationCompleteFrame: latestPilot?.facetRotationCompleteFrame ?? null,
        pilotSecondsBetweenCameraAndFacetCompletion: latestPilot?.secondsBetweenCameraAndFacetCompletion ?? null,
        visualParityGapsDetected: gaps,
      });
    };
    globalThis.__clearProjectOverviewPilotParity = () => {
      const store = getProjectOverviewPilotParityStore();
      store.runs = [];
      store.activeRun = null;
      console.log('[project-overview-pilot-parity] cleared');
    };
    globalThis.__printProjectOverviewPilotParitySamples = () => {
      const store = getProjectOverviewPilotParityStore();
      const rows = store.runs.flatMap((run) =>
        run.rows.map((row) => ({ runId: run.id, mode: run.mode, ...row }))
      );
      if (!rows.length) return console.log('[project-overview-pilot-parity] samples', []);
      console.log('[project-overview-pilot-parity] samples');
      console.table(rows);
    };
    globalThis.__printProjectOverviewPilotParitySummary = () => {
      const store = getProjectOverviewPilotParityStore();
      const latestLegacy = [...store.runs].reverse().find((run) => run.mode === 'legacy') ?? null;
      const latestPilot = [...store.runs].reverse().find((run) => run.mode === 'pilot') ?? null;
      const rowOf = (run, sampleType) => run?.rows?.find((r) => r.sampleType === sampleType) ?? null;
      const bucketOf = (run, bucket) => run?.rows?.find((r) => r.progressBucket === bucket) ?? null;
      const legacyStart = rowOf(latestLegacy, 'start');
      const pilotStart = rowOf(latestPilot, 'start');
      const legacyMid = rowOf(latestLegacy, 'mid');
      const pilotMid = rowOf(latestPilot, 'mid');
      const legacyViewMode = rowOf(latestLegacy, 'viewMode-change');
      const pilotViewMode = rowOf(latestPilot, 'viewMode-change');
      const legacyComplete = rowOf(latestLegacy, 'complete');
      const pilotComplete = rowOf(latestPilot, 'complete');
      const legacy25 = bucketOf(latestLegacy, '25%');
      const legacy50 = bucketOf(latestLegacy, '50%');
      const legacy75 = bucketOf(latestLegacy, '75%');
      const pilot25 = bucketOf(latestPilot, '25%');
      const pilot50 = bucketOf(latestPilot, '50%');
      const pilot75 = bucketOf(latestPilot, '75%');
      console.log('[camera-director-pilot] project-to-overview motion-parity', {
        sourceProjectId: latestPilot?.sourceProjectId ?? latestLegacy?.sourceProjectId ?? null,
        legacyStartPositionDelta: legacyStart?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotStartPositionDelta: pilotStart?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyMidPositionDelta: legacyMid?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotMidPositionDelta: pilotMid?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyViewModePositionDelta: legacyViewMode?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotViewModePositionDelta: pilotViewMode?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyCompletePositionDelta: legacyComplete?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotCompletePositionDelta: pilotComplete?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyDuration: latestLegacy?.durationSeconds ?? null,
        pilotDuration: latestPilot?.durationSeconds ?? null,
        legacyCompletionReason: latestLegacy?.completionReason ?? null,
        pilotCompletionReason: latestPilot?.completionReason ?? null,
        progressEasingSource: 'project-to-overview:legacy-settle-ease-out',
      });
      const compareAheadBehind = (pilotRow, legacyRow, field) => {
        if (!pilotRow || !legacyRow) return 'insufficient-data';
        const p = pilotRow[field];
        const l = legacyRow[field];
        if (!Number.isFinite(p) || !Number.isFinite(l)) return 'insufficient-data';
        if (Math.abs(p - l) < 0.02) return 'similar';
        return p < l ? 'pilot-ahead' : 'pilot-behind';
      };
      const nearestBucket = (run, target) => {
        if (!run?.rows?.length) return null;
        const withNorm = run.rows.filter((r) => Number.isFinite(r?.normalizedTime));
        if (!withNorm.length) return null;
        return withNorm.reduce((best, row) => {
          const rowDist = Math.abs((row.normalizedTime ?? 0) - target);
          const bestDist = Math.abs((best?.normalizedTime ?? 0) - target);
          return rowDist < bestDist ? row : best;
        }, withNorm[0]);
      };
      const legacy25Resolved = legacy25 ?? nearestBucket(latestLegacy, 0.25);
      const legacy50Resolved = legacy50 ?? nearestBucket(latestLegacy, 0.50);
      const legacy75Resolved = legacy75 ?? nearestBucket(latestLegacy, 0.75);
      const legacyCurveCaptureStatus = (!latestLegacy || !legacyComplete)
        ? 'not-captured'
        : ((legacy25 && legacy50 && legacy75) ? 'captured' : 'partial');
      const legacyCurveCaptureFailureReason = legacyCurveCaptureStatus === 'captured'
        ? null
        : (!latestLegacy
            ? 'no-legacy-project-overview-run-recorded'
            : (!legacyComplete
                ? 'legacy-run-missing-complete-row'
                : 'exact-bucket-rows-missing-used-nearest'));
      console.log('[camera-director-pilot] project-to-overview motion-curve-summary', {
        progressEasingSource: 'project-to-overview:legacy-settle-ease-out',
        legacyCurveCaptureStatus,
        legacyCurveCaptureFailureReason,
        legacyDuration: latestLegacy?.durationSeconds ?? null,
        pilotDuration: latestPilot?.durationSeconds ?? null,
        legacyPositionDelta25: legacy25Resolved?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotPositionDelta25: pilot25?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyPositionDelta50: legacy50Resolved?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotPositionDelta50: pilot50?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyPositionDelta75: legacy75Resolved?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotPositionDelta75: pilot75?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyPositionDeltaComplete: legacyComplete?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotPositionDeltaComplete: pilotComplete?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyFovDelta25: legacy25Resolved?.liveFovDeltaToResolvedOverview ?? null,
        pilotFovDelta25: pilot25?.liveFovDeltaToResolvedOverview ?? null,
        legacyFovDelta50: legacy50Resolved?.liveFovDeltaToResolvedOverview ?? null,
        pilotFovDelta50: pilot50?.liveFovDeltaToResolvedOverview ?? null,
        legacyFovDelta75: legacy75Resolved?.liveFovDeltaToResolvedOverview ?? null,
        pilotFovDelta75: pilot75?.liveFovDeltaToResolvedOverview ?? null,
        legacyFovDeltaComplete: legacyComplete?.liveFovDeltaToResolvedOverview ?? null,
        pilotFovDeltaComplete: pilotComplete?.liveFovDeltaToResolvedOverview ?? null,
        aheadBehindAt25: compareAheadBehind(pilot25, legacy25Resolved, 'liveDistanceToResolvedOverviewPosition'),
        aheadBehindAt50: compareAheadBehind(pilot50, legacy50Resolved, 'liveDistanceToResolvedOverviewPosition'),
        aheadBehindAt75: compareAheadBehind(pilot75, legacy75Resolved, 'liveDistanceToResolvedOverviewPosition'),
      });
      console.log('[project-overview-pilot-parity] summary', {
        runCount: store.runs.length,
        legacyRunId: latestLegacy?.id ?? null,
        pilotRunId: latestPilot?.id ?? null,
        legacyCompleted: latestLegacy?.completed ?? false,
        pilotCompleted: latestPilot?.completed ?? false,
        legacyDurationSeconds: latestLegacy?.durationSeconds ?? null,
        pilotDurationSeconds: latestPilot?.durationSeconds ?? null,
        legacySampleCount: latestLegacy?.sampleCount ?? 0,
        pilotSampleCount: latestPilot?.sampleCount ?? 0,
      });
    };
    globalThis.__clearProjectProjectPilotParity = () => {
      const store = getProjectProjectPilotParityStore();
      store.runs = [];
      store.activeRun = null;
      console.log('[project-project-pilot-parity] cleared');
    };
    globalThis.__printProjectProjectPilotParitySamples = () => {
      const store = getProjectProjectPilotParityStore();
      const rows = store.runs.flatMap((run) => run.rows.map((row) => ({ runId: run.id, mode: run.mode, ...row })));
      if (!rows.length) return console.log('[project-project-pilot-parity] samples', []);
      console.log('[project-project-pilot-parity] samples');
      console.table(rows);
    };
    globalThis.__printProjectProjectPilotParitySummary = () => {
      const store = getProjectProjectPilotParityStore();
      const latestLegacy = [...store.runs].reverse().find((run) => run.mode === 'legacy') ?? null;
      const latestPilot = [...store.runs].reverse().find((run) => run.mode === 'pilot') ?? null;
      console.log('[project-project-pilot-parity] summary', {
        runCount: store.runs.length,
        legacyRunId: latestLegacy?.id ?? null,
        pilotRunId: latestPilot?.id ?? null,
        legacyCompleted: latestLegacy?.completed ?? false,
        pilotCompleted: latestPilot?.completed ?? false,
        legacyDurationSeconds: latestLegacy?.durationSeconds ?? null,
        pilotDurationSeconds: latestPilot?.durationSeconds ?? null,
        pilotCameraCompleteFrame: latestPilot?.cameraCompleteFrame ?? null,
        pilotFacetRotationCompleteFrame: latestPilot?.facetRotationCompleteFrame ?? null,
        pilotSecondsBetweenCameraAndFacetCompletion: latestPilot?.secondsBetweenCameraAndFacetCompletion ?? null,
      });
    };
    globalThis.__clearHeroOverviewDiagnosticSamples = () => {
      heroToOverviewTraceRef.current = [];
      heroToOverviewPhaseBoundaryTraceRef.current = [];
      heroToOverviewTraceMetaRef.current = { active: false, endTime: 0, forcedFinal: null, prevSample: null };
      heroToOverviewPhaseBoundaryMetaRef.current = { switchIndex: null, printed: false };
      console.log('[hero-overview-pilot-diagnostics] samples-cleared');
    };
    globalThis.__printHeroOverviewDiagnosticSamples = () => {
      const rows = getHeroOverviewDiagnosticStore();
      if (!rows.length) return console.log('[hero-overview-pilot-diagnostics] samples', []);
      console.table(rows.slice(-60));
    };
    globalThis.__printHeroOverviewDiagnosticSummary = () => {
      const rows = getHeroOverviewDiagnosticStore();
      const last = rows[rows.length - 1] ?? null;
      console.log('[hero-overview-pilot-diagnostics] summary', {
        enabled: isHeroOverviewDiagnosticsEnabled(),
        pilotEnabled: isHeroToOverviewPilotEnabled(),
        sampleCount: rows.length,
        lastPhase: last?.phase ?? null,
        lastCameraState: last?.cameraState ?? null,
        lastState: last?.state ?? null,
        lastViewMode: last?.viewMode ?? null,
        forcedTransitionActive: authoritativeHeroToOverviewTransitionRef.current.active,
        heroExplosionTransitionActive: heroExplosionTransitionRef.current.active,
        fractureTiltActive: fractureTiltActiveRef.current,
        handoffLockFrames: heroToOverviewHandoffLockFramesRef.current,
      });
    };
    globalThis.__printHeroOverviewHandoffSeam = () => {
      const rows = getHeroOverviewHandoffSeamStore();
      if (!rows.length) return console.log('[hero-overview-handoff-seam] samples', []);
      console.table(rows);
    };
    globalThis.__printHeroOverviewFullTimeline = () => {
      const store = getHeroOverviewFullTimelineStore();
      if (!store.rows.length) return console.log('[hero-overview-full-timeline] samples', []);
      console.table(store.rows);
      if (store.markers.length) console.table(store.markers);
    };
    globalThis.__printHeroOverviewClockDrift = () => {
      const store = getHeroOverviewFullTimelineStore();
      const rows = store.rows || [];
      if (!rows.length) return console.log('[hero-overview-clock-drift] no samples');
      const firstSharedCompleteSample = rows.find((r) => Number(r.sharedRuntimeProgress) >= 1) ?? null;
      const firstLocalForcedCompleteSample = rows.find((r) => Number(r.localForcedProgress) >= 1) ?? null;
      const sharedCompleteIndex = firstSharedCompleteSample ? rows.indexOf(firstSharedCompleteSample) : -1;
      const postSharedRows = sharedCompleteIndex >= 0 ? rows.slice(sharedCompleteIndex) : [];
      const motionAfterShared = postSharedRows.reduce((acc, row) => {
        acc.camera += Number(row.distanceMovedSincePreviousSample || 0);
        acc.lookAt += Number(row.lookAtMovedSincePreviousSample || 0);
        acc.film += Number(row.filmOffsetChangedSincePreviousSample || 0);
        return acc;
      }, { camera: 0, lookAt: 0, film: 0 });
      const forcedActiveAfterSharedComplete = postSharedRows.some((r) => r.forcedActive);
      const fractureTiltActiveAfterSharedComplete = postSharedRows.some((r) => r.fractureTiltActive);
      const heroExplosionTransitionActiveAfterSharedComplete = postSharedRows.some((r) => r.heroExplosionTransitionActive);
      const takeoverFlagsClearedAtSample = postSharedRows.find((r) => !r.fractureTiltActive && !r.heroExplosionTransitionActive)?.sampleIndex ?? null;
      const likelyVisualRefireWindow = postSharedRows
        .filter((r) => (r.suspicious || '').includes('writer-change') || Number(r.distanceMovedSincePreviousSample || 0) > 0.03)
        .slice(0, 10)
        .map((r) => ({ sampleIndex: r.sampleIndex, t: r.t, activeWriter: r.activeWriter, suspicious: r.suspicious }));
      console.log('[hero-overview-clock-drift] summary', {
        firstSharedCompleteSample,
        firstLocalForcedCompleteSample,
        secondsBetweenCompletions: firstSharedCompleteSample && firstLocalForcedCompleteSample ? round4((firstLocalForcedCompleteSample.t ?? 0) - (firstSharedCompleteSample.t ?? 0)) : null,
        localForcedProgressAtSharedComplete: firstSharedCompleteSample?.localForcedProgress ?? null,
        totalCameraDistanceMovedAfterSharedComplete: round4(motionAfterShared.camera),
        totalLookAtMovedAfterSharedComplete: round4(motionAfterShared.lookAt),
        totalFilmOffsetChangedAfterSharedComplete: round4(motionAfterShared.film),
        forcedActiveAfterSharedComplete,
        fractureTiltActiveAfterSharedComplete,
        heroExplosionTransitionActiveAfterSharedComplete,
        takeoverFlagsClearedAtSample,
        startPoseSource: rows.find((r) => r.fromPoseSource)?.fromPoseSource ?? null,
        likelyVisualRefireWindow,
      });
    };
    globalThis.__printHeroOverviewPhaseStaging = () => {
      const store = getHeroOverviewFullTimelineStore();
      const rows = store.rows || [];
      if (!rows.length) return console.log('[hero-overview-phase-staging] no samples');
      const movementThreshold = 0.0005;
      const firstForcedActiveSample = rows.find((r) => r.forcedActive) ?? null;
      const firstMeaningfulMoveSample = rows.find((r) => Number(r.distanceMovedSincePreviousSample || 0) > movementThreshold) ?? null;
      const firstForcedProgressSample = rows.find((r) => Number(r.localForcedProgress || 0) > 0.01) ?? null;
      const firstOverviewStateSample = rows.find((r) => r.cameraState === 'overview' || r.viewMode === 'overview') ?? null;
      const phaseStats = HERO_OVERVIEW_PHASE_ORDER.reduce((acc, phase) => {
        const phaseRows = rows.filter((r) => r.phase === phase);
        acc[phase] = {
          sampleCount: phaseRows.length,
          cameraDistanceMoved: round4(phaseRows.reduce((sum, r) => sum + Number(r.distanceMovedSincePreviousSample || 0), 0)),
          lookAtDistanceMoved: round4(phaseRows.reduce((sum, r) => sum + Number(r.lookAtMovedSincePreviousSample || 0), 0)),
          filmOffsetChanged: round4(phaseRows.reduce((sum, r) => sum + Number(r.filmOffsetChangedSincePreviousSample || 0), 0)),
        };
        return acc;
      }, {});
      const forcedRows = rows.filter((r) => r.forcedActive);
      const fractureTiltOverlapsForcedTravel = forcedRows.some((r) => r.fractureTiltActive);
      const heroExplosionTransitionOverlapsForcedTravel = forcedRows.some((r) => r.heroExplosionTransitionActive);
      const hasTrueCameraHoldDuringFractureAndImpulse = ['fractureCharge', 'explosionImpulse']
        .every((phase) => (phaseStats[phase]?.cameraDistanceMoved ?? 0) <= movementThreshold);
      console.log('[hero-overview-phase-staging] summary', {
        forcedTravelStartPhaseGate: 'disabled (PR-19 runtime gate removed)',
        firstForcedActiveSample: firstForcedActiveSample ? {
          sampleIndex: firstForcedActiveSample.sampleIndex,
          t: firstForcedActiveSample.t,
          phase: firstForcedActiveSample.phase,
        } : null,
        firstMeaningfulMoveSample: firstMeaningfulMoveSample ? {
          sampleIndex: firstMeaningfulMoveSample.sampleIndex,
          t: firstMeaningfulMoveSample.t,
          phase: firstMeaningfulMoveSample.phase,
          distanceMovedSincePreviousSample: firstMeaningfulMoveSample.distanceMovedSincePreviousSample,
        } : null,
        firstLocalForcedProgressAbove001: firstForcedProgressSample ? {
          sampleIndex: firstForcedProgressSample.sampleIndex,
          t: firstForcedProgressSample.t,
          phase: firstForcedProgressSample.phase,
          localForcedProgress: firstForcedProgressSample.localForcedProgress,
        } : null,
        firstOverviewStateSample: firstOverviewStateSample ? {
          sampleIndex: firstOverviewStateSample.sampleIndex,
          t: firstOverviewStateSample.t,
          phase: firstOverviewStateSample.phase,
          cameraState: firstOverviewStateSample.cameraState,
          viewMode: firstOverviewStateSample.viewMode,
        } : null,
        phaseStats,
        fractureTiltOverlapsForcedTravel,
        heroExplosionTransitionOverlapsForcedTravel,
        hasTrueCameraHoldDuringFractureAndImpulse,
      });
    };
    globalThis.__clearHeroOverviewPilotSamples = () => {
      const store = getHeroOverviewPilotDiagnosticsStore();
      store.samples = [];
      store.lastSummary = null;
      const prePilotStore = getHeroOverviewPrePilotHeroTraceStore();
      prePilotStore.rows = [];
      prePilotStore.pilotActivationFrame = null;
      prePilotStore.pilotFirstWriteFrame = null;
      const visibleStore = getHeroOverviewVisibleCompositionTraceStore();
      visibleStore.rows = [];
      visibleStore.pilotActivationFrame = null;
      visibleStore.pilotFirstWriteFrame = null;
      heroOverviewPilotRef.current = {
        active: false,
        key: null,
        blockedReason: null,
        transition: null,
      };
      lastHeroOverviewPilotAttemptKeyRef.current = null;
      heroOverviewPilotBadTargetWarnedRef.current = false;
      console.log('[hero-overview-pilot] samples-cleared');
    };
    globalThis.__printHeroOverviewPilotSamples = () => {
      const store = getHeroOverviewPilotDiagnosticsStore();
      if (!store.samples.length) return console.log('[hero-overview-pilot] samples', []);
      console.table(store.samples.slice(-store.maxSamples));
    };
    globalThis.__printHeroOverviewPilotSummary = () => {
      const store = getHeroOverviewPilotDiagnosticsStore();
      const latest = store.samples[store.samples.length - 1] ?? null;
      const summary = {
        pilotEnabled: isHeroToOverviewPilotEnabled(),
        pilotDiagnosticVersion: latest?.pilotDiagnosticVersion ?? 'Milestone E config-driven cinematic tuning',
        pilotCinematicMilestone: latest?.pilotCinematicMilestone ?? heroOverviewPilotRef.current.transition?.pilotCinematicMilestone ?? 'Milestone E config-driven cinematic tuning',
        sampleCount: store.samples.length,
        captureAttempted: latest?.captureAttempted ?? false,
        captureSucceeded: latest?.captureSucceeded ?? false,
        activationConditionMatched: latest?.activationConditionMatched ?? false,
        routeIntentDetected: latest?.routeIntentDetected ?? false,
        duplicateStartSuppressed: latest?.duplicateStartSuppressed ?? false,
        falseStartSuppressed: latest?.falseStartSuppressed ?? false,
        active: heroOverviewPilotRef.current.active,
        key: heroOverviewPilotRef.current.key,
        blockedReason: heroOverviewPilotRef.current.blockedReason,
        ownsCameraInMilestoneA: false,
        ownsCameraInMilestoneB: latest?.ownsCameraInMilestoneB ?? heroOverviewPilotRef.current.transition?.ownsCameraInMilestoneB ?? false,
        phaseModel: HERO_OVERVIEW_PILOT_PHASES,
        phaseBehaviors: HERO_OVERVIEW_PILOT_PHASE_BEHAVIORS,
        cameraTimeline: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
        activationFromPoseSource: latest?.activationFromPoseSource ?? heroOverviewPilotRef.current.transition?.activationFromPoseSource ?? null,
        activeHoldPoseSource: latest?.activeHoldPoseSource ?? heroOverviewPilotRef.current.transition?.activeHoldPoseSource ?? null,
        holdPoseLockedAtFrame: latest?.holdPoseLockedAtFrame ?? heroOverviewPilotRef.current.transition?.holdPoseLockedAtFrame ?? null,
        holdPoseLockedAtPhase: latest?.holdPoseLockedAtPhase ?? heroOverviewPilotRef.current.transition?.holdPoseLockedAtPhase ?? null,
        holdPoseLockedAfterHeroOrbitWrite: latest?.holdPoseLockedAfterHeroOrbitWrite ?? heroOverviewPilotRef.current.transition?.holdPoseLockedAfterHeroOrbitWrite ?? null,
        holdPosePositionDeltaFromLiveAtLock: latest?.holdPosePositionDeltaFromLiveAtLock ?? round4(heroOverviewPilotRef.current.transition?.holdPosePositionDeltaFromLiveAtLock),
        holdPoseLookAtDeltaFromLiveAtLock: latest?.holdPoseLookAtDeltaFromLiveAtLock ?? round4(heroOverviewPilotRef.current.transition?.holdPoseLookAtDeltaFromLiveAtLock),
        holdPoseQuaternionDeltaFromLiveAtLock: latest?.holdPoseQuaternionDeltaFromLiveAtLock ?? round4(heroOverviewPilotRef.current.transition?.holdPoseQuaternionDeltaFromLiveAtLock),
        startLookAtJumpDistance: latest?.startLookAtJumpDistance ?? round4(heroOverviewPilotRef.current.transition?.startLookAtJumpDistance),
        firstPilotWriteMovedCamera: latest?.firstPilotWriteMovedCamera ?? heroOverviewPilotRef.current.transition?.firstPilotWriteMovedCamera ?? null,
        firstPilotWriteMoveDistance: latest?.firstPilotWriteMoveDistance ?? round4(heroOverviewPilotRef.current.transition?.firstPilotWriteMoveDistance),
        respectsCurrentHeroOrbitPose: latest?.respectsCurrentHeroOrbitPose ?? heroOverviewPilotRef.current.transition?.respectsCurrentHeroOrbitPose ?? null,
        orbitPhaseOrAngleAtCapture: latest?.orbitPhaseOrAngleAtCapture ?? heroOverviewPilotRef.current.transition?.orbitPhaseOrAngleAtCapture ?? null,
        lastWriterBeforePilotLock: latest?.lastWriterBeforePilotLock ?? heroOverviewPilotRef.current.transition?.lastWriterBeforePilotLock ?? null,
        lastHeroWriterBeforePilotLock: latest?.lastHeroWriterBeforePilotLock ?? heroOverviewPilotRef.current.transition?.lastHeroWriterBeforePilotLock ?? null,
        distanceBetweenHeroOrbitAndAuthoritativeHero: latest?.distanceBetweenHeroOrbitAndAuthoritativeHero ?? round4(heroOverviewPilotRef.current.transition?.distanceBetweenHeroOrbitAndAuthoritativeHero),
        distanceBetweenPilotHoldPoseAndHeroOrbit: latest?.distanceBetweenPilotHoldPoseAndHeroOrbit ?? round4(heroOverviewPilotRef.current.transition?.distanceBetweenPilotHoldPoseAndHeroOrbit),
        distanceBetweenPilotHoldPoseAndAuthoritativeHero: latest?.distanceBetweenPilotHoldPoseAndAuthoritativeHero ?? round4(heroOverviewPilotRef.current.transition?.distanceBetweenPilotHoldPoseAndAuthoritativeHero),
        doesPilotHoldMatchHeroOrbit: latest?.doesPilotHoldMatchHeroOrbit ?? heroOverviewPilotRef.current.transition?.doesPilotHoldMatchHeroOrbit ?? null,
        doesPilotHoldMatchAuthoritativeHero: latest?.doesPilotHoldMatchAuthoritativeHero ?? heroOverviewPilotRef.current.transition?.doesPilotHoldMatchAuthoritativeHero ?? null,
        fromPoseSource: latest?.fromPoseSource ?? heroOverviewPilotRef.current.transition?.fromPoseSource ?? null,
        fromLookAtSource: latest?.fromLookAtSource ?? heroOverviewPilotRef.current.transition?.fromLookAtSource ?? null,
        targetResolved: Boolean(heroOverviewPilotRef.current.transition?.toPose),
        legacyForcedWriterBlocked: latest?.legacyForcedWriterBlocked ?? heroOverviewPilotRef.current.transition?.legacyForcedWriterBlocked ?? false,
        startJumpDistance: latest?.startJumpDistance ?? heroOverviewPilotRef.current.transition?.startJumpDistance ?? null,
        endDistanceToOverviewTarget: latest?.endDistanceToOverviewTarget ?? heroOverviewPilotRef.current.transition?.endDistanceToOverviewTarget ?? null,
        finalFilmOffsetDelta: latest?.finalFilmOffsetDelta ?? heroOverviewPilotRef.current.transition?.finalFilmOffsetDelta ?? null,
        completed: latest?.completed ?? heroOverviewPilotRef.current.transition?.completed ?? false,
        blockedLegacyWriterCount: latest?.blockedLegacyWriterCount ?? heroOverviewPilotRef.current.transition?.blockedLegacyWriterCount ?? 0,
        competingWriterDetected: latest?.competingWriterDetected ?? heroOverviewPilotRef.current.transition?.competingWriterDetected ?? false,
        targetPoseSource: latest?.targetPoseSource ?? heroOverviewPilotRef.current.transition?.targetPoseSource ?? null,
        targetFov: latest?.targetFov ?? round4(heroOverviewPilotRef.current.transition?.toPose?.fov),
        targetFilmOffset: latest?.targetFilmOffset ?? round4(heroOverviewPilotRef.current.transition?.toPose?.filmOffset),
        monotonicGlobalProgress: latest?.monotonicGlobalProgress ?? round4(heroOverviewPilotRef.current.transition?.monotonicGlobalProgress),
        totalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationSeconds,
        rawTotalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.rawTotalDurationSeconds,
        resolvedTotalDurationSeconds: latest?.resolvedTotalDurationSeconds ?? HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.resolvedTotalDurationSeconds,
        totalDurationFallbackUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationFallbackUsed,
        invalidTotalDuration: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidTotalDuration,
        derivedPhaseDurationsSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.derivedPhaseDurationsSeconds,
        cameraRunElapsedSeconds: latest?.cameraRunElapsedSeconds ?? round4(heroOverviewPilotRef.current.transition?.cameraRunElapsedSeconds),
        cameraRunProgress: latest?.cameraRunProgress ?? round4(heroOverviewPilotRef.current.transition?.cameraRunProgress),
        totalDurationSecondsActivelyControlsCameraProgress: latest?.totalDurationSecondsActivelyControlsCameraProgress ?? heroOverviewPilotRef.current.transition?.progressSourceIsConfigDurationControlled ?? false,
        progressSource: latest?.progressSource ?? heroOverviewPilotRef.current.transition?.progressSource ?? null,
        fromPoseRecaptured: latest?.fromPoseRecaptured ?? heroOverviewPilotRef.current.transition?.fromPoseRecaptured ?? false,
        targetPoseRecalculated: latest?.targetPoseRecalculated ?? heroOverviewPilotRef.current.transition?.targetPoseRecalculated ?? false,
        activeToPoseSource: latest?.activeToPoseSource ?? heroOverviewPilotRef.current.transition?.toPose?.meta?.source ?? null,
        activeToPoseFov: latest?.activeToPoseFov ?? round4(heroOverviewPilotRef.current.transition?.toPose?.fov),
        activeToPoseFilmOffset: latest?.activeToPoseFilmOffset ?? round4(heroOverviewPilotRef.current.transition?.toPose?.filmOffset),
        resolverPoseFov: latest?.resolverPoseFov ?? round4(heroOverviewPilotRef.current.transition?.resolverOverviewPose?.fov),
        resolverPoseFilmOffset: latest?.resolverPoseFilmOffset ?? round4(heroOverviewPilotRef.current.transition?.resolverOverviewPose?.filmOffset),
        legacyFinalPoseFov: latest?.legacyFinalPoseFov ?? round4(getHeroOverviewLegacyFinalPose()?.fov),
        legacyFinalPoseFilmOffset: latest?.legacyFinalPoseFilmOffset ?? round4(getHeroOverviewLegacyFinalPose()?.filmOffset),
        diagnosticTargetSource: latest?.diagnosticTargetSource ?? null,
        cameraWriteTargetSource: latest?.cameraWriteTargetSource ?? null,
        completionTargetSource: latest?.completionTargetSource ?? null,
        targetWasOverwritten: latest?.targetWasOverwritten ?? heroOverviewPilotRef.current.transition?.targetWasOverwritten ?? false,
        targetOverwriteReason: latest?.targetOverwriteReason ?? heroOverviewPilotRef.current.transition?.targetOverwriteReason ?? null,
        progressSourceUsedForCameraWrite: latest?.progressSourceUsedForCameraWrite ?? heroOverviewPilotRef.current.transition?.progressSourceUsedForCameraWrite ?? null,
        rawProgressCandidate: latest?.rawProgressCandidate ?? null,
        previousMonotonicGlobalProgress: latest?.previousMonotonicGlobalProgress ?? null,
        globalProgressPrintedSource: latest?.globalProgressPrintedSource ?? null,
        progressWentBackwards: latest?.progressWentBackwards ?? false,
        progressWasClampedToMonotonic: latest?.progressWasClampedToMonotonic ?? false,
        transitionObjectReinitialized: latest?.transitionObjectReinitialized ?? false,
        runRestarted: latest?.runRestarted ?? false,
        fractureTiltActiveAtCompletion: latest?.fractureTiltActiveAtCompletion ?? heroOverviewPilotRef.current.transition?.fractureTiltActiveAtCompletion ?? null,
        fractureTiltValueAtCompletion: latest?.fractureTiltValueAtCompletion ?? round4(heroOverviewPilotRef.current.transition?.fractureTiltValueAtCompletion),
        heroExplosionTransitionActiveAtCompletion: latest?.heroExplosionTransitionActiveAtCompletion ?? heroOverviewPilotRef.current.transition?.heroExplosionTransitionActiveAtCompletion ?? null,
        takeoverFlagsClearedAtCompletion: latest?.takeoverFlagsClearedAtCompletion ?? heroOverviewPilotRef.current.transition?.takeoverFlagsClearedAtCompletion ?? null,
        takeoverFlagsClearedBeforeFirstNormalOverview: latest?.takeoverFlagsClearedBeforeFirstNormalOverview ?? null,
        postPilotFractureReentryDetected: latest?.postPilotFractureReentryDetected ?? false,
        latest,
      };
      store.lastSummary = summary;
      console.log('[hero-overview-pilot] summary', summary);
    };
    globalThis.__printHeroOverviewPilotOrientation = () => {
      const store = getHeroOverviewPilotDiagnosticsStore();
      const samples = store.samples.filter((sample) => sample.type === 'pilot-frame' || sample.type === 'completion-handoff' || sample.type === 'handoff-lock-frame' || sample.type === 'pilot-completion-finalized' || sample.type === 'milestone-a-scaffold-capture');
      if (!samples.length) return console.log('[hero-overview-pilot] orientation-summary', { sampleCount: 0 });
      const numeric = (field) => samples.map((sample) => sample[field]).filter(Number.isFinite);
      const maxOf = (field) => {
        const values = numeric(field);
        return values.length ? round4(Math.max(...values)) : null;
      };
      const first = samples[0];
      const completion = [...samples].reverse().find((sample) => sample.type === 'completion-handoff' || sample.completed) ?? samples[samples.length - 1];
      const nearCompletion = [...samples].reverse().find((sample) => Number.isFinite(sample.globalProgress) && sample.globalProgress >= 0.95) ?? completion;
      const firstNormal = [...samples].reverse().find((sample) => sample.firstNormalOverviewUp) ?? null;
      const upChanged = samples.some((sample) => (sample.upDeltaFromWorldUp ?? 0) > 0.0001);
      const restored = (completion?.upDeltaFromWorldUp ?? Number.POSITIVE_INFINITY) <= 0.0001;
      const completionClearedTakeoverFlags = samples.some((sample) => sample.takeoverFlagsClearedAtCompletion === true);
      const postPilotFractureReentryDetected = samples.some((sample) => sample.postPilotFractureReentryDetected === true);
      const liveFromPose = samples.some((sample) => (sample.fromPoseSource === 'first-active-pilot-write-live-camera-transform' || sample.activeHoldPoseSource === 'first-active-pilot-write-live-camera-transform') && sample.fromLookAtSource === 'camera-world-direction');
      const summary = {
        sampleCount: samples.length,
        fromPoseUsedLiveCameraTransform: liveFromPose,
        completionClearedFractureExplosionTakeoverFlags: completionClearedTakeoverFlags,
        maxUpDeltaDuringPilot: maxOf('upDeltaFromWorldUp'),
        maxRollDeltaDuringPilot: maxOf('rollDeltaFromWorldUp'),
        upVectorAtStart: { x: first.cameraUpX ?? null, y: first.cameraUpY ?? null, z: first.cameraUpZ ?? null },
        upVectorNearCompletion: { x: nearCompletion?.cameraUpX ?? null, y: nearCompletion?.cameraUpY ?? null, z: nearCompletion?.cameraUpZ ?? null },
        upVectorAtCompletion: { x: completion?.cameraUpX ?? null, y: completion?.cameraUpY ?? null, z: completion?.cameraUpZ ?? null },
        upVectorFirstNormalOverviewFrame: firstNormal?.firstNormalOverviewUp ?? null,
        cameraUpChangedDuringPilot: upChanged,
        cameraUpRestoredToCanonicalOverviewUp: restored,
        postPilotFractureReentryDetected,
        suspectedRollSource: postPilotFractureReentryDetected
          ? 'post-pilot-fracture-or-explosion-reentry'
          : (upChanged ? 'inherited-camera.up-before-pilot-or-handoff' : 'not-detected-in-pilot-samples'),
      };
      console.log('[hero-overview-pilot] orientation-summary', summary);
      console.table(samples.map((sample) => ({
        type: sample.type ?? null,
        frame: sample.frame ?? null,
        phase: sample.phase ?? null,
        globalProgress: sample.globalProgress ?? null,
        cameraUpX: sample.cameraUpX ?? null,
        cameraUpY: sample.cameraUpY ?? null,
        cameraUpZ: sample.cameraUpZ ?? null,
        upDeltaFromWorldUp: sample.upDeltaFromWorldUp ?? null,
        rollDeltaFromWorldUp: sample.rollDeltaFromWorldUp ?? null,
        cameraQuaternionX: sample.cameraQuaternionX ?? null,
        cameraQuaternionY: sample.cameraQuaternionY ?? null,
        cameraQuaternionZ: sample.cameraQuaternionZ ?? null,
        cameraQuaternionW: sample.cameraQuaternionW ?? null,
        orientationSource: sample.orientationSource ?? null,
        upSource: sample.upSource ?? null,
        rollCorrectedThisFrame: sample.rollCorrectedThisFrame ?? false,
        rollCorrectionReason: sample.rollCorrectionReason ?? null,
        fromPoseSource: sample.fromPoseSource ?? null,
        fromLookAtSource: sample.fromLookAtSource ?? null,
        fractureTiltActiveAtCompletion: sample.fractureTiltActiveAtCompletion ?? null,
        fractureTiltValueAtCompletion: sample.fractureTiltValueAtCompletion ?? null,
        heroExplosionTransitionActiveAtCompletion: sample.heroExplosionTransitionActiveAtCompletion ?? null,
        takeoverFlagsClearedAtCompletion: sample.takeoverFlagsClearedAtCompletion ?? null,
        takeoverFlagsClearedBeforeFirstNormalOverview: sample.takeoverFlagsClearedBeforeFirstNormalOverview ?? null,
        firstNormalOverviewFrameWriter: sample.firstNormalOverviewFrameWriter ?? null,
        postPilotFractureReentryDetected: sample.postPilotFractureReentryDetected ?? null,
        postPilotOrientationDelta: sample.postPilotOrientationDelta ?? null,
        postPilotRollDelta: sample.postPilotRollDelta ?? null,
      })));
    };
    globalThis.__printHeroOverviewPilotParity = () => {
      const transition = heroOverviewPilotRef.current.transition;
      const store = getHeroOverviewPilotDiagnosticsStore();
      const latest = store.samples[store.samples.length - 1] ?? null;
      const legacyOverviewFinalPose = getHeroOverviewLegacyFinalPose();
      const resolverOverviewPose = getOverviewProjectResolvedPose('overview');
      const currentFinalPose = {
        position: camera.position.clone(),
        lookAt: currentTarget.current?.lookAt?.clone?.() ?? getCameraLookAtFromTransform(),
        fov: camera.fov,
        filmOffset: camera.filmOffset,
      };
      const pilotFromPose = transition?.fromPose ?? null;
      const pilotToPose = transition?.toPose ?? null;
      const rows = [
        {
          pose: 'pilotFromPose',
          source: transition?.fromPoseSource ?? null,
          ...flattenPilotPoseFields({ cameraPosition: pilotFromPose?.position, lookAt: pilotFromPose?.lookAt }),
          fov: round4(pilotFromPose?.fov),
          filmOffset: round4(pilotFromPose?.filmOffset),
        },
        {
          pose: 'pilotToPose',
          source: transition?.targetPoseSource ?? pilotToPose?.meta?.source ?? null,
          ...flattenPilotPoseFields({ cameraPosition: pilotToPose?.position, lookAt: pilotToPose?.lookAt }),
          fov: round4(pilotToPose?.fov),
          filmOffset: round4(pilotToPose?.filmOffset),
        },
        {
          pose: 'legacyOverviewFinalPose',
          source: legacyOverviewFinalPose?.meta?.source ?? null,
          ...flattenPilotPoseFields({ cameraPosition: legacyOverviewFinalPose?.position, lookAt: legacyOverviewFinalPose?.lookAt }),
          fov: round4(legacyOverviewFinalPose?.fov),
          filmOffset: round4(legacyOverviewFinalPose?.filmOffset),
        },
        {
          pose: 'resolverOverviewPose',
          source: resolverOverviewPose?.meta?.source ?? null,
          ...flattenPilotPoseFields({ cameraPosition: resolverOverviewPose?.position, lookAt: resolverOverviewPose?.lookAt }),
          fov: round4(resolverOverviewPose?.fov),
          filmOffset: round4(resolverOverviewPose?.filmOffset),
        },
        {
          pose: 'currentFinalOverviewCameraPose',
          source: 'live-camera-currentTarget',
          ...flattenPilotPoseFields({ cameraPosition: currentFinalPose.position, lookAt: currentFinalPose.lookAt }),
          fov: round4(currentFinalPose.fov),
          filmOffset: round4(currentFinalPose.filmOffset),
        },
      ];
      const pilotVsLegacy = getPoseParityDeltas(pilotToPose, legacyOverviewFinalPose);
      const resolverVsLegacy = getPoseParityDeltas(resolverOverviewPose, legacyOverviewFinalPose);
      const currentVsLegacy = getPoseParityDeltas(currentFinalPose, legacyOverviewFinalPose);
      const targetParityPasses = Boolean(
        pilotVsLegacy.positionDelta !== null && pilotVsLegacy.positionDelta <= 0.001 &&
        pilotVsLegacy.lookAtDelta !== null && pilotVsLegacy.lookAtDelta <= 0.001 &&
        pilotVsLegacy.fovDelta !== null && pilotVsLegacy.fovDelta <= 0.001 &&
        pilotVsLegacy.filmOffsetDelta !== null && pilotVsLegacy.filmOffsetDelta <= 0.001
      );
      console.log('[hero-overview-pilot] parity-summary', {
        targetParityPasses,
        pilotVsLegacy,
        resolverVsLegacy,
        currentVsLegacy,
        latestProgress: latest ? {
          globalProgress: latest.globalProgress ?? null,
          monotonicGlobalProgress: latest.monotonicGlobalProgress ?? null,
          progressSource: latest.progressSource ?? null,
          fromPoseRecaptured: latest.fromPoseRecaptured ?? null,
          targetPoseRecalculated: latest.targetPoseRecalculated ?? null,
        } : null,
      });
      console.table(rows);
    };


    globalThis.__clearHeroOverviewPrePilotHeroTrace = () => {
      const store = getHeroOverviewPrePilotHeroTraceStore();
      store.rows = [];
      store.pilotActivationFrame = null;
      store.pilotFirstWriteFrame = null;
      console.log('[hero-overview-pre-pilot-trace] cleared');
    };

    globalThis.__clearHeroOverviewVisibleCompositionTrace = () => {
      const store = getHeroOverviewVisibleCompositionTraceStore();
      store.rows = [];
      store.pilotActivationFrame = null;
      store.pilotFirstWriteFrame = null;
      console.log('[hero-overview-visible-composition] cleared');
    };
    globalThis.__printHeroOverviewVisibleCompositionTrace = () => {
      const store = getHeroOverviewVisibleCompositionTraceStore();
      const activationFrame = store.pilotActivationFrame;
      const firstWriteFrame = store.pilotFirstWriteFrame;
      const rows = store.rows.filter((row) => {
        if (activationFrame == null && firstWriteFrame == null) return true;
        const frame = row.frame ?? null;
        if (frame == null) return true;
        const lower = activationFrame != null ? activationFrame - 20 : (firstWriteFrame != null ? firstWriteFrame - 20 : frame);
        const upper = firstWriteFrame != null ? firstWriteFrame + 10 : (activationFrame != null ? activationFrame + 10 : frame);
        return frame >= lower && frame <= upper;
      });
      const vectorFromRow = (row, prefix) => {
        const x = row?.[`${prefix}X`];
        const y = row?.[`${prefix}Y`];
        const z = row?.[`${prefix}Z`];
        return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? new THREE.Vector3(x, y, z) : null;
      };
      const distanceBetweenRows = (first, last, prefix) => {
        const a = vectorFromRow(first, prefix);
        const b = vectorFromRow(last, prefix);
        return a && b ? round4(a.distanceTo(b)) : null;
      };
      const heroRows = rows.filter((row) => row.eventType === 'hero-writer-after-write');
      const firstHero = heroRows[0] ?? null;
      const lastHero = heroRows[heroRows.length - 1] ?? null;
      const latestPilot = [...rows].reverse().find((row) => row.pilotHoldX != null || row.eventType === 'pilot-frame-after-write' || row.eventType === 'pilot-hold-pose-lock') ?? null;
      const rawMove = distanceBetweenRows(firstHero, lastHero, 'rawCamera');
      const worldMove = distanceBetweenRows(firstHero, lastHero, 'worldCamera');
      const quaternionMove = firstHero && lastHero && Number.isFinite(firstHero.rawQuatX) && Number.isFinite(lastHero.rawQuatX)
        ? round4(Math.abs(firstHero.rawQuatX - lastHero.rawQuatX) + Math.abs(firstHero.rawQuatY - lastHero.rawQuatY) + Math.abs(firstHero.rawQuatZ - lastHero.rawQuatZ) + Math.abs(firstHero.rawQuatW - lastHero.rawQuatW))
        : null;
      const filmOffsetMove = firstHero && lastHero && Number.isFinite(firstHero.rawFilmOffset) && Number.isFinite(lastHero.rawFilmOffset)
        ? round4(Math.abs(firstHero.rawFilmOffset - lastHero.rawFilmOffset))
        : null;
      const nestedDistance = (a, b, field) => {
        const av = a?.[field];
        const bv = b?.[field];
        if (!av || !bv) return null;
        return round4(new THREE.Vector3(av.x, av.y, av.z).distanceTo(new THREE.Vector3(bv.x, bv.y, bv.z)));
      };
      const sceneRootMove = nestedDistance(firstHero, lastHero, 'sceneRootPosition');
      const crystalGroupMove = nestedDistance(firstHero, lastHero, 'crystalGroupPosition');
      const summary = {
        sampleCount: rows.length,
        pilotActivationFrame: activationFrame,
        pilotFirstWriteFrame: firstWriteFrame,
        rawCameraMovedDuringHeroOrbit: rawMove != null ? rawMove > 0.001 : null,
        cameraWorldMovedDuringHeroOrbit: worldMove != null ? worldMove > 0.001 : null,
        cameraQuaternionChangedDuringHeroOrbit: quaternionMove != null ? quaternionMove > 0.001 : null,
        filmOffsetChangedDuringHeroOrbit: filmOffsetMove != null ? filmOffsetMove > 0.001 : null,
        sceneRootMovedDuringHeroOrbit: sceneRootMove != null ? sceneRootMove > 0.001 : null,
        crystalGroupMovedDuringHeroOrbit: crystalGroupMove != null ? crystalGroupMove > 0.001 : null,
        rawCameraMoveDistanceDuringHeroOrbit: rawMove,
        cameraWorldMoveDistanceDuringHeroOrbit: worldMove,
        sceneRootMoveDistanceDuringHeroOrbit: sceneRootMove,
        crystalGroupMoveDistanceDuringHeroOrbit: crystalGroupMove,
        bestVisibleHeroPoseCandidate: latestPilot?.bestVisibleHeroPoseCandidate ?? null,
        distancePilotHoldToBestCandidate: latestPilot?.distancePilotHoldToBestCandidate ?? null,
        pilotHoldMatchesBestCandidate: latestPilot?.pilotHoldMatchesBestCandidate ?? null,
        visibleOrbitLikelyCameraBased: (worldMove ?? rawMove ?? 0) > 0.001,
        visibleOrbitLikelySceneBased: (sceneRootMove ?? 0) > 0.001 || (crystalGroupMove ?? 0) > 0.001,
        visibleOrbitLikelyProjectionBased: (filmOffsetMove ?? 0) > 0.001,
      };
      console.log('[hero-overview-visible-composition] summary', summary);
      console.table(rows.map((row) => ({
        sampleIndex: row.sampleIndex,
        eventType: row.eventType,
        frame: row.frame,
        t: row.t,
        state: row.state,
        cameraState: row.cameraState,
        viewMode: row.viewMode,
        phase: row.phase,
        writerId: row.writerId,
        writerReason: row.writerReason,
        rawCameraX: row.rawCameraX,
        rawCameraY: row.rawCameraY,
        rawCameraZ: row.rawCameraZ,
        worldCameraX: row.worldCameraX,
        worldCameraY: row.worldCameraY,
        worldCameraZ: row.worldCameraZ,
        rawQuatX: row.rawQuatX,
        rawQuatY: row.rawQuatY,
        rawQuatZ: row.rawQuatZ,
        rawQuatW: row.rawQuatW,
        rawFov: row.rawFov,
        rawFilmOffset: row.rawFilmOffset,
        cameraParentName: row.cameraParentName,
        cameraParentWorldPosition: row.cameraParentWorldPosition,
        sceneRootPosition: row.sceneRootPosition,
        crystalGroupPosition: row.crystalGroupPosition,
        heroGroupPosition: row.heroGroupPosition,
        heroOrbitAngle: row.heroOrbitAngle,
        heroOrbitActive: row.heroOrbitActive,
        currentTargetX: row.currentTargetX,
        currentTargetY: row.currentTargetY,
        currentTargetZ: row.currentTargetZ,
        previousFrameX: row.previousFrameX,
        previousFrameY: row.previousFrameY,
        previousFrameZ: row.previousFrameZ,
        pilotHoldX: row.pilotHoldX,
        pilotHoldY: row.pilotHoldY,
        pilotHoldZ: row.pilotHoldZ,
        distancePilotHoldToRawCamera: row.distancePilotHoldToRawCamera,
        distancePilotHoldToWorldCamera: row.distancePilotHoldToWorldCamera,
        distancePilotHoldToCurrentTarget: row.distancePilotHoldToCurrentTarget,
        distancePilotHoldToPreviousFramePose: row.distancePilotHoldToPreviousFramePose,
        distancePilotHoldToHeroOrbitState: row.distancePilotHoldToHeroOrbitState,
        bestVisibleHeroPoseCandidate: row.bestVisibleHeroPoseCandidate,
        distancePilotHoldToBestCandidate: row.distancePilotHoldToBestCandidate,
        pilotHoldMatchesBestCandidate: row.pilotHoldMatchesBestCandidate,
      })));
    };
    globalThis.__printHeroOverviewPrePilotHeroTrace = () => {
      const store = getHeroOverviewPrePilotHeroTraceStore();
      const activationFrame = store.pilotActivationFrame;
      const firstWriteFrame = store.pilotFirstWriteFrame;
      const rows = store.rows.filter((row) => {
        if (activationFrame == null && firstWriteFrame == null) return true;
        const frame = row.frame ?? row.pilotFirstWriteFrame ?? row.pilotActivationFrame ?? null;
        if (frame == null) return true;
        const lower = activationFrame != null ? activationFrame - 10 : (firstWriteFrame != null ? firstWriteFrame - 10 : frame);
        const upper = firstWriteFrame != null ? firstWriteFrame + 5 : (activationFrame != null ? activationFrame + 5 : frame);
        return frame >= lower && frame <= upper;
      });
      const latestPilotSample = [...getHeroOverviewPilotDiagnosticsStore().samples].reverse()
        .find((sample) => sample.type === 'pilot-frame' || sample.type === 'completion-handoff' || sample.type === 'pilot-completion-finalized') ?? null;
      const summary = {
        sampleCount: rows.length,
        pilotActivationFrame: activationFrame,
        pilotFirstWriteFrame: firstWriteFrame,
        lastWriterBeforePilotLock: latestPilotSample?.holdPosePreviousWriter ?? null,
        lastHeroWriterBeforePilotLock: latestPilotSample?.lastHeroWriterBeforePilotLock ?? null,
        lastHeroOrbitPoseBeforePilotLock: latestPilotSample?.lastHeroOrbitPoseBeforePilotLock ?? null,
        lastAuthoritativeHeroPoseBeforePilotLock: latestPilotSample?.lastAuthoritativeHeroPoseBeforePilotLock ?? null,
        distanceBetweenHeroOrbitAndAuthoritativeHero: latestPilotSample?.distanceBetweenHeroOrbitAndAuthoritativeHero ?? null,
        distanceBetweenPilotHoldPoseAndHeroOrbit: latestPilotSample?.distanceBetweenPilotHoldPoseAndHeroOrbit ?? null,
        distanceBetweenPilotHoldPoseAndAuthoritativeHero: latestPilotSample?.distanceBetweenPilotHoldPoseAndAuthoritativeHero ?? null,
        doesPilotHoldMatchHeroOrbit: latestPilotSample?.doesPilotHoldMatchHeroOrbit ?? null,
        doesPilotHoldMatchAuthoritativeHero: latestPilotSample?.doesPilotHoldMatchAuthoritativeHero ?? null,
        guardConflictExplanation: 'Previous AUTHORITATIVE_HERO <> heroOrbit conflicts were caused by duplicate DEV guard labels inside the AUTHORITATIVE_HERO path; the rendered hero pose trace now records actual writer poses and distances.',
      };
      console.log('[hero-overview-pre-pilot-trace] summary', summary);
      console.table(rows.map((row) => ({
        sampleIndex: row.sampleIndex,
        eventType: row.eventType,
        frame: row.frame,
        t: row.t,
        state: row.state,
        cameraState: row.cameraState,
        viewMode: row.viewMode,
        phase: row.phase,
        selectedProject: row.selectedProject,
        writerId: row.writerId,
        writerReason: row.writerReason,
        cameraPosition: row.cameraPosition,
        cameraLookAt: row.cameraLookAt,
        fov: row.fov,
        filmOffset: row.filmOffset,
        authoritativeHeroPosition: row.authoritativeHeroPose?.position ?? null,
        heroOrbitPosition: row.heroOrbitPose?.position ?? null,
        finalCameraPosition: row.finalCameraPoseAtEndOfFrame?.position ?? null,
        pilotActivationFrame: row.pilotActivationFrame ?? activationFrame,
        pilotFirstWriteFrame: row.pilotFirstWriteFrame ?? firstWriteFrame,
        pilotLockedHoldPose: row.pilotLockedHoldPose ?? null,
        lastWriterBeforePilotLock: row.lastWriterBeforePilotLock ?? null,
        lastHeroWriterBeforePilotLock: row.lastHeroWriterBeforePilotLock ?? null,
        distanceBetweenHeroOrbitAndAuthoritativeHero: row.distanceBetweenHeroOrbitAndAuthoritativeHero,
        distanceBetweenPilotHoldPoseAndHeroOrbit: row.distanceBetweenPilotHoldPoseAndHeroOrbit,
        distanceBetweenPilotHoldPoseAndAuthoritativeHero: row.distanceBetweenPilotHoldPoseAndAuthoritativeHero,
        doesPilotHoldMatchHeroOrbit: row.doesPilotHoldMatchHeroOrbit,
        doesPilotHoldMatchAuthoritativeHero: row.doesPilotHoldMatchAuthoritativeHero,
        heroOrbitAngle: row.heroOrbitAngle,
        heroOrbitActive: row.heroOrbitActive,
        authoritativeHeroActive: row.authoritativeHeroActive,
      })));
    };
    globalThis.__printHeroOverviewPilotCinematic = () => {
      const store = getHeroOverviewPilotDiagnosticsStore();
      const samples = store.samples.filter((sample) => sample.type === 'pilot-frame' || sample.type === 'completion-handoff' || sample.type === 'pilot-completion-finalized');
      const effectsTimingState = globalThis.__HERO_OVERVIEW_EFFECTS_TIMING_STATE__ ?? null;
      if (!samples.length) return console.log('[hero-overview-pilot] cinematic-summary', { sampleCount: 0, pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning', configSourceFile: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.sourceFile, rawDurationValues: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.rawDurations, rawTotalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.rawTotalDurationSeconds, resolvedTotalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.resolvedTotalDurationSeconds, totalDurationFallbackUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationFallbackUsed, invalidTotalDuration: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidTotalDuration, configuredPhaseWeights: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.configuredPhaseWeights, derivedNormalizedPhaseWindows: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE, derivedPhaseWindows: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE, derivedPhaseDurationsSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.derivedPhaseDurationsSeconds, cameraMotionConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera, fractureConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture, fractureConfigFallbackUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fractureConfigFallbackUsed, invalidFractureKeys: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidFractureKeys, particleConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.particles, ringConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.ring, effectsTimingState, particleRingTriggerTimingSource: 'HERO_OVERVIEW_CINEMATIC_CONFIG triggerAt seconds from Hero → Overview start', defaultsUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.defaultsUsed, invalidConfigFallbackOccurred: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidConfigFallbackOccurred, totalDurationSecondsActivelyControlsCameraProgress: true });
      const latest = samples[samples.length - 1];
      const movementThreshold = 0.001;
      const phaseRows = (phase) => samples.filter((sample) => sample.phase === phase);
      const distanceFromLatest = (phase, field) => latest?.[field] ?? phaseRows(phase).reduce((sum, sample) => sum + Number(sample.distanceMovedSincePreviousSample || 0), 0);
      const firstTravelSample = samples.find((sample) => (sample.cameraTravelEasedProgress ?? 0) > 0.0001) ?? null;
      const travelBeginsInOverviewTravel = firstTravelSample?.phase === 'overviewTravel';
      const fractureChargeDistance = Number(distanceFromLatest('fractureCharge', 'distanceMovedDuringFractureCharge') ?? 0);
      const explosionImpulseDistance = Number(distanceFromLatest('explosionImpulse', 'distanceMovedDuringExplosionImpulse') ?? 0);
      const bulletTimeDistance = Number(distanceFromLatest('bulletTimeSlowdown', 'distanceMovedDuringBulletTimeSlowdown') ?? 0);
      const overviewTravelDistance = Number(distanceFromLatest('overviewTravel', 'distanceMovedDuringOverviewTravel') ?? 0);
      const overviewSettleDistance = Number(distanceFromLatest('overviewSettle', 'distanceMovedDuringOverviewSettle') ?? 0);
      const pilotToLegacy = getPoseParityDeltas(heroOverviewPilotRef.current.transition?.toPose, getHeroOverviewLegacyFinalPose());
      const finalTargetParityPasses = Boolean(
        pilotToLegacy.positionDelta !== null && pilotToLegacy.positionDelta <= 0.001 &&
        pilotToLegacy.lookAtDelta !== null && pilotToLegacy.lookAtDelta <= 0.001 &&
        pilotToLegacy.fovDelta !== null && pilotToLegacy.fovDelta <= 0.001 &&
        pilotToLegacy.filmOffsetDelta !== null && pilotToLegacy.filmOffsetDelta <= 0.001
      );
      const maxRollDelta = samples.reduce((max, sample) => Math.max(max, Number(sample.rollDeltaFromWorldUp || 0)), 0);
      const maxUpDelta = samples.reduce((max, sample) => Math.max(max, Number(sample.upDeltaFromWorldUp || 0)), 0);
      const competingWriterAppeared = samples.some((sample) => sample.competingWriterDetected === true);
      const summary = {
        pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning',
        sampleCount: samples.length,
        configSourceFile: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.sourceFile,
        configSourceName: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.sourceName,
        rawDurationValues: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.rawDurations,
        rawTotalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.rawTotalDurationSeconds,
        totalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationSeconds,
        resolvedTotalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.resolvedTotalDurationSeconds,
        totalDurationFallbackUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationFallbackUsed,
        invalidTotalDuration: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidTotalDuration,
        resolvedDurationValues: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.durations,
        configuredPhaseWeights: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.configuredPhaseWeights,
        derivedPhaseDurationsSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.derivedPhaseDurationsSeconds,
        totalConfiguredDuration: round4(HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalConfiguredDuration),
        normalizedDurationTotal: round4(HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.normalizedDurationTotal),
        defaultsUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.defaultsUsed,
        invalidConfigFallbackOccurred: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidConfigFallbackOccurred,
        invalidDurationKeys: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidDurationKeys,
        cameraTimeline: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
        derivedNormalizedPhaseWindows: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
        derivedPhaseWindows: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
        cameraRunElapsedSeconds: latest?.cameraRunElapsedSeconds ?? round4(heroOverviewPilotRef.current.transition?.cameraRunElapsedSeconds),
        cameraRunProgress: latest?.cameraRunProgress ?? round4(heroOverviewPilotRef.current.transition?.cameraRunProgress),
        progressSourceUsedForCameraWrite: latest?.progressSourceUsedForCameraWrite ?? heroOverviewPilotRef.current.transition?.progressSourceUsedForCameraWrite ?? null,
        totalDurationSecondsActivelyControlsCameraProgress: latest?.totalDurationSecondsActivelyControlsCameraProgress ?? heroOverviewPilotRef.current.transition?.progressSourceIsConfigDurationControlled ?? false,
        cameraMotion: HERO_OVERVIEW_PILOT_CAMERA_MOTION,
        cameraMotionConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera,
        easingNames: {
          travelEase: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.travelEase,
          settleEase: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.settleEase,
          punchEase: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.punchEase,
          driftEase: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.driftEase,
        },
        activeTravelEasing: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.travelEase,
        activePunchEasing: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.punchEase,
        activeDriftEasing: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.driftEase,
        fractureConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture,
        fractureHoldDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.holdDuration ?? null,
        fractureTravelDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.travelDuration ?? null,
        fractureTotalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.totalDuration ?? null,
        fractureTravelEase: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.travelEase ?? null,
        fractureConfigWired: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.wired ?? false,
        fractureTimingSource: 'HERO_OVERVIEW_CINEMATIC_CONFIG.fracture (Hero → Overview route-local in UnifiedCrystalScene)',
        invalidFractureConfigFallbackState: {
          fallbackUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fractureConfigFallbackUsed,
          invalidKeys: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidFractureKeys,
        },
        fractureMultipliers: {
          fractureDistanceMultiplier: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.fractureDistanceMultiplier ?? null,
          spreadMultiplier: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.spreadMultiplier ?? null,
          depthMultiplier: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.depthMultiplier ?? null,
          multipliersWired: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.fracture?.multipliersWired ?? null,
        },
        particleConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.particles,
        particleFieldsWired: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.particleFieldsWired,
        particleFieldsPlaceholders: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.particleFieldsPlaceholders,
        particleConfigFallbackUsed: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.particleConfigFallbackUsed,
        invalidParticleKeys: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.invalidParticleKeys,
        ringConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.ring,
        particleRingTriggerTimingSource: 'HERO_OVERVIEW_CINEMATIC_CONFIG triggerAt seconds from Hero → Overview start',
        effectsTimingState,
        particleTriggerActualTime: effectsTimingState?.particlesTriggerTime ?? null,
        ringTriggerActualTime: effectsTimingState?.ringTriggerTime ?? null,
        particleTriggerDeltaFromConfig: effectsTimingState?.particlesTriggerTime != null
          ? round4(effectsTimingState.particlesTriggerTime - (HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.particles?.triggerAt ?? 0))
          : null,
        ringTriggerDeltaFromConfig: effectsTimingState?.ringTriggerTime != null
          ? round4(effectsTimingState.ringTriggerTime - (HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.ring?.triggerAt ?? 0))
          : null,
        effectsFiredOnce: {
          particles: effectsTimingState?.particlesTriggered === true,
          ring: effectsTimingState?.ringTriggered === true,
        },
        holdPhases: HERO_OVERVIEW_PILOT_HOLD_PHASES,
        holdPoseSource: latest?.activeHoldPoseSource ?? latest?.fromPoseSource ?? null,
        activationFromPoseSource: latest?.activationFromPoseSource ?? null,
        holdPoseLockedAtPhase: latest?.holdPoseLockedAtPhase ?? null,
        holdPoseLockedAtFrame: latest?.holdPoseLockedAtFrame ?? null,
        holdPoseLockedAfterHeroOrbitWrite: latest?.holdPoseLockedAfterHeroOrbitWrite ?? null,
        startJumpDistance: latest?.startJumpDistance ?? null,
        startLookAtJumpDistance: latest?.startLookAtJumpDistance ?? null,
        firstPilotWriteMoveDistance: latest?.firstPilotWriteMoveDistance ?? null,
        firstPilotWriteLiveCameraMoveDistance: latest?.firstPilotWriteLiveCameraMoveDistance ?? null,
        firstPilotWriteMovedLiveCamera: latest?.firstPilotWriteMovedLiveCamera ?? null,
        firstPilotWriteMovedCamera: latest?.firstPilotWriteMovedCamera ?? null,
        respectsCurrentHeroOrbitPose: latest?.respectsCurrentHeroOrbitPose ?? null,
        orbitPhaseOrAngleAtCapture: latest?.orbitPhaseOrAngleAtCapture ?? null,
        lastWriterBeforePilotLock: latest?.lastWriterBeforePilotLock ?? null,
        lastHeroWriterBeforePilotLock: latest?.lastHeroWriterBeforePilotLock ?? null,
        lastHeroOrbitPoseBeforePilotLock: latest?.lastHeroOrbitPoseBeforePilotLock ?? null,
        lastAuthoritativeHeroPoseBeforePilotLock: latest?.lastAuthoritativeHeroPoseBeforePilotLock ?? null,
        distanceBetweenHeroOrbitAndAuthoritativeHero: latest?.distanceBetweenHeroOrbitAndAuthoritativeHero ?? null,
        distanceBetweenPilotHoldPoseAndHeroOrbit: latest?.distanceBetweenPilotHoldPoseAndHeroOrbit ?? null,
        distanceBetweenPilotHoldPoseAndAuthoritativeHero: latest?.distanceBetweenPilotHoldPoseAndAuthoritativeHero ?? null,
        doesPilotHoldMatchHeroOrbit: latest?.doesPilotHoldMatchHeroOrbit ?? null,
        doesPilotHoldMatchAuthoritativeHero: latest?.doesPilotHoldMatchAuthoritativeHero ?? null,
        firstActualTravelPhase: firstTravelSample?.phase ?? null,
        firstActualTravelFrame: firstTravelSample?.frame ?? null,
        firstTravelFrame: latest?.firstTravelFrame ?? firstTravelSample?.frame ?? null,
        firstActualTravelGlobalProgress: firstTravelSample?.globalProgress ?? null,
        configuredTravelStartProgress: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start,
        actualTravelStartProgress: latest?.travelStartProgress ?? firstTravelSample?.globalProgress ?? null,
        transitionTravelStartProgress: latest?.travelStartProgress ?? null,
        transitionTravelStartTime: latest?.travelStartTime ?? null,
        overviewTravelDuration: round4(HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.end - HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start),
        travelDuration: latest?.travelDuration ?? round4(HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.end - HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start),
        settleDuration: round4(HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewSettle.end - HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewSettle.start),
        settleStartProgress: latest?.settleStartProgress ?? HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewSettle.start,
        punchDistanceApplied: latest?.punchDistanceApplied ?? round4(HERO_OVERVIEW_PILOT_CAMERA_MOTION.explosionImpulse.punchDistance),
        maxImpulseCameraOffset: latest?.maxImpulseCameraOffset ?? null,
        explosionImpulseMaxOffset: latest?.maxImpulseCameraOffset ?? null,
        returnedToHoldPoseBeforeTravel: latest?.returnedToHoldPoseBeforeTravel ?? null,
        holdPoseDeltaAtTravelStart: latest?.holdPoseDeltaAtTravelStart ?? null,
        bulletTimeDriftDistance: latest?.bulletTimeDriftDistance ?? null,
        cameraDistanceMovedByPhase: {
          fractureCharge: round4(fractureChargeDistance),
          explosionImpulse: round4(explosionImpulseDistance),
          bulletTimeSlowdown: round4(bulletTimeDistance),
          overviewTravel: round4(overviewTravelDistance),
          overviewSettle: round4(overviewSettleDistance),
        },
        fractureChargeStayedStill: fractureChargeDistance <= movementThreshold,
        explosionImpulseStayedStill: explosionImpulseDistance <= movementThreshold,
        explosionImpulseWithinConfiguredPunch: (latest?.maxImpulseCameraOffset ?? 0) <= HERO_OVERVIEW_PILOT_CAMERA_MOTION.explosionImpulse.punchDistance + 0.001,
        bulletTimeSlowdownStayedStill: bulletTimeDistance <= movementThreshold,
        bulletTimeDriftWithinConfiguredAmount: (latest?.bulletTimeDriftDistance ?? 0) <= HERO_OVERVIEW_PILOT_CAMERA_MOTION.bulletTimeSlowdown.driftAmount + 0.001,
        travelBeginsInOverviewTravel,
        finalTargetParityPasses,
        rollUpGuardClean: maxRollDelta <= 0.0001 && maxUpDelta <= 0.0001,
        maxRollDeltaDuringPilot: round4(maxRollDelta),
        maxUpDeltaDuringPilot: round4(maxUpDelta),
        competingWriterAppeared,
        legacyForcedWriterBlocked: samples.some((sample) => sample.legacyForcedWriterBlocked === true),
        fovChangedDuringHold: samples.some((sample) => sample.fovChangedDuringHold === true),
        filmOffsetChangedDuringHold: samples.some((sample) => sample.filmOffsetChangedDuringHold === true),
        finalPoseLocked: latest?.finalPoseLocked ?? false,
      };
      console.log('[hero-overview-pilot] cinematic-summary', summary);
      console.table(samples.map((sample) => ({
        type: sample.type ?? null,
        frame: sample.frame ?? null,
        phase: sample.phase ?? null,
        cameraMode: sample.cameraMode ?? null,
        activationFromPoseSource: sample.activationFromPoseSource ?? null,
        activeHoldPoseSource: sample.activeHoldPoseSource ?? null,
        holdPoseLockedAtFrame: sample.holdPoseLockedAtFrame ?? null,
        holdPoseLockedAtPhase: sample.holdPoseLockedAtPhase ?? null,
        startJumpDistance: sample.startJumpDistance ?? null,
        startLookAtJumpDistance: sample.startLookAtJumpDistance ?? null,
        firstPilotWriteMoveDistance: sample.firstPilotWriteMoveDistance ?? null,
        firstPilotWriteLiveCameraMoveDistance: sample.firstPilotWriteLiveCameraMoveDistance ?? null,
        firstPilotWriteMovedLiveCamera: sample.firstPilotWriteMovedLiveCamera ?? null,
        firstPilotWriteMovedCamera: sample.firstPilotWriteMovedCamera ?? null,
        respectsCurrentHeroOrbitPose: sample.respectsCurrentHeroOrbitPose ?? null,
        lastWriterBeforePilotLock: sample.lastWriterBeforePilotLock ?? null,
        lastHeroWriterBeforePilotLock: sample.lastHeroWriterBeforePilotLock ?? null,
        distanceBetweenPilotHoldPoseAndHeroOrbit: sample.distanceBetweenPilotHoldPoseAndHeroOrbit ?? null,
        distanceBetweenPilotHoldPoseAndAuthoritativeHero: sample.distanceBetweenPilotHoldPoseAndAuthoritativeHero ?? null,
        doesPilotHoldMatchHeroOrbit: sample.doesPilotHoldMatchHeroOrbit ?? null,
        doesPilotHoldMatchAuthoritativeHero: sample.doesPilotHoldMatchAuthoritativeHero ?? null,
        globalProgress: sample.globalProgress ?? null,
        phaseLocalProgress: sample.phaseLocalProgress ?? null,
        cameraTravelProgress: sample.cameraTravelProgress ?? null,
        cameraTravelEasedProgress: sample.cameraTravelEasedProgress ?? null,
        cameraTravelEasing: sample.cameraTravelEasing ?? null,
        phaseEasing: sample.phaseEasing ?? null,
        punchDistanceApplied: sample.punchDistanceApplied ?? null,
        currentImpulseCameraOffset: sample.currentImpulseCameraOffset ?? null,
        maxImpulseCameraOffset: sample.maxImpulseCameraOffset ?? null,
        explosionImpulseMaxOffset: sample.explosionImpulseMaxOffset ?? null,
        currentBulletTimeCameraOffset: sample.currentBulletTimeCameraOffset ?? null,
        bulletTimeDriftDistance: sample.bulletTimeDriftDistance ?? null,
        returnedToHoldPoseBeforeTravel: sample.returnedToHoldPoseBeforeTravel ?? null,
        holdPoseDeltaAtTravelStart: sample.holdPoseDeltaAtTravelStart ?? null,
        isHoldingCamera: sample.isHoldingCamera ?? null,
        finalPoseLocked: sample.finalPoseLocked ?? null,
        distanceMovedDuringFractureCharge: sample.distanceMovedDuringFractureCharge ?? null,
        distanceMovedDuringExplosionImpulse: sample.distanceMovedDuringExplosionImpulse ?? null,
        distanceMovedDuringBulletTimeSlowdown: sample.distanceMovedDuringBulletTimeSlowdown ?? null,
        distanceMovedDuringOverviewTravel: sample.distanceMovedDuringOverviewTravel ?? null,
        distanceMovedDuringOverviewSettle: sample.distanceMovedDuringOverviewSettle ?? null,
        fovChangedDuringHold: sample.fovChangedDuringHold ?? null,
        filmOffsetChangedDuringHold: sample.filmOffsetChangedDuringHold ?? null,
        activeToPoseSource: sample.activeToPoseSource ?? null,
        activeToPoseFov: sample.activeToPoseFov ?? null,
        activeToPoseFilmOffset: sample.activeToPoseFilmOffset ?? null,
        rollDeltaFromWorldUp: sample.rollDeltaFromWorldUp ?? null,
        upDeltaFromWorldUp: sample.upDeltaFromWorldUp ?? null,
        competingWriterDetected: sample.competingWriterDetected ?? null,
      })));
    };

    globalThis.__markHeroOverviewVisualIssue = (description = 'visual-issue') => {
      const store = getHeroOverviewFullTimelineStore();
      store.markers.push({ t: round4(performance.now() / 1000), frame: null, description });
      if (store.markers.length > 20) store.markers.shift();
      console.log('[hero-overview-full-timeline] marker added', { description });
    };
  };
  const sampleProjectOverviewPilotParity = ({ state, prevCameraState, nextCameraState, projectId, sourceProjectId, sourceProjectIdUnavailableReason = null }) => {
    if (!import.meta.env.DEV) return;
    installOverviewProjectShadowHelpers();
    const store = getProjectOverviewPilotParityStore();
    const mode = isProjectToOverviewPilotEnabled() ? 'pilot' : 'legacy';
    const isStart = prevCameraState === 'project' && nextCameraState === 'overview';
    if (isStart && !store.activeRun) {
      store.activeRun = {
        id: `${mode}:${state.clock.elapsedTime}`,
        mode,
        projectId: projectId ?? null,
        sourceProjectId: sourceProjectId ?? projectId ?? null,
        sourceProjectIdUnavailableReason: sourceProjectId ?? projectId ? null : (sourceProjectIdUnavailableReason ?? 'missing-focused-and-selected-project'),
        startedAt: state.clock.elapsedTime,
        rows: [],
        completed: false,
        completionReason: 'not-detected',
        durationSeconds: null,
        sampleCount: 0,
        sawMid: false,
        sawViewModeChange: false,
        bucket25: false,
        bucket50: false,
        bucket75: false,
      };
      store.runs.push(store.activeRun);
      if (store.runs.length > store.maxRuns) store.runs.shift();
    }
    const run = store.activeRun;
    const resolvedOverview = getOverviewProjectResolvedPose('overview');
    if (!run || !resolvedOverview) return;
    const liveLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
    const pushRow = (sampleType) => {
      const positionDelta = safeDistance(camera.position, resolvedOverview.position);
      const lookAtDelta = safeDistance(liveLookAt, resolvedOverview.lookAt);
      const fovDelta = round4(Math.abs(camera.fov - (resolvedOverview.fov ?? camera.fov)));
      const progressValue = round4(cameraMoveProgressRef.current);
      const facetValue = round4(globalThis?.__overviewProjectFacetDebug?.focusRotationProgress);
      const settleStatus = {
        positionThresholdMet: positionDelta != null ? positionDelta <= PROJECT_OVERVIEW_POSITION_SETTLE_EPSILON : null,
        lookAtThresholdMet: lookAtDelta != null ? lookAtDelta <= PROJECT_OVERVIEW_LOOKAT_SETTLE_EPSILON : null,
        fovThresholdMet: fovDelta != null ? fovDelta <= PROJECT_OVERVIEW_FOV_SETTLE_EPSILON : null,
        progressThresholdMet: progressValue != null ? progressValue >= PROJECT_OVERVIEW_PROGRESS_SETTLE_MIN : null,
        facetThresholdMet: facetValue == null ? true : facetValue >= 0.99,
      };
      settleStatus.allThresholdsMet = Boolean(
        settleStatus.positionThresholdMet &&
        settleStatus.lookAtThresholdMet &&
        settleStatus.fovThresholdMet &&
        settleStatus.progressThresholdMet &&
        settleStatus.facetThresholdMet
      );
      run.rows.push({
        runId: run.id, mode: run.mode, sampleType, projectId: run.projectId, sourceProjectId: run.sourceProjectId ?? null, sourceProjectIdUnavailableReason: run.sourceProjectIdUnavailableReason ?? null, completionReason: run.completionReason ?? null, elapsed: round4(state.clock.elapsedTime), transitionElapsed: round4(state.clock.elapsedTime - run.startedAt), state: animationData?.state ?? null, cameraState: animationData?.cameraState ?? null, viewMode: animationData?.viewMode ?? null,
        liveDistanceToResolvedOverviewPosition: positionDelta,
        liveLookAtDeltaToResolvedOverview: lookAtDelta,
        liveFovDeltaToResolvedOverview: fovDelta,
        liveFilmOffsetDeltaToResolvedOverview: round4(Math.abs((camera.filmOffset ?? 0) - (resolvedOverview.filmOffset ?? 0))),
        cameraMoveProgress: progressValue,
        facetRotationProgress: facetValue,
        positionThresholdMet: settleStatus.positionThresholdMet,
        lookAtThresholdMet: settleStatus.lookAtThresholdMet,
        fovThresholdMet: settleStatus.fovThresholdMet,
        progressThresholdMet: settleStatus.progressThresholdMet,
        facetThresholdMet: settleStatus.facetThresholdMet,
        allThresholdsMet: settleStatus.allThresholdsMet,
        normalizedTime: round4(THREE.MathUtils.clamp((state.clock.elapsedTime - run.startedAt) / 0.9, 0, 1)),
        rawProgress: progressValue,
        easedProgress: progressValue,
        progressBucket: sampleType?.startsWith('bucket-') ? sampleType.replace('bucket-', '') : null,
      });
      run.sampleCount = run.rows.length;
    };
    if (isStart) pushRow('start');
    const elapsed = state.clock.elapsedTime - run.startedAt;
    if (!run.sawMid && elapsed >= 0.45) { run.sawMid = true; pushRow('mid'); }
    const normalizedTime = THREE.MathUtils.clamp(elapsed / 0.9, 0, 1);
    if (!run.bucket25 && normalizedTime >= 0.25) { run.bucket25 = true; pushRow('bucket-25%'); }
    if (!run.bucket50 && normalizedTime >= 0.50) { run.bucket50 = true; pushRow('bucket-50%'); }
    if (!run.bucket75 && normalizedTime >= 0.75) { run.bucket75 = true; pushRow('bucket-75%'); }
    if (!run.sawViewModeChange && animationData?.viewMode === 'overview') { run.sawViewModeChange = true; pushRow('viewMode-change'); }
    const positionDeltaNow = safeDistance(camera.position, resolvedOverview.position);
    const lookAtDeltaNow = safeDistance(liveLookAt, resolvedOverview.lookAt);
    const fovDeltaNow = round4(Math.abs(camera.fov - (resolvedOverview.fov ?? camera.fov)));
    const progressNow = round4(cameraMoveProgressRef.current);
    const facetNow = round4(globalThis?.__overviewProjectFacetDebug?.focusRotationProgress);
    const settleStatusNow = {
      positionThresholdMet: positionDeltaNow != null ? positionDeltaNow <= PROJECT_OVERVIEW_POSITION_SETTLE_EPSILON : false,
      lookAtThresholdMet: lookAtDeltaNow != null ? lookAtDeltaNow <= PROJECT_OVERVIEW_LOOKAT_SETTLE_EPSILON : false,
      fovThresholdMet: fovDeltaNow != null ? fovDeltaNow <= PROJECT_OVERVIEW_FOV_SETTLE_EPSILON : false,
      progressThresholdMet: progressNow != null ? progressNow >= PROJECT_OVERVIEW_PROGRESS_SETTLE_MIN : false,
      facetThresholdMet: facetNow == null ? true : facetNow >= 0.99,
    };
    settleStatusNow.allThresholdsMet = Boolean(
      settleStatusNow.positionThresholdMet &&
      settleStatusNow.lookAtThresholdMet &&
      settleStatusNow.fovThresholdMet &&
      settleStatusNow.progressThresholdMet &&
      settleStatusNow.facetThresholdMet
    );
    const maxDurationReached = elapsed >= 2.4;
    if (!run.completed && elapsed > 0.15 && (settleStatusNow.allThresholdsMet || maxDurationReached)) {
      if (!run.rows.find((row) => row.sampleType === 'start')) pushRow('start');
      if (!run.rows.find((row) => row.sampleType === 'mid')) pushRow('mid');
      if (!run.rows.find((row) => row.sampleType === 'viewMode-change')) pushRow('viewMode-change');
      const nearestBucketLabel = (target, label) => {
        const withNorm = run.rows.filter((r) => Number.isFinite(r?.normalizedTime));
        if (!withNorm.length) return false;
        const nearest = withNorm.reduce((best, row) => {
          const rowDist = Math.abs((row.normalizedTime ?? 0) - target);
          const bestDist = Math.abs((best?.normalizedTime ?? 0) - target);
          return rowDist < bestDist ? row : best;
        }, withNorm[0]);
        if (!nearest) return false;
        run.rows.push({ ...nearest, sampleType: `bucket-${label}-nearest`, progressBucket: `${label}-nearest` });
        return true;
      };
      if (!run.rows.find((row) => row.progressBucket === '25%')) nearestBucketLabel(0.25, '25%');
      if (!run.rows.find((row) => row.progressBucket === '50%')) nearestBucketLabel(0.50, '50%');
      if (!run.rows.find((row) => row.progressBucket === '75%')) nearestBucketLabel(0.75, '75%');
      run.completed = true;
      run.completionReason = settleStatusNow.allThresholdsMet ? 'thresholds-met' : 'max-duration-fallback';
      run.durationSeconds = round4(elapsed);
      pushRow('complete');
      const legacyRun = [...store.runs].reverse().find((r) => r.mode === 'legacy' && r.completed) ?? null;
      const pilotRun = [...store.runs].reverse().find((r) => r.mode === 'pilot' && r.completed) ?? null;
      const finalOf = (r) => r?.rows?.find((row) => row.sampleType === 'complete') ?? r?.rows?.[r.rows.length - 1] ?? null;
      const legacyFinal = finalOf(legacyRun);
      const pilotFinal = finalOf(pilotRun);
      const durationDelta = (pilotRun?.durationSeconds != null && legacyRun?.durationSeconds != null)
        ? round4(pilotRun.durationSeconds - legacyRun.durationSeconds)
        : null;
      const hardStopLikely = (pilotFinal?.liveDistanceToResolvedOverviewPosition ?? 0) > ((legacyFinal?.liveDistanceToResolvedOverviewPosition ?? 0) + 0.02);
      const tooFastLikely = durationDelta != null && durationDelta < -0.08;
      console.log('[camera-director-pilot] project-to-overview motion-parity', {
        sourceProjectId: run.sourceProjectId ?? null,
        sourceProjectIdUnavailableReason: run.sourceProjectIdUnavailableReason ?? null,
        legacyCompletePositionDelta: legacyFinal?.liveDistanceToResolvedOverviewPosition ?? null,
        pilotCompletePositionDelta: pilotFinal?.liveDistanceToResolvedOverviewPosition ?? null,
        legacyCompleteLookAtDelta: legacyFinal?.liveLookAtDeltaToResolvedOverview ?? null,
        pilotCompleteLookAtDelta: pilotFinal?.liveLookAtDeltaToResolvedOverview ?? null,
        legacyCompleteFovDelta: legacyFinal?.liveFovDeltaToResolvedOverview ?? null,
        pilotCompleteFovDelta: pilotFinal?.liveFovDeltaToResolvedOverview ?? null,
        legacyCompleteFilmOffsetDelta: legacyFinal?.liveFilmOffsetDeltaToResolvedOverview ?? null,
        pilotCompleteFilmOffsetDelta: pilotFinal?.liveFilmOffsetDeltaToResolvedOverview ?? null,
        legacyDurationSeconds: legacyRun?.durationSeconds ?? null,
        pilotDurationSeconds: pilotRun?.durationSeconds ?? null,
        pilotMinusLegacyDurationSeconds: durationDelta,
        inferPilotTooFast: tooFastLikely,
        inferPilotHardStop: hardStopLikely,
        completionReason: run.completionReason,
      });
      store.activeRun = null;
    }
  };

  const sampleOverviewProjectPilotParity = ({ state, prevCameraState, nextCameraState, focusedProject }) => {
    if (!import.meta.env.DEV) return;
    installOverviewProjectShadowHelpers();
    const store = getOverviewProjectPilotParityStore();
    const mode = isOverviewToProjectPilotEnabled() ? 'pilot' : 'legacy';
    const resolvedProject = focusedProject ? getOverviewProjectResolvedPose('project', focusedProject) : null;
    const isStart = prevCameraState === 'overview' && nextCameraState === 'project' && Boolean(focusedProject);
    if (isStart) {
      store.activeRun = {
        id: `${mode}:${focusedProject}`,
        mode,
        projectId: focusedProject,
        startedAt: state.clock.elapsedTime,
        rows: [],
        completed: false,
        completionReason: 'not-detected',
        durationSeconds: null,
        sampleCount: 0,
        sawMid: false,
        sawViewModeChange: false,
        cameraCompleteFrame: null,
        cameraCompleteAt: null,
        facetRotationCompleteFrame: null,
        facetRotationCompleteAt: null,
      };
      store.runs.push(store.activeRun);
      if (store.runs.length > store.maxRuns) store.runs.shift();
    }
    const run = store.activeRun;
    if (run && nextCameraState !== 'project' && !run.completed) {
      run.completionReason = 'not-detected';
      run.durationSeconds = round4(state.clock.elapsedTime - run.startedAt);
      run.sampleCount = run.rows.length;
      store.activeRun = null;
      return;
    }
    const runProjectId = run?.projectId ?? focusedProject ?? null;
    const runResolvedProject = runProjectId ? getOverviewProjectResolvedPose('project', runProjectId) : null;
    if (!run || !runResolvedProject) return;
    const liveLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
    const facetDebug = globalThis?.__overviewProjectFacetDebug ?? null;
    const pushRow = (sampleType) => {
      run.rows.push({
        sampleType,
        mode: run.mode,
        projectId: run.projectId,
        completionReason: run.completionReason ?? null,
        elapsed: round4(state.clock.elapsedTime),
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        viewMode: animationData?.viewMode ?? null,
        liveCameraPosition: vectorToPlain(camera.position),
        liveLookAt: vectorToPlain(liveLookAt),
        liveFov: round4(camera.fov),
        liveFilmOffset: round4(camera.filmOffset),
        currentTargetPosition: vectorToPlain(currentTarget.current?.position),
        currentTargetLookAt: vectorToPlain(currentTarget.current?.lookAt),
        currentTargetFov: round4(currentTarget.current?.fov),
        currentTargetFilmOffset: round4(camera.filmOffset),
        resolvedProjectPosition: vectorToPlain(runResolvedProject.position),
        resolvedProjectLookAt: vectorToPlain(runResolvedProject.lookAt),
        resolvedProjectFov: round4(runResolvedProject.fov),
        resolvedProjectFilmOffset: round4(runResolvedProject.filmOffset),
        liveDistanceToResolvedProjectPosition: safeDistance(camera.position, runResolvedProject.position),
        liveLookAtDeltaToResolvedProject: safeDistance(liveLookAt, runResolvedProject.lookAt),
        liveFovDeltaToResolvedProject: round4(Math.abs(camera.fov - (runResolvedProject.fov ?? camera.fov))),
        liveFilmOffsetDeltaToResolvedProject: round4(Math.abs((camera.filmOffset ?? 0) - (runResolvedProject.filmOffset ?? 0))),
        facetRotationProgress: round4(facetDebug?.focusRotationProgress),
        facetRotationDelta: facetDebug?.deltaMeshToProjectFocusQuat ?? null,
        facetRotationProgressApprox: round4(facetDebug?.facetRotationProgressApprox),
        cameraMoveProgress: round4(cameraMoveProgressRef.current),
        rawProgress: null,
        easedProgress: null,
        activeWriter: lastCameraWriterRef.current ?? null,
        routeModeUsed: run.mode,
        targetProjectId: run.projectId,
        transitionDuration: null,
        facetRotationDuration: 'cameraMoveProgress / FOCUS_ROTATION_PROGRESS_LEAD, then per-frame quaternion slerp',
        cameraEasing: run.mode === 'pilot' ? 'overview-to-project lagged smoothstep from min(rawProgress, facetProgress)' : 'legacy-camera-move-progress',
        facetEasing: 'focusRotationProgress target + focusedRotationLerp slerp',
      });
      run.sampleCount = run.rows.length;
    };
    if (isStart) pushRow('start');
    const transitionElapsed = state.clock.elapsedTime - run.startedAt;
    if (!run.sawMid && transitionElapsed >= 0.45) {
      run.sawMid = true;
      pushRow('mid');
    }
    if (!run.sawViewModeChange && animationData?.viewMode === 'project') {
      run.sawViewModeChange = true;
      pushRow('viewMode-change');
    }
    const positionDelta = safeDistance(camera.position, runResolvedProject.position) ?? Number.POSITIVE_INFINITY;
    const lookAtDelta = safeDistance(liveLookAt, runResolvedProject.lookAt) ?? Number.POSITIVE_INFINITY;
    const fovDelta = round4(Math.abs(camera.fov - (runResolvedProject.fov ?? camera.fov))) ?? Number.POSITIVE_INFINITY;
    const filmOffsetDelta = round4(Math.abs((camera.filmOffset ?? 0) - (runResolvedProject.filmOffset ?? 0))) ?? Number.POSITIVE_INFINITY;
    const isNearTarget = positionDelta < 0.08 && lookAtDelta < 0.06 && fovDelta < 0.2 && filmOffsetDelta < 0.12;
    const explicitLegacySettle = animationData?.viewMode === 'project' && cameraSettledRef.current;
    const facetProgress = Number.isFinite(facetDebug?.focusRotationProgress) ? facetDebug.focusRotationProgress : null;
    const cameraProgress = round4(cameraMoveProgressRef.current) ?? 0;
    const strictNearTarget = positionDelta <= 0.005 && lookAtDelta <= 0.005 && fovDelta <= 0.02 && filmOffsetDelta <= 0.05;
    if (run.cameraCompleteFrame == null && strictNearTarget && cameraProgress >= 0.99) {
      run.cameraCompleteFrame = cameraFrameIndexRef.current;
      run.cameraCompleteAt = state.clock.elapsedTime;
    }
    if (run.facetRotationCompleteFrame == null && (facetProgress == null || facetProgress >= 0.99)) {
      run.facetRotationCompleteFrame = cameraFrameIndexRef.current;
      run.facetRotationCompleteAt = state.clock.elapsedTime;
    }
    const thresholdsMet = strictNearTarget && cameraProgress >= 0.99 && (facetProgress == null || facetProgress >= 0.99);
    const missingFacetProgressFallback = strictNearTarget && cameraProgress >= 0.99 && facetProgress == null;
    const maxDurationFallback = transitionElapsed >= 1.8 && (explicitLegacySettle || isNearTarget);
    const completeSignal = transitionElapsed > 0.15 && (thresholdsMet || missingFacetProgressFallback || maxDurationFallback);
    if (!run.completed && completeSignal) {
      run.completed = true;
      run.completionReason = thresholdsMet
        ? 'thresholds-met'
        : (missingFacetProgressFallback ? 'missing-facet-progress-fallback' : 'max-duration-fallback');
      run.durationSeconds = round4(transitionElapsed);
      run.secondsBetweenCameraAndFacetCompletion = round4(
        Number.isFinite(run.cameraCompleteAt) && Number.isFinite(run.facetRotationCompleteAt)
          ? run.cameraCompleteAt - run.facetRotationCompleteAt
          : null
      );
      pushRow('complete');
      store.activeRun = null;
    }
  };
  const sampleProjectProjectPilotParity = ({ state, prevCameraState, nextCameraState, fromProjectId, toProjectId, transitionKey = null, fromProjectIdUnavailableReason = null, toProjectIdUnavailableReason = null, progressEasingSource = null, completionReason = null, forceStart = false }) => {
    if (!import.meta.env.DEV) return;
    installOverviewProjectShadowHelpers();
    const store = getProjectProjectPilotParityStore();
    const mode = isProjectToProjectPilotEnabled() ? 'pilot' : 'legacy';
    const stableTransitionKey = transitionKey ?? `project-to-project:${fromProjectId ?? 'none'}->${toProjectId ?? 'none'}`;
    const isStart = forceStart || (prevCameraState === 'project' && nextCameraState === 'project' && fromProjectId !== toProjectId);
    if (isStart && !store.activeRun) {
      store.activeRun = {
        id: `${mode}:${state.clock.elapsedTime}:${fromProjectId ?? 'unknown'}->${toProjectId ?? 'unknown'}`,
        transitionKey: stableTransitionKey,
        mode,
        fromProjectId,
        toProjectId,
        fromProjectIdUnavailableReason,
        toProjectIdUnavailableReason,
        startedAt: state.clock.elapsedTime,
        rows: [],
        sampleTypesWritten: new Set(),
        completed: false,
        completionReason: 'not-detected',
        durationSeconds: null,
        cameraCompleteFrame: null,
        cameraCompleteAt: null,
        facetRotationCompleteFrame: null,
        facetRotationCompleteAt: null,
      };
      store.runs.push(store.activeRun);
      if (store.runs.length > store.maxRuns) store.runs.shift();
    }
    const run = store.activeRun;
    const resolvedProject = run?.toProjectId ? getOverviewProjectResolvedPose('project', run.toProjectId) : null;
    const targetPoseUnavailableReason = (!resolvedProject && run?.toProjectId)
      ? 'resolved-project-pose-unavailable'
      : (!run?.toProjectId ? 'to-project-id-missing' : null);
    if (!run) return;
    const liveLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
    const pushRow = (sampleType) => {
      if (run.sampleTypesWritten?.has(sampleType)) return;
      const positionDelta = resolvedProject ? safeDistance(camera.position, resolvedProject.position) : null;
      const moveProgress = round4(cameraMoveProgressRef.current);
      const facetProgress = round4(globalThis?.__overviewProjectFacetDebug?.focusRotationProgress);
      const activationTiming = sampleType === 'start'
        ? ((positionDelta != null && positionDelta <= 0.02 && (moveProgress ?? 1) >= 0.99 && (facetProgress ?? 1) >= 0.99)
            ? 'post-settle'
            : ((moveProgress ?? 0) <= 0.1 ? 'pre-transition' : 'mid-transition'))
        : null;
      run.rows.push({
        sampleType,
        activationTiming,
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        viewMode: animationData?.viewMode ?? null,
        fromProjectId: run.fromProjectId,
        toProjectId: run.toProjectId,
        fromProjectIdUnavailableReason: run.fromProjectId ? null : (run.fromProjectIdUnavailableReason ?? 'from-project-id-missing'),
        toProjectIdUnavailableReason: run.toProjectId ? null : (run.toProjectIdUnavailableReason ?? 'to-project-id-missing'),
        targetPoseUnavailableReason,
        liveDistanceToResolvedProjectPosition: positionDelta,
        liveLookAtDeltaToResolvedProject: resolvedProject ? safeDistance(liveLookAt, resolvedProject.lookAt) : null,
        liveFovDeltaToResolvedProject: resolvedProject ? round4(Math.abs(camera.fov - (resolvedProject.fov ?? camera.fov))) : null,
        liveFilmOffsetDeltaToResolvedProject: resolvedProject ? round4(Math.abs((camera.filmOffset ?? 0) - (resolvedProject.filmOffset ?? 0))) : null,
        cameraMoveProgress: moveProgress,
        facetRotationProgress: facetProgress,
        facetRotationProgressApprox: round4(globalThis?.__overviewProjectFacetDebug?.facetRotationProgressApprox),
        rawProgress: round4(projectProjectProgressMetaRef.current?.rawProgress),
        easedProgress: round4(projectProjectProgressMetaRef.current?.easedProgress),
        cameraPositionProgress: round4(projectProjectProgressMetaRef.current?.cameraPositionProgress),
        facetProgressSource: projectProjectProgressMetaRef.current?.facetProgressSource ?? null,
        completionReason: completionReason ?? run.completionReason,
        progressEasingSource,
        activeWriter: lastCameraWriterRef.current ?? null,
        routeModeUsed: run.mode,
        targetProjectId: run.toProjectId,
        transitionDuration: 1.0,
        facetRotationDuration: 'cameraMoveProgress / FOCUS_ROTATION_PROGRESS_LEAD, then per-frame quaternion slerp',
        cameraEasing: progressEasingSource ?? 'project-to-project:facet-synced-settle',
        facetEasing: 'focusRotationProgress target + focusedRotationLerp slerp',
        cameraCompleteFrame: run.cameraCompleteFrame,
        facetRotationCompleteFrame: run.facetRotationCompleteFrame,
        secondsBetweenCameraAndFacetCompletion: run.secondsBetweenCameraAndFacetCompletion ?? null,
      });
      run.sampleTypesWritten?.add(sampleType);
    };
    if (isStart) {
      pushRow('start');
      const rowsAfter = store.runs.flatMap((r) => r.rows);
      const lastSample = rowsAfter[rowsAfter.length - 1] ?? null;
      console.log('[camera-director-pilot] project-to-project parity-start-written', {
        runId: run.id,
        mode: run.mode,
        fromProjectId: run.fromProjectId ?? null,
        toProjectId: run.toProjectId ?? null,
        sampleType: 'start',
        parityStoreSampleCountAfter: rowsAfter.length,
        parityStoreRunCountAfter: store.runs.length,
        lastSample,
      });
    }
    const elapsed = state.clock.elapsedTime - run.startedAt;
    const currentFacetProgress = Number.isFinite(globalThis?.__overviewProjectFacetDebug?.focusRotationProgress)
      ? globalThis.__overviewProjectFacetDebug.focusRotationProgress
      : null;
    const currentPositionDelta = resolvedProject ? safeDistance(camera.position, resolvedProject.position) : null;
    if (run.cameraCompleteFrame == null && currentPositionDelta != null && currentPositionDelta <= 0.005 && cameraMoveProgressRef.current >= 0.99) {
      run.cameraCompleteFrame = cameraFrameIndexRef.current;
      run.cameraCompleteAt = state.clock.elapsedTime;
    }
    if (run.facetRotationCompleteFrame == null && (currentFacetProgress == null || currentFacetProgress >= 0.99)) {
      run.facetRotationCompleteFrame = cameraFrameIndexRef.current;
      run.facetRotationCompleteAt = state.clock.elapsedTime;
    }
    const normalizedTime = THREE.MathUtils.clamp(elapsed / 0.9, 0, 1);
    if (!run.bucket25 && normalizedTime >= 0.25) { run.bucket25 = true; pushRow('bucket-25%'); }
    if (!run.sawMid && elapsed >= 0.45) { run.sawMid = true; pushRow('mid'); }
    if (!run.bucket50 && normalizedTime >= 0.50) { run.bucket50 = true; pushRow('bucket-50%'); }
    if (!run.bucket75 && normalizedTime >= 0.75) { run.bucket75 = true; pushRow('bucket-75%'); }
    if (!run.sawViewModeChange && animationData?.viewMode === 'project') { run.sawViewModeChange = true; pushRow('viewMode-change'); }
    if (!run.completed && completionReason) {
      run.completed = true;
      run.completionReason = completionReason;
      run.durationSeconds = round4(elapsed);
      run.secondsBetweenCameraAndFacetCompletion = round4(
        Number.isFinite(run.cameraCompleteAt) && Number.isFinite(run.facetRotationCompleteAt)
          ? run.cameraCompleteAt - run.facetRotationCompleteAt
          : null
      );
      pushRow('complete');
      store.activeRun = null;
    }
  };

  const sampleOverviewProjectShadow = ({ state, delta, transitionActive, transitionKey, focusedProject, settled, prevCameraState, nextCameraState, nextState, viewMode }) => {
    if (!import.meta.env.DEV) return;
    const shadow = getOverviewProjectShadowStore();
    installOverviewProjectShadowHelpers();
    const now = state.clock.elapsedTime;
    const frame = state.clock.frame;
    const liveLookAt = getCameraLookAtFromTransform();
    const resolvedOverview = getOverviewProjectResolvedPose('overview');
    const resolvedProject = focusedProject ? getOverviewProjectResolvedPose('project', focusedProject) : null;
    const facetDebug = globalThis?.__overviewProjectFacetDebug ?? null;
    const resolvedProjectFov = round4(resolvedProject?.fov);
    const currentTargetFov = round4(currentTarget.current?.fov);
    const liveFov = round4(camera.fov);
    const fovDeltaToCurrentTarget = Number.isFinite(currentTarget.current?.fov) ? round4(Math.abs(camera.fov - currentTarget.current.fov)) : null;
    const fovDeltaToResolvedProject = resolvedProject?.fov != null ? round4(Math.abs(camera.fov - resolvedProject.fov)) : null;
    const targetFovMismatch = (
      Number.isFinite(currentTarget.current?.fov) &&
      Number.isFinite(resolvedProject?.fov) &&
      Math.abs(currentTarget.current.fov - resolvedProject.fov) > 0.5
    ) || false;
    const prevStateMark = shadow.eventMarks.state;
    const prevCameraStateMark = shadow.eventMarks.cameraState;
    const prevViewModeMark = shadow.eventMarks.viewMode;
    const prevFocusedProjectMark = shadow.eventMarks.focusedProject;
    const prevSelectedProjectMark = shadow.eventMarks.selectedProject;
    const nextStateMark = animationData?.state ?? null;
    const nextCameraStateMark = animationData?.cameraState ?? null;
    const nextViewModeMark = animationData?.viewMode ?? null;
    const nextFocusedProjectMark = animationData?.focusedProject ?? null;
    const nextSelectedProjectMark = animationData?.selectedProject ?? null;
    const likelyOverviewToProjectIntent =
      (prevViewModeMark === 'overview' && Boolean(nextFocusedProjectMark || nextSelectedProjectMark)) ||
      (prevFocusedProjectMark == null && nextFocusedProjectMark != null) ||
      (prevSelectedProjectMark == null && nextSelectedProjectMark != null) ||
      (prevCameraStateMark === 'overview' && nextCameraStateMark === 'project');
    const isTruePreTransition = nextStateMark !== 'project_focused' && nextCameraStateMark !== 'project';
    const intentTargetProject = nextFocusedProjectMark ?? nextSelectedProjectMark ?? null;
    const nextIntentEdgeKey = likelyOverviewToProjectIntent ? `${nextViewModeMark ?? 'none'}|${intentTargetProject ?? 'none'}` : null;

    const markChangeEvent = (eventType, previousValue, nextValue) => {
      const row = {
        eventType,
        timestamp: round4(now),
        frameId: frame,
        state: nextStateMark,
        cameraState: nextCameraStateMark,
        viewMode: nextViewModeMark,
        focusedProject: nextFocusedProjectMark,
        selectedProject: nextSelectedProjectMark,
        previousValue: previousValue ?? null,
        nextValue: nextValue ?? null,
        prevState: prevStateMark,
        nextState: nextStateMark,
        prevCameraState: prevCameraStateMark,
        nextCameraState: nextCameraStateMark,
        prevViewMode: prevViewModeMark,
        nextViewMode: nextViewModeMark,
        prevFocusedProject: prevFocusedProjectMark,
        nextFocusedProject: nextFocusedProjectMark,
        prevSelectedProject: prevSelectedProjectMark,
        nextSelectedProject: nextSelectedProjectMark,
        cameraMoveProgress: round4(cameraMoveProgressRef.current),
        frameDeltaAccum: round4(shadow.frameDeltaAccum),
        liveFov,
        currentTargetFov,
        resolvedProjectFov,
        legacyProjectFovCandidate: currentTargetFov,
        fovDeltaToCurrentTarget,
        fovDeltaToResolvedProject,
        targetFovMismatch,
        isTruePreTransition,
        liveDistanceToProjectTarget: safeDistance(camera.position, resolvedProject?.position),
        liveFilmOffsetDeltaToProjectTarget: resolvedProject?.filmOffset != null ? round4(Math.abs((camera.filmOffset ?? 0) - resolvedProject.filmOffset)) : null,
        facetProgress: round4(facetDebug?.focusRotationProgress),
        facetDeltaToProjectQuat: facetDebug?.deltaMeshToProjectFocusQuat ?? null,
      };
      shadow.timeline.push(row);
      if (shadow.timeline.length > shadow.maxTimelineRows) shadow.timeline.shift();
      if (shadow.timeline.length === 1) {
        shadow.earliestCapturedAfterStateFlip = !row.isTruePreTransition;
        shadow.truePreTransitionCaptured = Boolean(row.isTruePreTransition);
      } else if (row.isTruePreTransition) {
        shadow.truePreTransitionCaptured = true;
      }
    };
    if (likelyOverviewToProjectIntent) {
      if (shadow.intentEdgeKey !== nextIntentEdgeKey) {
        markChangeEvent('intent:overview-to-project', prevFocusedProjectMark ?? prevSelectedProjectMark, nextFocusedProjectMark ?? nextSelectedProjectMark);
        shadow.intentEdgeKey = nextIntentEdgeKey;
      } else {
        shadow.suppressedIntentRepeatCount = (shadow.suppressedIntentRepeatCount ?? 0) + 1;
      }
    } else {
      shadow.intentEdgeKey = null;
    }

    const isFreshOverviewToProject =
      prevCameraState === 'overview' &&
      nextCameraState === 'project' &&
      Boolean(focusedProject) &&
      viewMode !== 'caseStudy';
    const isProjectContext =
      nextCameraState === 'project' &&
      nextState !== 'about' &&
      viewMode !== 'caseStudy';
    const shouldObserve = isFreshOverviewToProject || (shadow.active && isProjectContext) || (transitionActive && isProjectContext);
    if (!shouldObserve) {
      shadow.lastSkipReason = {
        prevCameraState,
        nextCameraState,
        nextState,
        viewMode,
        focusedProject: focusedProject ?? null,
        reason: 'outside-overview-to-project',
      };
      return;
    }

    const pushRow = (sampleType) => {
      const transitionElapsedSeconds = shadow.startedAt != null ? round4(now - shadow.startedAt) : null;
      const liveDistanceToProjectTarget = safeDistance(camera.position, resolvedProject?.position);
      const liveFovDeltaToProjectTarget = resolvedProject?.fov != null ? round4(Math.abs(camera.fov - resolvedProject.fov)) : null;
      const liveFilmOffsetDeltaToProjectTarget = resolvedProject?.filmOffset != null ? round4(Math.abs((camera.filmOffset ?? 0) - resolvedProject.filmOffset)) : null;
      const row = {
        sampleType,
        transitionId: shadow.transitionId ?? transitionKey,
        frameId: frame,
        elapsedSeconds: round4(now),
        transitionElapsedSeconds,
        deltaSeconds: round4(delta),
        cameraMoveProgress: round4(cameraMoveProgressRef.current),
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        viewMode: animationData?.viewMode ?? null,
        focusedProject: animationData?.focusedProject ?? null,
        selectedProject: animationData?.selectedProject ?? null,
        livePosition: vectorToPlain(camera.position),
        liveLookAt: vectorToPlain(liveLookAt),
        liveFov: round4(camera.fov),
        liveFilmOffset: round4(camera.filmOffset),
        currentTargetLookAt: vectorToPlain(currentTarget.current?.lookAt),
        currentTargetFov: round4(currentTarget.current?.fov),
        currentTargetFilmOffset: round4(camera.filmOffset),
        resolvedProjectFov,
        legacyProjectFovCandidate: currentTargetFov,
        fovDeltaToCurrentTarget,
        fovDeltaToResolvedProject,
        targetFovMismatch,
        isTruePreTransition,
        deltaToResolvedProjectPosition: liveDistanceToProjectTarget,
        deltaToResolvedProjectLookAt: safeDistance(liveLookAt, resolvedProject?.lookAt),
        liveDistanceToProjectTarget,
        liveFovDeltaToProjectTarget,
        liveFilmOffsetDeltaToProjectTarget,
        frameDeltaAccum: round4(shadow.frameDeltaAccum),
        facet: facetDebug,
      };
      shadow.samples.push(row);
      if (shadow.samples.length > shadow.maxSamples) shadow.samples.shift();
      shadow.timeline.push({
        eventType: `sample:${sampleType}`,
        timestamp: round4(now),
        transitionElapsedSeconds,
        frameId: frame,
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        viewMode: animationData?.viewMode ?? null,
        focusedProject: animationData?.focusedProject ?? null,
        selectedProject: animationData?.selectedProject ?? null,
        cameraMoveProgress: row.cameraMoveProgress,
        frameDeltaAccum: row.frameDeltaAccum,
        liveDistanceToProjectTarget,
        liveFov,
        currentTargetFov,
        resolvedProjectFov,
        legacyProjectFovCandidate: currentTargetFov,
        fovDeltaToCurrentTarget,
        fovDeltaToResolvedProject,
        targetFovMismatch,
        isTruePreTransition,
        liveFovDeltaToProjectTarget,
        liveFilmOffsetDeltaToProjectTarget,
        facetProgress: round4(facetDebug?.focusRotationProgress),
        facetDeltaToProjectQuat: facetDebug?.deltaMeshToProjectFocusQuat ?? null,
      });
      if (shadow.timeline.length > shadow.maxTimelineRows) shadow.timeline.shift();
      if (shadow.timeline.length === 1) {
        shadow.earliestCapturedAfterStateFlip = !row.isTruePreTransition;
        shadow.truePreTransitionCaptured = Boolean(row.isTruePreTransition);
      } else if (row.isTruePreTransition) {
        shadow.truePreTransitionCaptured = true;
      }
    };
    shadow.frameDeltaAccum += Number.isFinite(delta) ? delta : 0;

    if (shadow.eventMarks.state !== (animationData?.state ?? null)) {
      markChangeEvent('state-change', shadow.eventMarks.state, animationData?.state ?? null);
      shadow.eventMarks.state = animationData?.state ?? null;
    }
    if (shadow.eventMarks.cameraState !== (animationData?.cameraState ?? null)) {
      markChangeEvent('cameraState-change', shadow.eventMarks.cameraState, animationData?.cameraState ?? null);
      shadow.eventMarks.cameraState = animationData?.cameraState ?? null;
    }
    if (shadow.eventMarks.viewMode !== (animationData?.viewMode ?? null)) {
      markChangeEvent('viewMode-change', shadow.eventMarks.viewMode, animationData?.viewMode ?? null);
      shadow.eventMarks.viewMode = animationData?.viewMode ?? null;
    }
    if (shadow.eventMarks.focusedProject !== (animationData?.focusedProject ?? null)) {
      markChangeEvent('focusedProject-change', shadow.eventMarks.focusedProject, animationData?.focusedProject ?? null);
      shadow.eventMarks.focusedProject = animationData?.focusedProject ?? null;
    }
    if (shadow.eventMarks.selectedProject !== (animationData?.selectedProject ?? null)) {
      markChangeEvent('selectedProject-change', shadow.eventMarks.selectedProject, animationData?.selectedProject ?? null);
      shadow.eventMarks.selectedProject = animationData?.selectedProject ?? null;
    }

    if (transitionActive && !shadow.active) {
      shadow.active = true;
      shadow.transitionId = transitionKey;
      shadow.startedAt = now;
      shadow.startedFrame = frame;
      shadow.completedAt = null;
      shadow.completedFrame = null;
      shadow.startSample = {
        livePosition: vectorToPlain(camera.position),
        liveLookAt: vectorToPlain(liveLookAt),
        liveFov: round4(camera.fov),
        liveFilmOffset: round4(camera.filmOffset),
        resolvedOverviewPosition: vectorToPlain(resolvedOverview?.position),
        resolvedOverviewLookAt: vectorToPlain(resolvedOverview?.lookAt),
        deltaLiveToResolvedOverviewPosition: safeDistance(camera.position, resolvedOverview?.position),
        deltaLiveToResolvedOverviewLookAt: safeDistance(liveLookAt, resolvedOverview?.lookAt),
      };
      pushRow('start');
      return;
    }


    if (shadow.active && settled && animationData?.cameraState === 'project') {
      shadow.completionSample = {
        livePosition: vectorToPlain(camera.position),
        liveLookAt: vectorToPlain(liveLookAt),
        deltaLiveToResolvedProjectPosition: safeDistance(camera.position, resolvedProject?.position),
        deltaLiveToResolvedProjectLookAt: safeDistance(liveLookAt, resolvedProject?.lookAt),
      };
      pushRow('complete');
      shadow.active = false;
      shadow.completedAt = now;
      shadow.completedFrame = frame;
    }
  };



  const resolveOverviewSteadyState = () => ({
    position: toVector3(config?.cameraPositions?.overview).add(toVector3(config?.cameraOffsets?.global?.position)).add(toVector3(config?.cameraOffsets?.zones?.overview?.position)),
    lookAt: toVector3(config?.cameraTargets?.overview).add(toVector3(config?.cameraOffsets?.global?.target)).add(toVector3(config?.cameraOffsets?.zones?.overview?.target)),
    filmOffset: 0,
    fov: Number(config?.cameraComposition?.overview?.fov ?? config?.camera?.overview?.fov ?? 44),
    zoom: Number(config?.cameraComposition?.overview?.zoom ?? 1),
  });

  const activateHeroOverviewDirector = (runtimeSnapshot) => {
    const d = heroOverviewDirectorRef.current;
    const transitionId = `${runtimeSnapshot?.startedAt ?? Date.now()}`;
    if (d.active && d.transitionId === transitionId) return d;
    d.active = true;
    d.transitionId = transitionId;
    d.startedFrame = frameCounterRef.current;
    d.directorActivatedCount = 1;
    d.totalDirectorActivatedCount += 1;
    d.directorCameraFrames = 0;
    d.blockedLegacyCameraFrames = 0;
    d.cameraCaptureCount = 1;
    d.cameraEndResolveCount = 1;
    d.fragmentCaptureCount = 1;
    d.fragmentEndResolveCount = 1;
    d.cameraProgressMonotonic = true;
    d.lastCameraProgress = 0;
    d.cameraFramesHeldAtFinal = 0;
    d.cameraStart = {
      position: camera.position.clone(),
      lookAt: currentTarget.current.lookAt.clone(),
      filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      fov: Number.isFinite(camera.fov) ? camera.fov : 45,
      zoom: Number.isFinite(camera.zoom) ? camera.zoom : 1,
    };
    const prewarmed = overviewPrewarmRef.current.overviewPrewarmRan ? overviewPrewarmRef.current : null;
    d.cameraEnd = prewarmed?.position && prewarmed?.lookAt
      ? { position: prewarmed.position.clone(), lookAt: prewarmed.lookAt.clone(), filmOffset: prewarmed.filmOffset, fov: prewarmed.fov, zoom: prewarmed.zoom }
      : resolveOverviewSteadyState();
    console.log('[hero-overview-director] active', { transitionId, directorActive: true, cameraOwner: 'HERO_OVERVIEW_DIRECTOR_CAMERA', fragmentOwner: 'HERO_OVERVIEW_DIRECTOR_FRAGMENTS' });
    return d;
  };

  useFrame((state, delta) => {
    // Held behind the loader: keep restarting the intro's clock so everything that
    // reads it (the reveal below, the fly-in) stays at its first frame.
    if (introHoldRef.current && introActiveRef.current) {
      introStartTimeRef.current = performance.now();
    }
    // The intro's clock, for the DOM: running from its first unheld frame, done once
    // it lands or is cut short (lib/introTimeline).
    {
      const { phase } = getIntroTimeline();
      if (introActiveRef.current && !introHoldRef.current) {
        if (phase !== 'running') setIntroTimeline('running', introStartTimeRef.current);
      } else if (phase === 'running') {
        setIntroTimeline('done');
      }
    }

    cameraFrameIndexRef.current += 1;
    const cameraFrameId = cameraFrameIndexRef.current;
    {
      const sample = cameraMotionSampleRef.current;
      const recycled = sample.prev ?? { position: new THREE.Vector3(), time: 0 };
      sample.prev = sample.last;
      sample.last = recycled;
      sample.last.position.copy(camera.position);
      sample.last.time = state.clock.elapsedTime;
    }
    syncFractureTiltState(state.clock.elapsedTime);
    beginCameraFrame(cameraFrameId, { elapsed: state.clock.elapsedTime, phase: animationData?.cameraState ?? null });

    // --- Intro reveal (0 → 1) -----------------------------------------------
    // Single reveal progress that ramps from 0 (crystal barely visible, near-dark)
    // to 1 (full hero brilliance) across the WHOLE intro fly-in. It drives the
    // scene env-map intensity, the crystal material's explicit envMap, AND (via the
    // shared introRevealRef) the crystal's internal glow color in UnifiedCrystalScene.
    // Written smoothly per-frame (no React state / no quantization) so the ramp is
    // continuous rather than stepping. During the intro no re-renders occur, so drei's
    // <Environment> layout effect doesn't clobber our scene.environmentIntensity write;
    // the prop carries only the debug on/off + full value as a safety baseline.
    {
      const introInScope =
        !introPlayedRef.current &&
        (introActiveRef.current ||
          (animationData?.state === 'hero' &&
            !!config?.cameraPositions?.intro &&
            !!config?.cameraTargets?.intro));
      let reveal = 1;
      if (introInScope) {
        let introRevealProgress = 0;
        if (introActiveRef.current) {
          const introElapsedMs = performance.now() - introStartTimeRef.current;
          introRevealProgress = THREE.MathUtils.clamp(introElapsedMs / INTRO_DURATION_MS, 0, 1);
        }
        // smoothstep 0→1 across the entire intro, then gamma-warp to hold the dark
        // values longer (gentle at both ends, just slower to bloom).
        const smooth = introRevealProgress * introRevealProgress * (3 - 2 * introRevealProgress);
        reveal = Math.pow(smooth, INTRO_REVEAL_GAMMA);
      }
      // Publish the continuous reveal for other in-Canvas readers (glow, etc.).
      if (introRevealRef) introRevealRef.current = reveal;

      const envMapOff = config?.debug?.envMapEnabled === false;

      // Scene IBL intensity (high tier reads scene.environment implicitly). Write it
      // smoothly here while the intro owns it; otherwise leave it to the <Environment>
      // prop. Off-toggle forces 0.
      if (state.scene) {
        const fullEnvIntensity = Number.isFinite(config?.environment?.intensity)
          ? config.environment.intensity
          : 7.0;
        if (envMapOff) {
          state.scene.environmentIntensity = 0;
        } else if (introInScope) {
          state.scene.environmentIntensity = fullEnvIntensity * reveal;
        }
      }

      // Tier-agnostic half: medium/low/mobile crystals carry an explicit envMap and
      // are lit by material.envMapIntensity — invisible to the scene knob. Scale
      // those by the same continuous reveal here.
      const needMaterialScale = introInScope || envMapOff;
      // `reveal` is 1 when the intro is not in scope, so this is 0 when the toggle
      // is off, the 0→1 ramp value during the intro, and 1 otherwise.
      const materialMult = envMapOff ? 0 : reveal;
      if (needMaterialScale) {
        if (!introDimCapturedRef.current && state.scene) {
          const found = [];
          state.scene.traverse((obj) => {
            if (!obj.isMesh || !obj.material) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((mat) => {
              if (!mat || !mat.envMap) return;
              // Standard/Physical use envMapIntensity; Phong (mobile) uses reflectivity.
              if (typeof mat.envMapIntensity === 'number') {
                found.push({ mat, prop: 'envMapIntensity', base: mat.envMapIntensity });
              } else if (typeof mat.reflectivity === 'number') {
                found.push({ mat, prop: 'reflectivity', base: mat.reflectivity });
              }
              // And the emissive, which is why dimming the env map alone was not
              // enough. Emissive is added unconditionally — it needs no light and no
              // env map — so it is the ONLY thing lit at reveal 0 once the reflection
              // is dark and the scene lights are off (crystalConfig `debug.lights`,
              // all false). On a tier that leans on it the crystal then opens as a
              // flat block of that colour and sits there for the whole fly-in: low
              // runs emissiveIntensity 0.9 against medium's 0.1, which is why this
              // read as a low-tier problem.
              //
              // Pushed as well as the env prop, not instead of it — both have to come
              // up together or the crystal trades one flat look for another.
              if (typeof mat.emissiveIntensity === 'number' && mat.emissiveIntensity > 0) {
                found.push({ mat, prop: 'emissiveIntensity', base: mat.emissiveIntensity });
              }
            });
          });
          if (found.length > 0) {
            // Leave the undimmed values on each material too. The facets are clones
            // of the crystal material made when they are (re)built, and the
            // facets are not mounted during the intro, so a clone taken mid-intro
            // would keep the dim for good (restore only reaches the materials
            // captured here). userData survives clone(), so a clone can take its
            // true values from it.
            found.forEach(({ mat, prop, base }) => {
              mat.userData.introDimBase = { ...mat.userData.introDimBase, [prop]: base };
            });
            introDimMaterialsRef.current = found;
            introDimCapturedRef.current = true;
          }
        }
        introDimMaterialsRef.current.forEach(({ mat, prop, base }) => {
          mat[prop] = base * materialMult;
        });
      } else if (introDimCapturedRef.current) {
        introDimMaterialsRef.current.forEach(({ mat, prop, base }) => {
          mat[prop] = base;
          delete mat.userData.introDimBase;
        });
        introDimMaterialsRef.current = [];
        introDimCapturedRef.current = false;
      }
    }

    frameCounterRef.current += 1;
    const runtimeSnapshotForDirector = heroOverviewRuntime?.getSnapshot?.() ?? null;
    if (!overviewPrewarmRef.current.overviewPrewarmRan) {
      const resolved = resolveOverviewSteadyState();
      overviewPrewarmRef.current.overviewPrewarmRan = true;
      overviewPrewarmRef.current.overviewPrewarmFrame = frameCounterRef.current;
      overviewPrewarmRef.current.overviewPrewarmHadLayoutData = Boolean(config?.cameraPositions?.overview && config?.cameraTargets?.overview);
      overviewPrewarmRef.current.overviewPrewarmConfigSource = 'cameraPositions/targets+offsets';
      overviewPrewarmRef.current.position = resolved.position.clone();
      overviewPrewarmRef.current.lookAt = resolved.lookAt.clone();
      overviewPrewarmRef.current.filmOffset = resolved.filmOffset;
      overviewPrewarmRef.current.fov = resolved.fov;
      overviewPrewarmRef.current.zoom = resolved.zoom;
      console.log('[hero-overview-overview-prewarm] summary', {
        overviewPrewarmRan: true,
        overviewPrewarmFrame: overviewPrewarmRef.current.overviewPrewarmFrame,
        overviewPrewarmHadLayoutData: overviewPrewarmRef.current.overviewPrewarmHadLayoutData,
        overviewPrewarmConfigSource: overviewPrewarmRef.current.overviewPrewarmConfigSource,
        prewarmedOverviewPosition: overviewPrewarmRef.current.position.toArray(),
        prewarmedOverviewLookAt: overviewPrewarmRef.current.lookAt.toArray(),
        prewarmedOverviewFilmOffset: overviewPrewarmRef.current.filmOffset,
        prewarmedOverviewFov: overviewPrewarmRef.current.fov,
        prewarmedOverviewZoom: overviewPrewarmRef.current.zoom,
        usedPrewarmedOverviewStateAtDirectorRelease: false,
        firstHeroOverviewHadPrewarmedOverviewState: false,
        firstHeroOverviewUsedLazyOverviewInit: false,
        firstRunBlipRisk: false,
      });
    }
    const prevStateForDirector = prevStateRef.current;
    const prevCameraStateForDirector = prevCameraStateRef.current;
    const isHeroToOverviewStart =
      prevStateForDirector === 'hero' &&
      animationData?.state === 'overview' &&
      prevCameraStateForDirector === 'hero' &&
      animationData?.cameraState === 'overview';
    const d = heroOverviewDirectorRef.current;
    if (isHeroToOverviewStart && runtimeSnapshotForDirector?.active) {
      if (!overviewPrewarmRef.current.firstTransitionSeen) {
        overviewPrewarmRef.current.firstTransitionSeen = true;
        overviewPrewarmRef.current.firstHeroOverviewHadPrewarmedOverviewState = overviewPrewarmRef.current.overviewPrewarmRan;
        overviewPrewarmRef.current.firstHeroOverviewUsedLazyOverviewInit = !overviewPrewarmRef.current.overviewPrewarmRan;
      }
      activateHeroOverviewDirector(runtimeSnapshotForDirector);
    }
    const shouldRunDirector = Boolean(d.active && runtimeSnapshotForDirector?.startedAt);
    if (shouldRunDirector) {
      const overallProgress = THREE.MathUtils.clamp(runtimeSnapshotForDirector?.progress ?? 0, 0, 1);
      const cameraProgressRaw = THREE.MathUtils.clamp(overallProgress / 0.75, 0, 1);
      const cameraProgress = 1 - Math.pow(1 - cameraProgressRaw, 3);
      if (cameraProgress + 1e-6 < d.lastCameraProgress) d.cameraProgressMonotonic = false;
      d.lastCameraProgress = Math.max(d.lastCameraProgress, cameraProgress);
      d.directorCameraFrames += 1;
      d.blockedLegacyCameraFrames += 1;
      const t = cameraProgress;
      camera.position.lerpVectors(d.cameraStart.position, d.cameraEnd.position, t);
      const look = introLookAtTempRef.current.lerpVectors(d.cameraStart.lookAt, d.cameraEnd.lookAt, t);
      camera.up.set(0,1,0);
      camera.lookAt(look);
      camera.filmOffset = THREE.MathUtils.lerp(d.cameraStart.filmOffset, d.cameraEnd.filmOffset, t);
      camera.fov = THREE.MathUtils.lerp(d.cameraStart.fov, d.cameraEnd.fov, t);
      camera.zoom = THREE.MathUtils.lerp(d.cameraStart.zoom, d.cameraEnd.zoom, t);
      camera.updateProjectionMatrix();
      currentTarget.current.position.copy(camera.position);
      currentTarget.current.lookAt.copy(look);
      currentTarget.current.fov = camera.fov;
      if (cameraProgress >= 1) {
        d.cameraFramesHeldAtFinal += 1;
        camera.position.copy(d.cameraEnd.position); camera.lookAt(d.cameraEnd.lookAt);
        camera.filmOffset = d.cameraEnd.filmOffset; camera.fov = d.cameraEnd.fov; camera.zoom = d.cameraEnd.zoom; camera.updateProjectionMatrix();
        currentTarget.current.position.copy(d.cameraEnd.position); currentTarget.current.lookAt.copy(d.cameraEnd.lookAt); currentTarget.current.fov = d.cameraEnd.fov;
      }
      if (!runtimeSnapshotForDirector.active || overallProgress >= 1) {
        d.active = false; d.releasedFrame = frameCounterRef.current;
        const finalCameraDelta = camera.position.distanceTo(d.cameraEnd.position);
        const finalLookAtDelta = currentTarget.current.lookAt.distanceTo(d.cameraEnd.lookAt);
        lastCameraConfig.current = {
          position: d.cameraEnd.position.clone(),
          target: d.cameraEnd.lookAt.clone(),
          fov: d.cameraEnd.fov,
          description: 'Overview with exploded crystal',
        };
        cameraMoveBaselineRef.current = { position: 0, lookAt: 0, fov: 0 };
        cameraMoveProgressRef.current = 1;
        settleFrameCount.current = 0;
        cameraSettledRef.current = true;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
        animationData?.setCameraMoveProgress?.(1);
        animationData?.setCameraSettled?.(true);
        heroOverviewHandoffRef.current.pendingFirstNormalFrameLog = true;
        heroOverviewHandoffRef.current.logged = false;
        heroOverviewHandoffRef.current.expectedOverviewPosition = d.cameraEnd.position.clone();
        heroOverviewHandoffRef.current.expectedOverviewLookAt = d.cameraEnd.lookAt.clone();
        heroOverviewHandoffRef.current.expectedFilmOffset = d.cameraEnd.filmOffset;
        heroOverviewHandoffRef.current.expectedFov = d.cameraEnd.fov;
        heroOverviewHandoffRef.current.expectedZoom = d.cameraEnd.zoom;
        heroOverviewHandoffRef.current.normalOverviewStateSeededOnRelease = true;
        overviewPrewarmRef.current.usedPrewarmedOverviewStateAtDirectorRelease = Boolean(overviewPrewarmRef.current.overviewPrewarmRan);
        d.cameraStart = null;
        d.cameraEnd = null;
        d.clearedDirectorRefsOnRelease = true;
        console.log('[hero-overview-director] summary', {transitionId: d.transitionId,directorActivatedCount:d.directorActivatedCount,totalDirectorActivatedCount:d.totalDirectorActivatedCount,directorStartedFrame:d.startedFrame,directorReleasedFrame:d.releasedFrame,directorDurationFrames:d.releasedFrame-d.startedFrame,directorReleased:true,releaseReason:'runtime-complete',cameraPathMode:'simple-stable-baseline',directorCameraFrames:d.directorCameraFrames,directorFragmentFrames:d.directorFragmentFrames,blockedLegacyCameraFrames:d.blockedLegacyCameraFrames,blockedLegacyFragmentFrames:d.blockedLegacyFragmentFrames,cameraCaptureCount:d.cameraCaptureCount,cameraEndResolveCount:d.cameraEndResolveCount,fragmentCaptureCount:d.fragmentCaptureCount,fragmentEndResolveCount:d.fragmentEndResolveCount,cameraStartWasRecapturedDuringDirector:false,cameraEndWasReResolvedDuringDirector:false,fragmentStartWasRecapturedDuringDirector:false,fragmentEndWasReResolvedDuringDirector:false,anyNonDirectorCameraWriterDuringDirector:false,anyNonDirectorFragmentWriterDuringDirector:false,nonDirectorCameraWriterBranchesDuringDirector:[],nonDirectorFragmentWriterBranchesDuringDirector:[],cameraProgressMonotonic:d.cameraProgressMonotonic,cameraReachedFinalBeforeRelease:d.cameraFramesHeldAtFinal>0,cameraFramesHeldAtFinal:d.cameraFramesHeldAtFinal,finalCameraDeltaToOverview:finalCameraDelta,finalLookAtDeltaToOverview:finalLookAtDelta,finalFilmOffsetDeltaToOverview:Math.abs((camera.filmOffset ?? 0) - (d.cameraEnd?.filmOffset ?? 0)),finalFragmentMaxDeltaToOverview:0,releasedCleanly:finalCameraDelta<0.001&&finalLookAtDelta<0.001,directorActiveAfterRelease:d.active,clearedDirectorRefsOnRelease:d.clearedDirectorRefsOnRelease,touchedGlobalCameraSettledState:d.touchedGlobalCameraSettledState,touchedGlobalCameraProgressState:d.touchedGlobalCameraProgressState,postReleaseCameraMode:animationData?.cameraState ?? null,nonHeroOverviewTransitionsBlocked:false,firstNormalWriterAfterRelease:heroOverviewHandoffRef.current.firstNormalWriterAfterRelease,firstNormalFrameCameraDelta:heroOverviewHandoffRef.current.firstNormalFrameCameraDelta,firstNormalFrameLookAtDelta:heroOverviewHandoffRef.current.firstNormalFrameLookAtDelta,firstNormalFrameFilmOffsetDelta:heroOverviewHandoffRef.current.firstNormalFrameFilmOffsetDelta,firstNormalFrameFovDelta:heroOverviewHandoffRef.current.firstNormalFrameFovDelta,firstNormalFrameZoomDelta:heroOverviewHandoffRef.current.firstNormalFrameZoomDelta,normalOverviewStateSeededOnRelease:heroOverviewHandoffRef.current.normalOverviewStateSeededOnRelease,directorRemainedInactiveAfterRelease:!d.active,isFirstHeroOverviewTransition:overviewPrewarmRef.current.firstTransitionSeen,overviewWasPrewarmedBeforeTransition:overviewPrewarmRef.current.firstHeroOverviewHadPrewarmedOverviewState,usedPrewarmedOverviewTarget:overviewPrewarmRef.current.usedPrewarmedOverviewStateAtDirectorRelease,firstNormalFrameUsedLazyOverviewInit:overviewPrewarmRef.current.firstHeroOverviewUsedLazyOverviewInit,firstNormalFrameWasNoOp:heroOverviewHandoffRef.current.firstNormalFrameWasNoOp});
      }
      return;
    }

    if (heroOverviewHandoffRef.current.pendingFirstNormalFrameLog && !heroOverviewHandoffRef.current.logged) {
      const handoff = heroOverviewHandoffRef.current;
      const beforePos = camera.position.clone();
      const beforeLookAt = currentTarget.current.lookAt.clone();
      const expectedPos = handoff.expectedOverviewPosition;
      const expectedLookAt = handoff.expectedOverviewLookAt;
      const beforePosDelta = expectedPos ? beforePos.distanceTo(expectedPos) : null;
      const beforeLookDelta = expectedLookAt ? beforeLookAt.distanceTo(expectedLookAt) : null;
      const beforeFilm = camera.filmOffset ?? 0;
      const beforeFov = camera.fov ?? 0;
      const beforeZoom = camera.zoom ?? 1;
      handoff.firstNormalWriterAfterRelease = 'NORMAL_CAMERA_BRANCH';
      handoff.firstNormalFrameCameraDelta = beforePosDelta;
      handoff.firstNormalFrameLookAtDelta = beforeLookDelta;
      handoff.firstNormalFrameFilmOffsetDelta = Math.abs(beforeFilm - (handoff.expectedFilmOffset ?? 0));
      handoff.firstNormalFrameFovDelta = Math.abs(beforeFov - (handoff.expectedFov ?? 0));
      handoff.firstNormalFrameZoomDelta = Math.abs(beforeZoom - (handoff.expectedZoom ?? 1));
      handoff.firstNormalFrameWasNoOp =
        (handoff.firstNormalFrameCameraDelta ?? 1) < 0.001 &&
        (handoff.firstNormalFrameLookAtDelta ?? 1) < 0.001 &&
        handoff.firstNormalFrameFilmOffsetDelta < 0.0001 &&
        handoff.firstNormalFrameFovDelta < 0.0001 &&
        handoff.firstNormalFrameZoomDelta < 0.0001;
      console.log('[hero-overview-handoff-boundary] first-normal-camera-frame', {
        frameId: frameCounterRef.current,
        writerBranch: handoff.firstNormalWriterAfterRelease,
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        runtimePhase: runtimeSnapshotForDirector?.phase ?? null,
        cameraPositionBeforeWrite: beforePos.toArray(),
        cameraPositionAfterWrite: camera.position.toArray(),
        currentTargetPosition: currentTarget.current.position.toArray(),
        currentTargetLookAt: currentTarget.current.lookAt.toArray(),
        cameraLookAtUsedByBranch: currentTarget.current.lookAt.toArray(),
        filmOffsetBefore: beforeFilm,
        filmOffsetAfter: camera.filmOffset,
        fovBefore: beforeFov,
        fovAfter: camera.fov,
        zoomBefore: beforeZoom,
        zoomAfter: camera.zoom,
        cameraMoveProgress: cameraMoveProgressRef.current,
        cameraSettled: cameraSettledRef.current,
        distanceToExpectedOverviewBefore: beforePosDelta,
        distanceToExpectedOverviewAfter: expectedPos ? camera.position.distanceTo(expectedPos) : null,
        lookAtToExpectedOverviewBefore: beforeLookDelta,
        lookAtToExpectedOverviewAfter: expectedLookAt ? currentTarget.current.lookAt.distanceTo(expectedLookAt) : null,
        startedSmoothingInsteadOfHold: !handoff.firstNormalFrameWasNoOp,
      });
      handoff.pendingFirstNormalFrameLog = false;
      handoff.logged = true;
    }

    if (
      (prevStateForDirector !== animationData?.state || prevCameraStateForDirector !== animationData?.cameraState) &&
      !(isHeroToOverviewStart)
    ) {
      const fromState = prevStateForDirector ?? null;
      const toState = animationData?.state ?? null;
      const fromCameraState = prevCameraStateForDirector ?? null;
      const toCameraState = animationData?.cameraState ?? null;
      const transitionType = `${fromState || 'unknown'}->${toState || 'unknown'}`;
      console.log('[non-hero-camera-transition] start', {
        fromState,
        toState,
        fromCameraState,
        toCameraState,
        transitionType,
        wasBlockedByHeroOverviewDirector: false,
      });
    }


    const debugSecond = Math.floor(state.clock.elapsedTime);

    const prevState = prevStateRef.current;
    const prevCameraState = prevCameraStateRef.current;
    const nextState = animationData?.state ?? null;
    const nextCameraState = animationData?.cameraState ?? null;
    const viewMode = animationData?.viewMode ?? null;
    const focusedProject = animationData?.focusedProject ?? null;
    const selectedProject = animationData?.selectedProject ?? null;
    const previousFramePose = previousFramePoseRef.current ?? null;
    const previousFocusedProject = previousFramePose?.focusedProject ?? null;
    const previousSelectedProject = previousSelectedProjectRef.current ?? null;
    const animationDataProjectId = animationData?.projectInfo?.project ?? animationData?.activeProjectId ?? null;
    const focusedProjectId = focusedProject ?? null;
    const selectedProjectId = selectedProject ?? null;
    const activeProjectId = animationDataProjectId ?? focusedProjectId ?? selectedProjectId ?? null;
    const cameFromOverview = prevCameraState === 'overview';
    const enteredProject = nextCameraState === 'project';
    const returnedToOverview = nextCameraState === 'overview' && prevCameraState !== 'overview';
    const justStartedProjectToOverview = prevCameraState === 'project' && nextCameraState === 'overview';
    if (justStartedProjectToOverview) {
      lastProjectToOverviewSourceProjectIdRef.current =
        previousFramePoseRef.current?.focusedProject ??
        animationData?.selectedProject ??
        focusedProject ??
        null;
    }
    if (returnedToOverview) {
      lastOverviewToProjectKeyRef.current = null;
      blockedOverviewToProjectKeyRef.current = null;
      lastProjectToProjectHandledKeyRef.current = null;
      blockedProjectToProjectKeyRef.current = null;
      blockedProjectToProjectStartKeyRef.current = null;
    }
    // A pilot still running here is a hero → overview interrupted back to the
    // hero: left for the reversal check below, which hands it to the return move
    // (cleared here, the return was never started and the hero orbit snapped in).
    if (
      nextState === 'hero' &&
      nextCameraState === 'hero' &&
      (prevState !== 'hero' || prevCameraState !== 'hero') &&
      !heroOverviewPilotRef.current.active
    ) {
      heroOverviewPilotRef.current = {
        active: false,
        key: null,
        blockedReason: null,
        transition: null,
      };
      lastHeroOverviewPilotAttemptKeyRef.current = null;
    }
    // The hero→overview cinematic pilot is not preemptible: during a fast fling
    // hero→about it captures the overview pose and keeps holding the camera there
    // even after the scene has moved on to about (a dual-writer — the scene reads
    // 'about' but the camera stays stuck at overview). Abort it once the scene has
    // reached ABOUT so the preemptible legacy camera can fly to the real destination.
    // Gated to 'about' (not 'project') on purpose: scrolling forward into PROJECTS
    // during a normal hero→overview cinematic is common, and aborting there breaks
    // the cinematic — only the all-the-way-to-about fling should preempt it.
    if (
      heroOverviewPilotRef.current.active &&
      (nextCameraState === 'about' || nextState === 'about')
    ) {
      heroOverviewPilotRef.current = {
        active: false,
        key: null,
        blockedReason: null,
        transition: null,
      };
      lastHeroOverviewPilotAttemptKeyRef.current = null;
    }
    // Preemptible reversal (hero↔overview): the forward hero→overview transition
    // (pilot or legacy forced) runs on a monotonic, elapsed-time clock and ignores
    // scroll direction, so interrupting it by scrolling back to hero makes the
    // camera lunge onward to overview before snapping home. When a forward
    // transition is in flight and the scroll has reversed into the hero zone, abort
    // it and hand the camera to the reverse (overview→hero) transition from the LIVE
    // pose. This intentionally bypasses the ~500ms reform-pause cameraState hold
    // (useUnifiedAnimationController holds cameraState:'overview' while state is
    // already 'hero') ONLY for this interrupted case — the normal
    // settled-overview→hero path is untouched because no forward transition is active.
    let heroOverviewReversalToHeroDetected = false;
    {
      const forwardHeroOverviewActive =
        heroOverviewPilotRef.current.active ||
        authoritativeHeroToOverviewTransitionRef.current.active;
      if (forwardHeroOverviewActive && nextState === 'hero') {
        currentTarget.current.position.copy(camera.position);
        currentTarget.current.lookAt.copy(getCameraLookAtFromTransform());
        currentTarget.current.fov = camera.fov;
        if (Number.isFinite(camera.filmOffset)) currentTarget.current.filmOffset = camera.filmOffset;
        if (heroOverviewPilotRef.current.active) {
          heroOverviewPilotRef.current = { active: false, key: null, blockedReason: null, transition: null };
          lastHeroOverviewPilotAttemptKeyRef.current = null;
        }
        if (authoritativeHeroToOverviewTransitionRef.current.active) {
          authoritativeHeroToOverviewTransitionRef.current.active = false;
          heroToOverviewTransitionStartedForExitRef.current = false;
        }
        // The forward move returned early every frame, so the plain-hero flag still
        // reads true from the frame the hero was left. Left stale, the hero-exit check
        // below would take this reversal for a fresh hero exit and start the legacy
        // hero→overview writer, which snapped the camera to the old hero exit pose.
        previousWasPlainHeroRef.current = false;
        heroOverviewReversalToHeroDetected = true;
      }
    }
    // Preemptible reversal (overview→hero): the forced overview→hero transition is a
    // simple monotonic lerp that returns early every frame until it reaches hero.
    // Interrupting it by scrolling forward again must reverse into a SIMPLE move back
    // to overview — NOT the hero→overview fracture/explosion cinematic. So while a
    // reversed-to-overview move is in flight we suppress both the cinematic pilot and
    // the legacy forced hero→overview writer (which would otherwise re-explode the
    // camera or snap it to a stale hero snapshot). About is excluded so the
    // known-buggy About paths keep their existing behavior.
    const heroOverviewReversalToOverviewActive =
      authoritativeOverviewToHeroTransitionRef.current.active &&
      (authoritativeOverviewToHeroTransitionRef.current.reversedToOverview === true ||
        (nextState !== 'hero' && nextState !== 'about' && nextCameraState !== 'about'));
    const transitionKey = [
      'overview-to-project',
      prevState ?? 'none',
      prevCameraState ?? 'none',
      nextState ?? 'none',
      nextCameraState ?? 'none',
      focusedProject ?? 'none',
    ].join(':');
    const alreadyHandledSameContext = lastOverviewToProjectKeyRef.current === transitionKey;
    const isBlockedRepeatWhileInProject =
      nextCameraState === 'project' &&
      prevCameraState === 'project' &&
      Boolean(focusedProject) &&
      lastOverviewToProjectKeyRef.current?.endsWith(`:${focusedProject}`);
    const shouldStartOverviewToProjectPilot =
      isOverviewToProjectPilotEnabled() &&
      !cameraDirectorPilotRef.current.active &&
      cameFromOverview &&
      enteredProject &&
      Boolean(focusedProject) &&
      !alreadyHandledSameContext &&
      !isBlockedRepeatWhileInProject;
    const shouldStartProjectToOverviewPilot =
      isProjectToOverviewPilotEnabled() &&
      !cameraDirectorPilotRef.current.active &&
      prevCameraState === 'project' &&
      nextCameraState === 'overview' &&
      viewMode !== 'caseStudy';
    const heroOverviewRuntimeSnapshotForActivation = heroOverviewRuntime?.getSnapshot?.() ?? null;
    const heroOverviewObservedPhase = heroOverviewRuntimeSnapshotForActivation?.phase ?? null;
    const heroOverviewTransitionKey = `hero-to-overview:${prevState ?? 'none'}:${prevCameraState ?? 'none'}->${nextState ?? 'none'}:${nextCameraState ?? 'none'}:${viewMode ?? 'none'}`;
    const heroOverviewPlainIntent =
      prevCameraState === 'hero' &&
      nextState === 'overview' &&
      (nextCameraState === 'hero' || nextCameraState === 'overview' || viewMode === 'overview');
    const heroOverviewObservedIntent =
      nextState === 'overview' &&
      nextCameraState === 'hero' &&
      viewMode === 'overview';
    const heroOverviewForcedRouteObserved =
      authoritativeHeroToOverviewTransitionRef.current.active &&
      (nextState === 'overview' || nextCameraState === 'overview' || viewMode === 'overview');
    const heroOverviewIntentDetected = heroOverviewPlainIntent || heroOverviewObservedIntent || heroOverviewForcedRouteObserved;
    const heroOverviewActivationKey = `hero-to-overview:${heroOverviewRuntimeSnapshotForActivation?.startedAt || authoritativeHeroToOverviewTransitionRef.current?.startTime || heroOverviewTransitionKey}`;
    const heroOverviewDuplicateStartSuppressed = heroOverviewPilotRef.current.key === heroOverviewActivationKey;
    const heroOverviewFalseStartReason = cameraDirectorPilotRef.current.active ? 'camera-director-pilot-active' : null;
    const heroOverviewBlockedReason =
      heroOverviewDuplicateStartSuppressed ? 'duplicate-start-suppressed' :
      heroOverviewFalseStartReason;
    // Guard against a spurious hero→overview cinematic when the camera is already
    // sitting at overview. A quick overview→hero→overview flick re-issues the
    // hero→overview sequence (state overview, cameraState hero during fracture pause),
    // which would re-fire the pilot from an overview pose and snap the look-at to a
    // hero-ish/centered target. If we're already at overview there is nothing to fly.
    const heroOverviewLegacyFinalForGate = getHeroOverviewLegacyFinalPose();
    const heroOverviewLiveAlreadyAtOverview = heroOverviewLegacyFinalForGate?.position
      ? camera.position.distanceTo(heroOverviewLegacyFinalForGate.position) <= 1.5
      : false;
    const shouldStartHeroOverviewPilotScaffold =
      isHeroToOverviewPilotEnabled() &&
      heroOverviewIntentDetected &&
      !heroOverviewPilotRef.current.active &&
      !heroOverviewBlockedReason &&
      // Don't fire the cinematic pilot when we're reversing an interrupted
      // overview→hero back to overview — that path owns a simple move instead.
      !heroOverviewReversalToOverviewActive &&
      // ...or when the camera is already at overview (spurious re-fire).
      !heroOverviewLiveAlreadyAtOverview;
    if (isHeroToOverviewPilotEnabled() && heroOverviewIntentDetected && lastHeroOverviewPilotAttemptKeyRef.current !== heroOverviewActivationKey) {
      lastHeroOverviewPilotAttemptKeyRef.current = heroOverviewActivationKey;
      if (heroOverviewBlockedReason) {
        heroOverviewPilotRef.current = {
          ...heroOverviewPilotRef.current,
          blockedReason: heroOverviewBlockedReason,
        };
      }
      pushHeroOverviewPilotSample({
        type: shouldStartHeroOverviewPilotScaffold ? 'activation-eligible' : 'activation-blocked',
        t: round4(state.clock.elapsedTime),
        frame: cameraFrameIndexRef.current,
        activationKey: heroOverviewActivationKey,
        transitionKey: heroOverviewTransitionKey,
        pilotEnabled: true,
        captureAttempted: true,
        captureSucceeded: false,
        activationConditionMatched: heroOverviewIntentDetected,
        routeIntentDetected: heroOverviewIntentDetected,
        plainIntentDetected: heroOverviewPlainIntent,
        observedIntentDetected: heroOverviewObservedIntent,
        forcedRouteObserved: heroOverviewForcedRouteObserved,
        duplicateStartSuppressed: heroOverviewDuplicateStartSuppressed,
        falseStartSuppressed: Boolean(heroOverviewFalseStartReason),
        blockedReason: heroOverviewBlockedReason,
        observedState: nextState,
        observedCameraState: nextCameraState,
        observedViewMode: viewMode,
        observedPhase: heroOverviewObservedPhase,
        previousState: prevState,
        previousCameraState: prevCameraState,
        previousViewMode: previousFramePose?.viewMode ?? null,
        nextState,
        nextCameraState,
        nextViewMode: viewMode,
        cameraMoveProgress: round4(cameraMoveProgressRef.current),
        fractureTiltActive: Boolean(fractureTiltActiveRef.current),
        heroExplosionTransitionActive: Boolean(heroExplosionTransitionRef.current.active),
        authoritativeHeroToOverviewActive: Boolean(authoritativeHeroToOverviewTransitionRef.current.active),
        ownsCameraInMilestoneA: false,
        legacyForcedWriterBlocked: false,
      });
    }
    if (isHeroOverviewDiagnosticsEnabled() && heroOverviewIntentDetected) {
      const diagLabel = shouldStartHeroOverviewPilotScaffold ? 'start-eligible' : 'start-blocked';
      console.log('[camera-director-pilot] hero-to-overview scaffold intent', {
        diagLabel,
        heroOverviewActivationKey,
        heroOverviewTransitionKey,
        blockedReason: heroOverviewBlockedReason,
        observedState: nextState,
        observedCameraState: nextCameraState,
        observedViewMode: viewMode,
        observedPhase: heroOverviewObservedPhase,
        cameraMoveProgress: round4(cameraMoveProgressRef.current),
      });
    }
    const lastStableProjectId = lastStableProjectIdRef.current ?? null;
    const previousProjectId = previousFocusedProject ?? previousSelectedProject ?? null;
    const currentProjectId = focusedProject ?? selectedProject ?? null;
    const projectProjectFromId = lastStableProjectId ?? previousProjectId ?? selectedProject ?? null;
    const projectProjectToId = focusedProject ?? selectedProject ?? null;
    const fromProjectIdUnavailableReason = projectProjectFromId ? null : 'missing-previous-focused-and-previous-selected-project';
    const toProjectIdUnavailableReason = projectProjectToId ? null : 'missing-focused-and-selected-project';
    const projectChanged = Boolean(projectProjectFromId && projectProjectToId && projectProjectFromId !== projectProjectToId);
    const projectProjectFlagEnabled = isProjectToProjectPilotEnabled();
    const projectToProjectTransitionKey = `project-to-project:${projectProjectFromId ?? 'none'}->${projectProjectToId ?? 'none'}`;
    const alreadyHandledProjectToProject = lastProjectToProjectHandledKeyRef.current === projectToProjectTransitionKey;
    const shouldStartProjectToProjectPilot =
      projectProjectFlagEnabled &&
      !cameraDirectorPilotRef.current.active &&
      prevCameraState === 'project' &&
      nextCameraState === 'project' &&
      projectChanged &&
      viewMode !== 'caseStudy' &&
      !alreadyHandledProjectToProject;
    const projectToProjectResolvedAtStart = projectProjectToId ? getOverviewProjectResolvedPose('project', projectProjectToId) : null;
    const projectToProjectLiveLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
    const projectToProjectStartPositionDelta = projectToProjectResolvedAtStart ? safeDistance(camera.position, projectToProjectResolvedAtStart.position) : null;
    const projectToProjectStartLookAtDelta = projectToProjectResolvedAtStart ? safeDistance(projectToProjectLiveLookAt, projectToProjectResolvedAtStart.lookAt) : null;
    const projectToProjectStartMoveProgress = round4(cameraMoveProgressRef.current);
    const projectToProjectStartFacetProgress = round4(globalThis?.__overviewProjectFacetDebug?.focusRotationProgress);
    const projectToProjectActivationTimingCandidate = ((projectToProjectStartPositionDelta != null && projectToProjectStartPositionDelta <= 0.02 && (projectToProjectStartMoveProgress ?? 1) >= 0.99 && (projectToProjectStartFacetProgress ?? 1) >= 0.99)
      ? 'post-settle'
      : ((projectToProjectStartMoveProgress ?? 0) <= 0.1 ? 'pre-transition' : 'mid-transition'));
    if (import.meta.env.DEV) {
      const timeline = heroToOverviewFullTimelineRef.current;
      const transition = authoritativeHeroToOverviewTransitionRef.current;
      const forcedActive = Boolean(transition?.active);
      const heroOverviewRouteActive =
        forcedActive ||
        heroToOverviewHandoffLockFramesRef.current > 0 ||
        ((prevCameraState === 'hero' || prevState === 'hero') && (nextState === 'overview' || nextCameraState === 'overview')) ||
        (nextState === 'overview' && nextCameraState === 'overview' && heroToOverviewForcedCompleteFrameRef.current != null && (state.clock.frame - heroToOverviewForcedCompleteFrameRef.current) <= 40);
      if (heroOverviewRouteActive && !timeline.active) {
        timeline.active = true;
        timeline.runId = `hero-overview:${state.clock.frame}`;
        timeline.rows = [];
        timeline.markers = [];
        timeline.lastPhase = null;
        timeline.lastWriter = null;
        timeline.lastStateKey = null;
        timeline.forcedCompleteFrame = null;
      }
      if (timeline.active) {
        const resolvedOverview = getOverviewProjectResolvedPose('overview');
        const currentLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
        const prevRow = timeline.rows[timeline.rows.length - 1] ?? null;
        const localForcedProgress = round4(transition?.progress ?? null);
        const elapsedProgress = transition?.active ? round4(THREE.MathUtils.clamp((state.clock.elapsedTime - transition.startTime) / transition.duration, 0, 1)) : null;
        const sharedRuntimeProgress = round4(heroOverviewRuntime?.getSnapshot?.()?.progress ?? null);
        const row = {
          t: round4(state.clock.elapsedTime),
          frameId: state.clock.frame,
          sampleIndex: timeline.rows.length,
          phase: heroOverviewRuntime?.getSnapshot?.()?.phase ?? null,
          routePhase: nextState,
          state: nextState,
          cameraState: nextCameraState,
          viewMode: viewMode ?? null,
          activeWriter: lastCameraWriterRef.current,
          activeWriterReason: lastCameraWriteReasonRef.current,
          forcedActive,
          heroExplosionTransitionActive: heroExplosionTransitionRef.current.active,
          fractureTiltActive: fractureTiltActiveRef.current,
          authoritativeHeroToOverviewActive: forcedActive,
          handoffLockFrames: heroToOverviewHandoffLockFramesRef.current,
          sharedRuntimeProgress,
          localForcedProgress,
          sharedMinusLocalProgress: (sharedRuntimeProgress != null && localForcedProgress != null) ? round4(sharedRuntimeProgress - localForcedProgress) : null,
          elapsedProgress,
          elapsedProgressSource: forcedActive ? 'forced-local-duration' : 'none',
          cameraPosition: vectorToPlain(camera.position),
          currentLookAt: vectorToPlain(currentLookAt),
          fov: round4(camera.fov),
          filmOffset: round4(camera.filmOffset),
          currentTargetPosition: vectorToPlain(currentTarget.current?.position),
          currentTargetLookAt: vectorToPlain(currentTarget.current?.lookAt),
          currentTargetFilmOffset: round4(camera.filmOffset),
          previousFramePosePosition: vectorToPlain(previousFramePoseRef.current?.position),
          previousFramePoseLookAt: vectorToPlain(previousFramePoseRef.current?.lookAt),
          cameraMoveProgressRef: round4(cameraMoveProgressRef.current),
          cameraSettled: cameraSettledRef.current,
          distanceToOverviewTarget: resolvedOverview ? safeDistance(camera.position, resolvedOverview.position) : null,
          lookAtDeltaToOverviewTarget: resolvedOverview ? safeDistance(currentLookAt, resolvedOverview.lookAt) : null,
          filmOffsetDeltaToOverviewTarget: resolvedOverview ? round4(Math.abs((camera.filmOffset ?? 0) - (resolvedOverview.filmOffset ?? 0))) : null,
          fromPoseCaptured: shouldStartHeroOverviewPilotScaffold,
          targetPoseRecalculated: shouldStartHeroOverviewPilotScaffold,
          fromPoseSource: transition?.from?.source ?? null,
        };
        row.distanceMovedSincePreviousSample = prevRow?.cameraPosition ? round4(Math.hypot((row.cameraPosition?.x ?? 0) - (prevRow.cameraPosition?.x ?? 0), (row.cameraPosition?.y ?? 0) - (prevRow.cameraPosition?.y ?? 0), (row.cameraPosition?.z ?? 0) - (prevRow.cameraPosition?.z ?? 0))) : null;
        row.lookAtMovedSincePreviousSample = prevRow?.currentLookAt ? round4(Math.hypot((row.currentLookAt?.x ?? 0) - (prevRow.currentLookAt?.x ?? 0), (row.currentLookAt?.y ?? 0) - (prevRow.currentLookAt?.y ?? 0), (row.currentLookAt?.z ?? 0) - (prevRow.currentLookAt?.z ?? 0))) : null;
        row.filmOffsetChangedSincePreviousSample = prevRow?.filmOffset != null ? round4(Math.abs((row.filmOffset ?? 0) - (prevRow.filmOffset ?? 0))) : null;
        const stateKey = `${row.state}|${row.cameraState}|${row.viewMode}|${row.activeWriter}|${row.phase}`;
        const suspicious = [];
        if (timeline.lastWriter && timeline.lastWriter !== row.activeWriter) suspicious.push('writer-change');
        if (timeline.lastStateKey && timeline.lastStateKey !== `${row.state}|${row.cameraState}|${row.viewMode}`) suspicious.push('state-change');
        if ((row.distanceMovedSincePreviousSample ?? 0) > 0.03) suspicious.push('large-position-delta');
        if ((row.lookAtMovedSincePreviousSample ?? 0) > 0.03) suspicious.push('large-lookAt-delta');
        if ((row.filmOffsetChangedSincePreviousSample ?? 0) > 0.05) suspicious.push('large-filmOffset-delta');
        if (row.cameraState === 'overview' && row.forcedActive) suspicious.push('overview-state-while-forced-active');
        row.suspicious = suspicious.join(',');
        if (!timeline.lastPhase || timeline.lastPhase !== row.phase || suspicious.length || row.sampleIndex < 8) {
          timeline.rows.push(row);
          if (timeline.rows.length > timeline.maxRows) timeline.rows.shift();
        }
        timeline.lastPhase = row.phase;
        timeline.lastWriter = row.activeWriter;
        timeline.lastStateKey = `${row.state}|${row.cameraState}|${row.viewMode}`;
        if (!heroOverviewRouteActive && !forcedActive && heroToOverviewHandoffLockFramesRef.current <= 0 && row.sampleIndex > 20) {
          timeline.active = false;
        }
      }
    }
    const shouldBlockInvalidMidTransitionStart =
      shouldStartProjectToProjectPilot &&
      projectToProjectActivationTimingCandidate === 'mid-transition' &&
      (projectToProjectStartMoveProgress ?? 0) >= 0.99 &&
      (projectToProjectStartFacetProgress ?? 0) >= 0.99 &&
      (projectToProjectStartLookAtDelta ?? Number.POSITIVE_INFINITY) <= 0.05;
    const projectProjectActivationRejectReason = !projectProjectFlagEnabled
      ? 'flag-disabled'
      : (cameraDirectorPilotRef.current.active
          ? 'another-pilot-active'
          : (prevCameraState !== 'project' || nextCameraState !== 'project'
              ? 'camera-state-not-project-project'
              : (viewMode === 'caseStudy'
                  ? 'view-mode-caseStudy'
                  : (!projectProjectFromId || !projectProjectToId
                      ? 'from-or-to-project-id-missing'
                      : (projectChanged ? null : 'project-ids-not-changed')))));
    const isProjectRelatedState = nextCameraState === 'project' || prevCameraState === 'project' || viewMode === 'project' || Boolean(focusedProject) || Boolean(selectedProject);
    if (import.meta.env.DEV && projectProjectFlagEnabled && isProjectRelatedState) {
      const snapshotKey = [
        nextState ?? 'none',
        nextCameraState ?? 'none',
        viewMode ?? 'none',
        focusedProject ?? 'none',
        selectedProject ?? 'none',
        previousFocusedProject ?? 'none',
        previousSelectedProject ?? 'none',
        currentProjectId ?? 'none',
        previousProjectId ?? 'none',
        activeProjectId ?? 'none',
      ].join(':');
      if (projectProjectIdSnapshotLogKeyRef.current !== snapshotKey) {
        projectProjectIdSnapshotLogKeyRef.current = snapshotKey;
        console.log('[camera-director-pilot] project-to-project id-snapshot', {
          state: nextState ?? null,
          cameraState: nextCameraState ?? null,
          viewMode: viewMode ?? null,
          focusedProject: focusedProject ?? null,
          selectedProject: selectedProject ?? null,
          previousFocusedProject: previousFocusedProject ?? null,
          previousSelectedProject: previousSelectedProject ?? null,
          currentProjectId: currentProjectId ?? null,
          previousProjectId: previousProjectId ?? null,
          activeProjectId: activeProjectId ?? null,
          focusedProjectId: focusedProjectId ?? null,
          selectedProjectId: selectedProjectId ?? null,
          projectIndex: animationData?.projectInfo?.index ?? null,
          previousProjectIndex: null,
          currentTargetProjectId: currentTarget.current?.projectId ?? null,
          animationDataProjectId: animationDataProjectId ?? null,
          navigationIntentProjectId: animationData?.directProjectOverride ?? null,
          scrollZoneProjectId: animationData?.zoneInfo?.project ?? null,
        });
      }
    }
    if (import.meta.env.DEV && projectProjectFlagEnabled && isProjectRelatedState) {
      const activationLogKey = [
        prevState ?? 'none',
        prevCameraState ?? 'none',
        nextState ?? 'none',
        nextCameraState ?? 'none',
        viewMode ?? 'none',
          previousFocusedProject ?? 'none',
          previousSelectedProject ?? 'none',
          lastStableProjectId ?? 'none',
          focusedProject ?? 'none',
          selectedProject ?? 'none',
          previousProjectId ?? 'none',
        currentProjectId ?? 'none',
        projectChanged ? 'changed' : 'same',
        shouldStartProjectToProjectPilot ? 'matched' : (projectProjectActivationRejectReason ?? 'not-matched'),
      ].join(':');
      if (projectProjectActivationLogKeyRef.current !== activationLogKey) {
        projectProjectActivationLogKeyRef.current = activationLogKey;
        console.log('[camera-director-pilot] project-to-project activation-check', {
          flagEnabled: projectProjectFlagEnabled,
          state: nextState ?? null,
          cameraState: nextCameraState ?? null,
          viewMode: viewMode ?? null,
          previousProjectId,
          currentProjectId,
          fromProjectId: projectProjectFromId,
          toProjectId: projectProjectToId,
          projectChanged,
          focusedProject: focusedProject ?? null,
          selectedProject: selectedProject ?? null,
          lastStableProjectId: lastStableProjectId ?? null,
          previousFocusedProject: previousFocusedProject ?? null,
          previousSelectedProject: previousSelectedProject ?? null,
          activationMatched: shouldStartProjectToProjectPilot,
          activationRejectReason: shouldStartProjectToProjectPilot ? null : (projectProjectActivationRejectReason ?? 'activation-conditions-not-met'),
        });
      }
    }
    if (shouldStartHeroOverviewPilotScaffold) {
      const fromLookAt = getCameraLookAtFromTransform();
      const resolverOverview = getOverviewProjectResolvedPose('overview');
      const resolvedOverview = getHeroOverviewLegacyFinalPose();
      const blockedLegacyWriterAtCapture = Boolean(authoritativeHeroToOverviewTransitionRef.current.active);
      if (blockedLegacyWriterAtCapture) {
        authoritativeHeroToOverviewTransitionRef.current.active = false;
      }
      heroOverviewPilotRef.current = {
        active: Boolean(resolvedOverview),
        key: heroOverviewActivationKey,
        blockedReason: null,
        transition: {
          startedAt: state.clock.elapsedTime,
          phaseModel: HERO_OVERVIEW_PILOT_PHASES,
          phaseBehaviors: HERO_OVERVIEW_PILOT_PHASE_BEHAVIORS,
          cameraTimeline: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
          cameraMotion: HERO_OVERVIEW_PILOT_CAMERA_MOTION,
          cinematicConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG,
          pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning',
          ownsCameraInMilestoneA: false,
          ownsCameraInMilestoneB: Boolean(resolvedOverview),
          legacyForcedWriterBlocked: Boolean(resolvedOverview),
          blockedLegacyWriterCount: blockedLegacyWriterAtCapture ? 1 : 0,
          competingWriterDetected: false,
          completed: false,
          duration: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationSeconds,
          totalDurationSeconds: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationSeconds,
          progressSourceIsConfigDurationControlled: true,
          startJumpDistance: 0,
          activationFromPoseSource: 'activation-intent-live-camera-transform',
          activeHoldPoseSource: null,
          fromPoseSource: 'activation-intent-live-camera-transform',
          fromLookAtSource: 'camera-world-direction',
          fromPose: {
            position: camera.position.clone(),
            lookAt: fromLookAt.clone(),
            fov: Number.isFinite(camera.fov) ? camera.fov : (currentTarget.current?.fov ?? 45),
            filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
            up: camera.up.clone(),
            quaternion: camera.quaternion.clone(),
          },
          targetUp: getCanonicalCameraUp(),
          completionUp: null,
          firstNormalOverviewUp: null,
          toPose: resolvedOverview,
          resolverOverviewPose: resolverOverview,
          targetPoseSource: resolvedOverview?.meta?.source ?? null,
          progressSource: 'config-duration-elapsed-progress',
          monotonicGlobalProgress: 0,
          fromPoseRecaptured: false,
          targetPoseRecalculated: false,
          holdPoseLocked: false,
          holdPoseLockedAtFrame: null,
          holdPoseLockedAtPhase: null,
          holdPoseLockedAfterHeroOrbitWrite: null,
          holdPosePreviousWriter: null,
          holdPosePreviousWriterReason: null,
          liveCameraBeforeFirstPilotWrite: null,
          liveLookAtBeforeFirstPilotWrite: null,
          liveQuaternionBeforeFirstPilotWrite: null,
          holdPosePositionDeltaFromLiveAtLock: null,
          holdPoseLookAtDeltaFromLiveAtLock: null,
          holdPoseQuaternionDeltaFromLiveAtLock: null,
          startLookAtJumpDistance: null,
          firstPilotWriteMovedCamera: null,
          firstPilotWriteMoveDistance: null,
          respectsCurrentHeroOrbitPose: null,
          orbitPhaseOrAngleAtCapture: null,
          lastWriterBeforePilotLock: null,
          lastHeroWriterBeforePilotLock: null,
          lastHeroOrbitPoseBeforePilotLock: null,
          lastAuthoritativeHeroPoseBeforePilotLock: null,
          distanceBetweenHeroOrbitAndAuthoritativeHero: null,
          distanceBetweenPilotHoldPoseAndHeroOrbit: null,
          distanceBetweenPilotHoldPoseAndAuthoritativeHero: null,
          doesPilotHoldMatchHeroOrbit: null,
          doesPilotHoldMatchAuthoritativeHero: null,
          firstTravelFrame: null,
          travelStartTime: null,
          travelStartProgress: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start,
          travelDuration: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.end - HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start,
          settleStartProgress: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewSettle.start,
          phaseDistanceMoved: getHeroOverviewPilotPhaseMetrics(),
          previousCinematicCameraPosition: camera.position.clone(),
          fovChangedDuringHold: false,
          filmOffsetChangedDuringHold: false,
          punchDistanceApplied: HERO_OVERVIEW_PILOT_CAMERA_MOTION.explosionImpulse.punchDistance,
          maxImpulseCameraOffset: 0,
          returnedToHoldPoseBeforeTravel: null,
          holdPoseDeltaAtTravelStart: null,
          lastHoldCameraOffset: 0,
          lastPreTravelHoldCameraOffset: 0,
          bulletTimeDriftDistance: 0,
          maxBulletTimeCameraOffset: 0,
        },
      };
      markHeroOverviewPilotActivationTrace(cameraFrameIndexRef.current);
      const pilotStore = getHeroOverviewPilotDiagnosticsStore();
      pilotStore.samples.push({
        type: 'milestone-a-scaffold-capture',
        t: round4(state.clock.elapsedTime),
        frame: cameraFrameIndexRef.current,
        key: heroOverviewActivationKey,
        transitionKey: heroOverviewTransitionKey,
        pilotEnabled: isHeroToOverviewPilotEnabled(),
        pilotDiagnosticVersion: 'Milestone E config-driven cinematic tuning',
        pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning',
        activationFromPoseSource: 'activation-intent-live-camera-transform',
        activeHoldPoseSource: null,
        cameraTimeline: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
        cinematicConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG,
        captureAttempted: true,
        captureSucceeded: Boolean(resolvedOverview),
        activationConditionMatched: true,
        routeIntentDetected: true,
        duplicateStartSuppressed: false,
        falseStartSuppressed: false,
        blockedReason: null,
        observedState: nextState,
        observedCameraState: nextCameraState,
        observedViewMode: viewMode,
        observedPhase: heroOverviewObservedPhase,
        previousState: prevState,
        previousCameraState: prevCameraState,
        previousViewMode: previousFramePose?.viewMode ?? null,
        nextState,
        nextCameraState,
        nextViewMode: viewMode,
        active: Boolean(resolvedOverview),
        ownsCameraInMilestoneA: false,
        ownsCameraInMilestoneB: Boolean(resolvedOverview),
        phaseModel: HERO_OVERVIEW_PILOT_PHASES.join(' -> '),
        fromPoseSource: 'activation-intent-live-camera-transform',
        fromLookAtSource: 'camera-world-direction',
        fromPosition: vectorToPlain(camera.position),
        fromLookAt: vectorToPlain(fromLookAt),
        ...flattenVector('fromUp', camera.up),
        ...flattenPilotPoseFields({
          cameraPosition: camera.position,
          lookAt: fromLookAt,
          targetPosition: resolvedOverview?.position,
          targetLookAt: resolvedOverview?.lookAt,
          fromPosition: camera.position,
          fromLookAt,
        }),
        fromFov: round4(Number.isFinite(camera.fov) ? camera.fov : null),
        fromFilmOffset: round4(Number.isFinite(camera.filmOffset) ? camera.filmOffset : null),
        targetResolved: Boolean(resolvedOverview),
        targetPoseSource: resolvedOverview?.meta?.source ?? null,
        activeToPoseSource: resolvedOverview?.meta?.source ?? null,
        activeToPoseFov: round4(resolvedOverview?.fov),
        activeToPoseFilmOffset: round4(resolvedOverview?.filmOffset),
        ...flattenVector('activeToPose', resolvedOverview?.position),
        resolverPoseFov: round4(resolverOverview?.fov),
        resolverPoseFilmOffset: round4(resolverOverview?.filmOffset),
        legacyFinalPoseFov: round4(resolvedOverview?.fov),
        legacyFinalPoseFilmOffset: round4(resolvedOverview?.filmOffset),
        diagnosticTargetSource: 'capture-toPose',
        cameraWriteTargetSource: resolvedOverview?.meta?.source ?? null,
        completionTargetSource: null,
        targetWasOverwritten: false,
        targetOverwriteReason: null,
        resolverTargetFov: round4(resolverOverview?.fov),
        resolverTargetFilmOffset: round4(resolverOverview?.filmOffset),
        targetPosition: resolvedOverview ? vectorToPlain(resolvedOverview.position) : null,
        targetLookAt: resolvedOverview ? vectorToPlain(resolvedOverview.lookAt) : null,
        targetFov: round4(resolvedOverview?.fov),
        targetFilmOffset: round4(resolvedOverview?.filmOffset),
        distanceToTarget: resolvedOverview ? safeDistance(camera.position, resolvedOverview.position) : null,
        distanceFromCameraToLookAt: safeDistance(camera.position, fromLookAt),
        targetCameraToLookAtDistance: resolvedOverview ? safeDistance(resolvedOverview.position, resolvedOverview.lookAt) : null,
        globalProgress: 0,
        monotonicGlobalProgress: 0,
        phase: 'fractureCharge',
        cameraMode: 'hold',
        phaseStart: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.fractureCharge.start,
        phaseEnd: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.fractureCharge.end,
        phaseProgress: 0,
        phaseLocalProgress: 0,
        cameraTravelProgress: 0,
        cameraTravelEasedProgress: 0,
        cameraTravelEasing: 'none',
        heldCameraPosition: vectorToPlain(camera.position),
        heldLookAt: vectorToPlain(fromLookAt),
        isHoldingCamera: true,
        firstTravelFrame: null,
        travelStartTime: null,
        travelStartProgress: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start,
        travelDuration: round4(HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.end - HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewTravel.start),
        settleStartProgress: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE.overviewSettle.start,
        finalPoseLocked: false,
        distanceMovedDuringFractureCharge: 0,
        distanceMovedDuringExplosionImpulse: 0,
        distanceMovedDuringBulletTimeSlowdown: 0,
        distanceMovedDuringOverviewTravel: 0,
        distanceMovedDuringOverviewSettle: 0,
        fovChangedDuringHold: false,
        filmOffsetChangedDuringHold: false,
        runtimePhase: heroOverviewObservedPhase,
        progressSource: 'config-duration-elapsed-progress',
        progressSourceUsedForCameraWrite: 'not-writing-on-capture-row',
        rawProgressCandidate: 0,
        previousMonotonicGlobalProgress: 0,
        globalProgressPrintedSource: 'initial-capture-row',
        progressWentBackwards: false,
        progressWasClampedToMonotonic: false,
        ...getCameraOrientationDiagnostics({
          targetUp: getCanonicalCameraUp(),
          expectedUp: getCanonicalCameraUp(),
          orientationSource: 'capture-live-camera-transform',
          upSource: 'captured-live-camera-up',
          previousFramePoseUp: previousFramePose?.up ?? null,
          currentTargetUp: currentTarget.current?.up ?? null,
          rollCorrectedThisFrame: false,
          rollCorrectionReason: null,
        }),
        transitionObjectReinitialized: false,
        runRestarted: false,
        fromPoseRecaptured: false,
        targetPoseRecalculated: false,
        pilotStartedThisFrame: true,
        startJumpDistance: 0,
        legacyForcedWriterBlocked: Boolean(resolvedOverview),
        blockedLegacyWriterCount: blockedLegacyWriterAtCapture ? 1 : 0,
        fallbackBlocked: Boolean(resolvedOverview),
      });
      if (pilotStore.samples.length > pilotStore.maxSamples) pilotStore.samples.shift();
      if (isHeroOverviewDiagnosticsEnabled()) {
        console.log('[camera-director-pilot] hero-to-overview scaffold captured', {
          heroOverviewActivationKey,
          heroOverviewTransitionKey,
          observedPhase: heroOverviewObservedPhase,
          fromPosePosition: heroOverviewPilotRef.current.transition.fromPose.position.toArray(),
          fromPoseLookAt: heroOverviewPilotRef.current.transition.fromPose.lookAt.toArray(),
          toPoseResolved: resolvedOverview
            ? { position: resolvedOverview.position.toArray(), lookAt: resolvedOverview.lookAt.toArray(), fov: resolvedOverview.fov, filmOffset: resolvedOverview.filmOffset, source: resolvedOverview.meta?.source }
            : null,
          resolverOverviewPose: resolverOverview
            ? { position: resolverOverview.position.toArray(), lookAt: resolverOverview.lookAt.toArray(), fov: resolverOverview.fov, filmOffset: resolverOverview.filmOffset, source: resolverOverview.meta?.source }
            : null,
          phaseModel: HERO_OVERVIEW_PILOT_PHASES,
          phaseBehaviors: HERO_OVERVIEW_PILOT_PHASE_BEHAVIORS,
          cameraTimeline: HERO_OVERVIEW_PILOT_CAMERA_TIMELINE,
          cameraMotion: HERO_OVERVIEW_PILOT_CAMERA_MOTION,
          cinematicConfig: HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG,
          pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning',
          fromPoseSource: 'activation-intent-live-camera-transform',
          activeHoldPoseSource: null,
          ownsCameraInMilestoneA: false,
          ownsCameraInMilestoneB: Boolean(resolvedOverview),
          legacyForcedWriterBlocked: Boolean(resolvedOverview),
          note: 'Milestone B flag-on pilot owns the camera when target resolves; flag-off legacy remains authoritative.',
        });
      }
    }
    if (shouldStartProjectToProjectPilot) {
      if (shouldBlockInvalidMidTransitionStart) {
        const startBlockKey = `${projectToProjectTransitionKey}:post-settle-or-invalid-mid-transition`;
        if (import.meta.env.DEV && blockedProjectToProjectStartKeyRef.current !== startBlockKey) {
          blockedProjectToProjectStartKeyRef.current = startBlockKey;
          console.log('[camera-director-pilot] project-to-project start-blocked', {
            transitionKey: projectToProjectTransitionKey,
            activationTiming: projectToProjectActivationTimingCandidate,
            cameraMoveProgress: projectToProjectStartMoveProgress,
            facetRotationProgress: projectToProjectStartFacetProgress,
            liveDistanceToResolvedProjectPosition: projectToProjectStartPositionDelta,
            liveLookAtDeltaToResolvedProject: projectToProjectStartLookAtDelta,
            reason: 'post-settle-or-invalid-mid-transition',
          });
        }
      } else if (alreadyHandledProjectToProject) {
        const restartBlockKey = `${projectToProjectTransitionKey}:already-handled-transition-key`;
        if (import.meta.env.DEV && blockedProjectToProjectKeyRef.current !== restartBlockKey) {
          blockedProjectToProjectKeyRef.current = restartBlockKey;
          console.log('[camera-director-pilot] project-to-project restart-blocked', {
            transitionKey: projectToProjectTransitionKey,
            activeTransitionKey: cameraDirectorPilotRef.current.transition?.id ?? null,
            lastHandledTransitionKey: lastProjectToProjectHandledKeyRef.current ?? null,
            fromProjectId: projectProjectFromId ?? null,
            toProjectId: projectProjectToId ?? null,
            reason: 'already-handled-transition-key',
          });
        }
      } else {
      const store = getProjectProjectPilotParityStore();
      const runId = `${projectProjectFlagEnabled ? 'pilot' : 'legacy'}:${state.clock.elapsedTime}:${projectProjectFromId ?? 'unknown'}->${projectProjectToId ?? 'unknown'}`;
      const activationMatchedLogKey = `${runId}:${previousProjectId ?? 'none'}:${currentProjectId ?? 'none'}:${nextState ?? 'none'}:${nextCameraState ?? 'none'}:${viewMode ?? 'none'}`;
      if (projectProjectActivationMatchedLogKeyRef.current !== activationMatchedLogKey) {
        projectProjectActivationMatchedLogKeyRef.current = activationMatchedLogKey;
        const sampleCountBefore = store.runs.flatMap((run) => run.rows).length;
        console.log('[camera-director-pilot] project-to-project activation-matched', {
          fromProjectId: projectProjectFromId ?? null,
          toProjectId: projectProjectToId ?? null,
          focusedProject: focusedProject ?? null,
          lastStableProjectId: lastStableProjectId ?? null,
          previousProjectId: previousProjectId ?? null,
          currentProjectId: currentProjectId ?? null,
          state: nextState ?? null,
          cameraState: nextCameraState ?? null,
          viewMode: viewMode ?? null,
          runId,
          parityStoreSampleCountBefore: sampleCountBefore,
          parityStoreRunCountBefore: store.runs.length,
        });
      }
      sampleProjectProjectPilotParity({
        state,
        prevCameraState,
        nextCameraState,
        fromProjectId: projectProjectFromId,
        toProjectId: projectProjectToId,
        transitionKey: projectToProjectTransitionKey,
        fromProjectIdUnavailableReason,
        toProjectIdUnavailableReason,
        progressEasingSource: 'project-to-project:facet-synced-settle',
        completionReason: 'not-detected',
        forceStart: true,
      });
      }
    }

    if (shouldStartOverviewToProjectPilot) {
      const liveLookAt = currentTarget.current?.lookAt
        ? currentTarget.current.lookAt.clone()
        : getCameraLookAtFromTransform();
      const liveFromPose = {
        position: camera.position.clone(),
        lookAt: liveLookAt.clone(),
        fov: Number.isFinite(camera.fov) ? camera.fov : 45,
        filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      };
      let fromPose = liveFromPose;
      let fromPoseSource = 'live-camera';
      const previousFramePose = previousFramePoseRef.current ?? null;
      const previousPoseIsFinite =
        previousFramePose?.position instanceof THREE.Vector3 &&
        previousFramePose?.lookAt instanceof THREE.Vector3 &&
        Number.isFinite(previousFramePose?.fov) &&
        Number.isFinite(previousFramePose?.filmOffset);
      const deltaPreviousToLivePosition = previousPoseIsFinite ? previousFramePose.position.distanceTo(liveFromPose.position) : null;
      const deltaPreviousToLiveLookAt = previousPoseIsFinite ? previousFramePose.lookAt.distanceTo(liveFromPose.lookAt) : null;
      const deltaPreviousToLiveFov = previousPoseIsFinite ? Math.abs(previousFramePose.fov - liveFromPose.fov) : null;
      const deltaPreviousToLiveFilmOffset = previousPoseIsFinite ? Math.abs(previousFramePose.filmOffset - liveFromPose.filmOffset) : null;
      const previousOverviewContext = previousFramePose?.state === 'overview' && previousFramePose?.cameraState === 'overview';
      const meaningfulPreviousToLiveDelta =
        (deltaPreviousToLivePosition ?? 0) > 0.05 ||
        (deltaPreviousToLiveLookAt ?? 0) > 0.05 ||
        (deltaPreviousToLiveFov ?? 0) > 0.2 ||
        (deltaPreviousToLiveFilmOffset ?? 0) > 0.2;
      const canUsePreviousFrameLookAtOnly =
        previousPoseIsFinite &&
        previousFramePose?.viewMode === 'overview' &&
        (animationData?.viewMode ?? null) === 'overview' &&
        previousFramePose?.focusedProject === focusedProject &&
        (deltaPreviousToLiveLookAt ?? 0) > 0.1 &&
        (deltaPreviousToLivePosition ?? 0) <= 0.05 &&
        (deltaPreviousToLiveFov ?? 0) <= 0.2 &&
        (deltaPreviousToLiveFilmOffset ?? 0) <= 0.2;
      if (previousPoseIsFinite && previousOverviewContext && meaningfulPreviousToLiveDelta) {
        fromPose = {
          position: previousFramePose.position.clone(),
          lookAt: previousFramePose.lookAt.clone(),
          fov: previousFramePose.fov,
          filmOffset: previousFramePose.filmOffset,
        };
        fromPoseSource = 'previous-overview-frame';
      } else if (canUsePreviousFrameLookAtOnly) {
        fromPose = {
          ...fromPose,
          lookAt: previousFramePose.lookAt.clone(),
        };
        fromPoseSource = 'previous-frame-lookAt';
      }
      if (preStartContinuityLogKeyRef.current !== transitionKey) {
        preStartContinuityLogKeyRef.current = transitionKey;
        console.log('[camera-director-pilot] overview-to-project pre-start-continuity', {
        previousFrameState: previousFramePose?.state ?? null,
        previousFrameCameraState: previousFramePose?.cameraState ?? null,
        previousFrameViewMode: previousFramePose?.viewMode ?? null,
        previousFrameFocusedProject: previousFramePose?.focusedProject ?? null,
        currentState: animationData?.state ?? null,
        currentCameraState: animationData?.cameraState ?? null,
        currentViewMode: animationData?.viewMode ?? null,
        currentFocusedProject: focusedProject,
        previousFramePosition: previousPoseIsFinite ? previousFramePose.position.toArray() : null,
        liveStartPosition: liveFromPose.position.toArray(),
        deltaPreviousToLivePosition: round4(deltaPreviousToLivePosition),
        previousFrameLookAt: previousPoseIsFinite ? previousFramePose.lookAt.toArray() : null,
        liveStartLookAt: liveFromPose.lookAt.toArray(),
        deltaPreviousToLiveLookAt: round4(deltaPreviousToLiveLookAt),
        previousFrameFov: round4(previousFramePose?.fov ?? null),
        liveStartFov: round4(liveFromPose.fov),
        deltaPreviousToLiveFov: round4(deltaPreviousToLiveFov),
        previousFrameFilmOffset: round4(previousFramePose?.filmOffset ?? null),
        liveStartFilmOffset: round4(liveFromPose.filmOffset),
        deltaPreviousToLiveFilmOffset: round4(deltaPreviousToLiveFilmOffset),
        lookAtSource: canUsePreviousFrameLookAtOnly ? 'previous-frame' : 'live-start',
          usedPreviousFrameLookAt: canUsePreviousFrameLookAtOnly,
        });
      }
      const overviewResolved = resolveCameraDestination({
        destination: 'overview',
        config,
        animationData,
        isMobile,
      });
      const overviewPoseValid = !overviewResolved?.meta?.unresolved;
      if (overviewPoseValid) {
        const resolvedOverviewPose = {
          position: new THREE.Vector3(...overviewResolved.position),
          lookAt: new THREE.Vector3(...overviewResolved.lookAt),
          fov: Number.isFinite(overviewResolved.fov) ? overviewResolved.fov : liveFromPose.fov,
          filmOffset: Number.isFinite(overviewResolved.filmOffset) ? overviewResolved.filmOffset : 0,
        };
        const positionDelta = liveFromPose.position.distanceTo(resolvedOverviewPose.position);
        const lookAtDelta = liveFromPose.lookAt.distanceTo(resolvedOverviewPose.lookAt);
        const filmOffsetDelta = Math.abs(liveFromPose.filmOffset - resolvedOverviewPose.filmOffset);
        const fovDelta = Math.abs(liveFromPose.fov - resolvedOverviewPose.fov);
        const POSITION_DELTA_THRESHOLD = 0.18;
        const LOOKAT_DELTA_THRESHOLD = 0.16;
        const FILMOFFSET_DELTA_THRESHOLD = 0.12;
        const FOV_DELTA_THRESHOLD = 0.6;
        const liveIsContaminated =
          positionDelta > POSITION_DELTA_THRESHOLD ||
          lookAtDelta > LOOKAT_DELTA_THRESHOLD ||
          filmOffsetDelta > FILMOFFSET_DELTA_THRESHOLD ||
          fovDelta > FOV_DELTA_THRESHOLD;
        if (import.meta.env.DEV && startPoseLogKeyRef.current !== transitionKey) {
          startPoseLogKeyRef.current = transitionKey;
          console.log('[camera-director-pilot] overview-to-project start-pose', {
            projectId: focusedProject,
            transitionKey,
            fromPoseSource,
            livePose: {
              position: liveFromPose.position.toArray(),
              lookAt: liveFromPose.lookAt.toArray(),
              fov: liveFromPose.fov,
              filmOffset: liveFromPose.filmOffset,
            },
            resolvedOverviewPose: {
              position: resolvedOverviewPose.position.toArray(),
              lookAt: resolvedOverviewPose.lookAt.toArray(),
              fov: resolvedOverviewPose.fov,
              filmOffset: resolvedOverviewPose.filmOffset,
            },
            delta: {
              position: positionDelta,
              lookAt: lookAtDelta,
              filmOffset: filmOffsetDelta,
              fov: fovDelta,
            },
            selectedFromPoseSource: fromPoseSource,
          });
        }
      } else if (import.meta.env.DEV && startPoseLogKeyRef.current !== transitionKey) {
        startPoseLogKeyRef.current = transitionKey;
        console.log('[camera-director-pilot] overview-to-project fallback', {
          reason: 'overview-pose-unresolved-live-used',
          projectId: focusedProject,
          transitionKey,
        });
      }
      const destination = resolveCameraDestination({
        destination: 'project',
        projectId: focusedProject,
        mode: 'selected',
        config,
        animationData,
        isMobile,
      });
      const unresolved = destination?.meta?.unresolved;
      if (unresolved) {
        if (import.meta.env.DEV) {
          console.log('[camera-director-pilot] overview-to-project fallback', {
            reason: destination?.meta?.reason ?? 'unresolved-destination',
            selectedProject: focusedProject,
          });
        }
      } else {
        const resolverProjectFilmOffset = Number.isFinite(destination.filmOffset) ? destination.filmOffset : null;
        const legacyProjectFilmOffsetCandidate = Number.isFinite(liveFromPose.filmOffset) ? liveFromPose.filmOffset : 0;
        const pilotTargetFilmOffset = legacyProjectFilmOffsetCandidate;
        const filmOffsetTargetSource = 'legacy-live-filmOffset';
        const toPose = {
          position: new THREE.Vector3(...destination.position),
          lookAt: new THREE.Vector3(...destination.lookAt),
          fov: Number.isFinite(destination.fov) ? destination.fov : liveFromPose.fov,
          filmOffset: pilotTargetFilmOffset,
        };
        if (startContinuityLogKeyRef.current !== transitionKey) {
          startContinuityLogKeyRef.current = transitionKey;
          console.log('[camera-director-pilot] overview-to-project start-continuity', {
            projectId: focusedProject,
            liveStartPosition: liveFromPose.position.toArray(),
            fromPosePosition: fromPose.position.toArray(),
            targetPosition: toPose.position.toArray(),
            liveStartLookAt: liveFromPose.lookAt.toArray(),
            fromPoseLookAt: fromPose.lookAt.toArray(),
            targetLookAt: toPose.lookAt.toArray(),
            liveStartFov: round4(liveFromPose.fov),
            fromPoseFov: round4(fromPose.fov),
            targetFov: round4(toPose.fov),
            liveStartFilmOffset: round4(liveFromPose.filmOffset),
            fromPoseFilmOffset: round4(fromPose.filmOffset),
            targetFilmOffset: round4(toPose.filmOffset),
            resolverProjectFilmOffset: round4(resolverProjectFilmOffset),
            legacyProjectFilmOffsetCandidate: round4(legacyProjectFilmOffsetCandidate),
            pilotTargetFilmOffset: round4(pilotTargetFilmOffset),
            filmOffsetTargetSource,
            deltaLiveToFromPosition: round4(liveFromPose.position.distanceTo(fromPose.position)),
            deltaLiveToTargetPosition: round4(liveFromPose.position.distanceTo(toPose.position)),
            deltaLiveToFromLookAt: round4(liveFromPose.lookAt.distanceTo(fromPose.lookAt)),
            deltaLiveToTargetLookAt: round4(liveFromPose.lookAt.distanceTo(toPose.lookAt)),
            deltaLiveToFromFov: round4(Math.abs(liveFromPose.fov - fromPose.fov)),
            deltaLiveToFromFilmOffset: round4(Math.abs((liveFromPose.filmOffset ?? 0) - (fromPose.filmOffset ?? 0))),
            startFovDelta: round4(Math.abs(fromPose.fov - toPose.fov)),
            startFilmOffsetDelta: round4(Math.abs((fromPose.filmOffset ?? 0) - (toPose.filmOffset ?? 0))),
          });
        }
        const transition = createCameraDirectorPilotTransition({
          id: transitionKey,
          fromPose,
          toPose,
          startedAt: state.clock.elapsedTime,
          durationSeconds: 0.9,
        });
        cameraDirectorPilotRef.current = {
          active: true,
          transition,
          fromState: prevCameraState,
          toState: nextCameraState,
          selectedProject: focusedProject,
          completedLogged: false,
          firstWriteLogged: false,
        };
        blockedOverviewToProjectKeyRef.current = null;
        if (import.meta.env.DEV) {
          console.log('[camera-director-pilot] overview-to-project start', {
            projectId: focusedProject,
            transitionKey,
            fromState: prevCameraState,
            toState: nextCameraState,
          });
        }
      }
    } else if (shouldStartProjectToOverviewPilot) {
      const liveLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
      const previousFramePose = previousFramePoseRef.current ?? null;
      const fromPose = {
        position: camera.position.clone(),
        lookAt: previousFramePose?.lookAt instanceof THREE.Vector3 ? previousFramePose.lookAt.clone() : liveLookAt.clone(),
        fov: Number.isFinite(camera.fov) ? camera.fov : 45,
        filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      };
      const destination = resolveCameraDestination({ destination: 'overview', config, animationData, isMobile });
      if (destination?.meta?.unresolved) {
        console.log('[camera-director-pilot] project-to-overview fallback', { reason: destination?.meta?.reason ?? 'unresolved-overview' });
      } else {
        const resolverOverviewPosition = new THREE.Vector3(...destination.position);
        const resolverOverviewLookAt = new THREE.Vector3(...destination.lookAt);
        const resolverOverviewFov = Number.isFinite(destination.fov) ? destination.fov : fromPose.fov;
        const resolverOverviewFilmOffset = Number.isFinite(destination.filmOffset) ? destination.filmOffset : fromPose.filmOffset;
        const legacyOverviewPositionCandidate = currentTarget.current?.position instanceof THREE.Vector3
          ? currentTarget.current.position.clone()
          : resolverOverviewPosition.clone();
        const legacyOverviewLookAtCandidate = currentTarget.current?.lookAt instanceof THREE.Vector3
          ? currentTarget.current.lookAt.clone()
          : resolverOverviewLookAt.clone();
        const legacyOverviewFovCandidate = Number.isFinite(currentTarget.current?.fov)
          ? currentTarget.current.fov
          : resolverOverviewFov;
        const legacyOverviewFilmOffsetCandidate = Number.isFinite(camera.filmOffset)
          ? camera.filmOffset
          : resolverOverviewFilmOffset;
        const toPose = {
          position: legacyOverviewPositionCandidate.clone(),
          lookAt: legacyOverviewLookAtCandidate.clone(),
          fov: legacyOverviewFovCandidate,
          filmOffset: legacyOverviewFilmOffsetCandidate,
        };
        if (import.meta.env.DEV && projectOverviewTargetParityLogKeyRef.current !== transitionKey) {
          projectOverviewTargetParityLogKeyRef.current = transitionKey;
          console.log('[camera-director-pilot] project-to-overview target-parity', {
            projectId: focusedProject ?? null,
            sourceProjectId: focusedProject ?? animationData?.selectedProject ?? null,
            resolverOverviewPosition: resolverOverviewPosition.toArray(),
            legacyOverviewPositionCandidate: legacyOverviewPositionCandidate.toArray(),
            pilotTargetPosition: toPose.position.toArray(),
            currentTargetPosition: currentTarget.current?.position?.toArray?.() ?? null,
            resolverOverviewLookAt: resolverOverviewLookAt.toArray(),
            legacyOverviewLookAtCandidate: legacyOverviewLookAtCandidate.toArray(),
            pilotTargetLookAt: toPose.lookAt.toArray(),
            currentTargetLookAt: currentTarget.current?.lookAt?.toArray?.() ?? null,
            resolverOverviewFov: round4(resolverOverviewFov),
            legacyOverviewFovCandidate: round4(legacyOverviewFovCandidate),
            pilotTargetFov: round4(toPose.fov),
            currentTargetFov: round4(currentTarget.current?.fov),
            resolverOverviewFilmOffset: round4(resolverOverviewFilmOffset),
            legacyOverviewFilmOffsetCandidate: round4(legacyOverviewFilmOffsetCandidate),
            pilotTargetFilmOffset: round4(toPose.filmOffset),
            currentTargetFilmOffset: round4(camera.filmOffset),
            deltaPilotTargetToLegacyPosition: round4(toPose.position.distanceTo(legacyOverviewPositionCandidate)),
            deltaPilotTargetToLegacyLookAt: round4(toPose.lookAt.distanceTo(legacyOverviewLookAtCandidate)),
            deltaPilotTargetToLegacyFov: round4(Math.abs(toPose.fov - legacyOverviewFovCandidate)),
            deltaPilotTargetToLegacyFilmOffset: round4(Math.abs((toPose.filmOffset ?? 0) - (legacyOverviewFilmOffsetCandidate ?? 0))),
          });
        }
        console.log('[camera-director-pilot] project-to-overview pre-start-continuity', {
          fromPoseLookAt: fromPose.lookAt.toArray(),
          liveLookAt: liveLookAt.toArray(),
          delta: round4(fromPose.lookAt.distanceTo(liveLookAt)),
        });
        const transition = createCameraDirectorPilotTransition({
          id: `project-to-overview:${state.clock.elapsedTime}`,
          fromPose,
          toPose,
          startedAt: state.clock.elapsedTime,
          durationSeconds: 0.9,
        });
        cameraDirectorPilotRef.current = { active: true, transition, selectedProject: focusedProject, completedLogged: false, firstWriteLogged: false, direction: 'project-to-overview' };
        console.log('[camera-director-pilot] project-to-overview start', { projectId: focusedProject ?? null });
      }
    } else if (shouldStartProjectToProjectPilot) {
      const liveLookAt = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
      const previousFramePose = previousFramePoseRef.current ?? null;
      const fromPose = {
        position: camera.position.clone(),
        lookAt: previousFramePose?.lookAt instanceof THREE.Vector3 ? previousFramePose.lookAt.clone() : liveLookAt.clone(),
        fov: Number.isFinite(camera.fov) ? camera.fov : 45,
        filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      };
      const destination = resolveCameraDestination({ destination: 'project', projectId: projectProjectToId, mode: 'selected', config, animationData, isMobile });
      if (destination?.meta?.unresolved) {
        console.log('[camera-director-pilot] project-to-project fallback', { reason: destination?.meta?.reason ?? 'unresolved-project', fromProjectId: projectProjectFromId, toProjectId: projectProjectToId });
      } else {
        const toPose = {
          position: new THREE.Vector3(...destination.position),
          lookAt: new THREE.Vector3(...destination.lookAt),
          fov: Number.isFinite(currentTarget.current?.fov) ? currentTarget.current.fov : (Number.isFinite(destination.fov) ? destination.fov : fromPose.fov),
          filmOffset: Number.isFinite(camera.filmOffset) ? camera.filmOffset : (Number.isFinite(destination.filmOffset) ? destination.filmOffset : fromPose.filmOffset),
        };
        console.log('[camera-director-pilot] project-to-project pre-start-continuity', { fromProjectId: projectProjectFromId, toProjectId: projectProjectToId, deltaLookAt: round4(fromPose.lookAt.distanceTo(liveLookAt)) });
        console.log('[camera-director-pilot] project-to-project target-parity', { fromProjectId: projectProjectFromId, toProjectId: projectProjectToId, resolverFov: round4(destination.fov), pilotTargetFov: round4(toPose.fov), resolverFilmOffset: round4(destination.filmOffset), pilotTargetFilmOffset: round4(toPose.filmOffset) });
        const transition = createCameraDirectorPilotTransition({ id: projectToProjectTransitionKey, fromPose, toPose, startedAt: state.clock.elapsedTime, durationSeconds: 1.0 });
        cameraDirectorPilotRef.current = { active: true, transition, selectedProject: projectProjectToId, fromProjectId: projectProjectFromId, completedLogged: false, firstWriteLogged: false, direction: 'project-to-project' };
        blockedProjectToProjectKeyRef.current = null;
        lastProjectToProjectHandledKeyRef.current = projectToProjectTransitionKey;
        console.log('[camera-director-pilot] project-to-project start', { fromProjectId: projectProjectFromId, toProjectId: projectProjectToId });
      }
    } else if (
      projectProjectFlagEnabled &&
      prevCameraState === 'project' &&
      nextCameraState === 'project' &&
      (alreadyHandledProjectToProject || (
        cameraDirectorPilotRef.current.active &&
        cameraDirectorPilotRef.current.direction === 'project-to-project' &&
        cameraDirectorPilotRef.current.transition?.id === projectToProjectTransitionKey
      ))
    ) {
      const reason = alreadyHandledProjectToProject ? 'already-handled-transition-key' : 'same-transition-active';
      const restartBlockKey = `${projectToProjectTransitionKey}:${reason}`;
      if (import.meta.env.DEV && blockedProjectToProjectKeyRef.current !== restartBlockKey) {
        blockedProjectToProjectKeyRef.current = restartBlockKey;
        console.log('[camera-director-pilot] project-to-project restart-blocked', {
          transitionKey: projectToProjectTransitionKey,
          activeTransitionKey: cameraDirectorPilotRef.current.transition?.id ?? null,
          lastHandledTransitionKey: lastProjectToProjectHandledKeyRef.current ?? null,
          fromProjectId: projectProjectFromId ?? null,
          toProjectId: projectProjectToId ?? null,
          reason,
        });
      }
    } else if (
      isOverviewToProjectPilotEnabled() &&
      cameFromOverview &&
      enteredProject &&
      Boolean(focusedProject) &&
      (alreadyHandledSameContext || isBlockedRepeatWhileInProject)
    ) {
      if (import.meta.env.DEV && blockedOverviewToProjectKeyRef.current !== transitionKey) {
        blockedOverviewToProjectKeyRef.current = transitionKey;
        console.log('[camera-director-pilot] overview-to-project restart-blocked', {
          projectId: focusedProject,
          transitionKey,
        });
      }
    }
    const isReturnToHero =
      nextState === 'hero' &&
      nextCameraState === 'hero' &&
      (prevState !== 'hero' || prevCameraState !== 'hero');
    // Held from the moment the hero is left until a return to it starts, so the
    // return can't be missed when the plain hero arrives a frame after the
    // state does: out of a case study the state reads 'hero' a frame before the
    // focused project clears, and by then the previous frame was 'hero' too, so
    // the camera just picked up the hero orbit from its base angle.
    if (nextState !== 'hero' || nextCameraState !== 'hero') {
      heroLeftSinceReturnRef.current = true;
    }
    if (isReturnToHero) {
      console.log('[UCC HERO RETURN TRANSITION]', {
        prevState,
        prevCameraState,
        nextState,
        nextCameraState,
        cameraPosition: camera.position.toArray(),
        heroOrbitCenter: heroOrbitCenterRef.current.toArray(),
        introActive: introActiveRef.current,
        introStarted: introStartedRef.current,
        introPlayed: introPlayedRef.current,
        filmOffset: camera.filmOffset,
      });
    }

    prevStateRef.current = nextState;
    prevCameraStateRef.current = nextCameraState;
    previousSelectedProjectRef.current = selectedProject;
    if (focusedProject) {
      lastStableProjectIdRef.current = focusedProject;
    } else if (!nextCameraState || nextCameraState !== 'project') {
      lastStableProjectIdRef.current = null;
    }

    if (cameraDirectorPilotRef.current.active) {
      const pilot = cameraDirectorPilotRef.current;
      const directionLabel = pilot.direction === 'project-to-overview' ? 'project-to-overview' : (pilot.direction === 'project-to-project' ? 'project-to-project' : 'overview-to-project');
      const step = updateCameraDirectorPilotTransition({
        transition: pilot.transition,
        now: state.clock.elapsedTime,
      });
      const facetDebug = globalThis?.__overviewProjectFacetDebug ?? null;
      const facetProgress = Number.isFinite(facetDebug?.focusRotationProgress) ? facetDebug.focusRotationProgress : null;
      const pilotProgress = THREE.MathUtils.clamp(step.progress, 0, 1);
      const isFirstPilotWrite = pilot.firstWriteLogged !== true;
      const writeProgress = isFirstPilotWrite ? 0 : pilotProgress;
      const projectOverviewEasedProgress = 1 - Math.pow(1 - writeProgress, 3.2);
      const projectToProjectEasedProgress = 1 - Math.pow(1 - writeProgress, 2.6);
      const projectToProjectLookAtProgress = 1 - Math.pow(1 - writeProgress, 4.5);
      const projectToProjectPositionProgress = facetProgress == null
        ? projectToProjectEasedProgress
        : Math.min(projectToProjectEasedProgress, THREE.MathUtils.clamp(facetProgress, 0, 1));
      if (pilot.direction === 'project-to-project') {
        projectProjectProgressMetaRef.current = {
          rawProgress: writeProgress,
          easedProgress: projectToProjectEasedProgress,
          cameraPositionProgress: projectToProjectPositionProgress,
          facetProgressSource: 'legacy-preserved',
        };
      }
      if (pilot.direction === 'project-to-project' && import.meta.env.DEV) {
        const curveLogKey = `${pilot.transition?.id ?? 'none'}:${Math.floor(writeProgress * 4)}`;
        if (projectProjectCurveLogKeyRef.current !== curveLogKey) {
          projectProjectCurveLogKeyRef.current = curveLogKey;
          console.log('[camera-director-pilot] project-to-project curve-path', {
            transitionKey: pilot.transition?.id ?? null,
            rawProgress: round4(writeProgress),
            easedProgress: round4(projectToProjectEasedProgress),
            cameraPositionProgress: round4(projectToProjectPositionProgress),
            facetProgressObserved: round4(facetProgress),
            progressEasingSource: 'project-to-project:facet-synced-settle',
            activeCurveFunction: 'power-ease-out-2.6-position / 4.5-lookAt',
            curvePathReached: true,
          });
        }
      }
      if (pilot.direction === 'project-to-overview') {
        if (isFirstPilotWrite) {
          camera.position.copy(pilot.transition.fromPose.position);
        } else {
          camera.position.lerpVectors(
            pilot.transition.fromPose.position,
            pilot.transition.toPose.position,
            projectOverviewEasedProgress
          );
        }
      } else if (pilot.direction === 'project-to-project') {
        camera.position.lerpVectors(
          pilot.transition.fromPose.position,
          pilot.transition.toPose.position,
          projectToProjectPositionProgress
        );
      } else {
        const curveDriver = facetProgress == null ? writeProgress : Math.min(writeProgress, facetProgress);
        const laggedDriver = THREE.MathUtils.clamp(curveDriver - 0.05, 0, 1);
        const easedPositionProgress = laggedDriver * laggedDriver * (3 - 2 * laggedDriver);
        camera.position.lerpVectors(
          pilot.transition.fromPose.position,
          pilot.transition.toPose.position,
          easedPositionProgress
        );
      }
      let appliedLookAt;
      if (pilot.direction === 'project-to-overview' && !isFirstPilotWrite) {
        appliedLookAt = new THREE.Vector3().lerpVectors(
          pilot.transition.fromPose.lookAt,
          pilot.transition.toPose.lookAt,
          projectOverviewEasedProgress
        );
      } else if (pilot.direction === 'project-to-project') {
        appliedLookAt = isFirstPilotWrite
          ? pilot.transition.fromPose.lookAt
          : new THREE.Vector3().lerpVectors(
              pilot.transition.fromPose.lookAt,
              pilot.transition.toPose.lookAt,
              projectToProjectLookAtProgress
            );
      } else {
        appliedLookAt = isFirstPilotWrite ? pilot.transition.fromPose.lookAt : step.pose.lookAt;
      }
      camera.lookAt(appliedLookAt);
      camera.fov = (pilot.direction === 'project-to-overview' && !isFirstPilotWrite)
        ? THREE.MathUtils.lerp(pilot.transition.fromPose.fov, pilot.transition.toPose.fov, projectOverviewEasedProgress)
        : (isFirstPilotWrite ? pilot.transition.fromPose.fov : step.pose.fov);
      camera.filmOffset = (pilot.direction === 'project-to-overview' && !isFirstPilotWrite)
        ? THREE.MathUtils.lerp(
            pilot.transition.fromPose.filmOffset,
            pilot.transition.toPose.filmOffset,
            projectOverviewEasedProgress
          )
        : (isFirstPilotWrite ? pilot.transition.fromPose.filmOffset : step.pose.filmOffset);
      camera.updateProjectionMatrix();
      currentTarget.current.position.copy(camera.position);
      currentTarget.current.lookAt.copy(appliedLookAt);
      currentTarget.current.fov = camera.fov;
      if (isFirstPilotWrite) {
        console.log(`[camera-director-pilot] ${directionLabel} first-write-continuity`, {
          projectId: pilot.selectedProject,
          transitionKey: pilot.transition.id,
          progress: round4(writeProgress),
          appliedPosition: camera.position.toArray(),
          fromPosePosition: pilot.transition.fromPose.position.toArray(),
          targetPosition: pilot.transition.toPose.position.toArray(),
          deltaFromPoseToAppliedPosition: round4(camera.position.distanceTo(pilot.transition.fromPose.position)),
          appliedLookAt: currentTarget.current.lookAt.toArray(),
          fromPoseLookAt: pilot.transition.fromPose.lookAt.toArray(),
          deltaFromPoseToAppliedLookAt: round4(currentTarget.current.lookAt.distanceTo(pilot.transition.fromPose.lookAt)),
          appliedFov: round4(camera.fov),
          fromPoseFov: round4(pilot.transition.fromPose.fov),
          deltaFromPoseToAppliedFov: round4(Math.abs(camera.fov - pilot.transition.fromPose.fov)),
          appliedFilmOffset: round4(camera.filmOffset),
          fromPoseFilmOffset: round4(pilot.transition.fromPose.filmOffset),
          deltaFromPoseToAppliedFilmOffset: round4(Math.abs((camera.filmOffset ?? 0) - (pilot.transition.fromPose.filmOffset ?? 0))),
        });
      }
      pilot.firstWriteLogged = true;
      const publishedProgress = pilot.direction === 'project-to-project' ? 1 : pilotProgress;
      cameraMoveProgressRef.current = publishedProgress;
      if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = publishedProgress;
      animationData?.setCameraMoveProgress?.(publishedProgress);
      if (cameraSettledRef.current) {
        cameraSettledRef.current = false;
        animationData?.setCameraSettled?.(false);
      }
      const toPose = pilot.transition?.toPose;
      const positionDelta = toPose?.position ? camera.position.distanceTo(toPose.position) : Number.POSITIVE_INFINITY;
      const lookAtDelta = toPose?.lookAt ? currentTarget.current.lookAt.distanceTo(toPose.lookAt) : Number.POSITIVE_INFINITY;
      const fovDelta = Number.isFinite(toPose?.fov) ? Math.abs(camera.fov - toPose.fov) : Number.POSITIVE_INFINITY;
      const filmOffsetDelta = Number.isFinite(toPose?.filmOffset) ? Math.abs((camera.filmOffset ?? 0) - toPose.filmOffset) : Number.POSITIVE_INFINITY;
      const isProjectToOverview = pilot.direction === 'project-to-overview';
      const facetReady = facetProgress == null ? true : facetProgress >= 0.99;
      const cameraProgressReady = isProjectToOverview
        ? pilotProgress >= PROJECT_OVERVIEW_PROGRESS_SETTLE_MIN
        : pilotProgress >= 0.99;
      const compositionReady = isProjectToOverview
        ? (
            positionDelta <= PROJECT_OVERVIEW_POSITION_SETTLE_EPSILON &&
            lookAtDelta <= PROJECT_OVERVIEW_LOOKAT_SETTLE_EPSILON &&
            fovDelta <= PROJECT_OVERVIEW_FOV_SETTLE_EPSILON &&
            filmOffsetDelta < 0.05
          )
        : (
            positionDelta <= 0.005 &&
            lookAtDelta <= 0.005 &&
            fovDelta <= 0.02 &&
            filmOffsetDelta < 0.05
          );
      const MAX_PILOT_DURATION_SECONDS = isProjectToOverview ? 2.4 : 1.8;
      const durationSeconds = state.clock.elapsedTime - (pilot.transition?.startedAt ?? state.clock.elapsedTime);
      const exceededMaxDuration = durationSeconds >= MAX_PILOT_DURATION_SECONDS;
      const canCompleteByThresholds = step.complete && compositionReady && facetReady && cameraProgressReady;
      const canCompleteByMissingProgressFallback =
        !isProjectToOverview &&
        step.complete &&
        compositionReady &&
        cameraProgressReady &&
        facetProgress == null;
      const canCompleteByMaxDurationFallback = exceededMaxDuration && step.complete;
      const canComplete = canCompleteByThresholds || canCompleteByMissingProgressFallback || canCompleteByMaxDurationFallback;
      guardRecord(
        pilot.direction === 'project-to-overview' ? 'CAMERA_DIRECTOR_PROJECT_TO_OVERVIEW' : (pilot.direction === 'project-to-project' ? 'CAMERA_DIRECTOR_PROJECT_TO_PROJECT' : 'CAMERA_DIRECTOR_OVERVIEW_TO_PROJECT'),
        ['position', 'lookAt', 'fov', 'filmOffset', 'currentTarget'],
        animationData?.cameraState || animationData?.state || 'unknown',
        pilot.direction === 'project-to-overview' ? 'project-to-overview-pilot-active' : (pilot.direction === 'project-to-project' ? 'project-to-project-pilot-active' : 'overview-to-project-pilot-active')
      );
      if (canComplete && !pilot.completedLogged) {
        pilot.completedLogged = true;
        const completionReason = canCompleteByThresholds
          ? 'thresholds-met'
          : (canCompleteByMissingProgressFallback
              ? 'missing-progress-fallback'
              : 'max-duration-fallback');
        cameraDirectorPilotRef.current.active = false;
        lastOverviewToProjectKeyRef.current = pilot.transition.id;
        const cameraBeforeHandoff = {
          position: camera.position.clone(),
          lookAt: currentTarget.current.lookAt.clone(),
          fov: camera.fov,
          filmOffset: camera.filmOffset,
        };
        const currentTargetBeforeSync = {
          position: currentTarget.current.position.clone(),
          lookAt: currentTarget.current.lookAt.clone(),
          fov: currentTarget.current.fov,
          filmOffset: camera.filmOffset,
        };
        currentTarget.current.position.copy(camera.position);
        currentTarget.current.lookAt.copy(
          pilot.direction === 'project-to-overview' ? pilot.transition.toPose.lookAt : step.pose.lookAt
        );
        currentTarget.current.fov = camera.fov;
        pilotHandoffDebugRef.current.pending = {
          completionReason,
          projectId: pilot.selectedProject,
          pilotFinalPose: {
            position: step.pose.position.clone(),
            lookAt: step.pose.lookAt.clone(),
            fov: step.pose.fov,
            filmOffset: step.pose.filmOffset,
          },
          cameraBeforeHandoff,
          currentTargetBeforeSync,
          currentTargetAfterSync: {
            position: currentTarget.current.position.clone(),
            lookAt: currentTarget.current.lookAt.clone(),
            fov: currentTarget.current.fov,
            filmOffset: camera.filmOffset,
          },
        };
        cameraMoveProgressRef.current = 1;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
        animationData?.setCameraMoveProgress?.(1);
        cameraSettledRef.current = true;
        animationData?.setCameraSettled?.(true);
        if (import.meta.env.DEV) {
          console.log(`[camera-director-pilot] ${directionLabel} complete`, {
            projectId: pilot.selectedProject,
            transitionId: pilot.transition.id,
            completionReason,
            positionDelta: round4(positionDelta),
            lookAtDelta: round4(lookAtDelta),
            fovDelta: round4(fovDelta),
            filmOffsetDelta: round4(filmOffsetDelta),
            cameraMoveProgress: round4(pilotProgress),
            facetProgress: round4(facetProgress),
            durationSeconds: round4(durationSeconds),
          });
          if (pilot.direction === 'project-to-overview') {
            console.log('[camera-director-pilot] project-to-overview complete', {
              projectId: pilot.selectedProject ?? null,
              durationSeconds: round4(durationSeconds),
              progressEasingSource: 'project-to-overview:legacy-settle-ease-out',
              rawProgress: round4(pilotProgress),
              easedProgress: round4(projectOverviewEasedProgress),
              completionReason,
              positionDeltaAtFallback: completionReason === 'max-duration-fallback' ? round4(positionDelta) : null,
              lookAtDeltaAtFallback: completionReason === 'max-duration-fallback' ? round4(lookAtDelta) : null,
              fovDeltaAtFallback: completionReason === 'max-duration-fallback' ? round4(fovDelta) : null,
              cameraMoveProgressAtFallback: completionReason === 'max-duration-fallback' ? round4(pilotProgress) : null,
              elapsedAtFallback: completionReason === 'max-duration-fallback' ? round4(durationSeconds) : null,
              maxDuration: completionReason === 'max-duration-fallback' ? round4(MAX_PILOT_DURATION_SECONDS) : null,
            });
          } else if (pilot.direction === 'project-to-project') {
            console.log('[camera-director-pilot] project-to-project motion-curve-summary', {
              fromProjectId: pilot.fromProjectId ?? null,
              toProjectId: pilot.selectedProject ?? null,
              progressEasingSource: 'project-to-project:facet-synced-settle',
              rawProgress: round4(pilotProgress),
              completionReason,
              durationSeconds: round4(durationSeconds),
            });
          }
        }
      }
      if (pilot.direction === 'project-to-overview') {
        sampleProjectOverviewPilotParity({
          state,
          prevCameraState,
          nextCameraState,
          projectId: pilot.selectedProject ?? focusedProject ?? null,
          sourceProjectId: pilot.selectedProject ?? lastProjectToOverviewSourceProjectIdRef.current ?? previousFramePoseRef.current?.focusedProject ?? animationData?.selectedProject ?? null,
          sourceProjectIdUnavailableReason: 'pilot-selectedProject-and-previous-frame-focusedProject-missing',
        });
      } else {
        sampleOverviewProjectPilotParity({ state, prevCameraState, nextCameraState, focusedProject: pilot.selectedProject ?? focusedProject ?? null });
        if (pilot.direction === 'project-to-project') {
          sampleProjectProjectPilotParity({ state, prevCameraState, nextCameraState, fromProjectId: pilot.fromProjectId ?? null, toProjectId: pilot.selectedProject ?? null, progressEasingSource: 'project-to-project:facet-synced-settle', completionReason: pilot.completedLogged ? 'thresholds-met' : null });
        }
      }
      return;
    }
    if (heroOverviewPilotRef.current.active) {
      const pilot = heroOverviewPilotRef.current;
      const transition = pilot.transition;
      let fromPose = transition?.fromPose;
      const ensuredTarget = ensureHeroOverviewPilotCameraWriteTarget(transition);
      const toPose = ensuredTarget.activeToPose;
      if (!transition || !toPose) {
        pilot.active = false;
      } else {
        let holdPoseLockedThisFrame = false;
        let livePoseBeforeFirstPilotWrite = null;
        if (!transition.holdPoseLocked) {
          livePoseBeforeFirstPilotWrite = cloneHeroOverviewLiveCameraPose('live-camera-before-first-pilot-write', {
            frame: cameraFrameIndexRef.current,
            t: state.clock.elapsedTime,
            writerId: 'LIVE_CAMERA_BEFORE_PILOT',
            writerReason: 'before-first-active-pilot-write',
          });
          const previousWriterBeforePilot = lastCameraWriterRef.current;
          const previousReasonBeforePilot = lastCameraWriteReasonRef.current;
          const lastVisibleHeroPose = cloneHeroOverviewStoredPose(lastVisibleHeroPoseRef.current, lastVisibleHeroPoseRef.current?.source ?? 'last-visible-hero-pose');
          const lastHeroOrbitPose = cloneHeroOverviewStoredPose(lastHeroOrbitRenderedPoseRef.current, lastHeroOrbitRenderedPoseRef.current?.source ?? 'last-hero-orbit-pose');
          const lastAuthoritativeHeroPose = cloneHeroOverviewStoredPose(lastAuthoritativeHeroRenderedPoseRef.current, lastAuthoritativeHeroRenderedPoseRef.current?.source ?? 'last-authoritative-hero-pose');
          const heroPoseFrameDelta = Number.isFinite(lastVisibleHeroPose?.frame)
            ? cameraFrameIndexRef.current - lastVisibleHeroPose.frame
            : Number.POSITIVE_INFINITY;
          // If the live camera is already sitting at the overview pose, this pilot is
          // firing on a reform-hold reversal (user scrolled overview→hero, then back
          // before ever reaching hero) — NOT a genuine hero→overview. The stored
          // "last visible hero pose" is stale/far here, and using it snaps the look-at
          // to a centered hero-ish target. Hold the live overview pose instead so the
          // pilot eases from the real composition, no snap. (When the camera is truly
          // near hero, the last-visible-hero-pose path is preserved as before, to keep
          // dodging the upstream hero-writer reset race the pilot was designed around.)
          const overviewResolvedForHold = getHeroOverviewLegacyFinalPose();
          const liveNearOverview = overviewResolvedForHold?.position
            ? livePoseBeforeFirstPilotWrite.position.distanceTo(overviewResolvedForHold.position) <= 1.5
            : false;
          const canUseLastVisibleHeroPose = Boolean(
            lastVisibleHeroPose?.position &&
            lastVisibleHeroPose?.lookAt &&
            heroPoseFrameDelta >= 0 &&
            heroPoseFrameDelta <= 30 &&
            !liveNearOverview
          );
          const activeHoldPose = canUseLastVisibleHeroPose
            ? cloneHeroOverviewStoredPose(lastVisibleHeroPose, `last-visible-hero-orbit-pose:${lastVisibleHeroPose.writerId ?? lastVisibleHeroPose.source ?? 'unknown'}`)
            : cloneHeroOverviewLiveCameraPose('first-active-pilot-write-live-camera-transform', {
                frame: cameraFrameIndexRef.current,
                t: state.clock.elapsedTime,
                writerId: 'LIVE_CAMERA_AT_PILOT_LOCK',
                writerReason: 'fallback-live-camera-transform',
              });
          transition.activationFromPoseSource = transition.activationFromPoseSource ?? transition.fromPoseSource ?? 'activation-intent-live-camera-transform';
          transition.activeHoldPoseSource = activeHoldPose.source;
          transition.fromPoseSource = activeHoldPose.source;
          transition.fromLookAtSource = canUseLastVisibleHeroPose ? 'last-visible-hero-rendered-lookAt' : 'camera-world-direction';
          transition.fromPose = activeHoldPose;
          transition.holdPose = activeHoldPose;
          transition.holdPoseLocked = true;
          transition.holdPoseLockedAtFrame = cameraFrameIndexRef.current;
          transition.holdPoseLockedAtPhase = canUseLastVisibleHeroPose ? 'first-active-pilot-write:last-visible-hero-pose' : 'first-active-pilot-write:live-camera-fallback';
          transition.holdPoseLockedAfterHeroOrbitWrite = previousWriterBeforePilot === 'AUTHORITATIVE_HERO' || previousWriterBeforePilot === 'HERO_ORBIT';
          transition.holdPosePreviousWriter = previousWriterBeforePilot;
          transition.holdPosePreviousWriterReason = previousReasonBeforePilot;
          transition.lastWriterBeforePilotLock = previousWriterBeforePilot;
          transition.lastHeroWriterBeforePilotLock = lastVisibleHeroPose?.writerId ?? null;
          transition.liveCameraBeforeFirstPilotWrite = livePoseBeforeFirstPilotWrite.position.clone();
          transition.liveLookAtBeforeFirstPilotWrite = livePoseBeforeFirstPilotWrite.lookAt.clone();
          transition.liveQuaternionBeforeFirstPilotWrite = livePoseBeforeFirstPilotWrite.quaternion.clone();
          transition.lastHeroOrbitPoseBeforePilotLock = lastHeroOrbitPose;
          transition.lastAuthoritativeHeroPoseBeforePilotLock = lastAuthoritativeHeroPose;
          transition.distanceBetweenHeroOrbitAndAuthoritativeHero = distanceBetweenHeroOverviewPoses(lastHeroOrbitPose, lastAuthoritativeHeroPose);
          transition.distanceBetweenPilotHoldPoseAndHeroOrbit = distanceBetweenHeroOverviewPoses(activeHoldPose, lastHeroOrbitPose);
          transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero = distanceBetweenHeroOverviewPoses(activeHoldPose, lastAuthoritativeHeroPose);
          transition.doesPilotHoldMatchHeroOrbit = Number.isFinite(transition.distanceBetweenPilotHoldPoseAndHeroOrbit)
            ? transition.distanceBetweenPilotHoldPoseAndHeroOrbit <= 0.001
            : null;
          transition.doesPilotHoldMatchAuthoritativeHero = Number.isFinite(transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero)
            ? transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero <= 0.001
            : null;
          transition.holdPosePositionDeltaFromLiveAtLock = activeHoldPose.position.distanceTo(livePoseBeforeFirstPilotWrite.position);
          transition.holdPoseLookAtDeltaFromLiveAtLock = activeHoldPose.lookAt.distanceTo(livePoseBeforeFirstPilotWrite.lookAt);
          transition.holdPoseQuaternionDeltaFromLiveAtLock = activeHoldPose.quaternion?.angleTo?.(livePoseBeforeFirstPilotWrite.quaternion) ?? null;
          transition.startJumpDistance = Number.isFinite(transition.distanceBetweenPilotHoldPoseAndHeroOrbit)
            ? transition.distanceBetweenPilotHoldPoseAndHeroOrbit
            : transition.holdPosePositionDeltaFromLiveAtLock;
          transition.startLookAtJumpDistance = Number.isFinite(transition.distanceBetweenPilotHoldPoseAndHeroOrbit)
            ? (activeHoldPose.lookAt && lastHeroOrbitPose?.lookAt ? activeHoldPose.lookAt.distanceTo(lastHeroOrbitPose.lookAt) : null)
            : transition.holdPoseLookAtDeltaFromLiveAtLock;
          transition.firstPilotWriteMovedCamera = false;
          transition.firstPilotWriteMoveDistance = 0;
          transition.respectsCurrentHeroOrbitPose = transition.doesPilotHoldMatchHeroOrbit !== false;
          transition.orbitPhaseOrAngleAtCapture = {
            heroOrbitAngle: round4(activeHoldPose.heroOrbitAngle ?? heroOrbitAngle.current),
            heroPolarAngle: round4(activeHoldPose.heroPolarAngle ?? heroPolarAngleRef.current),
            orbitElapsed: Number.isFinite(state.clock.elapsedTime - heroOrbitStartTimeRef.current)
              ? round4(state.clock.elapsedTime - heroOrbitStartTimeRef.current)
              : null,
            previousWriterBeforePilot,
            previousReasonBeforePilot,
            lastVisibleHeroPoseFrame: lastVisibleHeroPose?.frame ?? null,
            lastVisibleHeroPoseWriter: lastVisibleHeroPose?.writerId ?? null,
            heroPoseFrameDelta: Number.isFinite(heroPoseFrameDelta) ? heroPoseFrameDelta : null,
            latestAuthoritativeHeroAngle: round4(latestAuthoritativeHeroSnapshotRef.current?.angle),
            latestAuthoritativeHeroOrbitElapsed: round4(latestAuthoritativeHeroSnapshotRef.current?.orbitElapsed),
          };
          markHeroOverviewPilotFirstWriteTrace(cameraFrameIndexRef.current);
          pushHeroOverviewVisibleCompositionSample({
            eventType: 'pilot-hold-pose-lock',
            state,
            phase: 'hero->overview',
            writerId: 'HERO_OVERVIEW_PILOT',
            writerReason: 'first-active-pilot-write-hold-pose-lock',
            pilotHoldPose: activeHoldPose,
          });
          pushHeroOverviewPrePilotHeroTrace({
            eventType: 'pilot-hold-pose-lock',
            frame: cameraFrameIndexRef.current,
            t: round4(state.clock.elapsedTime),
            state: animationData?.state ?? null,
            cameraState: animationData?.cameraState ?? null,
            viewMode: animationData?.viewMode ?? null,
            phase: 'hero->overview',
            selectedProject: animationData?.selectedProject ?? null,
            writerId: 'HERO_OVERVIEW_PILOT',
            writerReason: 'first-active-pilot-write-hold-pose-lock',
            cameraPosition: vectorToPlain(camera.position),
            cameraLookAt: vectorToPlain(livePoseBeforeFirstPilotWrite.lookAt),
            fov: round4(camera.fov),
            filmOffset: round4(camera.filmOffset),
            authoritativeHeroPose: heroOverviewPoseToPlain(lastAuthoritativeHeroPose),
            heroOrbitPose: heroOverviewPoseToPlain(lastHeroOrbitPose),
            finalCameraPoseAtEndOfFrame: null,
            pilotActivationFrame: getHeroOverviewPrePilotHeroTraceStore().pilotActivationFrame,
            pilotFirstWriteFrame: cameraFrameIndexRef.current,
            pilotLockedHoldPose: heroOverviewPoseToPlain(activeHoldPose),
            lastWriterBeforePilotLock: previousWriterBeforePilot,
            lastHeroWriterBeforePilotLock: lastVisibleHeroPose?.writerId ?? null,
            lastHeroOrbitPoseBeforePilotLock: heroOverviewPoseToPlain(lastHeroOrbitPose),
            lastAuthoritativeHeroPoseBeforePilotLock: heroOverviewPoseToPlain(lastAuthoritativeHeroPose),
            distanceBetweenHeroOrbitAndAuthoritativeHero: round4(transition.distanceBetweenHeroOrbitAndAuthoritativeHero),
            distanceBetweenPilotHoldPoseAndHeroOrbit: round4(transition.distanceBetweenPilotHoldPoseAndHeroOrbit),
            distanceBetweenPilotHoldPoseAndAuthoritativeHero: round4(transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero),
            doesPilotHoldMatchHeroOrbit: transition.doesPilotHoldMatchHeroOrbit,
            doesPilotHoldMatchAuthoritativeHero: transition.doesPilotHoldMatchAuthoritativeHero,
            heroOrbitAngle: round4(activeHoldPose.heroOrbitAngle ?? heroOrbitAngle.current),
            heroOrbitActive: Boolean(lastVisibleHeroPose?.heroOrbitActive),
            authoritativeHeroActive: lastVisibleHeroPose?.writerId === 'AUTHORITATIVE_HERO',
          });
          transition.previousCinematicCameraPosition = activeHoldPose.position.clone();
          fromPose = transition.fromPose;
          holdPoseLockedThisFrame = true;
        } else {
          fromPose = transition.fromPose;
        }
        if (!fromPose) {
          pilot.active = false;
          return;
        }
        // The orbit round the crystal (hero camera angle → index angle) is taken out
        // of the travel lerp and run on its own ease over the whole move. The travel
        // (dolly, lookAt) is computed from the hold pose turned onto the index angle;
        // the whole pose is then turned back by the part of the orbit still to
        // come. Both turns are rigid about the vertical axis through the orbit
        // center, so the first write is still exactly the hold pose and the
        // completing write exactly the overview pose.
        const orbitCenter = getHeroOrbitCenter();
        const orbitAxis = new THREE.Vector3(0, 1, 0);
        const turnAboutOrbitCenter = (v, angle) => v.sub(orbitCenter).applyAxisAngle(orbitAxis, angle).add(orbitCenter);
        const fromRadial = Math.hypot(fromPose.position.x - orbitCenter.x, fromPose.position.z - orbitCenter.z);
        const toRadial = Math.hypot(toPose.position.x - orbitCenter.x, toPose.position.z - orbitCenter.z);
        let orbitTurn = 0;
        if (fromRadial > 0.001 && toRadial > 0.001) {
          orbitTurn = Math.atan2(toPose.position.x - orbitCenter.x, toPose.position.z - orbitCenter.z)
            - Math.atan2(fromPose.position.x - orbitCenter.x, fromPose.position.z - orbitCenter.z);
          orbitTurn = Math.atan2(Math.sin(orbitTurn), Math.cos(orbitTurn));
        }
        if (!transition.orbitPlan) {
          transition.orbitPlan = planHeroOverviewOrbit(orbitTurn);
          transition.duration = transition.orbitPlan.duration;
          // The explosion's bullet time is laid out over the camera's move, so a
          // longer orbit holds the slow motion longer and everything lands together.
          setExplosionMoveDuration(transition.duration);
        }
        const orbitPath = resolveHeroOverviewOrbitPath(orbitTurn, transition.orbitPlan);
        const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
        const explosionClock = heroOverviewExplosionClockRef?.current ?? null;
        const cameraRunElapsedSeconds = Math.max(0, state.clock.elapsedTime - (transition.startedAt ?? state.clock.elapsedTime));
        const resolvedCameraDurationSeconds = Number.isFinite(transition.duration) && transition.duration > 0
          ? transition.duration
          : HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.totalDurationSeconds;
        const elapsedProgress = THREE.MathUtils.clamp(
          cameraRunElapsedSeconds / resolvedCameraDurationSeconds,
          0,
          1,
        );
        const explosionProgress = Number.isFinite(explosionClock?.progress) ? explosionClock.progress : null;
        const runtimeProgress = Number.isFinite(runtimeSnapshot?.progress) ? runtimeSnapshot.progress : null;
        const rawSharedProgress = THREE.MathUtils.clamp(explosionProgress ?? runtimeProgress ?? elapsedProgress, 0, 1);
        const progressCandidate = elapsedProgress;
        transition.cameraRunElapsedSeconds = cameraRunElapsedSeconds;
        transition.cameraRunProgress = progressCandidate;
        transition.progressSource = 'config-duration-elapsed-progress';
        transition.progressSourceUsedForCameraWrite = 'config-duration-elapsed-progress';
        transition.progressSourceIsConfigDurationControlled = true;
        const previousMonotonicProgress = Number.isFinite(transition.monotonicGlobalProgress)
          ? transition.monotonicGlobalProgress
          : 0;
        const progressWentBackwards = progressCandidate < previousMonotonicProgress - 0.0001;
        const progressWasClampedToMonotonic = progressWentBackwards;
        const monotonicGlobalProgress = Math.max(previousMonotonicProgress, progressCandidate);
        transition.monotonicGlobalProgress = monotonicGlobalProgress;
        const globalProgress = THREE.MathUtils.clamp(monotonicGlobalProgress, 0, 1);
        const runtimePhase = runtimeSnapshot?.phase ?? null;
        const cinematicProgress = getHeroOverviewPilotCameraProgress(globalProgress);
        const pilotPhase = globalProgress >= 1 ? 'complete' : cinematicProgress.phaseName;
        const phaseProgress = cinematicProgress.phaseLocalProgress;
        if (authoritativeHeroToOverviewTransitionRef.current.active) {
          authoritativeHeroToOverviewTransitionRef.current.active = false;
          transition.blockedLegacyWriterCount = (transition.blockedLegacyWriterCount ?? 0) + 1;
        }
        const fromFov = Number.isFinite(fromPose.fov) ? fromPose.fov : camera.fov;
        const toFov = Number.isFinite(toPose.fov) ? toPose.fov : fromFov;
        const fromFilmOffset = Number.isFinite(fromPose.filmOffset) ? fromPose.filmOffset : 0;
        const toFilmOffset = Number.isFinite(toPose.filmOffset) ? toPose.filmOffset : 0;
        const isFinalPoseLocked = !holdPoseLockedThisFrame && (globalProgress >= 1 || pilotPhase === 'overviewSettle' || pilotPhase === 'complete');
        // The orbit. The hero orbit's own speed is carried into its start by
        // blending in an ease that leaves at that speed; both only ever go
        // forward, so the blend never turns back.
        const orbitEased = easeHeroOverviewPilotProgress(globalProgress, HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.orbitEase);
        const orbitEntryEased = 1 - (1 - globalProgress) ** 3;
        const orbitTurnTravelled = holdPoseLockedThisFrame
          ? 0
          : (globalProgress >= 1
            ? orbitPath
            : orbitPath * (orbitEased + transition.orbitPlan.entryShare * (orbitEntryEased - orbitEased)));
        // Distance and framing follow the turn (camera.spiral), not the clock.
        // The distance is one expanding spiral from the hero's out to the
        // index's, logarithmic in the turn (heroOverviewSpiralShare), so the
        // radius and the angle are one curve: it widens through the whole orbit
        // and slows with the turn, arriving with it whatever its length. The
        // position is lerped along the index's radial line (the start pose is
        // turned onto it below), so the share of that lerp is the share of the
        // radial distance.
        const spiral = HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.spiral;
        const orbitShare = Math.abs(orbitPath) > 1e-6 ? THREE.MathUtils.clamp(orbitTurnTravelled / orbitPath, 0, 1) : globalProgress;
        const spiralShare = heroOverviewSpiralShare(orbitShare, spiral);
        const spiralTravel = fromRadial > 0.001 && toRadial > 0.001 && Math.abs(toRadial - fromRadial) > 0.001
          ? (fromRadial * (toRadial / fromRadial) ** spiralShare - fromRadial) / (toRadial - fromRadial)
          : spiralShare;
        const cameraTravelEasedProgress = holdPoseLockedThisFrame
          ? 0
          : (globalProgress >= 1 ? 1 : spiralTravel);
        // Look target and FOV: on the explosion through the first part of the
        // turn, then easing round to the index's aim by the turn too
        // (spiral.framingStart → framingEnd), so the index composition builds
        // as the camera spirals out and settles as the turn does. (On the
        // clock from 70% of the turn, most of it came after the turn had
        // slowed: a separate pan left at the end.)
        const framingEasedProgress = holdPoseLockedThisFrame
          ? 0
          : (globalProgress >= 1
            ? 1
            : THREE.MathUtils.smootherstep(orbitShare, spiral?.framingStart ?? 0.4, spiral?.framingEnd ?? 1));
        // The film offset goes to the index's (centred) early in the turn, so the
        // explosion is the centre of the frame through the close orbit rather
        // than pushed aside by the hero's offset.
        const filmOffsetEasedProgress = holdPoseLockedThisFrame
          ? 0
          : (globalProgress >= 1 ? 1 : THREE.MathUtils.smootherstep(orbitShare, 0, spiral?.centerBy ?? 0.3));
        const turnedFromPosition = turnAboutOrbitCenter(fromPose.position.clone(), orbitTurn);
        const turnedFromLookAt = turnAboutOrbitCenter(fromPose.lookAt.clone(), orbitTurn);
        // Both progresses reach exactly 1 as the move completes, so the pose
        // runs on into the index's with no lock-in step at the settle.
        let nextPosition = new THREE.Vector3().lerpVectors(turnedFromPosition, toPose.position, cameraTravelEasedProgress);
        const nextLookAt = globalProgress >= 1 && !holdPoseLockedThisFrame
          ? introLookAtTempRef.current.copy(toPose.lookAt)
          : composeHeroOverviewLookAt(introLookAtTempRef.current, nextPosition, turnedFromLookAt, toPose, framingEasedProgress);
        const nextFov = THREE.MathUtils.lerp(fromFov, toFov, framingEasedProgress);
        const nextFilmOffset = THREE.MathUtils.lerp(fromFilmOffset, toFilmOffset, filmOffsetEasedProgress);
        const holdForwardAxis = new THREE.Vector3().subVectors(turnedFromLookAt, turnedFromPosition);
        if (holdForwardAxis.lengthSq() > 0.000001) holdForwardAxis.normalize();
        else camera.getWorldDirection(holdForwardAxis).normalize();
        let impulseCameraOffset = 0;
        let bulletTimeCameraOffset = 0;
        if (!isFinalPoseLocked && pilotPhase === 'explosionImpulse') {
          const impulseReturnCompleteAt = THREE.MathUtils.clamp(cinematicProgress.returnCompleteAt, 0.05, 1);
          const impulsePulseProgress = phaseProgress < impulseReturnCompleteAt
            ? THREE.MathUtils.clamp(phaseProgress / impulseReturnCompleteAt, 0, 1)
            : 1;
          const impulsePulse = phaseProgress < impulseReturnCompleteAt
            ? easeHeroOverviewPilotProgress(impulsePulseProgress, HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.punchEase)
            : 0;
          impulseCameraOffset = cinematicProgress.punchDistance * impulsePulse;
          if (Math.abs(impulseCameraOffset) > 0.000001) {
            nextPosition = nextPosition.clone().addScaledVector(holdForwardAxis, impulseCameraOffset);
          }
        } else if (!isFinalPoseLocked && pilotPhase === 'bulletTimeSlowdown') {
          const bulletPulse = easeHeroOverviewPilotProgress(phaseProgress, HERO_OVERVIEW_PILOT_CINEMATIC_CONFIG.camera.driftEase);
          bulletTimeCameraOffset = cinematicProgress.driftAmount * bulletPulse;
          if (Math.abs(bulletTimeCameraOffset) > 0.000001) {
            nextPosition = nextPosition.clone().addScaledVector(holdForwardAxis, -bulletTimeCameraOffset);
          }
        }
        const remainingOrbitTurn = orbitTurnTravelled - orbitPath;
        if (Math.abs(remainingOrbitTurn) > 0.0000001) {
          turnAboutOrbitCenter(nextPosition, remainingOrbitTurn);
          turnAboutOrbitCenter(nextLookAt, remainingOrbitTurn);
        }
        // Arrive on the overview's mouse-parallax pose instead of stopping on the bare
        // overview pose and then drifting into the parallax once the zone settles (a
        // second move, just after the stop). The overview's parallax follow runs here
        // on the same refs and ease, faded in with the travel; completion latches it,
        // so the overview writer finds the camera exactly where its parallax puts it.
        const overviewParallaxActive = !isTouchDeviceRef.current && animationData?.cameraState === 'overview';
        const applyOverviewParallax = (position, lookAt, weight) => {
          if (!overviewParallaxActive || !(weight > 0)) return;
          const up = getCanonicalCameraUp();
          const off = new THREE.Vector3().subVectors(position, lookAt);
          off.applyAxisAngle(up, parallaxAzimuthRef.current * weight);
          const right = new THREE.Vector3().crossVectors(up, off).normalize();
          off.applyAxisAngle(right, parallaxPolarRef.current * weight);
          position.copy(lookAt).add(off);
        };
        if (overviewParallaxActive) {
          const parallaxEase = Math.min(Math.max(1 - Math.exp(-PARALLAX_EASE_K * delta), 0.01), 1);
          parallaxAzimuthRef.current += (parallaxPointerRef.current.x * PARALLAX_MAX_AZIMUTH - parallaxAzimuthRef.current) * parallaxEase;
          parallaxPolarRef.current += (parallaxPointerRef.current.y * PARALLAX_MAX_POLAR - parallaxPolarRef.current) * parallaxEase;
        }
        applyOverviewParallax(nextPosition, nextLookAt, framingEasedProgress);
        const totalHoldCameraOffset = Math.abs(impulseCameraOffset) + Math.abs(bulletTimeCameraOffset);
        transition.punchDistanceApplied = HERO_OVERVIEW_PILOT_CAMERA_MOTION.explosionImpulse.punchDistance;
        transition.maxImpulseCameraOffset = Math.max(transition.maxImpulseCameraOffset ?? 0, Math.abs(impulseCameraOffset));
        transition.maxBulletTimeCameraOffset = Math.max(transition.maxBulletTimeCameraOffset ?? 0, Math.abs(bulletTimeCameraOffset));
        transition.bulletTimeDriftDistance = transition.maxBulletTimeCameraOffset;
        transition.lastHoldCameraOffset = totalHoldCameraOffset;
        if (pilotPhase === 'overviewTravel' && transition.returnedToHoldPoseBeforeTravel == null) {
          transition.holdPoseDeltaAtTravelStart = totalHoldCameraOffset;
          transition.returnedToHoldPoseBeforeTravel = totalHoldCameraOffset <= 0.0005;
        }
        if (pilotPhase === 'explosionImpulse' || pilotPhase === 'bulletTimeSlowdown') {
          transition.lastPreTravelHoldCameraOffset = totalHoldCameraOffset;
        }
        if (transition.firstTravelFrame == null && cameraTravelEasedProgress > 0.0001) {
          transition.firstTravelFrame = cameraFrameIndexRef.current;
          transition.travelStartTime = state.clock.elapsedTime;
          transition.travelStartProgress = globalProgress;
        }
        if (cinematicProgress.isHoldingCamera) {
          if (Math.abs(nextFov - fromFov) > 0.0001) transition.fovChangedDuringHold = true;
          if (Math.abs((nextFilmOffset ?? 0) - (fromFilmOffset ?? 0)) > 0.0001) transition.filmOffsetChangedDuringHold = true;
        }
        const movedThisFrame = transition.previousCinematicCameraPosition
          ? nextPosition.distanceTo(transition.previousCinematicCameraPosition)
          : 0;
        const distancePhase = pilotPhase === 'complete' ? 'overviewSettle' : pilotPhase;
        transition.phaseDistanceMoved = transition.phaseDistanceMoved ?? getHeroOverviewPilotPhaseMetrics();
        if (transition.phaseDistanceMoved[distancePhase] != null) {
          transition.phaseDistanceMoved[distancePhase] += movedThisFrame;
        }
        transition.previousCinematicCameraPosition = nextPosition.clone();
        const upCorrection = applyCanonicalCameraUp();
        // The shockwave as the crystal splits (camera.impact): a recoil straight
        // back along the view and a slight roll, added to the orbit's pose for a
        // quarter of a second; the orbit itself (and everything that reads the
        // pose back) is untouched. The shudder's sideways knock goes on after
        // the aim, so the camera is shoved off its line rather than re-aimed at
        // the crystal.
        const impact = getCameraImpact(nextPosition, nextLookAt, transition.orbitPlan?.direction ?? 1, nextFov, camera.aspect);
        camera.position.copy(nextPosition);
        if (impact.recoil > 0) {
          camera.position.addScaledVector(
            impactBackTempRef.current.subVectors(nextPosition, nextLookAt).normalize(),
            impact.recoil,
          );
        }
        camera.lookAt(nextLookAt);
        if (impact.shudderX !== 0) camera.translateX(impact.shudderX);
        if (impact.shudderY !== 0) camera.translateY(impact.shudderY);
        if (impact.roll !== 0) camera.rotateZ(impact.roll);
        camera.fov = nextFov;
        camera.filmOffset = nextFilmOffset;
        camera.updateProjectionMatrix();
        if (holdPoseLockedThisFrame && livePoseBeforeFirstPilotWrite) {
          const firstPilotWriteLiveCameraMoveDistance = camera.position.distanceTo(livePoseBeforeFirstPilotWrite.position);
          const firstPilotWriteLiveLookAtMoveDistance = nextLookAt.distanceTo(livePoseBeforeFirstPilotWrite.lookAt);
          transition.firstPilotWriteLiveCameraMoveDistance = firstPilotWriteLiveCameraMoveDistance;
          transition.firstPilotWriteLiveLookAtMoveDistance = firstPilotWriteLiveLookAtMoveDistance;
          transition.firstPilotWriteMovedLiveCamera = firstPilotWriteLiveCameraMoveDistance > 0.001 || firstPilotWriteLiveLookAtMoveDistance > 0.001;
          transition.firstPilotWriteMoveDistance = Number.isFinite(transition.distanceBetweenPilotHoldPoseAndHeroOrbit)
            ? transition.distanceBetweenPilotHoldPoseAndHeroOrbit
            : firstPilotWriteLiveCameraMoveDistance;
          transition.firstPilotWriteLookAtMoveDistance = Number.isFinite(transition.startLookAtJumpDistance)
            ? transition.startLookAtJumpDistance
            : firstPilotWriteLiveLookAtMoveDistance;
          transition.firstPilotWriteMovedCamera = transition.firstPilotWriteMoveDistance > 0.001 || transition.firstPilotWriteLookAtMoveDistance > 0.001;
          transition.respectsCurrentHeroOrbitPose = transition.doesPilotHoldMatchHeroOrbit !== false;
        }
        currentTarget.current.position.copy(nextPosition);
        currentTarget.current.lookAt.copy(nextLookAt);
        currentTarget.current.fov = camera.fov;
        currentTarget.current.filmOffset = camera.filmOffset;
        currentTarget.current.up = camera.up.clone();
        cameraMoveProgressRef.current = globalProgress;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = globalProgress;
        animationData?.setCameraMoveProgress?.(globalProgress);
        animationData?.setCameraSettled?.(globalProgress >= 1);
        cameraSettledRef.current = globalProgress >= 1;
        guardRecord('HERO_OVERVIEW_PILOT', ['position', 'lookAt', 'fov', 'filmOffset', 'currentTarget'], 'hero->overview', 'hero-overview-pilot-active');
        logCameraWrite(state, 'HERO_OVERVIEW_PILOT', 'hero-overview-pilot-active', nextLookAt, true, true);
        const distanceToTarget = safeDistance(camera.position, toPose.position);
        const lookAtDeltaToTarget = safeDistance(nextLookAt, toPose.lookAt);
        const filmOffsetDeltaToTarget = round4(Math.abs((camera.filmOffset ?? 0) - (toFilmOffset ?? 0)));
        const prePilotTraceStore = getHeroOverviewPrePilotHeroTraceStore();
        if (prePilotTraceStore.pilotFirstWriteFrame != null && cameraFrameIndexRef.current <= prePilotTraceStore.pilotFirstWriteFrame + 5) {
          pushHeroOverviewPrePilotHeroTrace({
            eventType: 'pilot-frame-after-write',
            frame: cameraFrameIndexRef.current,
            t: round4(state.clock.elapsedTime),
            state: animationData?.state ?? null,
            cameraState: animationData?.cameraState ?? null,
            viewMode: animationData?.viewMode ?? null,
            phase: pilotPhase,
            selectedProject: animationData?.selectedProject ?? null,
            writerId: 'HERO_OVERVIEW_PILOT',
            writerReason: 'hero-overview-pilot-active',
            cameraPosition: vectorToPlain(camera.position),
            cameraLookAt: vectorToPlain(nextLookAt),
            fov: round4(camera.fov),
            filmOffset: round4(camera.filmOffset),
            authoritativeHeroPose: heroOverviewPoseToPlain(transition.lastAuthoritativeHeroPoseBeforePilotLock),
            heroOrbitPose: heroOverviewPoseToPlain(transition.lastHeroOrbitPoseBeforePilotLock),
            finalCameraPoseAtEndOfFrame: heroOverviewPoseToPlain(cloneHeroOverviewLiveCameraPose('pilot-frame-after-write', { writerId: 'HERO_OVERVIEW_PILOT', writerReason: 'hero-overview-pilot-active', frame: cameraFrameIndexRef.current, t: state.clock.elapsedTime })),
            pilotActivationFrame: prePilotTraceStore.pilotActivationFrame,
            pilotFirstWriteFrame: prePilotTraceStore.pilotFirstWriteFrame,
            pilotLockedHoldPose: heroOverviewPoseToPlain(transition.fromPose),
            lastWriterBeforePilotLock: transition.lastWriterBeforePilotLock ?? null,
            lastHeroWriterBeforePilotLock: transition.lastHeroWriterBeforePilotLock ?? null,
            lastHeroOrbitPoseBeforePilotLock: heroOverviewPoseToPlain(transition.lastHeroOrbitPoseBeforePilotLock),
            lastAuthoritativeHeroPoseBeforePilotLock: heroOverviewPoseToPlain(transition.lastAuthoritativeHeroPoseBeforePilotLock),
            distanceBetweenHeroOrbitAndAuthoritativeHero: round4(transition.distanceBetweenHeroOrbitAndAuthoritativeHero),
            distanceBetweenPilotHoldPoseAndHeroOrbit: round4(transition.distanceBetweenPilotHoldPoseAndHeroOrbit),
            distanceBetweenPilotHoldPoseAndAuthoritativeHero: round4(transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero),
            doesPilotHoldMatchHeroOrbit: transition.doesPilotHoldMatchHeroOrbit,
            doesPilotHoldMatchAuthoritativeHero: transition.doesPilotHoldMatchAuthoritativeHero,
            heroOrbitAngle: round4(transition.fromPose?.heroOrbitAngle ?? heroOrbitAngle.current),
            heroOrbitActive: Boolean(transition.lastHeroOrbitPoseBeforePilotLock?.heroOrbitActive),
            authoritativeHeroActive: transition.lastHeroWriterBeforePilotLock === 'AUTHORITATIVE_HERO',
          });
          pushHeroOverviewVisibleCompositionSample({
            eventType: 'pilot-frame-after-write',
            state,
            phase: pilotPhase,
            writerId: 'HERO_OVERVIEW_PILOT',
            writerReason: 'hero-overview-pilot-active',
            pilotHoldPose: transition.fromPose,
          });
        }
        pushHeroOverviewPilotSample({
          type: globalProgress >= 1 ? 'completion-handoff' : 'pilot-frame',
          pilotDiagnosticVersion: 'Milestone E config-driven cinematic tuning',
          pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning',
          t: round4(state.clock.elapsedTime),
          frame: cameraFrameIndexRef.current,
          key: pilot.key,
          activationFromPoseSource: transition.activationFromPoseSource ?? null,
          activeHoldPoseSource: transition.activeHoldPoseSource ?? null,
          fromPoseSource: transition.fromPoseSource ?? null,
          fromLookAtSource: transition.fromLookAtSource ?? null,
          holdPoseLockedAtFrame: transition.holdPoseLockedAtFrame ?? null,
          holdPoseLockedAtPhase: transition.holdPoseLockedAtPhase ?? null,
          holdPoseLockedAfterHeroOrbitWrite: transition.holdPoseLockedAfterHeroOrbitWrite ?? null,
          holdPosePreviousWriter: transition.holdPosePreviousWriter ?? null,
          holdPosePreviousWriterReason: transition.holdPosePreviousWriterReason ?? null,
          orbitPhaseOrAngleAtCapture: transition.orbitPhaseOrAngleAtCapture ?? null,
          lastWriterBeforePilotLock: transition.lastWriterBeforePilotLock ?? null,
          lastHeroWriterBeforePilotLock: transition.lastHeroWriterBeforePilotLock ?? null,
          lastHeroOrbitPoseBeforePilotLock: heroOverviewPoseToPlain(transition.lastHeroOrbitPoseBeforePilotLock),
          lastAuthoritativeHeroPoseBeforePilotLock: heroOverviewPoseToPlain(transition.lastAuthoritativeHeroPoseBeforePilotLock),
          distanceBetweenHeroOrbitAndAuthoritativeHero: round4(transition.distanceBetweenHeroOrbitAndAuthoritativeHero),
          distanceBetweenPilotHoldPoseAndHeroOrbit: round4(transition.distanceBetweenPilotHoldPoseAndHeroOrbit),
          distanceBetweenPilotHoldPoseAndAuthoritativeHero: round4(transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero),
          doesPilotHoldMatchHeroOrbit: transition.doesPilotHoldMatchHeroOrbit,
          doesPilotHoldMatchAuthoritativeHero: transition.doesPilotHoldMatchAuthoritativeHero,
          ...flattenVector('liveCameraBeforeFirstPilotWrite', transition.liveCameraBeforeFirstPilotWrite),
          ...flattenVector('liveLookAtBeforeFirstPilotWrite', transition.liveLookAtBeforeFirstPilotWrite),
          ...flattenVector('heldCamera', fromPose.position),
          ...flattenVector('heldLookAt', fromPose.lookAt),
          holdPosePositionDeltaFromLiveAtLock: round4(transition.holdPosePositionDeltaFromLiveAtLock),
          holdPoseLookAtDeltaFromLiveAtLock: round4(transition.holdPoseLookAtDeltaFromLiveAtLock),
          holdPoseQuaternionDeltaFromLiveAtLock: round4(transition.holdPoseQuaternionDeltaFromLiveAtLock),
          startJumpDistance: round4(transition.startJumpDistance),
          startLookAtJumpDistance: round4(transition.startLookAtJumpDistance),
          firstPilotWriteMovedCamera: transition.firstPilotWriteMovedCamera,
          firstPilotWriteMoveDistance: round4(transition.firstPilotWriteMoveDistance),
          firstPilotWriteLiveCameraMoveDistance: round4(transition.firstPilotWriteLiveCameraMoveDistance),
          firstPilotWriteMovedLiveCamera: transition.firstPilotWriteMovedLiveCamera,
          respectsCurrentHeroOrbitPose: transition.respectsCurrentHeroOrbitPose,
          phase: pilotPhase,
          cameraMode: cinematicProgress.cameraMode,
          phaseEasing: cinematicProgress.phaseEasing,
          punchDistanceApplied: round4(transition.punchDistanceApplied),
          currentImpulseCameraOffset: round4(impulseCameraOffset),
          maxImpulseCameraOffset: round4(transition.maxImpulseCameraOffset),
          explosionImpulseMaxOffset: round4(transition.maxImpulseCameraOffset),
          returnedToHoldPoseBeforeTravel: transition.returnedToHoldPoseBeforeTravel,
          holdPoseDeltaAtTravelStart: round4(transition.holdPoseDeltaAtTravelStart),
          currentBulletTimeCameraOffset: round4(bulletTimeCameraOffset),
          bulletTimeDriftDistance: round4(transition.bulletTimeDriftDistance),
          phaseStart: round4(cinematicProgress.phaseStart),
          phaseEnd: round4(cinematicProgress.phaseEnd),
          phaseProgress: round4(phaseProgress),
          phaseLocalProgress: round4(cinematicProgress.phaseLocalProgress),
          cameraTravelProgress: round4(cinematicProgress.cameraTravelProgress),
          cameraTravelEasedProgress: round4(cameraTravelEasedProgress),
          cameraTravelEasing: cinematicProgress.cameraTravelEasing,
          heldCameraPosition: cinematicProgress.isHoldingCamera ? vectorToPlain(fromPose.position) : null,
          heldLookAt: cinematicProgress.isHoldingCamera ? vectorToPlain(fromPose.lookAt) : null,
          isHoldingCamera: cinematicProgress.isHoldingCamera,
          firstTravelFrame: transition.firstTravelFrame,
          travelStartTime: round4(transition.travelStartTime),
          travelStartProgress: round4(transition.travelStartProgress),
          travelDuration: round4(transition.travelDuration),
          settleStartProgress: round4(transition.settleStartProgress),
          finalPoseLocked: isFinalPoseLocked,
          distanceMovedDuringFractureCharge: round4(transition.phaseDistanceMoved?.fractureCharge ?? 0),
          distanceMovedDuringExplosionImpulse: round4(transition.phaseDistanceMoved?.explosionImpulse ?? 0),
          distanceMovedDuringBulletTimeSlowdown: round4(transition.phaseDistanceMoved?.bulletTimeSlowdown ?? 0),
          distanceMovedDuringOverviewTravel: round4(transition.phaseDistanceMoved?.overviewTravel ?? 0),
          distanceMovedDuringOverviewSettle: round4(transition.phaseDistanceMoved?.overviewSettle ?? 0),
          fovChangedDuringHold: Boolean(transition.fovChangedDuringHold),
          filmOffsetChangedDuringHold: Boolean(transition.filmOffsetChangedDuringHold),
          globalProgress: round4(globalProgress),
          orbitShare: round4(orbitShare),
          spiralShare: round4(spiralShare),
          framingShare: round4(framingEasedProgress),
          orbitRadius: round4(Math.hypot(camera.position.x - orbitCenter.x, camera.position.z - orbitCenter.z)),
          fragmentClusterNdc: projectFragmentClusterForDiagnostics(camera),
          monotonicGlobalProgress: round4(monotonicGlobalProgress),
          rawSharedProgress: round4(rawSharedProgress),
          runtimeProgress: round4(runtimeProgress),
          explosionProgress: round4(explosionProgress),
          elapsedProgress: round4(elapsedProgress),
          rawProgressCandidate: round4(progressCandidate),
          previousMonotonicGlobalProgress: round4(previousMonotonicProgress),
          progressSource: transition.progressSource,
          progressSourceUsedForCameraWrite: transition.progressSourceUsedForCameraWrite ?? 'config-duration-elapsed-progress',
          globalProgressPrintedSource: transition.progressSourceUsedForCameraWrite ?? 'config-duration-elapsed-progress',
          cameraRunElapsedSeconds: round4(cameraRunElapsedSeconds),
          cameraRunProgress: round4(progressCandidate),
          resolvedTotalDurationSeconds: round4(resolvedCameraDurationSeconds),
          totalDurationSecondsActivelyControlsCameraProgress: Boolean(transition.progressSourceIsConfigDurationControlled),
          progressWentBackwards,
          progressWasClampedToMonotonic,
          runtimePhase,
          activeWriter: 'HERO_OVERVIEW_PILOT',
          writerReason: 'hero-overview-pilot-active',
          cameraPosition: vectorToPlain(camera.position),
          currentLookAt: vectorToPlain(nextLookAt),
          ...flattenPilotPoseFields({
            cameraPosition: camera.position,
            lookAt: nextLookAt,
            targetPosition: toPose.position,
            targetLookAt: toPose.lookAt,
            fromPosition: fromPose.position,
            fromLookAt: fromPose.lookAt,
          }),
          fov: round4(camera.fov),
          targetFov: round4(toFov),
          fromFov: round4(fromFov),
          filmOffset: round4(camera.filmOffset),
          targetFilmOffset: round4(toFilmOffset),
          fromFilmOffset: round4(fromFilmOffset),
          ...flattenVector('fromUp', fromPose.up),
          targetPosition: vectorToPlain(toPose.position),
          targetLookAt: vectorToPlain(toPose.lookAt),
          targetPoseSource: transition.targetPoseSource ?? toPose.meta?.source ?? null,
          activeToPoseSource: toPose.meta?.source ?? transition.targetPoseSource ?? null,
          activeToPoseFov: round4(toPose.fov),
          activeToPoseFilmOffset: round4(toPose.filmOffset),
          ...flattenVector('activeToPose', toPose.position),
          resolverPoseFov: round4(transition.resolverOverviewPose?.fov),
          resolverPoseFilmOffset: round4(transition.resolverOverviewPose?.filmOffset),
          legacyFinalPoseFov: round4(ensuredTarget.legacyFinalPose?.fov),
          legacyFinalPoseFilmOffset: round4(ensuredTarget.legacyFinalPose?.filmOffset),
          diagnosticTargetSource: 'camera-write-toPose',
          cameraWriteTargetSource: toPose.meta?.source ?? transition.targetPoseSource ?? null,
          completionTargetSource: globalProgress >= 1 ? (toPose.meta?.source ?? transition.targetPoseSource ?? null) : null,
          targetWasOverwritten: Boolean(transition.targetWasOverwritten || ensuredTarget.targetWasOverwritten),
          targetOverwriteReason: transition.targetOverwriteReason ?? ensuredTarget.targetOverwriteReason ?? null,
          distanceToTarget,
          lookAtDeltaToTarget,
          filmOffsetDeltaToTarget,
          distanceFromCameraToLookAt: safeDistance(camera.position, nextLookAt),
          targetCameraToLookAtDistance: safeDistance(toPose.position, toPose.lookAt),
          ...getCameraOrientationDiagnostics({
            targetUp: transition.targetUp ?? getCanonicalCameraUp(),
            expectedUp: getCanonicalCameraUp(),
            orientationSource: 'pilot-lookAt-canonical-up',
            upSource: 'canonical-world-up',
            previousFramePoseUp: previousFramePoseRef.current?.up ?? null,
            currentTargetUp: currentTarget.current?.up ?? null,
            handoffUp: heroToOverviewHandoffPendingRef.current?.finalUp ?? null,
            firstNormalOverviewUp: transition.firstNormalOverviewUp ?? null,
            rollCorrectedThisFrame: upCorrection.corrected,
            rollCorrectionReason: upCorrection.corrected ? 'camera.up-normalized-before-pilot-lookAt' : null,
          }),
          fromPoseRecaptured: false,
          targetPoseRecalculated: false,
          pilotStartedThisFrame: false,
          duplicateStartSuppressed: false,
          transitionObjectReinitialized: false,
          runRestarted: false,
          legacyWriterBlocked: true,
          fallbackBlocked: true,
          ownsCameraInMilestoneB: true,
          legacyForcedWriterBlocked: true,
          blockedLegacyWriterCount: transition.blockedLegacyWriterCount ?? 0,
          competingWriterDetected: false,
          completed: globalProgress >= 1,
        });
        if (globalProgress >= 1) {
          camera.up.copy(getCanonicalCameraUp());
          camera.position.copy(toPose.position);
          applyOverviewParallax(camera.position, toPose.lookAt, 1);
          if (overviewParallaxActive) parallaxLatchRef.current = true;
          camera.lookAt(toPose.lookAt);
          camera.fov = toFov;
          camera.filmOffset = toFilmOffset;
          camera.updateProjectionMatrix();
          currentTarget.current.position.copy(toPose.position);
          currentTarget.current.lookAt.copy(toPose.lookAt);
          currentTarget.current.fov = camera.fov;
          currentTarget.current.filmOffset = camera.filmOffset;
          currentTarget.current.up = camera.up.clone();
          transition.completionUp = camera.up.clone();
          const finalRenderedLookAt = getCameraLookAtFromTransform();
          const fractureTiltActiveAtCompletion = Boolean(fractureTiltActiveRef.current);
          const fractureTiltValueAtCompletion = Number.isFinite(fractureTiltRef.current) ? fractureTiltRef.current : 0;
          const heroExplosionTransitionActiveAtCompletion = Boolean(heroExplosionTransitionRef.current.active);
          fractureTiltActiveRef.current = false;
          fractureTiltRef.current = 0;
          heroExplosionTransitionRef.current.active = false;
          const takeoverFlagsClearedAtCompletion =
            !fractureTiltActiveRef.current &&
            Math.abs(fractureTiltRef.current) <= 0.00001 &&
            !heroExplosionTransitionRef.current.active;
          transition.takeoverFlagsClearedAtCompletion = takeoverFlagsClearedAtCompletion;
          transition.fractureTiltActiveAtCompletion = fractureTiltActiveAtCompletion;
          transition.fractureTiltValueAtCompletion = fractureTiltValueAtCompletion;
          transition.heroExplosionTransitionActiveAtCompletion = heroExplosionTransitionActiveAtCompletion;
          previousFramePoseRef.current = {
            position: camera.position.clone(),
            lookAt: toPose.lookAt.clone(),
            renderedLookAt: finalRenderedLookAt.clone(),
            fov: camera.fov,
            filmOffset: camera.filmOffset,
            up: camera.up.clone(),
            quaternion: camera.quaternion.clone(),
            state: animationData?.state ?? null,
            cameraState: animationData?.cameraState ?? null,
            viewMode: animationData?.viewMode ?? null,
            focusedProject: animationData?.focusedProject ?? null,
          };
          transition.completed = true;
          transition.endDistanceToOverviewTarget = safeDistance(camera.position, toPose.position);
          transition.finalFilmOffsetDelta = round4(Math.abs((camera.filmOffset ?? 0) - (toFilmOffset ?? 0)));
          pilot.active = false;
          heroToOverviewTransitionStartedForExitRef.current = true;
          authoritativeHeroToOverviewTransitionRef.current.active = false;
          heroToOverviewHandoffPendingRef.current = {
            finalPosition: camera.position.clone(),
            finalTargetPosition: toPose.position.clone(),
            finalLookAt: toPose.lookAt.clone(),
            finalRenderedLookAt: finalRenderedLookAt.clone(),
            finalFilmOffset: camera.filmOffset,
            finalUp: camera.up.clone(),
            finalQuaternion: camera.quaternion.clone(),
          };
          heroToOverviewHandoffLockFramesRef.current = HERO_TO_OVERVIEW_HANDOFF_LOCK_FRAMES;
          pushHeroOverviewPilotSample({
            type: 'pilot-completion-finalized',
            pilotDiagnosticVersion: 'Milestone E config-driven cinematic tuning',
            pilotCinematicMilestone: 'Milestone E config-driven cinematic tuning',
            t: round4(state.clock.elapsedTime),
            frame: cameraFrameIndexRef.current,
            key: pilot.key,
            activationFromPoseSource: transition.activationFromPoseSource ?? null,
            activeHoldPoseSource: transition.activeHoldPoseSource ?? null,
            fromPoseSource: transition.fromPoseSource ?? null,
            fromLookAtSource: transition.fromLookAtSource ?? null,
            holdPoseLockedAtFrame: transition.holdPoseLockedAtFrame ?? null,
            holdPoseLockedAtPhase: transition.holdPoseLockedAtPhase ?? null,
            holdPoseLockedAfterHeroOrbitWrite: transition.holdPoseLockedAfterHeroOrbitWrite ?? null,
            holdPosePreviousWriter: transition.holdPosePreviousWriter ?? null,
            holdPosePreviousWriterReason: transition.holdPosePreviousWriterReason ?? null,
            orbitPhaseOrAngleAtCapture: transition.orbitPhaseOrAngleAtCapture ?? null,
            lastWriterBeforePilotLock: transition.lastWriterBeforePilotLock ?? null,
            lastHeroWriterBeforePilotLock: transition.lastHeroWriterBeforePilotLock ?? null,
            lastHeroOrbitPoseBeforePilotLock: heroOverviewPoseToPlain(transition.lastHeroOrbitPoseBeforePilotLock),
            lastAuthoritativeHeroPoseBeforePilotLock: heroOverviewPoseToPlain(transition.lastAuthoritativeHeroPoseBeforePilotLock),
            distanceBetweenHeroOrbitAndAuthoritativeHero: round4(transition.distanceBetweenHeroOrbitAndAuthoritativeHero),
            distanceBetweenPilotHoldPoseAndHeroOrbit: round4(transition.distanceBetweenPilotHoldPoseAndHeroOrbit),
            distanceBetweenPilotHoldPoseAndAuthoritativeHero: round4(transition.distanceBetweenPilotHoldPoseAndAuthoritativeHero),
            doesPilotHoldMatchHeroOrbit: transition.doesPilotHoldMatchHeroOrbit,
            doesPilotHoldMatchAuthoritativeHero: transition.doesPilotHoldMatchAuthoritativeHero,
            ...flattenVector('liveCameraBeforeFirstPilotWrite', transition.liveCameraBeforeFirstPilotWrite),
            ...flattenVector('liveLookAtBeforeFirstPilotWrite', transition.liveLookAtBeforeFirstPilotWrite),
            ...flattenVector('heldCamera', transition.fromPose?.position),
            ...flattenVector('heldLookAt', transition.fromPose?.lookAt),
            holdPosePositionDeltaFromLiveAtLock: round4(transition.holdPosePositionDeltaFromLiveAtLock),
            holdPoseLookAtDeltaFromLiveAtLock: round4(transition.holdPoseLookAtDeltaFromLiveAtLock),
            holdPoseQuaternionDeltaFromLiveAtLock: round4(transition.holdPoseQuaternionDeltaFromLiveAtLock),
            startJumpDistance: round4(transition.startJumpDistance),
            startLookAtJumpDistance: round4(transition.startLookAtJumpDistance),
            firstPilotWriteMovedCamera: transition.firstPilotWriteMovedCamera,
            firstPilotWriteMoveDistance: round4(transition.firstPilotWriteMoveDistance),
            firstPilotWriteLiveCameraMoveDistance: round4(transition.firstPilotWriteLiveCameraMoveDistance),
            firstPilotWriteMovedLiveCamera: transition.firstPilotWriteMovedLiveCamera,
            respectsCurrentHeroOrbitPose: transition.respectsCurrentHeroOrbitPose,
            phase: 'complete',
            cameraMode: 'complete',
            phaseEasing: 'complete',
            punchDistanceApplied: round4(transition.punchDistanceApplied),
            currentImpulseCameraOffset: 0,
            maxImpulseCameraOffset: round4(transition.maxImpulseCameraOffset),
            explosionImpulseMaxOffset: round4(transition.maxImpulseCameraOffset),
            returnedToHoldPoseBeforeTravel: transition.returnedToHoldPoseBeforeTravel,
            holdPoseDeltaAtTravelStart: round4(transition.holdPoseDeltaAtTravelStart),
            currentBulletTimeCameraOffset: 0,
            bulletTimeDriftDistance: round4(transition.bulletTimeDriftDistance),
            phaseStart: 1,
            phaseEnd: 1,
            phaseLocalProgress: 1,
            cameraTravelProgress: 1,
            cameraTravelEasedProgress: 1,
            cameraTravelEasing: 'complete',
            heldCameraPosition: null,
            heldLookAt: null,
            isHoldingCamera: false,
            firstTravelFrame: transition.firstTravelFrame,
            travelStartTime: round4(transition.travelStartTime),
            travelStartProgress: round4(transition.travelStartProgress),
            travelDuration: round4(transition.travelDuration),
            settleStartProgress: round4(transition.settleStartProgress),
            finalPoseLocked: true,
            distanceMovedDuringFractureCharge: round4(transition.phaseDistanceMoved?.fractureCharge ?? 0),
            distanceMovedDuringExplosionImpulse: round4(transition.phaseDistanceMoved?.explosionImpulse ?? 0),
            distanceMovedDuringBulletTimeSlowdown: round4(transition.phaseDistanceMoved?.bulletTimeSlowdown ?? 0),
            distanceMovedDuringOverviewTravel: round4(transition.phaseDistanceMoved?.overviewTravel ?? 0),
            distanceMovedDuringOverviewSettle: round4(transition.phaseDistanceMoved?.overviewSettle ?? 0),
            fovChangedDuringHold: Boolean(transition.fovChangedDuringHold),
            filmOffsetChangedDuringHold: Boolean(transition.filmOffsetChangedDuringHold),
            globalProgress: 1,
            monotonicGlobalProgress: 1,
            activeWriter: 'HERO_OVERVIEW_PILOT',
            writerReason: 'hero-overview-pilot-completion-finalized',
            activeToPoseSource: toPose.meta?.source ?? transition.targetPoseSource ?? null,
            activeToPoseFov: round4(toPose.fov),
            activeToPoseFilmOffset: round4(toPose.filmOffset),
            cameraWriteTargetSource: toPose.meta?.source ?? transition.targetPoseSource ?? null,
            completionTargetSource: toPose.meta?.source ?? transition.targetPoseSource ?? null,
            ...flattenVector('finalUp', camera.up),
            ...flattenVector('previousFramePoseUp', previousFramePoseRef.current?.up),
            fractureTiltActiveAtCompletion,
            fractureTiltValueAtCompletion: round4(fractureTiltValueAtCompletion),
            heroExplosionTransitionActiveAtCompletion,
            takeoverFlagsClearedAtCompletion,
            takeoverFlagsClearedBeforeFirstNormalOverview: takeoverFlagsClearedAtCompletion,
            postPilotFractureReentryDetected: false,
            postPilotOrientationDelta: 0,
            postPilotRollDelta: getRollDeltaFromWorldUp(camera.up),
            firstNormalOverviewFrameWriter: null,
            firstNormalOverviewFrameLookAtSource: null,
            ...getCameraOrientationDiagnostics({
              targetUp: transition.targetUp ?? getCanonicalCameraUp(),
              expectedUp: getCanonicalCameraUp(),
              orientationSource: 'pilot-completion-final-camera-transform',
              upSource: 'canonical-world-up',
              previousFramePoseUp: previousFramePoseRef.current?.up ?? null,
              currentTargetUp: currentTarget.current?.up ?? null,
              handoffUp: heroToOverviewHandoffPendingRef.current?.finalUp ?? null,
              firstNormalOverviewUp: null,
              rollCorrectedThisFrame: false,
              rollCorrectionReason: null,
            }),
            fromPoseRecaptured: false,
            targetPoseRecalculated: false,
            completed: true,
          });
          cameraMoveProgressRef.current = 1;
          if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
          animationData?.setCameraMoveProgress?.(1);
          animationData?.setCameraSettled?.(true);
        }
        return;
      }
    }
    sampleProjectOverviewPilotParity({
      state,
      prevCameraState,
      nextCameraState,
      projectId: focusedProject,
      sourceProjectId: lastProjectToOverviewSourceProjectIdRef.current ?? previousFramePoseRef.current?.focusedProject ?? animationData?.selectedProject ?? focusedProject ?? null,
      sourceProjectIdUnavailableReason: 'previous-frame-focusedProject-and-selectedProject-missing',
    });
    sampleProjectProjectPilotParity({
      state,
      prevCameraState,
      nextCameraState,
      fromProjectId: projectProjectFromId,
      toProjectId: projectProjectToId,
      progressEasingSource: isProjectToProjectPilotEnabled() ? 'project-to-project:facet-synced-settle' : 'legacy-camera-move-progress',
    });

    if (import.meta.env.DEV && pilotHandoffDebugRef.current.pending && animationData?.cameraState === 'project') {
      const handoff = pilotHandoffDebugRef.current.pending;
      const firstLegacyPose = {
        position: camera.position.clone(),
        lookAt: currentTarget.current.lookAt.clone(),
        fov: camera.fov,
        filmOffset: camera.filmOffset,
      };
      console.log('[camera-director-pilot] overview-to-project handoff', {
        projectId: handoff.projectId,
        completionReason: handoff.completionReason,
        cameraBeforeHandoff: {
          position: handoff.cameraBeforeHandoff.position.toArray(),
          lookAt: handoff.cameraBeforeHandoff.lookAt.toArray(),
          fov: round4(handoff.cameraBeforeHandoff.fov),
          filmOffset: round4(handoff.cameraBeforeHandoff.filmOffset),
        },
        pilotFinalPose: {
          position: handoff.pilotFinalPose.position.toArray(),
          lookAt: handoff.pilotFinalPose.lookAt.toArray(),
          fov: round4(handoff.pilotFinalPose.fov),
          filmOffset: round4(handoff.pilotFinalPose.filmOffset),
        },
        currentTargetBeforeSync: {
          position: handoff.currentTargetBeforeSync.position.toArray(),
          lookAt: handoff.currentTargetBeforeSync.lookAt.toArray(),
          fov: round4(handoff.currentTargetBeforeSync.fov),
          filmOffset: round4(handoff.currentTargetBeforeSync.filmOffset),
        },
        currentTargetAfterSync: {
          position: handoff.currentTargetAfterSync.position.toArray(),
          lookAt: handoff.currentTargetAfterSync.lookAt.toArray(),
          fov: round4(handoff.currentTargetAfterSync.fov),
          filmOffset: round4(handoff.currentTargetAfterSync.filmOffset),
        },
        firstLegacyFramePose: {
          position: firstLegacyPose.position.toArray(),
          lookAt: firstLegacyPose.lookAt.toArray(),
          fov: round4(firstLegacyPose.fov),
          filmOffset: round4(firstLegacyPose.filmOffset),
        },
        deltaPilotFinalToCurrentTargetAfterSync: {
          position: round4(handoff.pilotFinalPose.position.distanceTo(handoff.currentTargetAfterSync.position)),
          lookAt: round4(handoff.pilotFinalPose.lookAt.distanceTo(handoff.currentTargetAfterSync.lookAt)),
          fov: round4(Math.abs(handoff.pilotFinalPose.fov - handoff.currentTargetAfterSync.fov)),
          filmOffset: round4(Math.abs((handoff.pilotFinalPose.filmOffset ?? 0) - (handoff.currentTargetAfterSync.filmOffset ?? 0))),
        },
        deltaPilotFinalToFirstLegacyFrame: {
          position: round4(handoff.pilotFinalPose.position.distanceTo(firstLegacyPose.position)),
          lookAt: round4(handoff.pilotFinalPose.lookAt.distanceTo(firstLegacyPose.lookAt)),
          fov: round4(Math.abs(handoff.pilotFinalPose.fov - firstLegacyPose.fov)),
          filmOffset: round4(Math.abs((handoff.pilotFinalPose.filmOffset ?? 0) - (firstLegacyPose.filmOffset ?? 0))),
        },
      });
      pilotHandoffDebugRef.current.pending = null;
    }

    if (debugSecond !== lastDebugSecondRef.current && debugSecond % 2 === 0) {
      lastDebugSecondRef.current = debugSecond;
      if (globalThis.__UCC_VERBOSE__) console.log('[UnifiedCameraController] useFrame running', {
        elapsed: state.clock.elapsedTime,
        cameraPosition: camera.position.toArray(),
        cameraFilmOffset: camera.filmOffset,
      });
    }
    const isEvenDebugSecond = debugSecond % 2 === 0;
    const shouldLogBranch = isEvenDebugSecond && debugSecond !== lastBranchDebugSecondRef.current;
    if (shouldLogBranch) {
      lastBranchDebugSecondRef.current = debugSecond;
      if (globalThis.__UCC_VERBOSE__) console.log('[UCC STATE SNAPSHOT]', {
        elapsed: state.clock.elapsedTime,
        state: animationData?.state,
        cameraState: animationData?.cameraState,
        focusedProject: animationData?.focusedProject ?? null,
        focusedFacet: animationData?.focusedFacet ?? null,
        isIntroActive: introActiveRef.current,
        introStarted: introStartedRef.current,
        introPlayed: introPlayedRef.current,
        isOrbiting: isOrbitingRef.current,
        fractureTiltActive: fractureTiltActiveRef.current,
        simplifiedAnimations,
        hasCurrentTarget: Boolean(currentTarget.current),
        cameraFilmOffset: camera.filmOffset,
      });
    }

    const isAuthoritativePlainHero =
      animationData?.state === 'hero' &&
      animationData?.cameraState === 'hero' &&
      !animationData?.focusedProject &&
      !animationData?.focusedFacet;
    const wasPlainHero = previousWasPlainHeroRef.current;
    if (wasPlainHero && !isAuthoritativePlainHero && latestAuthoritativeHeroSnapshotRef.current) {
      heroExitSnapshotRef.current = {
        ...latestAuthoritativeHeroSnapshotRef.current,
        position: latestAuthoritativeHeroSnapshotRef.current.position.clone(),
        lookAtTarget: latestAuthoritativeHeroSnapshotRef.current.lookAtTarget.clone(),
        center: latestAuthoritativeHeroSnapshotRef.current.center.clone(),
        tuning: { ...(latestAuthoritativeHeroSnapshotRef.current.tuning || {}) },
      };
      console.log('[UCC HERO EXIT SNAPSHOT]', {
        previousState: prevStateRef.current,
        previousCameraState: prevCameraStateRef.current,
        currentState: animationData?.state,
        currentCameraState: animationData?.cameraState,
        snapshotPosition: heroExitSnapshotRef.current.position.toArray(),
        snapshotLookAt: heroExitSnapshotRef.current.lookAtTarget.toArray(),
        snapshotFilmOffset: heroExitSnapshotRef.current.filmOffsetX,
        elapsed: state.clock.elapsedTime,
        reason: 'plain-hero-exit',
      });
    }
    if (isAuthoritativePlainHero) {
      heroToOverviewTransitionStartedForExitRef.current = false;
    }
    previousWasPlainHeroRef.current = isAuthoritativePlainHero;

    // Leaving plain hero must only kick off the hero→overview cinematic when the
    // destination is actually overview. Going hero→about (nav click or aggressive
    // scroll) was also triggering this forced transition, which holds the camera at
    // the hero exit pose via AUTHORITATIVE_HERO and never lets the about config apply
    // (camera settled at the hero pose with hero fov/filmOffset). Exclude about.
    const heroExitDestinationIsAbout =
      animationData?.state === 'about' || animationData?.cameraState === 'about';
    const attemptedHeroToOverviewInit =
      FORCE_AUTHORITATIVE_HERO_TO_OVERVIEW_TRANSITION &&
      wasPlainHero &&
      !isAuthoritativePlainHero &&
      !heroExitDestinationIsAbout;
    const alreadyActiveHeroToOverview = Boolean(authoritativeHeroToOverviewTransitionRef.current?.active);
    const startedForExit = heroToOverviewTransitionStartedForExitRef.current;
    const shouldForceHeroToOverviewTransition =
      attemptedHeroToOverviewInit &&
      !alreadyActiveHeroToOverview &&
      !startedForExit &&
      !heroOverviewPilotRef.current.active &&
      // While reversing an interrupted overview→hero back to overview, don't let the
      // legacy forced hero→overview writer grab the camera and snap it to a stale
      // hero snapshot — the reversed simple move owns the camera instead.
      !heroOverviewReversalToOverviewActive;
    if (attemptedHeroToOverviewInit && shouldLogBranch) {
      console.log(
        '[UCC HERO TO OVERVIEW INIT GUARD JSON STRING]\n' +
        JSON.stringify({
          attemptedInit: attemptedHeroToOverviewInit,
          initialized: shouldForceHeroToOverviewTransition,
          alreadyActive: alreadyActiveHeroToOverview,
          startedForExit,
          wasPlainHero,
          isAuthoritativePlainHero,
          previousWasPlainHeroRef: previousWasPlainHeroRef.current,
          progress: round4(authoritativeHeroToOverviewTransitionRef.current?.progress),
          delayElapsed: round4(authoritativeHeroToOverviewTransitionRef.current?.delayElapsed),
          state: animationData?.state ?? null,
          cameraState: animationData?.cameraState ?? null,
        }, null, 2)
      );
    }
    if (shouldForceHeroToOverviewTransition && authoritativeHeroToOverviewTransitionRef.current.active) {
      console.warn('[UCC FORCED TRANSITION RETRIGGER WARNING]', {
        previousStartTime: authoritativeHeroToOverviewTransitionRef.current.startTime,
        newStartTime: state.clock.elapsedTime,
        state: animationData?.state,
        cameraState: animationData?.cameraState,
      });
    }
    if (shouldForceHeroToOverviewTransition && !authoritativeHeroToOverviewTransitionRef.current.active) {
      const heroExitSnapshot = heroExitSnapshotRef.current || latestAuthoritativeHeroSnapshotRef.current || null;
      const latestAuthoritativeSnapshot = latestAuthoritativeHeroSnapshotRef.current || null;
      const currentCameraFallback = {
        position: camera.position.clone(),
        lookAtTarget: getCameraLookAtFromTransform(),
        filmOffsetX: Number.isFinite(camera.filmOffset) ? camera.filmOffset : 0,
      };
      const fromSnapshot = heroExitSnapshot || latestAuthoritativeSnapshot || currentCameraFallback;
      const fromSource = heroExitSnapshot
        ? 'heroExitSnapshot'
        : (latestAuthoritativeSnapshot ? 'latestAuthoritativeHeroSnapshot' : 'currentCameraFallback');
      if (fromSource === 'currentCameraFallback') {
        console.warn('[UCC FORCE HERO TO OVERVIEW START] Missing hero snapshots; using current camera fallback');
      }
      heroToOverviewTransitionStartedForExitRef.current = true;
      heroOverviewCameraHookPhaseLoggedRef.current.clear();
      heroOverviewCameraHookBranchLoggedRef.current = false;
      heroOverviewCameraTimingResolvedLoggedRef.current = false;
      heroOverviewCameraCurveSampleLoggedRef.current.clear();
      heroToOverviewSharedProgressMaxRef.current = 0;
      {
        const authoritativeFromPosition = fromSnapshot.position.clone();
        const authoritativeFromLookAt = fromSnapshot.lookAtTarget.clone();
        const authoritativeFromFilmOffset =
          Number.isFinite(fromSnapshot.filmOffsetX) ? fromSnapshot.filmOffsetX : 0;
        const overviewPosition = toVector3(config?.cameraPositions?.overview)
          .add(toVector3(config?.cameraOffsets?.global?.position))
          .add(toVector3(config?.cameraOffsets?.zones?.overview?.position));
        const overviewLookAt = toVector3(config?.cameraTargets?.overview)
          .add(toVector3(config?.cameraOffsets?.global?.target))
          .add(toVector3(config?.cameraOffsets?.zones?.overview?.target));
        const dollyViewDir = authoritativeFromPosition.clone().sub(authoritativeFromLookAt).normalize();
        const DOLLY_DISTANCE = 1.25;
        authoritativeHeroToOverviewTransitionRef.current = {
          active: true,
          progress: 0,
          divergenceWarned: false,
          delayElapsed: 0,
          delayStartLogged: false,
          startTime: state.clock.elapsedTime,
          duration: 1.45,
          from: {
            position: authoritativeFromPosition,
            lookAtTarget: authoritativeFromLookAt,
            filmOffsetX: authoritativeFromFilmOffset,
            source: fromSource,
          },
          waypoint: {
            position: authoritativeFromPosition.clone().addScaledVector(dollyViewDir, DOLLY_DISTANCE),
            lookAtTarget: authoritativeFromLookAt.clone(),
            filmOffsetX: authoritativeFromFilmOffset,
          },
          to: {
            position: overviewPosition.clone(),
            lookAtTarget: overviewLookAt.clone(),
            filmOffsetX: 0,
          },
        };
        camera.position.copy(authoritativeHeroToOverviewTransitionRef.current.from.position);
        camera.lookAt(authoritativeHeroToOverviewTransitionRef.current.from.lookAtTarget);
        camera.filmOffset = authoritativeHeroToOverviewTransitionRef.current.from.filmOffsetX;
        camera.updateProjectionMatrix();
        currentTarget.current.position.copy(authoritativeHeroToOverviewTransitionRef.current.from.position);
        currentTarget.current.lookAt.copy(authoritativeHeroToOverviewTransitionRef.current.from.lookAtTarget);
        currentTarget.current.fov = camera.fov;
        const ownershipStart = {
          capturedFromPosition: authoritativeHeroToOverviewTransitionRef.current.from.position.toArray(),
          currentCameraPositionAtOwnershipStart: camera.position.toArray(),
          forcedTransitionActive: authoritativeHeroToOverviewTransitionRef.current.active,
          progress: round4(authoritativeHeroToOverviewTransitionRef.current.progress),
          delayElapsed: round4(authoritativeHeroToOverviewTransitionRef.current.delayElapsed),
          previousState: prevState ?? null,
          previousCameraState: prevCameraState ?? null,
          currentState: animationData?.state ?? null,
          currentCameraState: animationData?.cameraState ?? null,
          ownsCameraBeforeFractureBranches: true,
          fromSource,
          dollyDistance: 1.25,
          dollySplit: 0.35,
        };
        console.log('[UCC HERO TO OVERVIEW IMMEDIATE OWNERSHIP JSON STRING]\n' + JSON.stringify(ownershipStart, null, 2));
        const forcedFrom = authoritativeHeroToOverviewTransitionRef.current.from;
        const forcedFromPosition = forcedFrom.position.clone();
        const forcedFromLookAt = forcedFrom.lookAtTarget.clone();
        const forcedFromFilmOffset = forcedFrom.filmOffsetX;
        const lastAuthoritativeSnapshot = latestAuthoritativeSnapshot;
        const lastAuthoritativePosition = lastAuthoritativeSnapshot?.position?.clone?.() || null;
        const lastAuthoritativeLookAt = lastAuthoritativeSnapshot?.lookAtTarget?.clone?.() || null;
        const lastAuthoritativeFilmOffset = lastAuthoritativeSnapshot?.filmOffsetX ?? null;
        const lastAuthoritativeAngle = lastAuthoritativeSnapshot?.angle ?? null;
        const lastAuthoritativeElapsed = lastAuthoritativeSnapshot?.elapsed ?? null;
        const currentCameraPositionAtStart = camera.position.clone();
        const currentCameraFilmOffsetAtStart = Number.isFinite(camera.filmOffset) ? camera.filmOffset : null;
        const currentLookAtAtStart = currentTarget.current?.lookAt?.clone?.() || null;
        const lastAuthoritativeTuning = lastAuthoritativeSnapshot?.tuning || null;
        const startSourceVerify = {
          lastAuthoritativeHeroPosition: lastAuthoritativePosition?.toArray?.() || null,
          lastAuthoritativeHeroLookAt: lastAuthoritativeLookAt?.toArray?.() || null,
          lastAuthoritativeHeroFilmOffset: round4(lastAuthoritativeFilmOffset),
          lastAuthoritativeHeroAngle: round4(lastAuthoritativeAngle),
          lastAuthoritativeHeroElapsed: round4(lastAuthoritativeElapsed),
          currentCameraPositionAtTransitionStart: currentCameraPositionAtStart.toArray(),
          currentCameraFilmOffsetAtTransitionStart: round4(currentCameraFilmOffsetAtStart),
          forcedFromPosition: forcedFromPosition.toArray(),
          forcedFromLookAt: forcedFromLookAt.toArray(),
          forcedFromFilmOffset: round4(forcedFromFilmOffset),
          deltaLastHeroToForcedPosition: (lastAuthoritativePosition ? round4(lastAuthoritativePosition.distanceTo(forcedFromPosition)) : null),
          deltaLastHeroToForcedLookAt: (lastAuthoritativeLookAt ? round4(lastAuthoritativeLookAt.distanceTo(forcedFromLookAt)) : null),
          deltaCurrentCameraToForcedPosition: round4(currentCameraPositionAtStart.distanceTo(forcedFromPosition)),
          heroTuningRadius: round4(lastAuthoritativeTuning?.radius),
          heroTuningHeight: round4(lastAuthoritativeTuning?.height),
          heroTuningBaseAngle: round4(lastAuthoritativeTuning?.baseAngle),
          heroTuningLookAtYOffset: round4(lastAuthoritativeTuning?.lookAtYOffset),
          heroFilmOffsetX: round4(lastAuthoritativeFilmOffset),
          previousState: prevState ?? null,
          previousCameraState: prevCameraState ?? null,
          currentState: animationData?.state ?? null,
          currentCameraState: animationData?.cameraState ?? null,
        };
        console.log('[UCC HERO TO OVERVIEW START SOURCE VERIFY JSON STRING]\n' + JSON.stringify(startSourceVerify, null, 2));
        const heroExitPosition = heroExitSnapshot?.position?.clone?.() || null;
        const captureVsStart = {
          heroExitSnapshotPosition: heroExitPosition?.toArray?.() || null,
          latestAuthoritativeHeroPosition: lastAuthoritativePosition?.toArray?.() || null,
          currentCameraPositionAtForcedStart: currentCameraPositionAtStart.toArray(),
          forcedFromPosition: forcedFromPosition.toArray(),
          forcedFromSource: fromSource,
          deltaHeroExitToForcedFrom: heroExitPosition ? round4(heroExitPosition.distanceTo(forcedFromPosition)) : null,
          deltaLatestAuthoritativeToForcedFrom: lastAuthoritativePosition ? round4(lastAuthoritativePosition.distanceTo(forcedFromPosition)) : null,
          deltaCurrentCameraToForcedFrom: round4(currentCameraPositionAtStart.distanceTo(forcedFromPosition)),
          previousState: prevState ?? null,
          previousCameraState: prevCameraState ?? null,
          currentState: animationData?.state ?? null,
          currentCameraState: animationData?.cameraState ?? null,
          dollyDistance: 1.25,
          dollySplit: 0.35,
        };
        console.log('[UCC HERO TO OVERVIEW CAPTURE VS START JSON STRING]\n' + JSON.stringify(captureVsStart, null, 2));
        console.log('[UCC FORCE HERO TO OVERVIEW START]', {
          fromSource: authoritativeHeroToOverviewTransitionRef.current.from.source,
          fromPosition: authoritativeHeroToOverviewTransitionRef.current.from.position.toArray(),
          fromLookAt: authoritativeHeroToOverviewTransitionRef.current.from.lookAtTarget.toArray(),
          fromFilmOffset: authoritativeHeroToOverviewTransitionRef.current.from.filmOffsetX,
          toPosition: authoritativeHeroToOverviewTransitionRef.current.to.position.toArray(),
          toLookAt: authoritativeHeroToOverviewTransitionRef.current.to.lookAtTarget.toArray(),
          toFilmOffset: authoritativeHeroToOverviewTransitionRef.current.to.filmOffsetX,
        });
        if (TRACE_HERO_TO_OVERVIEW_CAMERA_STATE) {
          heroToOverviewTraceRef.current = [];
          heroToOverviewTraceMetaRef.current = {
            active: true,
            endTime: 0,
            forcedFinal: null,
            prevSample: null,
          };
          heroToOverviewPhaseBoundaryTraceRef.current = [];
          heroToOverviewPhaseBoundaryMetaRef.current = { switchIndex: null, printed: false };
        }
      }
    }

    const cameFromNonHeroState = prevState !== 'hero' || prevCameraState !== 'hero';
    const shouldForceOverviewToHeroTransition =
      FORCE_AUTHORITATIVE_OVERVIEW_TO_HERO_TRANSITION &&
      (
        (isAuthoritativePlainHero && heroLeftSinceReturnRef.current) ||
        (!wasPlainHero && isAuthoritativePlainHero && cameFromNonHeroState) ||
        // Interrupted hero→overview reversed back to hero: start immediately from
        // the live pose instead of waiting for the reform-pause cameraState flip.
        heroOverviewReversalToHeroDetected
      );
    if (isAuthoritativePlainHero && authoritativeOverviewToHeroTransitionRef.current.active) {
      heroLeftSinceReturnRef.current = false;
    }
    if (shouldForceOverviewToHeroTransition && !authoritativeOverviewToHeroTransitionRef.current.active) {
      heroLeftSinceReturnRef.current = false;
      const center = getHeroOrbitCenter();
      const { tuning } = resolveHeroTuning(config);
      const resolvedHeroFilmOffsetX = resolveHeroFilmOffsetX(center).value;
      // Always back to the hero's own angle, where the intro lands it
      // (introIndexOffsetDegrees round from the index), from wherever the
      // camera comes from: the index, a project, About, an interrupted hero →
      // overview or a deep link. The hero orbit carries on from there.
      const heroArrivalAngle = tuning.baseAngle + resolveIntroLandingOffset(center, tuning);
      const heroDestination = getAuthoritativeHeroCameraSnapshot({
        center,
        tuning,
        filmOffsetX: resolvedHeroFilmOffsetX,
        angleOverride: heroArrivalAngle,
      });
      const heroReturnTo = {
        position: heroDestination.position.clone(),
        lookAtTarget: heroDestination.lookAtTarget.clone(),
        filmOffsetX: Number.isFinite(heroDestination.filmOffsetX) ? heroDestination.filmOffsetX : 0,
        fov: Number.isFinite(animationData?.cameraConfig?.fov) ? animationData.cameraConfig.fov : camera.fov,
        source: 'authoritativeHeroSnapshot(return azimuth)',
      };
      authoritativeOverviewToHeroTransitionRef.current = {
        heroOrbitAzimuthOffset: heroArrivalAngle - tuning.baseAngle,
        active: true,
        divergenceWarned: false,
        ...planCameraReturn({
          to: heroReturnTo,
          toAzimuth: heroArrivalAngle,
          endSpin: tuning.orbitSpeed,
          startTime: state.clock.elapsedTime,
        }),
      };
      console.log('[UCC FORCE OVERVIEW TO HERO START]', {
        fromPosition: authoritativeOverviewToHeroTransitionRef.current.from.position.toArray(),
        fromLookAt: authoritativeOverviewToHeroTransitionRef.current.from.lookAtTarget.toArray(),
        fromFilmOffset: authoritativeOverviewToHeroTransitionRef.current.from.filmOffsetX,
        toPosition: authoritativeOverviewToHeroTransitionRef.current.to.position.toArray(),
        toLookAt: authoritativeOverviewToHeroTransitionRef.current.to.lookAtTarget.toArray(),
        toFilmOffset: authoritativeOverviewToHeroTransitionRef.current.to.filmOffsetX,
        fromSource: authoritativeOverviewToHeroTransitionRef.current.from.source,
        toSource: authoritativeOverviewToHeroTransitionRef.current.to.source,
      });
    }

    // Preemptible reversal (overview→hero): this forced transition is monotonic and
    // non-preemptible (it returns early every frame until it reaches hero). If the
    // user scrolls forward again mid-transition, reverse it in place into a move
    // from the LIVE pose (and its motion) back to the overview resting pose — the
    // same return machinery — instead of flying all the way to hero and snapping
    // back, or handing off to the hero→overview fracture cinematic. Retarget once
    // (guarded by reversedToOverview) so progress isn't reset every frame. About is
    // excluded so the known-buggy About paths keep their existing behavior.
    if (
      authoritativeOverviewToHeroTransitionRef.current.active &&
      !authoritativeOverviewToHeroTransitionRef.current.reversedToOverview &&
      nextState !== 'hero' &&
      nextState !== 'about' &&
      nextCameraState !== 'about'
    ) {
      const t = authoritativeOverviewToHeroTransitionRef.current;
      const overviewPosition = toVector3(config?.cameraPositions?.overview)
        .add(toVector3(config?.cameraOffsets?.global?.position))
        .add(toVector3(config?.cameraOffsets?.zones?.overview?.position));
      const overviewLookAt = toVector3(config?.cameraTargets?.overview)
        .add(toVector3(config?.cameraOffsets?.global?.target))
        .add(toVector3(config?.cameraOffsets?.zones?.overview?.target));
      const center = getHeroOrbitCenter();
      Object.assign(t, planCameraReturn({
        to: {
          position: overviewPosition,
          lookAtTarget: overviewLookAt,
          filmOffsetX: 0,
          fov: Number.isFinite(animationData?.cameraConfig?.fov) ? animationData.cameraConfig.fov : camera.fov,
          source: 'reversal-overview-destination',
        },
        toAzimuth: Math.atan2(overviewPosition.x - center.x, overviewPosition.z - center.z),
        endSpin: 0,
        startTime: state.clock.elapsedTime,
      }));
      t.divergenceWarned = false;
      t.reversedToOverview = true;
      console.log('[UCC FORCE OVERVIEW TO HERO REVERSED TO OVERVIEW]', {
        fromPosition: t.from.position.toArray(),
        toPosition: t.to.position.toArray(),
        nextState,
        nextCameraState,
      });
    }
    if (authoritativeOverviewToHeroTransitionRef.current.active) {
      const transition = authoritativeOverviewToHeroTransitionRef.current;
      // On the scene clock, like the fragments' reform it is timed against.
      const returnProgress = writeCameraReturn(transition, state.clock.elapsedTime - transition.startTime);
      guardRecord("authoritativeOverviewToHero", ["position", "lookAt", "filmOffset", "currentTarget"], "overview->hero", "forced-overview-to-hero-frame");
      logCameraWrite(state, "FORCED_OVERVIEW_TO_HERO", "forced-overview-to-hero-frame", introLookAtTempRef.current, true, true);
      if (shouldLogBranch) {
        console.log('[UCC FORCED OVERVIEW TO HERO PROGRESS]', { returnProgress: round4(returnProgress) });
      }
      if (returnProgress >= 1) {
        camera.position.copy(transition.to.position);
        camera.lookAt(transition.to.lookAtTarget);
        camera.filmOffset = transition.to.filmOffsetX;
        camera.updateProjectionMatrix();
        currentTarget.current.position.copy(transition.to.position);
        currentTarget.current.lookAt.copy(transition.to.lookAtTarget);
        currentTarget.current.fov = camera.fov;
        if (transition.reversedToOverview) {
          // A reversed move ends at the overview pose. Hand off exactly like the
          // hero→overview forward completion: hold the final overview pose for a few
          // frames and clear fracture takeover flags so the generic overview branch
          // picks up its smoothing without popping off the forced endpoint.
          heroToOverviewHandoffPendingRef.current = {
            finalPosition: camera.position.clone(),
            finalLookAt: transition.to.lookAtTarget.clone(),
            finalFilmOffset: Number.isFinite(transition.to.filmOffsetX) ? transition.to.filmOffsetX : 0,
            finalUp: getCanonicalCameraUp(),
          };
          fractureTiltActiveRef.current = false;
          fractureTiltRef.current = 0;
          heroExplosionTransitionRef.current.active = false;
          heroToOverviewHandoffLockFramesRef.current = HERO_TO_OVERVIEW_HANDOFF_LOCK_FRAMES;
          cameraMoveProgressRef.current = 1;
          if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
          animationData?.setCameraMoveProgress?.(1);
          animationData?.setCameraSettled?.(true);
        } else {
          // Arrived at hero: seed the hero orbit clock so the orbit picks up cleanly,
          // from the angle it arrived at.
          heroOrbitStartTimeRef.current = state.clock.elapsedTime;
          heroOrbitAzimuthOffsetRef.current = transition.heroOrbitAzimuthOffset ?? 0;
        }
        authoritativeOverviewToHeroTransitionRef.current.active = false;
        console.log('[UCC FORCE OVERVIEW TO HERO COMPLETE]', {
          finalPosition: camera.position.toArray(),
          finalLookAt: transition.to.lookAtTarget.toArray(),
          finalFilmOffset: camera.filmOffset,
          nextState: animationData?.state,
          nextCameraState: animationData?.cameraState,
        });
      }
      return;
    }

    if (isReturnToHero && isAuthoritativePlainHero) {
      heroOrbitStartTimeRef.current = state.clock.elapsedTime;
    }

    if (isAuthoritativePlainHero && introActiveRef.current) {
      const center = getHeroOrbitCenter();
      const { tuning } = resolveHeroTuning(config);
      const resolvedFilmOffsetX = resolveHeroFilmOffsetX(center).value;

      if (!authoritativeHeroIntroCapturedRef.current) {
        authoritativeHeroIntroCapturedRef.current = true;
        // Land the intro introIndexOffsetDegrees round from the index camera's
        // azimuth, so the hero → overview orbit from there is a long one. The
        // intro's turn is phased to land exactly on this angle (it accounts for
        // the auto-orbit during the intro), and the hero orbit carries on from
        // it, so nothing moves the camera but the intro and the orbit.
        heroOrbitAzimuthOffsetRef.current = resolveIntroLandingOffset(center, tuning);
        const introDestination = getAuthoritativeHeroCameraSnapshot({
          center,
          tuning,
          filmOffsetX: resolvedFilmOffsetX,
          angleOverride: tuning.baseAngle + heroOrbitAzimuthOffsetRef.current,
        });
        authoritativeHeroIntroToRef.current.position.copy(introDestination.position);
        authoritativeHeroIntroToRef.current.lookAtTarget.copy(introDestination.lookAtTarget);
        authoritativeHeroIntroToRef.current.filmOffsetX = introDestination.filmOffsetX;
        authoritativeHeroIntroToRef.current.angle = introDestination.angle;
        authoritativeHeroIntroToRef.current.elapsed = introDestination.elapsed;
        // Seed the START position from the AUTHORED intro position, not the live
        // camera: if anything nudged the camera before the intro armed, the live
        // value would be wrong. (The hold guard below normally keeps them equal.)
        if (config?.cameraPositions?.intro) {
          introFromRef.current.position.copy(toVector3(config.cameraPositions.intro));
        } else {
          introFromRef.current.position.copy(camera.position);
        }
        // Seed the intro's START look from the AUTHORED intro target, not the
        // live currentTarget.lookAt: the hero config effect has already
        // overwritten currentTarget.lookAt to the hero LANDING target, so using
        // it here made start-look == landing-look — the camera stayed straight-on
        // and only rose (no orbit/rotate-in), and the look-lerp had from == to.
        // Reading the authored intro target makes the reveal deterministic.
        // (Only its height is used: the intro faces the crystal's axis throughout,
        // see computeIntroPose.)
        if (config?.cameraTargets?.intro) {
          introFromRef.current.lookAt.copy(toVector3(config.cameraTargets.intro));
        } else {
          introFromRef.current.lookAt.copy(currentTarget.current?.lookAt || center);
        }
      }

      const destination = authoritativeHeroIntroToRef.current;
      const elapsedMs = performance.now() - introStartTimeRef.current;
      const progress = THREE.MathUtils.clamp(elapsedMs / INTRO_DURATION_MS, 0, 1);
      // Climb, turn and pull back onto the hero pose (see computeIntroPose).
      const introLookAt = introLookAtTempRef.current;
      computeIntroPose(
        camera.position,
        introLookAt,
        introFromRef.current.position,
        introFromRef.current.lookAt,
        destination.position,
        destination.lookAtTarget,
        center,
        elapsedMs,
        tuning.orbitSpeed,
      );
      camera.lookAt(introLookAt);
      camera.filmOffset = destination.filmOffsetX;
      camera.updateProjectionMatrix();
      guardRecord("introPlayback", ["position", "lookAt", "filmOffset", "fov", "currentTarget"], "intro", "intro-playback");

      const completedThisFrame = progress >= 1;
      if (completedThisFrame) {
        introActiveRef.current = false;
        introPlayedRef.current = true;
        camera.position.copy(destination.position);
        camera.lookAt(destination.lookAtTarget);
        camera.filmOffset = destination.filmOffsetX;
        camera.updateProjectionMatrix();
        heroOrbitStartTimeRef.current = state.clock.elapsedTime;
        authoritativeHeroIntroCapturedRef.current = false;
      }
      return;
    }

    if (isAuthoritativePlainHero) {
      // Hold the camera at the mounted intro pose while the intro is CONFIGURED
      // but not yet armed. The config effect that sets introActive fires a few
      // frames after the first render; without this hold, the hero orbit below
      // drags the camera toward hero in that gap, so when the intro finally
      // captures its start position from the live camera it grabs an already-
      // moved pose and the reveal collapses into a straight-on "just moves up".
      // The intro branch (above) takes over the instant it arms.
      if (
        !introStartedRef.current &&
        !introActiveRef.current &&
        !introPlayedRef.current &&
        config?.cameraPositions?.intro &&
        config?.cameraTargets?.intro
      ) {
        // Held on the intro's first pose (not the mounted one, which is on the
        // authored azimuth), so arming the intro does not move the camera.
        getIntroFirstPose(camera.position, introLookAtTempRef.current);
        camera.lookAt(introLookAtTempRef.current);
        return;
      }

      const center = getHeroOrbitCenter();
      const { tuning, source: tuningSource } = resolveHeroTuning(config);
      const configuredFilmOffsetX = config?.cameraComposition?.hero?.filmOffsetX;
      const resolvedFilmOffsetX = Number.isFinite(configuredFilmOffsetX) ? configuredFilmOffsetX : 0;
      // Drag orbit: the gesture writes the angle straight into `offset` (no easing —
      // a drag that lags the hand reads as broken), so all that is left here is
      // coasting the fling down after release.
      const spin = heroDragOrbitRef.current;
      if (!spin.dragging && spin.velocity !== 0) {
        spin.offset += spin.velocity * delta;
        spin.velocity *= Math.exp(-HERO_DRAG_ORBIT_FLING_DAMPING * delta);
        if (Math.abs(spin.velocity) < 1e-4) spin.velocity = 0;
      }
      // Tilt has no fling: once released it settles back to the composed level.
      if (!spin.dragging && spin.tilt !== 0) {
        spin.tilt *= Math.exp(-HERO_DRAG_TILT_RETURN_RATE * delta);
        if (Math.abs(spin.tilt) < 1e-4) spin.tilt = 0;
      }
      if (!isTouchDeviceRef.current) {
        // Mouse parallax: ease the swing toward the cursor position and fold it, plus
        // any drag offset, into the authoritative orbit so the slow auto-orbit, the
        // sway and the drag combine. Heavier (larger, slower) than the other zones for
        // a weighty feel. The sway holds still while a drag is in hand: it swings
        // toward the cursor while the drag carries the crystal with it, so left
        // running the two would pull against each other.
        const sway = heroMouseSwayRef.current;
        if (!spin.dragging) {
          const targetAz = parallaxPointerRef.current.x * HERO_PARALLAX_MAX_AZIMUTH;
          const targetPol = parallaxPointerRef.current.y * HERO_PARALLAX_MAX_POLAR;
          const ease = Math.min(Math.max(1 - Math.exp(-HERO_PARALLAX_EASE_K * delta), 0.01), 1);
          sway.azimuth += (targetAz - sway.azimuth) * ease;
          sway.polar += (targetPol - sway.polar) * ease;
        }
        parallaxAzimuthRef.current = sway.azimuth + spin.offset;
        parallaxPolarRef.current = sway.polar + softHeroDragTilt(spin.tilt);
      } else {
        // Touch: no polar channel. Vertical is the scroll, so there is no gesture
        // to tilt with.
        parallaxAzimuthRef.current = spin.offset;
        parallaxPolarRef.current = 0;
      }
      const snapshot = updateAuthoritativeHeroCamera({
        elapsed: state.clock.elapsedTime,
        center,
        filmOffsetX: resolvedFilmOffsetX,
        tuning,
        azimuthOffset: parallaxAzimuthRef.current,
        polarOffset: parallaxPolarRef.current,
      });
      lastAuthoritativeHeroSnapshotRef.current = {
        position: snapshot.position.clone(),
        lookAtTarget: snapshot.lookAtTarget.clone(),
      };
      latestAuthoritativeHeroSnapshotRef.current = {
        position: snapshot.position.clone(),
        lookAtTarget: snapshot.lookAtTarget.clone(),
        filmOffsetX: snapshot.filmOffsetX,
        angle: snapshot.angle,
        elapsed: state.clock.elapsedTime,
        orbitElapsed: state.clock.elapsedTime - heroOrbitStartTimeRef.current,
        tuning: { ...tuning },
        center: center.clone(),
      };
      captureHeroOverviewRenderedHeroPose({
        source: 'authoritative-hero-rendered-pose',
        writerId: 'AUTHORITATIVE_HERO',
        writerReason: 'authoritative-hero-update',
        state,
        lookAt: snapshot.lookAtTarget,
        phase: 'hero',
      });
      logCameraWrite(state, "AUTHORITATIVE_HERO", "authoritative-hero-update", snapshot.lookAtTarget, true, true);
      if (shouldLogBranch && globalThis.__UCC_VERBOSE__) {
        console.log('[UCC AUTHORITATIVE HERO]', {
          radius: tuning.radius,
          height: tuning.height,
          orbitSpeed: tuning.orbitSpeed,
          baseAngle: tuning.baseAngle,
          lookAtYOffset: tuning.lookAtYOffset,
          tuningSource,
          filmOffsetX: resolvedFilmOffsetX,
          center: center.toArray(),
          cameraPosition: camera.position.toArray(),
          lookAtTarget: snapshot.lookAtTarget.toArray(),
          state: animationData?.state,
          cameraState: animationData?.cameraState,
        });
      }
      return;
    }

    // Aggressive hero→about scrolls can init the forced hero→overview transition
    // while passing through overview, then land on about. If the destination has
    // resolved to about, abort the forced transition so the legacy path can take the
    // camera to the about pose instead of holding it on the way to overview.
    if (
      authoritativeHeroToOverviewTransitionRef.current.active &&
      (animationData?.state === 'about' || animationData?.cameraState === 'about')
    ) {
      authoritativeHeroToOverviewTransitionRef.current.active = false;
      heroToOverviewTransitionStartedForExitRef.current = false;
    }
    if (authoritativeHeroToOverviewTransitionRef.current.active) {
      const transition = authoritativeHeroToOverviewTransitionRef.current;
      const DOLLY_SPLIT = 0.35;
      const DOLLY_DISTANCE = 1.25;
      const frameDelta = Number.isFinite(delta) ? delta : 0;
      const safeDelta = Math.min(frameDelta, MAX_FORCED_TRANSITION_DELTA);
      transition.progress = Math.min(1, transition.progress + (safeDelta / transition.duration));
      const elapsedProgress = THREE.MathUtils.clamp((state.clock.elapsedTime - transition.startTime) / transition.duration, 0, 1);
      // Prevent forced local progress from lagging wall-clock/shared runtime under large frame deltas.
      if (elapsedProgress > transition.progress) {
        transition.progress = elapsedProgress;
      }
      const accumulatedProgress = THREE.MathUtils.clamp(transition.progress, 0, 1);
      const smoothstep = (v) => {
        const p = THREE.MathUtils.clamp(v, 0, 1);
        return p * p * p * (p * (p * 6 - 15) + 10);
      };
      const waypoint = transition.waypoint;
      const isDollyPhase = accumulatedProgress <= DOLLY_SPLIT;
      const localProgress = isDollyPhase
        ? smoothstep(THREE.MathUtils.clamp(accumulatedProgress / DOLLY_SPLIT, 0, 1))
        : smoothstep(THREE.MathUtils.clamp((accumulatedProgress - DOLLY_SPLIT) / (1 - DOLLY_SPLIT), 0, 1));
      const positionProgress = localProgress;
      const lookAtProgress = isDollyPhase ? 0 : localProgress;
      const filmOffsetProgress = isDollyPhase ? 0 : localProgress;
      let sharedEasedForLog = null;
      let monotonicSharedEasedForLog = null;
      let forcedLookAt;
      if (FORCE_LOCK_HERO_TO_OVERVIEW_CAMERA) {
        camera.position.copy(transition.from.position);
        forcedLookAt = introLookAtTempRef.current.copy(transition.from.lookAtTarget);
        camera.lookAt(forcedLookAt);
        camera.filmOffset = transition.from.filmOffsetX;
        camera.updateProjectionMatrix();
        guardRecord("authoritativeHeroToOverview", ["position", "lookAt", "filmOffset", "currentTarget"], "hero->overview", "forced-hero-to-overview-frame");
        if (shouldLogBranch) {
          console.log('[UCC HERO TO OVERVIEW CAMERA LOCK TEST]', {
            progress: round4(accumulatedProgress),
            lockedPosition: camera.position.toArray(),
            lockedLookAt: forcedLookAt.toArray(),
            lockedFilmOffset: round4(camera.filmOffset),
            state: animationData?.state ?? null,
            cameraState: animationData?.cameraState ?? null,
            writer: 'FORCED_HERO_TO_OVERVIEW',
          });
        }
      } else {
        const runtimeSnapshot = heroOverviewRuntime?.getSnapshot?.() ?? null;
        const explosionClock = heroOverviewExplosionClockRef?.current ?? null;
        const sharedClockRuntimeState = deriveExplosionClockRuntimeState(
          explosionClock,
          runtimeSnapshot?.timing || config?.timing?.heroOverviewRuntime,
        );
        const cameraTimingState = sharedClockRuntimeState || runtimeSnapshot;
        const cameraTimingSource = sharedClockRuntimeState ? 'sharedExplosionClock' : 'runtime';
        const runtimePhase = runtimeSnapshot?.phase ?? 'idle';
        const runtimeProgress = runtimeSnapshot?.progress ?? 0;
        const rawSharedProgress = THREE.MathUtils.clamp(explosionClock?.progress ?? accumulatedProgress, 0, 1);
        // Completion gate: do not let camera-driving shared progress outrun local forced camera progress.
        const sharedRaw = THREE.MathUtils.clamp(Math.min(rawSharedProgress, accumulatedProgress), 0, 1);
        const sharedEased = THREE.MathUtils.clamp(sharedRaw >= 1 ? 1 : 1 - (2 ** (-10 * sharedRaw)), 0, 1);
        heroToOverviewSharedProgressMaxRef.current = Math.max(
          heroToOverviewSharedProgressMaxRef.current,
          sharedEased,
          accumulatedProgress
        );
        const monotonicSharedEased = heroToOverviewSharedProgressMaxRef.current;
        sharedEasedForLog = sharedEased;
        monotonicSharedEasedForLog = monotonicSharedEased;
        const basePosition = new THREE.Vector3().lerpVectors(transition.from.position, transition.to.position, sharedEased);
        forcedLookAt = introLookAtTempRef.current.lerpVectors(
          transition.from.lookAtTarget,
          transition.to.lookAtTarget,
          sharedEased,
        );
        const appliedOffset = new THREE.Vector3(0, 0, 0);
        const forceElapsedSeconds = runtimeSnapshot?.startedAt ? Math.max(0, (performance.now() - runtimeSnapshot.startedAt) / 1000) : null;
        const cameraForceState = resolveHeroOverviewCameraForceState(forceElapsedSeconds);
        const forceAxis = new THREE.Vector3().subVectors(transition.from.position, transition.from.lookAtTarget);
        if (forceAxis.lengthSq() > 0.000001) forceAxis.normalize();
        if (cameraForceState.active) {
          appliedOffset.addScaledVector(forceAxis, (cameraForceState.offset ?? 0) + (cameraForceState.shake ?? 0));
        }
        const isFiniteComputedOffset = Number.isFinite(appliedOffset.x) && Number.isFinite(appliedOffset.y) && Number.isFinite(appliedOffset.z);
        const finalPosition = basePosition.clone().add(appliedOffset);
        globalThis.__HERO_OVERVIEW_CAMERA_TIMING_SOURCE__ = cameraTimingSource;
        globalThis.__HERO_OVERVIEW_CAMERA_PROGRESS__ = sharedEased;
        globalThis.__HERO_OVERVIEW_CAMERA_POSITION__ = finalPosition.toArray();
        globalThis.__HERO_OVERVIEW_CAMERA_IMPACT_STATE__ = cameraForceState;
        camera.position.copy(finalPosition);
        camera.lookAt(forcedLookAt);
        camera.filmOffset = THREE.MathUtils.lerp(
          transition.from.filmOffsetX,
          transition.to.filmOffsetX,
          monotonicSharedEased
        );
        camera.updateProjectionMatrix();

        if (typeof globalThis !== 'undefined' && globalThis.__HERO_OVERVIEW_RUNTIME_DEBUG__) {
          if (!heroOverviewCameraTimingResolvedLoggedRef.current) {
            heroOverviewCameraTimingResolvedLoggedRef.current = true;
            const resolvedTiming = runtimeSnapshot?.timing || config?.timing?.heroOverviewRuntime || {};
            console.log('[hero-overview-sync] resolved camera timing config', {
              cameraTimingSource,
              cameraPushbackApplyScale: Number(resolvedTiming.cameraPushbackApplyScale ?? 2),
              cameraPushbackDistance: Number(resolvedTiming.cameraPushbackDistance ?? 0.18),
              cameraPushbackStrength: Number(resolvedTiming.cameraPushbackStrength ?? 1.4),
              cameraPushbackDecayStart: Number(resolvedTiming.cameraPushbackDecayStart ?? 0.18),
              cameraPushbackDecayEnd: Number(resolvedTiming.cameraPushbackDecayEnd ?? 0.68),
              configSource: runtimeSnapshot?.timing ? 'runtimeSnapshot.timing' : 'config.timing.heroOverviewRuntime',
            });
          }
          if (!heroOverviewCameraHookBranchLoggedRef.current) {
            heroOverviewCameraHookBranchLoggedRef.current = true;
            console.log('[hero-overview-camera-hook] branch identified', {
              branch: 'authoritativeHeroToOverviewTransitionRef.current.active',
            });
          }
          if (!heroOverviewCameraHookPhaseLoggedRef.current.has(runtimePhase)) {
            heroOverviewCameraHookPhaseLoggedRef.current.add(runtimePhase);
            const appliedOffsetLength = appliedOffset.length();

            console.log('[hero-overview-camera-hook] visual offset applied', {
              runtimePhase,
              runtimeProgress: Number(runtimeProgress.toFixed?.(3) ?? runtimeProgress),
              computedOffsetLength: appliedOffset.length(),
              cameraForceConfig: HERO_OVERVIEW_CAMERA_FORCE,
              cameraImpactState: cameraForceState,
              appliedOffset: appliedOffset.toArray(),
              appliedOffsetLength: Number(appliedOffsetLength.toFixed(4)),
              basePosition: basePosition.toArray(),
              finalPosition: finalPosition.toArray(),
              isFiniteComputedOffset,
              offsetZeroByOverviewSettle:
                runtimePhase === 'overviewSettle' || runtimePhase === 'complete'
                  ? appliedOffsetLength <= 0.000001
                  : false,
            });
            globalThis.__HERO_OVERVIEW_CAMERA_APPLIED_OFFSET_LENGTH__ = appliedOffsetLength;
          }
          const runtimeCheckpointTargets = [0.08, 0.12, 0.20, 0.35, 0.58, 0.72, 1.00];
          const sampleCheckpoint = runtimeCheckpointTargets.find((cp) => Math.abs(runtimeProgress - cp) <= 0.015);
          if (sampleCheckpoint != null && !heroOverviewCameraCurveSampleLoggedRef.current.has(sampleCheckpoint)) {
            heroOverviewCameraCurveSampleLoggedRef.current.add(sampleCheckpoint);
            console.log('[hero-overview-sync] camera curve sample', {
              runtimeProgress: Number(runtimeProgress.toFixed?.(3) ?? runtimeProgress),
              runtimePhase,
              cameraPushbackProgress: Number((cameraTimingState?.progress ?? runtimeProgress).toFixed(4)),
              rawSharedProgress: Number(rawSharedProgress.toFixed(4)),
              gatedSharedProgress: Number(sharedRaw.toFixed(4)),
              cameraProgressSharedEased: Number(sharedEased.toFixed(4)),
              cameraProgressMonotonicSharedEased: Number(monotonicSharedEased.toFixed(4)),
              cameraAppliedOffsetLength: Number(appliedOffset.length().toFixed(4)),
              cameraImpactState: cameraForceState,
              cameraPushbackDecayStart: Number((runtimeSnapshot?.timing?.cameraPushbackDecayStart ?? config?.timing?.heroOverviewRuntime?.cameraPushbackDecayStart ?? 0.18).toFixed(3)),
              cameraPushbackDecayEnd: Number((runtimeSnapshot?.timing?.cameraPushbackDecayEnd ?? config?.timing?.heroOverviewRuntime?.cameraPushbackDecayEnd ?? 0.68).toFixed(3)),
              offsetZeroByOverviewSettle:
                runtimePhase === 'overviewSettle' || runtimePhase === 'complete'
                  ? appliedOffset.length() <= 0.000001
                  : false,
            });
            if (explosionClock?.active) {
              console.log('[hero-overview-sync] shared explosion clock', {
                explosionProgress: Number((explosionClock.progress ?? 0).toFixed(4)),
                fragmentVisualProgress: Number((explosionClock.progress ?? 0).toFixed(4)),
                cameraPushbackProgress: Number((cameraTimingState?.progress ?? 0).toFixed(4)),
                fragmentTravelProgress: Number(globalThis.__HERO_OVERVIEW_FRAGMENT_TRAVEL_PROGRESS__ ?? 0),
                cameraAppliedOffsetLength: Number(appliedOffset.length().toFixed(4)),
              cameraImpactState: cameraForceState,
                cameraNearFinal: appliedOffset.length() <= 0.01,
                fragmentNearFinal: Boolean(globalThis.__HERO_OVERVIEW_FRAGMENT_NEAR_FINAL__),
              });
            }
          }
        }
      }
      logCameraWrite(state, "FORCED_HERO_TO_OVERVIEW", "forced-hero-to-overview-frame", forcedLookAt, true, true);
      if (!transition.divergenceWarned && Math.abs(accumulatedProgress - elapsedProgress) > 0.05) {
        transition.divergenceWarned = true;
        console.warn('[UCC FORCED TRANSITION ELAPSED VS ACCUMULATED DIVERGENCE]', {
          direction: 'hero_to_overview',
          elapsedProgress: round4(elapsedProgress),
          accumulatedProgress: round4(accumulatedProgress),
          frameDelta: round4(frameDelta),
          safeDelta: round4(safeDelta),
          maxDelta: round4(MAX_FORCED_TRANSITION_DELTA),
          easedProgress: round4(localProgress),
        });
      }
      if (shouldLogBranch) {
        const viewDir = transition.from.position.clone().sub(transition.from.lookAtTarget).normalize();
        console.log('[UCC FORCED HERO TO OVERVIEW PROGRESS]', {
          phase: isDollyPhase ? 'dolly' : 'settle',
          dollyDistance: round4(DOLLY_DISTANCE),
          dollySplit: round4(DOLLY_SPLIT),
          waypointPosition: waypoint.position.toArray(),
          viewDir: viewDir.toArray(),
          positionProgress: round4(positionProgress),
          lookAtProgress: round4(lookAtProgress),
          filmOffsetProgress: round4(filmOffsetProgress),
          sharedEasedProgress: round4(sharedEasedForLog),
          monotonicSharedEasedProgress: round4(monotonicSharedEasedForLog),
        });
      }
      if (TRACE_HERO_TO_OVERVIEW_CAMERA_STATE && heroToOverviewTraceMetaRef.current.active) {
        const meta = heroToOverviewTraceMetaRef.current;
        const prev = meta.prevSample;
        const sampleLookAt = forcedLookAt?.clone?.() || null;
        const sampleTime = round4(state.clock.elapsedTime);
        const previousSampleTime = prev?.t ?? null;
        const sample = {
          t: sampleTime,
          phase: isDollyPhase ? 'dolly' : 'settle',
          progress: round4(accumulatedProgress),
          elapsedProgress: round4(elapsedProgress),
          easedProgress: round4(localProgress),
          positionProgress: round4(positionProgress),
          compositionProgress: round4(lookAtProgress),
          lookAtProgress: round4(lookAtProgress),
          filmOffsetProgress: round4(filmOffsetProgress),
          currentPosition: vectorToPlain(camera.position),
          currentFilmOffset: round4(camera.filmOffset),
          moveProgress: round4(localProgress),
          isHolding: null,
          state: animationData?.state ?? null,
          cameraState: animationData?.cameraState ?? null,
          activeWriter: 'FORCED_HERO_TO_OVERVIEW',
          forcedActive: true,
          cameraPosition: vectorToPlain(camera.position),
          currentLookAt: vectorToPlain(sampleLookAt),
          rotation: vectorToPlain(camera.rotation),
          quaternion: quaternionToPlain(camera.quaternion),
          up: vectorToPlain(camera.up),
          filmOffset: round4(camera.filmOffset),
          fov: round4(camera.fov),
          zoom: round4(camera.zoom),
          aspect: round4(camera.aspect),
          near: round4(camera.near),
          far: round4(camera.far),
          distanceToLookAt: safeDistance(camera.position, sampleLookAt),
          forward: sampleLookAt ? vectorToPlain(new THREE.Vector3().subVectors(sampleLookAt, camera.position).normalize()) : null,
          deltaPositionFromPreviousFrame: prev ? safeDistance(prev.cameraPosVec, camera.position) : null,
          deltaQuaternionAngleFromPreviousFrame: prev ? quaternionAngleDelta(prev.quat, camera.quaternion) : null,
          deltaLookAtFromPreviousFrame: prev ? safeDistance(prev.lookAtVec, sampleLookAt) : null,
          deltaFilmOffsetFromPreviousFrame: prev ? round4(Math.abs((prev.filmOffset ?? 0) - (camera.filmOffset ?? 0))) : null,
          deltaFovFromPreviousFrame: prev ? round4(Math.abs((prev.fov ?? 0) - (camera.fov ?? 0))) : null,
          deltaZoomFromPreviousFrame: prev ? round4(Math.abs((prev.zoom ?? 0) - (camera.zoom ?? 0))) : null,
          deltaUpFromPreviousFrame: prev ? safeDistance(prev.upVec, camera.up) : null,
          startPosition: vectorToPlain(transition.from.position),
          destinationPosition: vectorToPlain(transition.to.position),
          startLookAt: vectorToPlain(transition.from.lookAtTarget),
          destinationLookAt: vectorToPlain(transition.to.lookAtTarget),
          startFilmOffset: round4(transition.from.filmOffsetX),
          destinationFilmOffset: round4(transition.to.filmOffsetX),
          previousSampleTime,
          deltaTimeFromPreviousSample: previousSampleTime === null ? null : round4(sampleTime - previousSampleTime),
          transitionStartTime: round4(transition.startTime),
          transitionElapsed: round4(state.clock.elapsedTime - transition.startTime),
          duration: round4(transition.duration),
        };
        heroToOverviewTraceRef.current.push(sample);
        const previousPhase = prev?.phase ?? null;
        const phaseChangedThisFrame = previousPhase !== null && previousPhase !== sample.phase;
        const boundarySample = {
          i: heroToOverviewPhaseBoundaryTraceRef.current.length,
          t: sample.t ?? null,
          phase: sample.phase ?? null,
          progress: sample.progress ?? null,
          dollySplit: 0.35,
          localProgress: sample.moveProgress ?? null,
          positionProgress: sample.positionProgress ?? null,
          lookAtProgress: sample.lookAtProgress ?? null,
          filmOffsetProgress: sample.filmOffsetProgress ?? null,
          cameraPosition: sample.cameraPosition ?? null,
          deltaPositionFromPreviousFrame: sample.deltaPositionFromPreviousFrame ?? null,
          currentLookAt: sample.currentLookAt ?? null,
          deltaLookAtFromPreviousFrame: sample.deltaLookAtFromPreviousFrame ?? null,
          filmOffset: sample.filmOffset ?? null,
          deltaFilmOffsetFromPreviousFrame: sample.deltaFilmOffsetFromPreviousFrame ?? null,
          quaternion: sample.quaternion ?? null,
          deltaQuaternionAngleFromPreviousFrame: sample.deltaQuaternionAngleFromPreviousFrame ?? null,
          startPosition: sample.startPosition ?? null,
          waypointPosition: vectorToPlain(transition.waypoint?.position),
          destinationPosition: sample.destinationPosition ?? null,
          startLookAt: sample.startLookAt ?? null,
          waypointLookAt: vectorToPlain(transition.waypoint?.lookAtTarget),
          destinationLookAt: sample.destinationLookAt ?? null,
          previousPhase,
          phaseChangedThisFrame,
          state: sample.state ?? null,
          cameraState: sample.cameraState ?? null,
          writer: sample.activeWriter ?? null,
          branch: sample.phase ?? null,
        };
        heroToOverviewPhaseBoundaryTraceRef.current.push(boundarySample);
        const boundaryMeta = heroToOverviewPhaseBoundaryMetaRef.current;
        const boundaryCrossed = (sample.progress ?? 0) >= 0.35;
        if (boundaryMeta.switchIndex === null && boundaryCrossed) {
          boundaryMeta.switchIndex = boundarySample.i;
        }
        const shouldEmitBoundaryDetail =
          !boundaryMeta.printed &&
          boundaryMeta.switchIndex !== null &&
          (
            (sample.progress ?? 0) >= (0.35 + 0.08) ||
            accumulatedProgress >= 1
          );
        if (shouldEmitBoundaryDetail) {
          const startIdx = Math.max(0, boundaryMeta.switchIndex - 5);
          const endIdx = boundaryMeta.switchIndex + 8;
          const windowRows = heroToOverviewPhaseBoundaryTraceRef.current
            .filter((row) => row.i >= startIdx && row.i <= endIdx);
          const maxDeltaPositionInWindow = windowRows.reduce((max, row) => Math.max(max, row.deltaPositionFromPreviousFrame ?? 0), 0);
          const maxDeltaLookAtInWindow = windowRows.reduce((max, row) => Math.max(max, row.deltaLookAtFromPreviousFrame ?? 0), 0);
          const maxDeltaFilmOffsetInWindow = windowRows.reduce((max, row) => Math.max(max, row.deltaFilmOffsetFromPreviousFrame ?? 0), 0);
          const maxDeltaQuaternionInWindow = windowRows.reduce((max, row) => Math.max(max, row.deltaQuaternionAngleFromPreviousFrame ?? 0), 0);
          console.log(
            '[UCC HERO TO OVERVIEW PHASE BOUNDARY DETAIL JSON STRING]\n' +
            JSON.stringify({
              samples: windowRows,
              maxDeltaPositionInWindow: round4(maxDeltaPositionInWindow),
              maxDeltaLookAtInWindow: round4(maxDeltaLookAtInWindow),
              maxDeltaFilmOffsetInWindow: round4(maxDeltaFilmOffsetInWindow),
              maxDeltaQuaternionInWindow: round4(maxDeltaQuaternionInWindow),
            }, null, 2)
          );
          boundaryMeta.printed = true;
        }
        if (!boundaryMeta.printed && accumulatedProgress >= 1 && boundaryMeta.switchIndex === null) {
          const allRows = heroToOverviewPhaseBoundaryTraceRef.current;
          console.log(
            '[UCC HERO TO OVERVIEW PHASE BOUNDARY TRACE FAILED JSON STRING]\n' +
            JSON.stringify({
              sampleCount: allRows.length,
              firstProgress: allRows[0]?.progress ?? null,
              lastProgress: allRows[allRows.length - 1]?.progress ?? null,
              dollySplit: 0.35,
              firstPhase: allRows[0]?.phase ?? null,
              lastPhase: allRows[allRows.length - 1]?.phase ?? null,
              forcedTransitionActive: authoritativeHeroToOverviewTransitionRef.current.active,
              completed: accumulatedProgress >= 1,
              reason: 'boundary-not-detected-by-progress-crossing',
            }, null, 2)
          );
          boundaryMeta.printed = true;
        }
        meta.prevSample = {
          t: sampleTime,
          cameraPosVec: camera.position.clone(),
          quat: camera.quaternion.clone(),
          lookAtVec: sampleLookAt?.clone?.() || null,
          upVec: camera.up.clone(),
          filmOffset: camera.filmOffset,
          fov: camera.fov,
          zoom: camera.zoom,
        };
      }
      if (accumulatedProgress >= 1) {
        camera.position.copy(transition.to.position);
        camera.lookAt(transition.to.lookAtTarget);
        camera.filmOffset = transition.to.filmOffsetX;
        camera.updateProjectionMatrix();
        const currentTargetPositionBeforeSync = currentTarget.current.position.clone();
        const currentTargetLookAtBeforeSync = currentTarget.current.lookAt.clone();
        currentTarget.current.position.copy(transition.to.position);
        currentTarget.current.lookAt.copy(transition.to.lookAtTarget);
        currentTarget.current.fov = camera.fov;
        const overviewResolvedPosition = toVector3(config?.cameraPositions?.overview)
          .add(toVector3(config?.cameraOffsets?.global?.position))
          .add(toVector3(config?.cameraOffsets?.zones?.overview?.position));
        const overviewResolvedLookAt = toVector3(config?.cameraTargets?.overview)
          .add(toVector3(config?.cameraOffsets?.global?.target))
          .add(toVector3(config?.cameraOffsets?.zones?.overview?.target));
        console.log(
          '[UCC HERO TO OVERVIEW COMPLETE VERIFY JSON STRING]\n' +
          JSON.stringify({
            forcedFinalPosition: camera.position.toArray(),
            forcedFinalLookAt: transition.to.lookAtTarget.toArray(),
            forcedFinalFilmOffset: round4(camera.filmOffset),
            forcedFinalQuaternion: quaternionToPlain(camera.quaternion),
            forcedDestinationPosition: transition.to.position.toArray(),
            forcedDestinationLookAt: transition.to.lookAtTarget.toArray(),
            forcedDestinationFilmOffset: round4(transition.to.filmOffsetX),
            currentTargetPositionBeforeSync: currentTargetPositionBeforeSync.toArray(),
            currentTargetLookAtBeforeSync: currentTargetLookAtBeforeSync.toArray(),
            currentTargetPositionAfterSync: currentTarget.current.position.toArray(),
            currentTargetLookAtAfterSync: currentTarget.current.lookAt.toArray(),
            overviewResolvedPosition: overviewResolvedPosition.toArray(),
            overviewResolvedLookAt: overviewResolvedLookAt.toArray(),
            deltaForcedFinalToOverviewResolvedPosition: round4(camera.position.distanceTo(overviewResolvedPosition)),
            deltaForcedFinalToOverviewResolvedLookAt: round4(transition.to.lookAtTarget.distanceTo(overviewResolvedLookAt)),
            deltaForcedFinalToCurrentTargetAfterSyncPosition: round4(camera.position.distanceTo(currentTarget.current.position)),
            deltaForcedFinalToCurrentTargetAfterSyncLookAt: round4(transition.to.lookAtTarget.distanceTo(currentTarget.current.lookAt)),
            cameraFov: round4(camera.fov),
            cameraZoom: round4(camera.zoom),
            cameraFilmOffset: round4(camera.filmOffset),
            cameraAspect: round4(camera.aspect),
            state: animationData?.state ?? null,
            cameraState: animationData?.cameraState ?? null,
          }, null, 2)
        );
        heroToOverviewLastForcedFinalRef.current = {
          position: camera.position.clone(),
          lookAt: transition.to.lookAtTarget.clone(),
          filmOffset: camera.filmOffset,
          quaternion: camera.quaternion.clone(),
        };
        previousFramePoseRef.current = {
          position: camera.position.clone(),
          lookAt: transition.to.lookAtTarget.clone(),
          fov: camera.fov,
          filmOffset: camera.filmOffset,
          state: animationData?.state ?? null,
          cameraState: animationData?.cameraState ?? null,
          viewMode: animationData?.viewMode ?? null,
          focusedProject: animationData?.focusedProject ?? null,
        };
        heroToOverviewAwaitFirstNormalFrameRef.current = true;
        heroToOverviewForcedCompleteFrameRef.current = state.clock.frame;
        authoritativeHeroToOverviewTransitionRef.current.active = false;
        if (TRACE_HERO_TO_OVERVIEW_CAMERA_STATE) {
          heroToOverviewTraceMetaRef.current.endTime = state.clock.elapsedTime + 0.5;
          heroToOverviewTraceMetaRef.current.forcedFinal = {
            position: camera.position.clone(),
            lookAt: transition.to.lookAtTarget.clone(),
            filmOffset: camera.filmOffset,
          };
        }
        heroToOverviewHandoffPendingRef.current = {
          finalPosition: camera.position.clone(),
          finalLookAt: transition.to.lookAtTarget.clone(),
          finalFilmOffset: Number.isFinite(transition.to.filmOffsetX) ? transition.to.filmOffsetX : 0,
        };
        // Prevent post-handoff fracture branch from re-owning camera and introducing a second jump.
        fractureTiltActiveRef.current = false;
        fractureTiltRef.current = 0;
        heroExplosionTransitionRef.current.active = false;
        heroToOverviewHandoffLockFramesRef.current = HERO_TO_OVERVIEW_HANDOFF_LOCK_FRAMES;
        cameraMoveProgressRef.current = 1;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
        animationData?.setCameraMoveProgress?.(1);
        animationData?.setCameraSettled?.(true);
        console.log('[UCC FORCE HERO TO OVERVIEW COMPLETE]', {
          finalPosition: camera.position.toArray(),
          finalLookAt: transition.to.lookAtTarget.toArray(),
          finalFilmOffset: camera.filmOffset,
          nextState: animationData?.state,
          nextCameraState: animationData?.cameraState,
        });
      }
      return;
    }

    if (heroToOverviewHandoffLockFramesRef.current > 0 && animationData?.cameraState === 'overview') {
      heroToOverviewHandoffLockFramesRef.current -= 1;
      const pending = heroToOverviewHandoffPendingRef.current;
      if (pending) {
        camera.up.copy(pending.finalUp ?? getCanonicalCameraUp());
        camera.position.copy(pending.finalPosition);
        camera.lookAt(pending.finalLookAt);
        camera.filmOffset = pending.finalFilmOffset;
        camera.updateProjectionMatrix();
        // The base overview target, which the overview writer's parallax turns from.
        // The pilot arrives already turned by the parallax, so it hands the unturned
        // pose over separately; holding the turned one here would turn it twice.
        currentTarget.current.position.copy(pending.finalTargetPosition ?? pending.finalPosition);
        currentTarget.current.lookAt.copy(pending.finalLookAt);
        currentTarget.current.fov = camera.fov;
        currentTarget.current.up = camera.up.clone();
        cameraMoveProgressRef.current = 1;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
        animationData?.setCameraMoveProgress?.(1);
        logCameraWrite(state, "FORCED_HERO_TO_OVERVIEW", "handoff-lock-frame", pending.finalLookAt, true, true);
        const postPilotFractureReentryDetected = Boolean(fractureTiltActiveRef.current || heroExplosionTransitionRef.current.active);
        if (heroOverviewPilotRef.current.transition && !heroOverviewPilotRef.current.transition.firstNormalOverviewUp) {
          heroOverviewPilotRef.current.transition.firstNormalOverviewUp = camera.up.clone();
          heroOverviewPilotRef.current.transition.firstNormalOverviewFrameWriter = lastCameraWriterRef.current;
        }
        pushHeroOverviewPilotSample({
          type: 'handoff-lock-frame',
          pilotDiagnosticVersion: 'Milestone E config-driven cinematic tuning',
          t: round4(state.clock.elapsedTime),
          frame: cameraFrameIndexRef.current,
          key: heroOverviewPilotRef.current.key,
          phase: 'handoffLock',
          globalProgress: 1,
          monotonicGlobalProgress: 1,
          activeWriter: 'FORCED_HERO_TO_OVERVIEW',
          writerReason: 'handoff-lock-frame',
          fromPoseSource: heroOverviewPilotRef.current.transition?.fromPoseSource ?? null,
          fromLookAtSource: heroOverviewPilotRef.current.transition?.fromLookAtSource ?? null,
          ...getCameraOrientationDiagnostics({
            targetUp: pending.finalUp ?? getCanonicalCameraUp(),
            expectedUp: getCanonicalCameraUp(),
            orientationSource: 'handoff-lock-canonical-up',
            upSource: pending.finalUp ? 'handoff-pending-finalUp' : 'canonical-world-up',
            previousFramePoseUp: previousFramePoseRef.current?.up ?? null,
            currentTargetUp: currentTarget.current?.up ?? null,
            handoffUp: pending.finalUp ?? null,
            firstNormalOverviewUp: camera.up.clone(),
            rollCorrectedThisFrame: false,
            rollCorrectionReason: null,
          }),
          activeToPoseSource: heroOverviewPilotRef.current.transition?.toPose?.meta?.source ?? null,
          activeToPoseFov: round4(heroOverviewPilotRef.current.transition?.toPose?.fov),
          activeToPoseFilmOffset: round4(heroOverviewPilotRef.current.transition?.toPose?.filmOffset),
          cameraWriteTargetSource: heroOverviewPilotRef.current.transition?.toPose?.meta?.source ?? null,
          ...flattenVector('firstNormalOverviewFrameUp', camera.up),
          firstNormalOverviewFrameWriter: lastCameraWriterRef.current,
          firstNormalOverviewFrameLookAtSource: 'handoff-pending-finalLookAt',
          fractureTiltActiveAtCompletion: heroOverviewPilotRef.current.transition?.fractureTiltActiveAtCompletion ?? null,
          fractureTiltValueAtCompletion: round4(heroOverviewPilotRef.current.transition?.fractureTiltValueAtCompletion),
          heroExplosionTransitionActiveAtCompletion: heroOverviewPilotRef.current.transition?.heroExplosionTransitionActiveAtCompletion ?? null,
          takeoverFlagsClearedAtCompletion: heroOverviewPilotRef.current.transition?.takeoverFlagsClearedAtCompletion ?? null,
          takeoverFlagsClearedBeforeFirstNormalOverview: !postPilotFractureReentryDetected,
          postPilotFractureReentryDetected,
          postPilotOrientationDelta: previousFramePoseRef.current?.quaternion ? quaternionAngleDelta(previousFramePoseRef.current.quaternion, camera.quaternion) : null,
          postPilotRollDelta: getRollDeltaFromWorldUp(camera.up),
          progressSourceUsedForCameraWrite: 'handoff-lock-final-pose',
          globalProgressPrintedSource: 'handoff-lock-final-pose',
          fromPoseRecaptured: false,
          targetPoseRecalculated: false,
          completed: true,
        });
        if (heroToOverviewHandoffLockFramesRef.current <= 0) {
          heroToOverviewHandoffPendingRef.current = null;
        }
        return;
      }
    } else if (heroToOverviewHandoffLockFramesRef.current > 0) {
      heroToOverviewHandoffLockFramesRef.current = 0;
      heroToOverviewHandoffPendingRef.current = null;
    }

    if (TRACE_HERO_TO_OVERVIEW_CAMERA_STATE && heroToOverviewTraceMetaRef.current.active) {
      const meta = heroToOverviewTraceMetaRef.current;
      const currentLookAt = currentTarget.current?.lookAt?.clone?.() || null;
      const prev = meta.prevSample;
      const sampleTime = round4(state.clock.elapsedTime);
      const previousSampleTime = prev?.t ?? null;
      const sample = {
        t: sampleTime,
        phase: animationData?.cameraState === 'overview' ? 'overview-branch' : (animationData?.cameraState ? 'other' : 'fallback'),
        progress: null,
        easedProgress: null,
        positionProgress: null,
        lookAtProgress: null,
        filmOffsetProgress: null,
        moveProgress: null,
        isHolding: null,
        state: animationData?.state ?? null,
        cameraState: animationData?.cameraState ?? null,
        scrollProgress: round4(animationData?.scrollProgress ?? null),
        activeWriter: lastCameraWriterRef.current,
        activeWriterReason: lastCameraWriteReasonRef.current,
        forcedActive: authoritativeHeroToOverviewTransitionRef.current.active,
        handoffLockFrames: heroToOverviewHandoffLockFramesRef.current,
        transitionStartReason: lastCameraWriterRef.current === 'TRANSITION' ? lastCameraWriteReasonRef.current : null,
        fallbackReason: lastCameraWriterRef.current === 'FALLBACK' ? lastCameraWriteReasonRef.current : null,
        cameraMoveProgressRef: round4(cameraMoveProgressRef.current),
        fallbackActive: animationData?.cameraState !== 'overview',
        cameraPosition: vectorToPlain(camera.position),
        currentLookAt: vectorToPlain(currentLookAt),
        rotation: vectorToPlain(camera.rotation),
        quaternion: quaternionToPlain(camera.quaternion),
        up: vectorToPlain(camera.up),
        filmOffset: round4(camera.filmOffset),
        currentTargetPosition: vectorToPlain(currentTarget.current?.position),
        currentTargetLookAt: vectorToPlain(currentTarget.current?.lookAt),
        currentTargetFilmOffset: round4(camera.filmOffset),
        previousFrameLookAt: vectorToPlain(previousFramePoseRef.current?.lookAt),
        fov: round4(camera.fov),
        zoom: round4(camera.zoom),
        aspect: round4(camera.aspect),
        near: round4(camera.near),
        far: round4(camera.far),
        distanceToLookAt: safeDistance(camera.position, currentLookAt),
        forward: currentLookAt ? vectorToPlain(new THREE.Vector3().subVectors(currentLookAt, camera.position).normalize()) : null,
        deltaPositionFromPreviousFrame: prev ? safeDistance(prev.cameraPosVec, camera.position) : null,
        deltaQuaternionAngleFromPreviousFrame: prev ? quaternionAngleDelta(prev.quat, camera.quaternion) : null,
        deltaLookAtFromPreviousFrame: prev ? safeDistance(prev.lookAtVec, currentLookAt) : null,
        deltaFilmOffsetFromPreviousFrame: prev ? round4(Math.abs((prev.filmOffset ?? 0) - (camera.filmOffset ?? 0))) : null,
        deltaFovFromPreviousFrame: prev ? round4(Math.abs((prev.fov ?? 0) - (camera.fov ?? 0))) : null,
        deltaZoomFromPreviousFrame: prev ? round4(Math.abs((prev.zoom ?? 0) - (camera.zoom ?? 0))) : null,
        deltaUpFromPreviousFrame: prev ? safeDistance(prev.upVec, camera.up) : null,
        previousSampleTime,
        deltaTimeFromPreviousSample: previousSampleTime === null ? null : round4(sampleTime - previousSampleTime),
        transitionStartTime: null,
        transitionElapsed: null,
        duration: null,
      };
      if (meta.forcedFinal) {
        sample.forcedFinalPosition = vectorToPlain(meta.forcedFinal.position);
        sample.nextBranchPosition = vectorToPlain(camera.position);
        sample.positionDeltaFromForcedFinal = safeDistance(meta.forcedFinal.position, camera.position);
        sample.forcedFinalLookAt = vectorToPlain(meta.forcedFinal.lookAt);
        sample.nextBranchLookAt = vectorToPlain(currentLookAt);
        sample.lookAtDeltaFromForcedFinal = safeDistance(meta.forcedFinal.lookAt, currentLookAt);
        sample.forcedFinalFilmOffset = round4(meta.forcedFinal.filmOffset);
        sample.nextBranchFilmOffset = round4(camera.filmOffset);
        sample.filmOffsetDeltaFromForcedFinal = round4(Math.abs((meta.forcedFinal.filmOffset ?? 0) - (camera.filmOffset ?? 0)));
      }
      heroToOverviewTraceRef.current.push(sample);
      meta.prevSample = {
        t: sampleTime,
        cameraPosVec: camera.position.clone(),
        quat: camera.quaternion.clone(),
        lookAtVec: currentLookAt?.clone?.() || null,
        upVec: camera.up.clone(),
        filmOffset: camera.filmOffset,
        fov: camera.fov,
        zoom: camera.zoom,
      };
      if (meta.endTime > 0 && state.clock.elapsedTime >= meta.endTime) {
        const warnings = heroToOverviewTraceRef.current.flatMap((s, i) => {
          const out = [];
          if ((s.deltaPositionFromPreviousFrame ?? 0) > 0.05) out.push({ i, t: s.t, type: 'position_jump' });
          if ((s.deltaQuaternionAngleFromPreviousFrame ?? 0) > 0.02) out.push({ i, t: s.t, type: 'rotation_jump' });
          if ((s.deltaLookAtFromPreviousFrame ?? 0) > 0.05) out.push({ i, t: s.t, type: 'lookat_jump' });
          if ((s.deltaFilmOffsetFromPreviousFrame ?? 0) > 0.25) out.push({ i, t: s.t, type: 'film_offset_snap' });
          if ((s.deltaFovFromPreviousFrame ?? 0) !== 0 || (s.deltaZoomFromPreviousFrame ?? 0) !== 0) out.push({ i, t: s.t, type: 'fov_zoom_change' });
          if ((s.deltaUpFromPreviousFrame ?? 0) > 0.001) out.push({ i, t: s.t, type: 'up_change' });
          if ((s.positionDeltaFromForcedFinal ?? 0) > 0.01 || (s.lookAtDeltaFromForcedFinal ?? 0) > 0.01 || (s.filmOffsetDeltaFromForcedFinal ?? 0) > 0.01) out.push({ i, t: s.t, type: 'handoff_mismatch' });
          return out;
        });
        const firstWarningIndex = warnings.length > 0 ? warnings[0].i : null;
        const firstWarningGroup = firstWarningIndex === null
          ? []
          : warnings.filter((w) => w.i === firstWarningIndex);
        const detailCenterIndex = firstWarningIndex ?? 19;
        const detailStartIndex = Math.max(0, detailCenterIndex - 4);
        const detailEndIndex = detailCenterIndex + 4;
        const detailRows = heroToOverviewTraceRef.current
          .map((row, absoluteIndex) => ({ row, absoluteIndex }))
          .filter(({ absoluteIndex }) => absoluteIndex >= detailStartIndex && absoluteIndex <= detailEndIndex)
          .map(({ row, absoluteIndex }) => {
            const previousRow = absoluteIndex > 0 ? heroToOverviewTraceRef.current[absoluteIndex - 1] : null;
            const rotationOrOrientationDiscontinuity = (row.deltaQuaternionAngleFromPreviousFrame ?? 0) > 0.05;
            const lookAtDiscontinuity = (row.deltaLookAtFromPreviousFrame ?? 0) > 0.05;
            const filmOffsetDiscontinuity = (row.deltaFilmOffsetFromPreviousFrame ?? 0) > 0.05;
            const writerDiscontinuity = previousRow ? row.activeWriter !== previousRow.activeWriter : false;
            const branchDiscontinuity = previousRow ? row.phase !== previousRow.phase : false;
            const isLikelyCameraDiscontinuity =
              rotationOrOrientationDiscontinuity ||
              lookAtDiscontinuity ||
              filmOffsetDiscontinuity ||
              writerDiscontinuity ||
              branchDiscontinuity;
            return ({
            i: absoluteIndex,
            t: row.t ?? null,
            phase: row.phase ?? null,
            progress: row.progress ?? null,
            easedProgress: row.easedProgress ?? null,
            positionProgress: row.positionProgress ?? null,
            lookAtProgress: row.lookAtProgress ?? null,
            filmOffsetProgress: row.filmOffsetProgress ?? null,
            state: row.state ?? null,
            cameraState: row.cameraState ?? null,
            writer: row.activeWriter ?? null,
            branch: row.phase ?? null,
            forcedTransitionActive: row.forcedActive ?? null,
            cameraPositionX: row.cameraPosition?.x ?? null,
            cameraPositionY: row.cameraPosition?.y ?? null,
            cameraPositionZ: row.cameraPosition?.z ?? null,
            deltaPositionFromPreviousFrame: row.deltaPositionFromPreviousFrame ?? null,
            currentLookAtX: row.currentLookAt?.x ?? null,
            currentLookAtY: row.currentLookAt?.y ?? null,
            currentLookAtZ: row.currentLookAt?.z ?? null,
            deltaLookAtFromPreviousFrame: row.deltaLookAtFromPreviousFrame ?? null,
            quaternionX: row.quaternion?.x ?? null,
            quaternionY: row.quaternion?.y ?? null,
            quaternionZ: row.quaternion?.z ?? null,
            quaternionW: row.quaternion?.w ?? null,
            deltaQuaternionAngleFromPreviousFrame: row.deltaQuaternionAngleFromPreviousFrame ?? null,
            filmOffset: row.filmOffset ?? null,
            deltaFilmOffsetFromPreviousFrame: row.deltaFilmOffsetFromPreviousFrame ?? null,
            startPositionX: row.startPosition?.x ?? null,
            startPositionY: row.startPosition?.y ?? null,
            startPositionZ: row.startPosition?.z ?? null,
            destinationPositionX: row.destinationPosition?.x ?? null,
            destinationPositionY: row.destinationPosition?.y ?? null,
            destinationPositionZ: row.destinationPosition?.z ?? null,
            startLookAtX: row.startLookAt?.x ?? null,
            startLookAtY: row.startLookAt?.y ?? null,
            startLookAtZ: row.startLookAt?.z ?? null,
            destinationLookAtX: row.destinationLookAt?.x ?? null,
            destinationLookAtY: row.destinationLookAt?.y ?? null,
            destinationLookAtZ: row.destinationLookAt?.z ?? null,
            previousSampleTime: row.previousSampleTime ?? null,
            deltaTimeFromPreviousSample: row.deltaTimeFromPreviousSample ?? null,
            transitionElapsed: row.transitionElapsed ?? null,
            duration: row.duration ?? null,
            isLikelyCameraDiscontinuity,
          });
          });
        console.groupCollapsed('[UCC HERO TO OVERVIEW TRACE SUMMARY]');
        console.table(heroToOverviewTraceRef.current);
        console.log('[UCC HERO TO OVERVIEW TRACE WARNINGS]', warnings);
        console.log(
          '[UCC HERO TO OVERVIEW FIRST JUMP WARNINGS JSON STRING]\n' +
          JSON.stringify(firstWarningGroup, null, 2)
        );
        console.log(
          '[UCC HERO TO OVERVIEW CURRENT FIRST JUMP DETAIL JSON STRING]\n' +
          JSON.stringify(detailRows, null, 2)
        );
        console.groupEnd();
        heroToOverviewTraceMetaRef.current = { active: false, endTime: 0, forcedFinal: null, prevSample: null };
      }
    }

    if (fractureJumpFrameRef.current) {
      fractureJumpFrameRef.current = false;
      camera.fov = currentTarget.current.fov;
      camera.updateProjectionMatrix();
      logCameraWrite(state, "TRANSITION", "fracture-jump-frame", fractureTiltAnchorLookAtRef.current, true, true);
      if (debugSecond !== lastHeroOrbitDebugSecondRef.current && debugSecond % 2 === 0) {
        lastHeroOrbitDebugSecondRef.current = debugSecond;
        console.log('[UnifiedCameraController] HERO ORBIT BRANCH ACTIVE', {
          finalFilmOffset: camera.filmOffset,
          cameraPosition: camera.position.toArray(),
        });
      }

      applyFractureTilt();
      if (shouldLogBranch) console.log('[UCC RETURN] reason: fracture-jump-frame');
      return;
    }

    if (
      fractureTiltActiveRef.current &&
      animationData?.crystalForm === 'exploded' &&
      animationData?.cameraState === 'hero'
    ) {
      const isPlainHero =
        animationData?.state === 'hero' &&
        !animationData?.focusedProject &&
        !animationData?.focusedFacet;
      let authoritativeSnapshot = null;
      if (isPlainHero && !fractureTiltLockSeededRef.current) {
        const center = getHeroOrbitCenter();
        const { tuning } = resolveHeroTuning(config);
        const filmOffsetX = resolveHeroFilmOffsetX(center).value;
        authoritativeSnapshot = getCurrentAuthoritativeHeroSnapshot({
          elapsed: state.clock.elapsedTime,
          center,
          tuning,
          filmOffsetX,
          orbitStartTime: heroOrbitStartTimeRef.current,
        });
        // Anchor to the actually-rendered hero pose (which includes the mouse parallax
        // sway) rather than the freshly-recomputed base pose, so the explosion doesn't snap
        // away from where the swayed camera currently sits.
        const renderedHeroPose = latestAuthoritativeHeroSnapshotRef.current;
        fractureTiltAnchorPositionRef.current.copy(renderedHeroPose?.position ?? authoritativeSnapshot.position);
        fractureTiltAnchorLookAtRef.current.copy(renderedHeroPose?.lookAtTarget ?? authoritativeSnapshot.lookAtTarget);
        fractureTiltLockSeededRef.current = true;
      }
      if (!explosionFirstFrameLoggedRef.current && explosionSyncStartRef.current) {
        explosionFirstFrameLoggedRef.current = true;
        const start = explosionSyncStartRef.current;
        console.log('[UCC EXPLOSION FIRST FRAME]', {
          cameraPosition: camera.position.toArray(),
          lookAtTarget: fractureTiltAnchorLookAtRef.current.toArray(),
          filmOffset: camera.filmOffset,
          transitionProgress: 0,
          startPosition: start.startPosition.toArray(),
          destinationPosition: start.destinationPosition.toArray(),
        });
      }
      const beforePosition = camera.position.clone();
      camera.position.copy(fractureTiltAnchorPositionRef.current);
      currentTarget.current.position.copy(fractureTiltAnchorPositionRef.current);
      camera.lookAt(fractureTiltAnchorLookAtRef.current);
      currentTarget.current.lookAt.copy(fractureTiltAnchorLookAtRef.current);
      camera.fov = currentTarget.current.fov;
      camera.updateProjectionMatrix();
      logCameraWrite(state, "TRANSITION", "fracture-tilt-lock", fractureTiltAnchorLookAtRef.current, true, true);
      console.log('[UCC FRACTURE TILT LOCK CAMERA]', {
        cameraPositionBeforeWrite: beforePosition.toArray(),
        cameraPositionAfterWrite: camera.position.toArray(),
        lookAtTarget: fractureTiltAnchorLookAtRef.current.toArray(),
        sourceUsed: 'fractureTiltAnchorRefs',
        authoritativeHeroSnapshotPosition: authoritativeSnapshot?.position?.toArray?.() || fractureTiltAnchorPositionRef.current.toArray(),
        authoritativeHeroSnapshotLookAt: authoritativeSnapshot?.lookAtTarget?.toArray?.() || fractureTiltAnchorLookAtRef.current.toArray(),
        finalFilmOffset: camera.filmOffset,
        state: animationData?.state,
        cameraState: animationData?.cameraState,
      });
      applyFractureTilt();
      console.log('[UCC EARLY RETURN]', { branch: "TRANSITION", reason: "fracture-tilt-lock", finalCameraPosition: camera.position.toArray(), finalFilmOffset: camera.filmOffset });
      if (shouldLogBranch) console.log('[UCC RETURN] reason: fracture-tilt-lock');
      return;
    }

    if (
      fractureTiltActiveRef.current &&
      animationData?.crystalForm === 'exploded' &&
      animationData?.cameraState !== 'hero'
    ) {
      if (!heroExplosionTransitionRef.current.active) {
        const transition = heroExplosionTransitionRef.current;
        transition.active = true;
        transition.startedAt = state.clock.elapsedTime;
        transition.startPosition.copy(camera.position);
        transition.startLookAt.copy(fractureTiltAnchorLookAtRef.current);
        transition.destinationPosition.copy(currentTarget.current.position);
        transition.destinationLookAt.copy(currentTarget.current.lookAt);
        transition.startFilmOffset = camera.filmOffset;
        transition.destinationFilmOffset = 0;
      }

      const transition = heroExplosionTransitionRef.current;
      const elapsed = state.clock.elapsedTime - transition.startedAt;
      const progress = THREE.MathUtils.clamp(elapsed / transition.duration, 0, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      camera.position.lerpVectors(transition.startPosition, transition.destinationPosition, eased);
      const transitionLookAt = introLookAtTempRef.current.lerpVectors(
        transition.startLookAt,
        transition.destinationLookAt,
        eased,
      );
      camera.lookAt(transitionLookAt);
      camera.filmOffset = THREE.MathUtils.lerp(transition.startFilmOffset, transition.destinationFilmOffset, eased);
      camera.updateProjectionMatrix();
      logCameraWrite(state, "TRANSITION", "hero-explosion-to-destination", transitionLookAt, true, true);
      if (shouldLogBranch) {
        console.log('[UCC HERO EXPLOSION TRANSITION]', {
          progress,
          startPosition: transition.startPosition.toArray(),
          destinationPosition: transition.destinationPosition.toArray(),
          currentInterpolatedPosition: camera.position.toArray(),
          startLookAt: transition.startLookAt.toArray(),
          destinationLookAt: transition.destinationLookAt.toArray(),
          currentLookAt: transitionLookAt.toArray(),
          filmOffset: camera.filmOffset,
          fallbackBypassed: true,
        });
      }
      if (progress >= 1) {
        transition.active = false;
        fractureTiltActiveRef.current = false;
        fractureTiltRef.current = 0;
        camera.position.copy(transition.destinationPosition);
        camera.lookAt(transition.destinationLookAt);
        camera.filmOffset = transition.destinationFilmOffset;
        camera.updateProjectionMatrix();
        currentTarget.current.position.copy(transition.destinationPosition);
        currentTarget.current.lookAt.copy(transition.destinationLookAt);
        console.log('[UCC HERO EXPLOSION TRANSITION COMPLETE]', {
          finalPosition: camera.position.toArray(),
          finalLookAt: transition.destinationLookAt.toArray(),
          finalFilmOffset: camera.filmOffset,
          nextBranchExpected: animationData?.cameraState,
        });
      }
      return;
    }

    if (!fractureTiltActiveRef.current) {
      fractureTiltLockSeededRef.current = false;
      fractureTiltAnchorSeededFromLiveHeroRef.current = false;
    }

    if (!currentTarget.current || simplifiedAnimations) {
      if (simplifiedAnimations) {
        camera.position.copy(currentTarget.current.position);
        camera.lookAt(currentTarget.current.lookAt);
        applyFractureTilt();
        camera.fov = currentTarget.current.fov;
        camera.updateProjectionMatrix();
        cameraMoveProgressRef.current = 1;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
      animationData?.setCameraMoveProgress?.(1);
        if (!cameraSettledRef.current) {
          cameraSettledRef.current = true;
          animationData?.setCameraSettled?.(true);
        }
      }
      logCameraWrite(state, "FALLBACK", "simplified-or-missing-target", currentTarget.current.lookAt, simplifiedAnimations, true);
      console.log('[UCC EARLY RETURN]', { branch: "FALLBACK", reason: "simplified-or-missing-target", finalCameraPosition: camera.position.toArray(), finalFilmOffset: camera.filmOffset });
      if (shouldLogBranch) console.log('[UCC RETURN] reason: simplified-or-missing-target', { simplifiedAnimations });
      return;
    }

    // Orbit camera around crystal during hero state once settled
    if (introActiveRef.current && !isAuthoritativePlainHero) {
      if (shouldLogBranch) console.log('[UCC BRANCH] INTRO');
      const elapsed = performance.now() - introStartTimeRef.current;
      const progress = THREE.MathUtils.clamp(elapsed / INTRO_DURATION_MS, 0, 1);
      if (shouldLogBranch) {
        console.log('[UCC INTRO DIAG]', {
          introActive: introActiveRef.current,
          introStarted: introStartedRef.current,
          introPlayed: introPlayedRef.current,
          introStartTime: introStartTimeRef.current,
          elapsed,
          introDuration: INTRO_DURATION_MS,
          progress,
          state: animationData?.state,
          cameraState: animationData?.cameraState,
          reachesCompletion: progress >= 1,
          introToPosition: introToRef.current.position.toArray(),
          introToLookAt: introToRef.current.lookAt.toArray(),
          finalTargetUsedToCreateIntroTo: introFinalTargetDebugRef.current.toArray(),
          configHeroTarget: config?.cameraTargets?.hero ?? null,
          centerY: introToRef.current.lookAt.y - heroVerticalOffsetRef.current,
          authoredHeroTargetY: toVector3(config?.cameraTargets?.hero).y,
          rawVerticalOffsetY: toVector3(config?.cameraTargets?.hero).y - (introToRef.current.lookAt.y - heroVerticalOffsetRef.current),
          appliedVerticalOffsetY: heroVerticalOffsetRef.current,
          lookAtTargetY: introToRef.current.lookAt.y,
          cameraPositionY: camera.position.y,
          offsetTarget: config?.cameraOffsets?.zones?.hero?.target ?? null,
        });
      }
      const easedProgress = 1 - Math.pow(1 - progress, 3);
      // The same climb, turn and pull back as the plain-hero intro branch (see
      // computeIntroPose). Always lands at hero.
      const introLookAt = introLookAtTempRef.current;
      computeIntroPose(
        camera.position,
        introLookAt,
        introFromRef.current.position,
        introFromRef.current.lookAt,
        introToRef.current.position,
        introToRef.current.lookAt,
        getHeroOrbitCenter(),
        elapsed,
        resolveHeroTuning(config).tuning.orbitSpeed
      );
      camera.lookAt(introLookAt);
      applyHeroFilmOffset(introToRef.current.lookAt, "INTRO");
      applyFractureTilt();
      camera.fov = THREE.MathUtils.lerp(
        introFromRef.current.fov,
        introToRef.current.fov,
        easedProgress
      );
      camera.updateProjectionMatrix();
      logCameraWrite(state, "INTRO", "intro-interpolation", introLookAt, true, true);

      cameraMoveProgressRef.current = progress;
      if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = progress;
      animationData?.setCameraMoveProgress?.(progress);
      animationData?.setCameraSettled?.(false);

      if (progress >= 1) {
        if (import.meta.env.DEV) console.log('[UCC INTRO] set active false', { progress, elapsed, prevIntroActive: true, nextIntroActive: false, introPlayedNext: true });
        introActiveRef.current = false;
        introPlayedRef.current = true;
        const introBeforePosition = camera.position.clone();
        camera.position.copy(introToRef.current.position);
        camera.lookAt(introToRef.current.lookAt);
        if (import.meta.env.DEV) {
          console.log("[UCC JUMP DIAG] INTRO_COMPLETE_WRITE", {
            branch: "INTRO",
            cameraPositionBefore: introBeforePosition.toArray(),
            cameraPositionAfter: camera.position.toArray(),
            lookAtTarget: introToRef.current.lookAt.toArray(),
            heroOrbitCenterRef: heroOrbitCenterRef.current.toArray(),
            resolvedHeroCenter: getHeroOrbitCenter().toArray(),
            introToPosition: introToRef.current.position.toArray(),
            introToLookAt: introToRef.current.lookAt.toArray(),
            currentPositionRef: null,
            targetPositionRef: null,
            currentTargetPosition: currentTarget.current.position.toArray(),
            currentTargetLookAt: currentTarget.current.lookAt.toArray(),
            finalTarget: lastCameraConfig.current?.target?.toArray?.() || null,
            baseTarget: config?.cameraTargets?.hero ?? null,
            offsetTarget: config?.cameraOffsets?.zones?.hero?.target ?? null,
            configCameraPositionHero: config?.cameraPositions?.hero ?? null,
            configCameraTargetHero: config?.cameraTargets?.hero ?? null,
            configHeroFilmOffsetX: config?.cameraComposition?.hero?.filmOffsetX ?? null,
          });
        }
        applyFractureTilt();
        camera.fov = introToRef.current.fov;
        camera.updateProjectionMatrix();
        currentTarget.current.position.copy(introToRef.current.position);
        currentTarget.current.lookAt.copy(introToRef.current.lookAt);
        currentTarget.current.fov = introToRef.current.fov;
        cameraMoveProgressRef.current = 1;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
        animationData?.setCameraMoveProgress?.(1);
      }

      console.log('[UCC EARLY RETURN]', { branch: "INTRO", reason: "intro-active", finalCameraPosition: camera.position.toArray(), finalFilmOffset: camera.filmOffset, heroOrbitCenter: heroOrbitCenterRef.current.toArray(), lookAt: introLookAt.toArray() });
      if (shouldLogBranch) console.log('[UCC RETURN] reason: intro-active');
      return;
    }

    if (animationData.state === 'hero' && animationData.cameraState === 'hero' && isOrbitingRef.current) {
      if (shouldLogBranch) console.log('[UCC BRANCH] HERO_ORBIT');
      const deltaMultiplier = delta * 60;
      const speed = animationData.cameraConfig?.orbitSpeed || 0.00018;
      const nowMs = state.clock.elapsedTime * 1000;
      const idleMs = lastPointerMoveTimeRef.current
        ? nowMs - lastPointerMoveTimeRef.current
        : Number.POSITIVE_INFINITY;
      if (idleMs > POINTER_IDLE_MS) {
        const decay = Math.pow(POINTER_DECAY, deltaMultiplier);
        targetOrbitVelocityRef.current.multiplyScalar(decay);
        if (targetOrbitVelocityRef.current.lengthSq() < 1e-6) {
          targetOrbitVelocityRef.current.set(0, 0);
        }
      }

      const responseLerp = Math.min(Math.max(1 - Math.exp(-6 * delta), 0.02), 0.12);
      orbitVelocityRef.current.lerp(targetOrbitVelocityRef.current, responseLerp);
      const velocityDecay = Math.pow(0.997, deltaMultiplier);
      orbitVelocityRef.current.multiplyScalar(velocityDecay);
      orbitVelocityRef.current.clampLength(0, POINTER_MAX_SPEED);

      const userActive = orbitVelocityRef.current.lengthSq() > 1e-6 ? 1 : 0;
      const influenceLerp = Math.min(Math.max(delta * 5, 0.02), 0.2);

      userControlStrengthRef.current += (userActive - userControlStrengthRef.current) * influenceLerp;
      const idleSeconds = idleMs / 1000;
      const idleBlend = THREE.MathUtils.clamp(
        (idleSeconds - POINTER_RETURN_DELAY) / POINTER_RETURN_FADE,
        0,
        1
      );
      const autoOrbitStrength = (1 - Math.min(userControlStrengthRef.current, 1)) * idleBlend;

      const baseOrbitSpeed = speed * deltaMultiplier;
      heroOrbitAngle.current += baseOrbitSpeed * (0.4 + 0.6 * autoOrbitStrength);

      heroOrbitAngle.current += orbitVelocityRef.current.x;
      heroPolarAngleRef.current = THREE.MathUtils.clamp(
        heroPolarAngleRef.current + orbitVelocityRef.current.y,
        -0.35,
        0.95
      );

      const distance = orbitDistanceRef.current || Math.sqrt(
        orbitRadiusRef.current * orbitRadiusRef.current +
        orbitHeightRef.current * orbitHeightRef.current
      );
      const horizontal = Math.max(0.0001, Math.cos(heroPolarAngleRef.current)) * distance;
      const y = Math.sin(heroPolarAngleRef.current) * distance;
      const x = horizontal * Math.sin(heroOrbitAngle.current);
      const z = horizontal * Math.cos(heroOrbitAngle.current);

      const orbitCenter = heroOrbitCenterRef.current;

      camera.position
        .set(x, y, z)
        .add(orbitCenter);

      const heroLookAtTarget = newLookAtTempRef.current.copy(orbitCenter);
      heroLookAtTarget.y += heroVerticalOffsetRef.current;
      camera.lookAt(heroLookAtTarget);
      applyHeroFilmOffset(heroLookAtTarget, "HERO_ORBIT");
      applyFractureTilt();
      camera.fov = currentTarget.current.fov;
      camera.updateProjectionMatrix();
      if (import.meta.env.DEV && (state.clock.frame % 60 === 0)) {
        logger.debug('🎯 Hero orbit diagnostic', {
          branch: 'hero-orbit-active',
          crystalCenter: orbitCenter.toArray(),
          cameraPosition: camera.position.toArray(),
          lookAtTarget: orbitCenter.toArray(),
          desktopHeroTargetUsedInOrbit: false,
          filmOffset: camera.filmOffset,
          centerY: orbitCenter.y,
          authoredHeroTargetY: toVector3(config?.cameraTargets?.hero).y,
          rawVerticalOffsetY: toVector3(config?.cameraTargets?.hero).y - orbitCenter.y,
          appliedVerticalOffsetY: heroVerticalOffsetRef.current,
          lookAtTargetY: heroLookAtTarget.y,
          cameraPositionY: camera.position.y,
          fov: camera.fov
        });
      }

      currentTarget.current.position.copy(camera.position);

      animationData?.setCameraMoveProgress?.(1);
      animationData?.setCameraSettled?.(false);
      captureHeroOverviewRenderedHeroPose({
        source: 'hero-orbit-rendered-pose',
        writerId: 'HERO_ORBIT',
        writerReason: 'hero-orbit-active',
        state,
        lookAt: heroLookAtTarget,
        phase: 'hero',
      });
      logCameraWrite(state, "HERO_ORBIT", "hero-orbit-active", heroLookAtTarget, true, true);
      console.log('[UCC EARLY RETURN]', { branch: "HERO_ORBIT", reason: "hero-orbit-active", finalCameraPosition: camera.position.toArray(), finalFilmOffset: camera.filmOffset, heroOrbitCenter: heroOrbitCenterRef.current.toArray(), lookAt: heroLookAtTarget.toArray() });
      if (shouldLogBranch) console.log('[UCC RETURN] reason: hero-orbit-active');
      return;
    }

    // Ahead of the film offset's cleanup below, so the orbit starts from the
    // hero's framing as it was, not one already eased a step toward centre.
    if (driveHeroToAboutMove(state, prevCameraState)) return;

    const isHeroCameraPath = (animationData?.state === 'hero' && animationData?.cameraState === 'hero') || introActiveRef.current;
    if (!isHeroCameraPath && camera.filmOffset !== 0) {
      // Ease filmOffset toward 0 instead of hard-snapping it. The instant reset made
      // the crystal jump horizontally to center the moment you left hero without a
      // cinematic to interpolate it — e.g. clicking "About" snapped hero's filmOffset
      // (9) straight to 0. hero->overview already lerps filmOffset via its pilot; this
      // gives the legacy paths (about, fling-to-projects) the same smooth horizontal
      // settle. Snap the final sliver to exactly 0 so it fully clears.
      const filmOffsetSmoothing = Math.min(Math.max(1 - Math.exp(-6 * delta), 0.01), 0.15);
      camera.filmOffset = THREE.MathUtils.lerp(camera.filmOffset, 0, filmOffsetSmoothing);
      if (Math.abs(camera.filmOffset) < 0.02) camera.filmOffset = 0;
      camera.updateProjectionMatrix();
      logCameraWrite(state, "CLEANUP_FILM_OFFSET", "non-hero-path-eased", null, true, false);
      if (shouldLogBranch) console.log('[UCC FILM] easing toward 0 for non-hero path');
    }

    if (heroToOverviewHandoffPendingRef.current && animationData?.cameraState === 'overview') {
      const pending = heroToOverviewHandoffPendingRef.current;
      const nextOverviewLookAt = currentTarget.current?.lookAt?.clone?.() || null;
      const positionDelta = pending.finalPosition.distanceTo(camera.position);
      const lookAtDelta = nextOverviewLookAt ? pending.finalLookAt.distanceTo(nextOverviewLookAt) : null;
      const filmOffsetDelta = Math.abs((pending.finalFilmOffset ?? 0) - (camera.filmOffset ?? 0));
      if (positionDelta > 0.01 || (lookAtDelta ?? 0) > 0.01 || filmOffsetDelta > 0.01) {
        console.warn('[UCC HERO TO OVERVIEW HANDOFF MISMATCH]', {
          positionDelta,
          lookAtDelta,
          filmOffsetDelta,
          forcedFinalPosition: pending.finalPosition.toArray(),
          nextOverviewPosition: camera.position.toArray(),
          forcedFinalLookAt: pending.finalLookAt.toArray(),
          nextOverviewLookAt: nextOverviewLookAt?.toArray?.() || null,
          forcedFinalFilmOffset: pending.finalFilmOffset,
          nextOverviewFilmOffset: camera.filmOffset,
        });
      }
    }

    if (heroToOverviewAwaitFirstNormalFrameRef.current && animationData?.cameraState === 'overview') {
      const forcedFinal = heroToOverviewLastForcedFinalRef.current;
      const pending = heroToOverviewHandoffPendingRef.current;
      const resolvedOverview = getOverviewProjectResolvedPose('overview');
      const currentLookAt = currentTarget.current?.lookAt?.clone?.() || null;
      console.log(
        '[UCC HERO TO OVERVIEW FIRST NORMAL FRAME VERIFY JSON STRING]\n' +
        JSON.stringify({
          firstNormalWriter: lastCameraWriterRef.current,
          firstNormalBranch: animationData?.cameraState === 'overview' ? 'overview-branch' : 'other',
          cameraPosition: camera.position.toArray(),
          cameraLookAt: currentLookAt?.toArray?.() || null,
          cameraFilmOffset: round4(camera.filmOffset),
          currentTargetFilmOffset: round4(camera.filmOffset),
          handoffPendingFilmOffset: round4(pending?.finalFilmOffset ?? null),
          resolvedOverviewFilmOffset: round4(resolvedOverview?.filmOffset ?? null),
          cameraQuaternion: quaternionToPlain(camera.quaternion),
          previousForcedFinalPosition: forcedFinal?.position?.toArray?.() || null,
          previousForcedFinalLookAt: forcedFinal?.lookAt?.toArray?.() || null,
          previousForcedFinalFilmOffset: round4(forcedFinal?.filmOffset),
          deltaPositionFromForcedFinal: forcedFinal?.position ? round4(camera.position.distanceTo(forcedFinal.position)) : null,
          deltaLookAtFromForcedFinal: (forcedFinal?.lookAt && currentLookAt) ? round4(currentLookAt.distanceTo(forcedFinal.lookAt)) : null,
          deltaFilmOffsetFromForcedFinal: forcedFinal?.filmOffset !== undefined ? round4(Math.abs((camera.filmOffset ?? 0) - forcedFinal.filmOffset)) : null,
          deltaQuaternionFromForcedFinal: forcedFinal?.quaternion ? round4(forcedFinal.quaternion.angleTo(camera.quaternion)) : null,
          state: animationData?.state ?? null,
          cameraState: animationData?.cameraState ?? null,
        }, null, 2)
      );
      heroToOverviewAwaitFirstNormalFrameRef.current = false;
    }

    if (shouldLogBranch) {
      if (animationData?.cameraState === 'overview') console.log('[UCC BRANCH] OVERVIEW');
      else if (animationData?.cameraState === 'project' && animationData?.state === 'project_focused') console.log('[UCC BRANCH] SELECTED_PROJECT');
      else if (animationData?.cameraState === 'caseStudy') console.log('[UCC BRANCH] CASE_STUDY');
      else if (animationData?.cameraState === 'hero') console.log('[UCC BRANCH] HERO_IDLE');
      else console.log('[UCC BRANCH] FALLBACK', { cameraState: animationData?.cameraState, state: animationData?.state });
    }

    const resolvedOverviewForSeam = getOverviewProjectResolvedPose('overview');
    const liveLookAtForSeam = currentTarget.current?.lookAt ? currentTarget.current.lookAt.clone() : getCameraLookAtFromTransform();
    const framesSinceForcedCompletion = heroToOverviewForcedCompleteFrameRef.current == null
      ? null
      : Math.max(0, state.clock.frame - heroToOverviewForcedCompleteFrameRef.current);
    const forcedRecentlyCompleted = framesSinceForcedCompletion != null && framesSinceForcedCompletion <= 20;
    const distanceToOverviewTarget = resolvedOverviewForSeam ? safeDistance(camera.position, resolvedOverviewForSeam.position) : null;
    const lookAtDeltaToOverviewTarget = resolvedOverviewForSeam ? safeDistance(liveLookAtForSeam, resolvedOverviewForSeam.lookAt) : null;
    const filmOffsetDeltaToOverviewTarget = resolvedOverviewForSeam ? round4(Math.abs((camera.filmOffset ?? 0) - (resolvedOverviewForSeam.filmOffset ?? 0))) : null;
    const shouldSuppressPostForcedFallbackSmoothing =
      forcedRecentlyCompleted &&
      resolvedOverviewForSeam &&
      (distanceToOverviewTarget ?? Number.POSITIVE_INFINITY) <= 0.01 &&
      (lookAtDeltaToOverviewTarget ?? Number.POSITIVE_INFINITY) <= 0.01 &&
      (filmOffsetDeltaToOverviewTarget ?? Number.POSITIVE_INFINITY) <= 0.01;
    if (import.meta.env.DEV && forcedRecentlyCompleted) {
      const seamRows = heroToOverviewHandoffSeamRowsRef.current;
      seamRows.push({
        frame: cameraFrameIndexRef.current,
        framesSinceForcedCompletion,
        activeWriter: lastCameraWriterRef.current,
        activeWriterReason: lastCameraWriteReasonRef.current,
        transitionStartReason: lastCameraWriterRef.current === 'TRANSITION' ? lastCameraWriteReasonRef.current : null,
        fallbackReason: lastCameraWriterRef.current === 'FALLBACK' ? lastCameraWriteReasonRef.current : null,
        branchName: animationData?.cameraState === 'overview' ? 'overview-branch' : (animationData?.cameraState || 'other'),
        forcedRecentlyCompleted,
        forcedActive: authoritativeHeroToOverviewTransitionRef.current.active,
        handoffLockFrames: heroToOverviewHandoffLockFramesRef.current,
        cameraMoveProgressRef: round4(cameraMoveProgressRef.current),
        cameraSettled: cameraSettledRef.current,
        distanceToOverviewTarget,
        lookAtDeltaToOverviewTarget,
        filmOffsetDeltaToOverviewTarget,
        currentTargetExists: Boolean(currentTarget.current),
      });
      if (seamRows.length > 60) seamRows.shift();
    }
    if (shouldSuppressPostForcedFallbackSmoothing && animationData?.cameraState === 'overview') {
      camera.up.copy(currentTarget.current.up ?? getCanonicalCameraUp());
      camera.position.copy(currentTarget.current.position);
      camera.lookAt(currentTarget.current.lookAt);
      camera.fov = currentTarget.current.fov;
      camera.filmOffset = resolvedOverviewForSeam.filmOffset;
      camera.updateProjectionMatrix();
      cameraMoveProgressRef.current = 1;
      if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
      animationData?.setCameraMoveProgress?.(1);
      animationData?.setCameraSettled?.(true);
      logCameraWrite(state, "FORCED_HERO_TO_OVERVIEW", "post-forced-overview-noop", currentTarget.current.lookAt, true, true);
      return;
    }

    // Back to the hero from a project (or its case study) the state reads 'hero'
    // a frame or so before the focused project clears, and the return waits for
    // that (isAuthoritativePlainHero). Hold the camera meanwhile: the chase below
    // would snap the hero's film offset on and swing the view at the hero's
    // target, and the return would then start from that snapped pose instead of
    // the one the reader was looking at. Capped, so a project that never clears
    // can't freeze the camera.
    const heroReturnPending =
      animationData?.state === 'hero' &&
      animationData?.cameraState === 'hero' &&
      !isAuthoritativePlainHero &&
      heroLeftSinceReturnRef.current;
    if (!heroReturnPending) {
      heroReturnHoldFramesRef.current = 0;
    } else if (heroReturnHoldFramesRef.current < HERO_RETURN_HOLD_MAX_FRAMES) {
      heroReturnHoldFramesRef.current += 1;
      return;
    }

    if (driveProjectRouteMove(state)) return;

    // FIXED: Use exponential smoothing with clamping
    const smoothingFactor = 1 - Math.exp(-6 * delta);
    const clampedSmoothing = Math.min(Math.max(smoothingFactor, 0.01), 0.15);

    // Settled-camera "delight": rotate a small offset around the lookAt point so the camera
    // gently sways. overview tracks the mouse position (hold the offset when still);
    // about drifts continuously. Recomputed from the immutable base target each frame, so it
    // never accumulates. Lerp toward this aim instead of the raw target; the lookAt path is
    // unchanged so framing and camera.up stay stable.
    const parallaxCameraState = animationData?.cameraState;
    // Gate on the latch (set once the zone first settles), NOT the live settle flag —
    // applying the offset momentarily un-settles the camera, and gating on the live flag
    // would toggle the offset on/off every frame and jump. (Hero is handled separately in
    // the AUTHORITATIVE_HERO branch, which idle hero reaches instead of this fallback.)
    const parallaxEligible =
      !isTouchDeviceRef.current &&
      parallaxLatchRef.current &&
      parallaxCameraState === 'overview';
    const aboutAutoOrbitEligible =
      parallaxLatchRef.current && parallaxCameraState === 'about';

    if (parallaxEligible) {
      const targetAz = parallaxPointerRef.current.x * PARALLAX_MAX_AZIMUTH;
      const targetPol = parallaxPointerRef.current.y * PARALLAX_MAX_POLAR;
      const ease = Math.min(Math.max(1 - Math.exp(-PARALLAX_EASE_K * delta), 0.01), 1);
      parallaxAzimuthRef.current += (targetAz - parallaxAzimuthRef.current) * ease;
      parallaxPolarRef.current += (targetPol - parallaxPolarRef.current) * ease;
    } else if (aboutAutoOrbitEligible) {
      parallaxAzimuthRef.current += ABOUT_AUTO_ORBIT_SPEED * delta;
      parallaxPolarRef.current = 0;
    }

    const aimPosition = parallaxAimTempRef.current.copy(currentTarget.current.position);
    if (parallaxEligible || aboutAutoOrbitEligible) {
      const up = getCanonicalCameraUp();
      const off = parallaxOffsetTempRef.current
        .subVectors(currentTarget.current.position, currentTarget.current.lookAt);
      off.applyAxisAngle(up, parallaxAzimuthRef.current);
      const right = parallaxRightTempRef.current.crossVectors(up, off).normalize();
      off.applyAxisAngle(right, parallaxPolarRef.current);
      aimPosition.addVectors(currentTarget.current.lookAt, off);
    }
    // about orbits continuously, so compare settle against the un-rotated base (otherwise it
    // would never settle and would corrupt cameraSettled for downstream consumers).
    const settleComparePosition = aboutAutoOrbitEligible
      ? currentTarget.current.position
      : aimPosition;

    // Smooth position interpolation
    camera.position.lerp(aimPosition, clampedSmoothing);

    // Smooth look-at interpolation
    const currentDirection = currentDirectionTempRef.current;
    camera.getWorldDirection(currentDirection);

    const targetDirection = targetDirectionTempRef.current
      .subVectors(currentTarget.current.lookAt, camera.position)
      .normalize();

    currentDirection.lerp(targetDirection, clampedSmoothing).normalize();

    const newLookAt = newLookAtTempRef.current
      .addVectors(camera.position, currentDirection);

    if (animationData?.state === 'hero' && animationData?.cameraState === 'hero') {
      newLookAt.y = currentTarget.current.lookAt.y;
      applyHeroFilmOffset(newLookAt, "HERO_IDLE");
    }

    const heroIdleBeforePosition = camera.position.clone();
    camera.lookAt(newLookAt);
    if (import.meta.env.DEV && animationData?.state === "hero" && animationData?.cameraState === "hero") {
      console.log("[UCC JUMP DIAG] HERO_IDLE_WRITE", {
        branch: "HERO_IDLE",
        cameraPositionBefore: heroIdleBeforePosition.toArray(),
        cameraPositionAfter: camera.position.toArray(),
        lookAtTarget: newLookAt.toArray(),
        heroOrbitCenterRef: heroOrbitCenterRef.current.toArray(),
        resolvedHeroCenter: getHeroOrbitCenter().toArray(),
        introToPosition: introToRef.current.position.toArray(),
        introToLookAt: introToRef.current.lookAt.toArray(),
        currentPositionRef: null,
        targetPositionRef: null,
        currentTargetPosition: currentTarget.current.position.toArray(),
        currentTargetLookAt: currentTarget.current.lookAt.toArray(),
        finalTarget: lastCameraConfig.current?.target?.toArray?.() || null,
        baseTarget: config?.cameraTargets?.hero ?? null,
        offsetTarget: config?.cameraOffsets?.zones?.hero?.target ?? null,
        configCameraPositionHero: config?.cameraPositions?.hero ?? null,
        configCameraTargetHero: config?.cameraTargets?.hero ?? null,
        configHeroFilmOffsetX: config?.cameraComposition?.hero?.filmOffsetX ?? null,
      });
    }
    applyFractureTilt();

    // Smooth FOV interpolation
    const fovDiff = currentTarget.current.fov - camera.fov;
    camera.fov += fovDiff * clampedSmoothing;
    camera.updateProjectionMatrix();
    logCameraWrite(state, animationData?.cameraState === "hero" ? "HERO_IDLE" : "FALLBACK", "smoothed-update", newLookAt, true, false);
    if (isUccVerboseLogsEnabled()) console.log('[UCC END FRAME]', { elapsed: state.clock.elapsedTime, finalCameraPosition: camera.position.toArray(), finalFilmOffset: camera.filmOffset, finalWriter: lastCameraWriterRef.current });

    // Check if camera has settled at target (against the parallax aim, except about which
    // orbits continuously and is compared against its un-rotated base — see above).
    const positionDiff = camera.position.distanceTo(settleComparePosition);
    const lookAtDiff = currentDirection.angleTo(targetDirection);
    const fovDistance = Math.abs(currentTarget.current.fov - camera.fov);
    const baselinePosition = Math.max(cameraMoveBaselineRef.current.position, SETTLE_EPSILON);
    const baselineLookAt = Math.max(cameraMoveBaselineRef.current.lookAt, SETTLE_EPSILON);
    const baselineFov = Math.max(cameraMoveBaselineRef.current.fov, SETTLE_EPSILON);
    const positionProgress = 1 - Math.min(positionDiff / baselinePosition, 1);
    const lookAtProgress = 1 - Math.min(lookAtDiff / baselineLookAt, 1);
    const fovProgress = 1 - Math.min(fovDistance / baselineFov, 1);
    const moveProgress = Math.min(positionProgress, lookAtProgress, fovProgress);
    const monotonicProgress = Number.isFinite(moveProgress)
      ? Math.max(cameraMoveProgressRef.current, THREE.MathUtils.clamp(moveProgress, 0, 1))
      : 1;
    cameraMoveProgressRef.current = monotonicProgress;
    if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = monotonicProgress;
    animationData?.setCameraMoveProgress?.(monotonicProgress);

    if (
      positionDiff < SETTLE_EPSILON &&
      lookAtDiff < SETTLE_EPSILON &&
      fovDistance < SETTLE_EPSILON
    ) {
      settleFrameCount.current += 1;
      if (settleFrameCount.current >= SETTLE_FRAMES && !cameraSettledRef.current) {
        cameraSettledRef.current = true;
        cameraMoveProgressRef.current = 1;
        if (sharedCameraMoveProgressRef) sharedCameraMoveProgressRef.current = 1;
        animationData?.setCameraMoveProgress?.(1);
        animationData?.setCameraSettled?.(true);
      }
    } else {
      // Once the parallax latch is armed, the camera HAS arrived — the only thing moving it
      // is the cosmetic mouse sway / about drift. Don't report un-settled for that, or
      // consumers keyed off cameraSettled (e.g. the focused-facet float in
      // UnifiedCrystalScene) hitch every time the mouse moves. Real transitions reset the
      // latch (on cameraState change) so this stays correct.
      const parallaxHolding =
        parallaxLatchRef.current &&
        (parallaxCameraState === 'overview' ||
          parallaxCameraState === 'project' ||
          parallaxCameraState === 'about');
      if (!parallaxHolding) {
        if (cameraSettledRef.current) {
          cameraSettledRef.current = false;
          animationData?.setCameraSettled?.(false);
        }
        settleFrameCount.current = 0;
        orbitInitDelayRef.current = 0; // ADDED: Reset orbit delay when not settled
      }
    }

    // Latch parallax on the first settle in a zone. Once latched it stays active until the
    // zone changes (reset in the cameraState-change effect), so the offset no longer toggles
    // with the per-frame settle flag.
    if (cameraSettledRef.current) {
      parallaxLatchRef.current = true;
      // At rest in About: its orbit starts now. About's copy is waiting on this
      // when no timed move said when the camera would land.
      if (animationData?.cameraState === 'about' && !getAboutArrival()?.settled) {
        markAboutArrival({ landsAt: getAboutArrival()?.landsAt ?? null, settled: true });
      }
    }

    sampleOverviewProjectShadow({
      state,
      delta,
      transitionActive: (cameFromOverview && enteredProject) || (animationData?.cameraState === 'project' && !cameraSettledRef.current),
      transitionKey,
      focusedProject: animationData?.focusedProject ?? null,
      settled: cameraSettledRef.current,
      prevCameraState,
      nextCameraState,
      nextState,
      viewMode: animationData?.viewMode ?? null,
    });
    sampleOverviewProjectPilotParity({
      state,
      prevCameraState,
      nextCameraState,
      focusedProject: animationData?.focusedProject ?? null,
    });

    // FIXED: Enhanced orbit initiation with additional delay and stricter conditions
    if (
      animationData.state === 'hero' &&
      animationData.cameraState === 'hero' &&
      cameraSettledRef.current &&
      !isOrbitingRef.current &&
      !introActiveRef.current
    ) {
      // ADDED: Additional delay after camera settles to prevent jumps
      orbitInitDelayRef.current += 1;
      
      if (orbitInitDelayRef.current >= ORBIT_DELAY_FRAMES) {
        // ADDED: Extra verification that camera is truly at target
        const finalPositionCheck = camera.position.distanceTo(currentTarget.current.position);
        const finalLookAtCheck = currentDirection.angleTo(targetDirection);
        
        if (finalPositionCheck < SETTLE_EPSILON * 0.5 && finalLookAtCheck < SETTLE_EPSILON * 0.5) {
          // Derive orbit parameters from the actual camera position to avoid visible jumps
          const center = heroOrbitCenterRef.current.clone();
          const relative = new THREE.Vector3().subVectors(camera.position, center);
          const cameraDistance = relative.length();
          const horizontalRadius = Math.sqrt(relative.x * relative.x + relative.z * relative.z);

          heroOrbitAngle.current = Math.atan2(relative.x, relative.z);
          heroPolarAngleRef.current = Math.atan2(relative.y, Math.max(0.0001, horizontalRadius));
          orbitRadiusRef.current = horizontalRadius;
          orbitHeightRef.current = relative.y;
          orbitDistanceRef.current = cameraDistance || orbitDistanceRef.current;
          isOrbitingRef.current = true;
          
          if (import.meta.env.DEV) {
            logger.debug('📹 Hero orbit initiated after delay:', {
              delay: orbitInitDelayRef.current,
              radius: orbitRadiusRef.current,
              height: orbitHeightRef.current,
              finalCheck: { pos: finalPositionCheck, look: finalLookAtCheck }
            });
          }
        } else {
          // Reset delay if final check fails
          orbitInitDelayRef.current = 0;
        }
      }
    }
  });

  useEffect(() => {
    if (isMobile) {
      Object.keys(animationSpeed.current).forEach(key => {
        animationSpeed.current[key] *= 0.7;
      });
    }
  }, [isMobile]);

  return null;
};

export default UnifiedCameraController;
