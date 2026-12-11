// crystalConfig.js - Crystal Animation & Visual Control Center
// UPDATED: Lighting adjustments to compensate for disabled crystal shadows

import * as THREE from 'three'
import {
  hdriPathForTier,
  CRYSTAL_WHOLE_MODELS,
  PROJECT_MODEL_KEYS,
  projectModelPathForTier,
  FRACTURE_RAYS_MODEL,
  CRYSTAL_NORMAL_MAP,
  FRACTURE_RING_TEXTURE,
} from './config/assetPaths'

// === POSITIONS ===
// Define the starting positions (where they make the whole crystal)
export const startingPositions = {
  empathy: [0, 0, 0],
  narrative: [0, 0, 0],
  craft: [0, 0, 0],
  system: [0, 0, 0],
  leadership: [0, 0, 0],
  exploration: [0, 0, 0]
}

// Define the exploded positions with organic variation
export const explodedPositions = {
  empathy: [0.3, -0.7, -0.2],      // Slightly off-center
  narrative: [0.3, -0.1, -0.7],     // Adds some depth variation
  craft: [1.3, 0.8, 0.5],        // Not perfectly on axis
  system: [-0.5, 0.2, -1.8],        // Slight angle
  leadership: [0.4, 1.2, 0.9],    // Mixed axis movement
  exploration: [-0.6, 0.7, 0.0]   // More dynamic position
}

// === FRACTURE SETTINGS ===
// Centralized controls for fracture/explosion effects
export const fracture = {
  duration: 0.5,          // Seconds facets remain in fractured state
  distance: 0.03,          // Percentage of explode distance applied during fracture
  particles: {
    delay: 0.0,          // Trigger exactly at fracture swap (seconds)
    count: 3600,           // Number of burst particles
    color: '#6fd4ff',     // Particle color
    duration: 1.0,        // Longer-lived glitter fade duration (seconds)
    spread: 10.5            // Half-width emitter radius
  },
  image: {
    imagePath: FRACTURE_RING_TEXTURE,
    baseSize: 0.1,
    maxScale: 16,
    opacity: 0.75,
    duration: 0.4,
    triggerDelay: 0.45,
    fadeInDuration: 0.1,
    fadeOutDuration: 0.4,
    scaleEasing: 'linear'
  },
  // Low-cost magical smoke — instanced camera-facing billboards spawned at the
  // explosion beat. Rendered by FractureSmokePuff. Tuned for the explosive
  // release (heroOverviewCinematicConfig explosionMotionProfile): the residue
  // of the blast, thrown out of the fracture, losing its push and thinning as
  // it spreads. The brief bullet-time profile overrides expand, drag and the
  // lift ramp with its own values (explosionMotionProfiles.briefBulletTime.smoke).
  //
  // Half the sprites it had (108 + 6), each more opaque, for the same cloud:
  // the sprites grow to most of the screen, so the smoke was ~15% of the frame
  // through the explosion on an integrated GPU, and nearly all of it overdraw.
  // `opacity` is raised so stacked coverage, 1 − (1 − a)^n, matches: measured
  // over repeated explosions (the smoke rendered alone, read back every few
  // hundred ms), the mean coverage, brightness and spread of the old cloud are
  // within its own run-to-run variation. A third of the sprites (36 at 0.70)
  // matched on average but read patchier and lingered longer. To go back:
  // count 108, lateCount 6, opacity 0.25.
  smoke: {
    enabled: true,
    count: 54,             // sprites spawned per explosion
    // A later wave from the core: 3 more sprites born 0.6–1.0s after the
    // burst, close to the centre and at 0.4× its speed, so once the fragments
    // have opened the smoke is seen coming out of the heart of the explosion
    // (the burst itself launches while the crystal still hides the core).
    lateCount: 3,
    lateStart: 0.6,
    lateEnd: 1.0,
    lateSpread: 0.25,
    lateSpeedScale: 0.4,
    size: 0.9,            // base sprite world size at spawn
    // 8 (was 14 under bullet time, where the sprites only reached a fraction
    // of their growth before the index): at full speed they grow through
    // their whole life, and at 14 they swelled to ~9 units and washed the
    // frame by mid-orbit.
    expand: 8.0,          // end-of-life scale multiplier
    spread: 0.9,         // spawn radius — spread around the core, not on the bright center
    outwardSpeed: 8,      // radial drift out of the fracture (was 5.25)
    upwardLift: 2.0,      // upward push (× the lift ramp below)
    // The upward push fades over each sprite's life (full at birth, a quarter
    // at the end) rather than growing, so the smoke slows as it spreads
    // instead of rising faster and faster.
    liftRampStart: 1,
    liftRampEnd: 0.25,
    // 0.955 (was 0.94): the outward drift carries on a little longer before it
    // dies away, so the cloud is seen spreading through the first second.
    drag: 0.955,           // per-frame damping of radial drift (0-1, higher = floatier)
    // seconds. Was 0.08: sprites that short lived out their whole growth in the
    // 40ms before time slows and showed up already full size, so the cloud read
    // as expanded at once instead of growing through the bullet-time orbit.
    lifetimeMin: 0.9,
    lifetimeMax: 6.5,     // seconds (was 4: the longest-lived now linger past the index's arrival)
    opacity: 0.475         // peak per-sprite opacity (color comes from the texture itself)
  },
  emissive: {
    intensity: 2.3,       // Bright glow intensity at fracture
    delay: 0              // Delay before emissive glow starts (seconds)
  },
  // Crack-aligned energy "rays" (a GLB of fanned planes hand-aligned to the
  // crystal's cracks). All tunables live here. NOTE: keep `enabled: false` until
  // public/assets/models/FractureRays.glb exists — the component uses useGLTF and
  // a missing file would error the scene.
  rays: {
    enabled: true,
    color: '#c1fffc',
    // Length fade along each ray (bright base → transparent tip).
    gradient: {
      mode: 'uvX',        // 'uvY' | 'uvX' | 'dist' (which axis is the ray length)
      invert: false,      // flip which end is the bright base
      // falloff shape (1 = linear, >1 = tighter to the base). 1.2 (was 2): the
      // rays read much further out before fading (the shader applies the
      // falloff to both colour and alpha, so 2 was nearly a 4th-power fade).
      // 1.5 after 1.2 read as too long.
      power: 1.5,
      // Extra glow where the ray leaves the crystal: up to 1 + baseBoost times
      // as bright at the base, easing back to the plain fade by baseReach of
      // the length (0 = off). Light goes with the square of this, so 0.6 is
      // ~2.5x the light right at the crystal. The initial glint's stubs only
      // reach ~0.3 of the way out, so they sit almost wholly inside it and read
      // brighter overall.
      baseBoost: 0.6,
      baseReach: 0.35
    },
    // Split each plane into thin sub-rays across its width.
    subRays: {
      // Off (Dec 2026): the bands flickered at the bottom of the big wedge
      // during the initial glint on the user's screen, and only solid rays
      // (bands off, or jitter 0) stopped it. Solid rays are ~1.4× brighter
      // (the bands covered ~70% of the light), so the glint and burst peaks
      // below are scaled by 0.7 to match.
      enabled: false,
      count: 8,           // number of sub-rays per plane
      thickness: 0.1,    // half-width of each sub-ray
      softness: 0.025,     // edge blur
      jitter: 0.75,        // 0 = even/uniform, 1 = fully organic
      seed: 0,            // reshuffle the random arrangement
      fan: 0,             // 0 = parallel, 1 = fan out from the base
      // Most a band edge softens to keep a pixel wide (in width units). Without
      // a cap, a plane stretched across the screen near the camera smeared its
      // bands into one solid sheet that flickered on and off as the camera moved.
      maxBlur: 0.05
    },
    // Base→tip reveal. Its own timer — NOT tied to how long the rays are visible.
    growth: {
      duration: 0.15,      // seconds for the front to travel base → tip
      edge: 0.12,         // soft leading-edge width
      edgeBoost: 2      // brightness spike at the growth front
    },
    // Flicker that builds toward the tip/front as if energy is charging up.
    shimmer: {
      amount: 1,        // 0 = steady, 1 = heavy flicker
      speed: 1           // flicker rate
    },
    // Each ray is a flat plane, and the camera now orbits while they show: as it
    // passes edge-on to a plane, the plane narrows to a sliver and vanishes, then
    // opens up again on the other side, so rays popped in and out between frames.
    // Each plane fades out as it turns edge-on instead, by how squarely it faces
    // the camera (0 = edge-on, 1 = face-on): gone below `start`, full from `end`.
    edgeOnFade: {
      start: 0.08,
      end: 0.4
    },
    // The camera sits close enough in the hero that some rays run right up to
    // it (a corner or two at or behind its near plane). That end of the plane,
    // magnified across a wedge of the screen, was clipped or not from one frame
    // to the next, so whole wedges of ray popped in and out. Each ray fades out
    // towards the camera instead: gone within `start` (world units, view
    // depth), full beyond `end`.
    nearFade: {
      start: 0.9,
      end: 2.0
    },
    // When the rays show. 'explosion': a short discharge just after the split,
    // so the crystal is seen to break before the energy escapes (`burst`).
    // 'charge': the earlier build-up, on through the charge and cut on the
    // split (`timing`), kept to compare. In DEV,
    // globalThis.__FRACTURE_RAYS_MODE__ = 'charge' | 'explosion' switches it live.
    mode: 'explosion',
    // The discharge, in real time from the split (the explosion clock's 0, the
    // same moment as the fragments' kick and the camera's recoil): it erupts
    // `onsetMs` after the split, the front racing out from the crystal over
    // `growMs`, at full brightness `peak` (× look.rays), then fades to
    // nothing `durationMs` after the onset. fade 'expo': down fast, then
    // easing into a long faint tail (steepness `decay`: at 6, two thirds of
    // the brightness is gone in the first quarter, 97% by three quarters);
    // otherwise (1 − t)^`decay`.
    burst: {
      onsetMs: 40,
      durationMs: 320,
      growMs: 45,
      peak: 3.85, // 5.5 with sub-rays on
      fade: 'expo',
      decay: 6
    },
    // A glint as the crystal cracks, before the explosion: the same rays,
    // faint, and only their first `reach` of the way out (over growMs), so
    // short stubs peek just past the fragments' surface (the crystal hides the
    // rest). They hold, growing slowly to reachEnd and peakEnd, until the
    // burst fires; the burst carries the rays on from there to their full
    // length, and the glint fades out with it. The crack is the swap to the
    // fragments, 380ms before the split, so onsetMs -370 (milliseconds from
    // the split) is the frame after it. null turns it off.
    fractureGlint: {
      onsetMs: -370,
      growMs: 50,
      // Short, with the light held close to the crystal: its own steeper fade
      // (`power`, in place of gradient.power while the glint shows; the burst
      // goes back to gradient.power), shorter than the 0.25 → 0.3 it was, and
      // brighter to make up for the steeper fade.
      reach: 0.17,
      reachEnd: 0.2,
      power: 4,
      peak: 0.25,
      peakEnd: 0.36
    },
    // 'charge' mode: the visibility window as progress (0-1) of the
    // hero→overview sequence.
    timing: {
      appearAt: 0.06,     // pop in
      // cut out on the split itself (0.5s of 1.5s is the split): until then
      // they burned on ~55ms past it and hid the crystal at the moment it broke
      disappearAt: 0.333
    },
    // Depth behavior. The exploding facets start near-coplanar with the rays and
    // sweep outward, which makes depthTest flip frame-to-frame → flicker.
    depth: {
      occlude: true,      // true = crystal hides the ray bases (emergence); false = always on top (no flicker, but no occlusion)
      bias: -16            // polygonOffset toward camera to stop z-fighting with the near-coplanar facets (more negative = stronger)
    }
  },
  // White flash of the gradient background, on the split. It was 0.45 for 1.25s
  // on a sine, fired as the charge began (0.05): the whole frame was still ~30%
  // white when the crystal split and ~20% at +0.3s, so the release happened in
  // a pale haze. Now a short, sharp flash on the split itself that is gone
  // before time has finished collapsing (look.backgroundFlash scales it).
  backgroundFlash: {
    intensity: 0.3,        // 0 = off → 1 = full white
    duration: 0.3,         // decay seconds
    delay: 0.38,           // seconds after the fracture glow: the split (the charge, less the pre-swap window)
    ease: 'expo'          // 'sine' | 'smooth' | 'cubic' | 'quad' | 'expo' | 'linear'
  }
};

// Define the fracture positions based on distance percentage
export const fracturePositions = Object.fromEntries(
  Object.entries(explodedPositions).map(([key, coords]) => [
    key,
    coords.map(c => c * fracture.distance)
  ])
);

// === CRYSTAL DEBRIS ===
// The shards and chips that break off with the facets (components/three/CrystalDebris).
// Each piece belongs to one facet, its parent, and is authored in that facet's own
// space: `seat` and `seatTurn` where it lies in the whole crystal (on one of the
// parent's fracture edges, flat in the outer face there, its length along the
// edge), `rest` and `turn` where it rests in the opening across that edge (the
// face's turn plus a small tumble). `length` is its size (the models are a unit
// long on Y). Its pose is worked out from its parent's at the same moment.
export const debris = {
  enabled: true,
  // Seconds a piece trails its place (0: computed from its parent's pose at the
  // same moment, as authored debris is).
  lag: [0, 0],
  // A roll about its length at rest (rad/s, a range), and this many radians more
  // per unit it travels. None at rest: a piece keeps the turn it inherited from
  // its parent (and a glint-free one), floating with it.
  idleSpin: [0, 0],
  travelSpin: 0.1,
  // The facet's distance from its place in the crystal over which its debris
  // comes out to full size and offset (and goes back as it seats on the reform).
  outReach: 0.35,
  // Pieces at least this long (all of them, at present) start as part of the
  // whole crystal: each sits flat on one of its facet's outer faces, sunk just
  // under it, and rides the facet until the facet has travelled past its
  // `release` (a distance, spread across the pieces over `at`, taking `span`),
  // then breaks off it: straight off the face over the first `lift` of the way,
  // clear of the facet, then for its place. It keeps `restAlign` of the face's
  // turn there, so it still lies the way the face it broke from does.
  seatFrom: 0.25,
  release: { at: [0.05, 0.45], span: 0.35, lift: 0.25 },
  restAlign: 0,
  // Kept out of the facets (they are convex, so it is a few dot products a
  // piece): one that gets inside a facet goes straight back out through the
  // nearest face; one within `collisionMargin` of its size of one gives way by
  // `collisionSoftness` of the intrusion, a cushion that grows as a facet drifts
  // closer (the cursor magnet) rather than a hard stop.
  collide: true,
  collisionMargin: 0.3,
  collisionSoftness: 0.5,
  // A piece's `select` entries (by facet key) are where it rests instead while
  // that project is selected, clear of its artwork and copy; `mobile.select`
  // replaces them on the phone. It eases there and back over about this long
  // (seconds), ahead of the camera's move, so it never crosses the artwork.
  selectSeconds: 0.3,
  // The cursor magnet (effects.idle.magnet) pulls each facet, and the facet
  // carries its debris. A piece follows only `follow` of that pull (a range,
  // from the smallest pieces to the largest, by length over `size`), so the
  // finer debris drifts less than the fragments. A piece's own `magnetFollow`
  // overrides that: a large shard close to a neighbouring facet follows nearly
  // all of it. A piece's `magnetShare` (by facet key) instead blends several
  // facets' pulls: the plate between Mesa and Second Sentence rides the gap between
  // them, so it isn't squeezed when the magnet draws them together.
  magnet: {
    follow: [0.2, 0.65],
    size: [0.05, 0.45],
  },
  // The reform brings each piece in with its facet, in step; one turned back to
  // the overview before the facets are home eases the debris out again over
  // `returnSeconds`.
  returnSeconds: 0.6,
  // The overview drift, against the facets' (effects.idle.float).
  floatMultiplier: 0.6,
  // Shrink to nothing between these view depths (from the piece's near end), so
  // a piece by the lens on a close shot goes rather than filling the frame.
  nearFade: [0.3, 1.1],
  // Material properties set apart from the facets' (any the crystal material
  // has). None for now: at the facets' glass thickness the debris reads as the
  // dark glass the facets are, as the composition wants.
  material: {},
  // Per model: `width` scales its breadth and depth (X, Z) against its length,
  // and `scale` all of it. The chips as modelled are slivers that vanish at a
  // few pixels; the composition wants them as chunky specks.
  models: {
    chip_01_sliver: { width: 4.5, scale: 1.1 },
    chip_02_flake: { width: 2, scale: 1.1 },
    chip_03_spike: { width: 3.2, scale: 1.1 },
    shard_01_needle: { width: 1.8 },
    shard_02_lancet: { width: 1.3 },
    shard_06_splinter: { width: 1.5 },
  },
  // Laid out from the facets' own fracture edges (Oct 2026), in a few uneven
  // groups (a noticeable shard, one or two much smaller companions, then a gap),
  // each piece clear of every facet's outline on screen at the overview by at
  // least 16 px.
  items: [
    // Mesa | Second Sentence: a plate, two slivers and a chip, the strongest group.
    { facet: 'exploration', model: 'shard_12_thick_plate', length: 0.42, magnetShare: { exploration: 0.5, leadership: 0.5 }, seat: [-0.535, 0.816, 0.412], seatTurn: [-0.2838, -0.3771, 0.0105, 0.8816], rest: [0.331, 1.295, 1.347], turn: [-0.2748, -0.2978, 0.0959, 0.9092], select: { leadership: { rest: [0.444, 1.399, 1.531] } }, mobile: { select: { leadership: { rest: [0.289, 1.262, 1.374] } } } },
    { facet: 'leadership', model: 'shard_08_wedge', length: 0.2, seat: [-0.298, 1.389, 0.19], seatTurn: [-0.3744, 0.2841, 0.8826, -0.0096], rest: [-0.901, 1.308, -0.36], turn: [-0.4072, 0.3236, 0.8517, -0.0637], select: { leadership: { rest: [-0.747, 1.315, -0.404] } }, mobile: { select: { leadership: { rest: [-0.759, 1.438, -0.13] } } } },
    { facet: 'exploration', model: 'shard_04_skew', length: 0.16, seat: [-0.386, 1.274, 0.187], seatTurn: [-0.2838, -0.3771, 0.0105, 0.8816], rest: [0.297, 1.64, 1.286], turn: [-0.3945, -0.2684, -0.0066, 0.8788], select: { leadership: { rest: [0.363, 1.66, 1.246] } }, mobile: { select: {} } },
    { facet: 'leadership', model: 'chip_02_flake', length: 0.07, seat: [-0.304, 1.393, 0.179], seatTurn: [-0.3744, 0.2841, 0.8826, -0.0096], rest: [-1.059, 1.599, -0.211], turn: [-0.3885, 0.353, 0.8508, -0.0248], mobile: { select: {} } },
    // Fundseeder's upper-left edge: the stout keel, its length rising up-right with
    // Fundseeder's upper edge, one dark face to the camera (by test render), and
    // one sliver above.
    { facet: 'leadership', model: 'shard_10_stout_keel', length: 0.45, magnetFollow: 0.9, seat: [0.193, 0.185, 0.333], seatTurn: [0.3141, 0.723, -0.4252, 0.4447], rest: [0.423, -0.426, 0.179], turn: [0.1687, 0.4217, 0.5102, -0.7303], select: { craft: { rest: [0.823, -0.161, 0.166] } }, mobile: { select: { craft: { rest: [0.552, -0.432, -0.631] } } } },
    { facet: 'leadership', model: 'chip_01_sliver', length: 0.07, seat: [0.377, 0.241, 0.681], seatTurn: [0.1262, 0.4647, -0.5152, 0.709], rest: [0.563, -0.111, 0.646], turn: [0.2203, 0.3948, -0.5016, 0.7376], mobile: { select: {} } },
    // The core: an upright keel with two tiny spikes gathered unevenly about it.
    { facet: 'craft', model: 'shard_07_keel', length: 0.2, seat: [-0.549, -0.526, 0.576], seatTurn: [-0.4613, -0.1637, 0.8486, 0.2007], rest: [-0.958, -0.335, 0.302], turn: [-0.5056, -0.1566, 0.8157, 0.2335], mobile: { select: { craft: { rest: [-0.943, -0.419, 0.413] } } } },
    { facet: 'craft', model: 'chip_03_spike', length: 0.06, seat: [-0.582, -0.685, 0.494], seatTurn: [-0.4613, -0.1637, 0.8486, 0.2007], rest: [-1.054, -0.167, 0.398], turn: [-0.4763, -0.0612, 0.8349, 0.2691], mobile: { select: { craft: { rest: [-1.044, -0.227, 0.477] } } } },
    { facet: 'craft', model: 'chip_03_spike', length: 0.05, seat: [-0.611, -0.79, 0.429], seatTurn: [-0.4613, -0.1637, 0.8486, 0.2007], rest: [-0.761, -0.835, 0.018], turn: [-0.3658, -0.22, 0.8843, 0.1894], select: { craft: { rest: [-0.798, -0.923, 0.238] } }, mobile: { select: { craft: { rest: [-0.838, -0.888, -0.058] } } } },
    // Forest Giant's upper-left break: the heavy wedge along that edge (rolled about
    // its length off a glint, by test render), a spall by it. On the phone the
    // wedge sits a touch right and up, off the Flying Axes label's connector.
    { facet: 'narrative', model: 'shard_11_heavy_wedge', length: 0.4, seat: [-0.531, -0.856, -0.473], seatTurn: [-0.5399, -0.6487, 0.0621, 0.5328], rest: [-0.773, -0.766, -0.364], turn: [-0.5228, -0.3968, -0.1483, 0.7397], select: { narrative: { rest: [-0.781, -0.776, -0.503] } }, mobile: { rest: [-0.593, -0.646, -0.364], select: {} } },
    { facet: 'system', model: 'shard_05_spall', length: 0.15, seat: [-0.67, -0.886, 0.042], seatTurn: [0.4655, 0.6124, -0.4129, -0.4877], rest: [-0.305, -1.091, -0.225], turn: [0.5135, 0.6175, -0.4278, -0.4148], select: { narrative: { rest: [-0.316, -1.418, -0.317] } }, mobile: { select: {} } },
    // A single stray chip.
    { facet: 'system', model: 'chip_02_flake', length: 0.06, seat: [-0.678, -0.902, 0.291], seatTurn: [0.175, -0.5598, -0.2159, 0.7806], rest: [-0.684, -1.267, 0.539], turn: [0.2324, -0.5738, -0.218, 0.7545], select: { narrative: { rest: [-0.78, -1.266, 0.437] } }, mobile: { select: {} } },
    // Final layer: small additions to three of the groups, none by GE.
    // Mesa | Second Sentence: a chip by the plate, one lower toward the gap, and a sliver
    // set farther back off Mesa's upper edge.
    { facet: 'exploration', model: 'chip_03_spike', length: 0.06, seat: [-0.368, 1.388, 0.108], seatTurn: [-0.2838, -0.3771, 0.0105, 0.8816], rest: [0.158, 1.655, 0.179], turn: [-0.3153, -0.2932, 0.0212, 0.9023], select: { leadership: { rest: [0.177, 1.671, 0.148] } }, mobile: { select: {} } },
    { facet: 'leadership', model: 'chip_02_flake', length: 0.045, seat: [-0.403, 0.259, 0.661], seatTurn: [-0.0053, -0.1315, 0.138, 0.9817], rest: [-0.62, 0.524, 0.433], turn: [-0.1283, -0.1203, 0.2285, 0.9575], select: { leadership: { rest: [-0.746, 0.494, 0.487] } }, mobile: { select: { leadership: { rest: [-0.692, 0.529, 0.468] } } } },
    { facet: 'exploration', model: 'chip_01_sliver', length: 0.075, seat: [-0.266, 1.55, -0.067], seatTurn: [-0.554, -0.6449, 0.1411, 0.5072], rest: [-0.367, 1.884, -0.415], turn: [-0.548, -0.5806, 0.0596, 0.5993], select: { leadership: { rest: [-0.405, 1.865, -0.548] } }, mobile: { select: {} } },
    // Fundseeder's keel: two tiny chips together on its inner side, its point clear.
    { facet: 'leadership', model: 'chip_03_spike', length: 0.05, seat: [0.436, 0.849, -0.382], seatTurn: [-0.3991, 0.7701, 0.0862, 0.4901], rest: [0.315, -0.602, -2.502], turn: [-0.4608, 0.7704, 0.0986, 0.4296], select: { craft: { rest: [0.19, -0.656, -2.648] } }, mobile: { select: {} } },
    { facet: 'craft', model: 'chip_02_flake', length: 0.04, seat: [-0.595, -0.656, 0.479], seatTurn: [-0.4613, -0.1637, 0.8486, 0.2007], rest: [-0.624, -0.215, 0.355], turn: [-0.3405, -0.1826, 0.9043, 0.1816], select: { craft: { rest: [-0.573, -0.125, 0.502] } }, mobile: { select: { craft: { rest: [-0.641, -0.344, 0.557] } } } },
    // Flying Axes | Forest Giant: a sliver along the wedge's diagonal; the lower
    // group stays quiet.
    { facet: 'system', model: 'shard_04_skew', length: 0.13, seat: [-0.648, -0.861, -0.082], seatTurn: [0.4655, 0.6124, -0.4129, -0.4877], rest: [-0.384, -0.997, -0.161], turn: [0.4654, 0.6315, -0.453, -0.4237], select: { narrative: { rest: [-0.345, -0.824, 0.412] } }, mobile: { select: {} } },
    // GE: a short splinter off its upper-left shoulder, with its broad upper edge;
    // a much smaller chip higher in the gap, to the other side; a tiny outlier
    // beside its lower-right edge.
    { facet: 'empathy', model: 'shard_06_splinter', length: 0.3, seat: [-0.213, -1.712, -0.116], seatTurn: [0.6918, 0.5521, -0.4625, -0.0523], rest: [-0.468, -1.271, -0.303], turn: [0.6044, 0.5899, -0.5279, -0.0896], select: { empathy: { rest: [-0.464, -1.309, -0.29] } }, mobile: { select: { empathy: { rest: [-0.477, -1.259, -0.316] } } } },
    { facet: 'narrative', model: 'chip_03_spike', length: 0.045, seat: [0.429, -1.569, -0.133], seatTurn: [0.4666, -0.5061, 0.7037, 0.1759], rest: [0.171, -1.841, -0.078], turn: [0.5438, -0.4263, 0.7083, 0.1446], select: { empathy: { rest: [0.192, -1.801, -0.117] } }, mobile: { select: { empathy: { rest: [0.199, -1.822, -0.193] } } } },
    { facet: 'empathy', model: 'chip_02_flake', length: 0.04, seat: [0.396, -1.546, 0.113], seatTurn: [0.1472, 0.4395, 0.6647, 0.5859], rest: [0.442, -1.935, 0.096], turn: [0.2766, 0.3435, 0.7004, 0.5613], select: { empathy: { rest: [0.621, -1.729, 0.263] } }, mobile: { select: { empathy: { rest: [0.491, -1.947, 0.064] } } } },
  ],
}

// Optional final rotations for exploded facets (quaternions)
export const explodedRotations = {
  empathy: [0, 0, 0, 1],
  narrative: [0, 0, 0, 1],
  craft: [0, 0, 0, 1],
  system: [0, 0, 0, 1],
  leadership: [0, 0, 0, 1],
  exploration: [0, 0, 0, 1]
}

// === CAMERA POSITIONS ===
export const cameraPositions = {
  // Intro start: close beside the crystal and just below it, out of shot. Only its
  // distance from the axis and its height are used (see INTRO_REVEAL in
  // UnifiedCameraController); the layouts set it per device.
  intro: [-1.184, -2.8, -0.193],
  hero: [0.55, 0.92, 3.94],
  overview: [0.23, 0.53, 6.57],
  about: [1.74, 1.34, 1.87],
  projects: {
    empathy: [0.16, -1.85, 1.79],
    narrative: [-0.66, -1.37, 1.1],
    craft: [-0.88, -0.85, 2.53],
    system: [-1.28, -0.23, 1.58],
    leadership: [-0.09, 0.38, 2.87],
    exploration: [-0.05, 0.28, 3.94]
  }
}

export const cameraTargets = {
  intro: [0, -2.8, 0],     // only its height is used: the intro faces the crystal's axis
  hero: [0, 0.5, 0],
  overview: [0, 0.3, 0],
  about: [0, 0.2, 0],
  projects: {
    empathy: [0.3, -0.7, -0.2],
    narrative: [0.3, -0.1, -0.7],
    craft: [1.3, 0.8, 0.5],
    system: [-0.5, 0.2, -1.8],
    leadership: [0.4, 1.2, 0.9],
    exploration: [-0.6, 0.7, 0.0]
  }
}

export const cameraOffsets = {
  global: {
    position: [0, 0, 0],
    target: [0, 0, 0]
  },
  zones: {
    intro: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    hero: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    overview: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    about: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    }
  },
  projects: {
    empathy: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    narrative: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    craft: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    system: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    leadership: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    },
    exploration: {
      position: [0, 0, 0],
      target: [0, 0, 0]
    }
  }
}

export const facetRotationsEulerDeg = {
  empathy: [0, 0, 0],
  narrative: [0, 0, 0],
  craft: [0, 0, 0],
  system: [0, 0, 0],
  leadership: [0, 0, 0],
  exploration: [0, 0, 0]
}

// Per-project focused rotations (Euler degrees) used while a facet is selected.
export const selectedFacetRotationsEulerDeg = {
  empathy: [25, 121, 13],
  narrative: [10, -16, 0],
  craft: [-2, 65, 45],
  system: [-25, -19, 1],
  leadership: [18, 112, 4],
  exploration: [-15, -13, -17]
}

const projectSceneKeyById = {
  project01: 'leadership',
  project02: 'exploration',
  project03: 'craft',
  project04: 'system',
  project05: 'narrative',
  project06: 'empathy'
};

export const projectCameraSettings = Object.fromEntries(
  Object.entries(projectSceneKeyById).map(([projectId, sceneKey]) => [
    projectId,
    {
      desktop: {
        selected: {
          position: [...cameraPositions.projects[sceneKey]],
          target: [...cameraTargets.projects[sceneKey]]
        },
        caseStudy: {
          position: [...cameraPositions.projects[sceneKey]],
          target: [...cameraTargets.projects[sceneKey]],
          facetRotation: [...selectedFacetRotationsEulerDeg[sceneKey]]
        }
      },
      mobile: {
        selected: {
          position: [...cameraPositions.projects[sceneKey]],
          target: [...cameraTargets.projects[sceneKey]]
        },
        caseStudy: {
          position: [...cameraPositions.projects[sceneKey]],
          target: [...cameraTargets.projects[sceneKey]],
          facetRotation: [...selectedFacetRotationsEulerDeg[sceneKey]]
        }
      }
    }
  ])
)


// === ANIMATION TIMING ===
export const timing = {
  // Camera animations
  camera: {
    explodeDuration: 1600, // ms
    reformDuration: 900,   // ms
  },
  
  // Crystal animation phases
  crystal: {
    disappearDelay: 50,    // ms - delay before whole crystal disappears
  },
  
  // Fracture phase
  fracture: {
    duration: fracture.duration * 1000, // ms - how long the fracture phase lasts
    pulseDuration: 100,    // ms - initial pulse animation
    glowFadeDuration: 200, // ms - how long the glow fades after pulse
  },
  
  // Labels
  labels: {
    appearDelay: 1600,     // ms - when labels appear after explosion starts
    staggerDelay: 100,     // ms - delay between each label appearing
  },
  
  // Reform animation
  reform: {
    crystalAppearTime: 700,  // ms - when whole crystal reappears
    facetsDisappearTime: 800, // ms - when individual facets disappear
  },
  
  // Idle animation
  idle: {
    transitionStartTime: 0.8, // seconds - when idle animation blend starts
    transitionEndTime: 1.5,   // seconds - when idle animation blend completes
    settlingDuration: 5,      // seconds - how long the settling effect lasts
  },

  // Hero -> overview no-op runtime timeline scaffolding
  heroOverviewRuntime: {
    totalDurationMs: 1500,
    fractureChargeEnd: 0.0933333333,
    explosionImpulseEnd: 0.24,
    bulletTimeSlowdownEnd: 0.72,
    overviewSettleEnd: 1.0,
    heroOverviewMotionEaseType: 'expoOut',
    heroOverviewMotionDurationMs: 700,
    cameraPushbackDistance: 0.18,
    cameraPushbackStrength: 1.4,
    cameraPushbackDecayStart: 0.18,
    cameraPushbackDecayEnd: 0.68,
    cameraPushbackApplyScale: 2,
    fragmentImpulseDistance: 0.65,
    fragmentImpulseStrength: 1.4,
    fragmentRotationStrength: 0.55,
    fragmentImpulseApplyScale: 1.0,
    fragmentImpulseDecayStart: 0.36,
    fragmentImpulseDecayEnd: 0.72,
    fragmentBlastPortion: 0.05,
    fragmentBlastTravel: 0.50,
    fragmentMidPortionEnd: 0.25,
    fragmentMidTravel: 0.60,
    fragmentSlowPortionEnd: 0.75,
    fragmentSlowTravelEnd: 0.90,
    fragmentTravelEaseType: 'normalizedExpoOut',
    fragmentTravelEaseStrength: 2.4,
    fragmentTravelImpulseRate: 5.5,
    fragmentTravelTimeExponent: 1.35,
    fragmentTravelCurveStrength: 2.4,
    fragmentSettleCurveStrength: 4.0,
  },
}

// === SPRING PHYSICS CONFIGURATIONS ===
export const springConfigs = {
  // Quick snap to fractured position
  fracture: { 
    tension: 500,
    friction: 20,
    velocity: 10,
    duration: 100
  },
  
  // Slower movement to final exploded position
  explode: { 
    mass: 1.5,
    tension: 120,
    friction: 14,
    clamp: false,
    velocity: 0,
    duration: 1200
  },
  
  // Reform animation
  reform: { 
    duration: 800,
    // Reformed using the custom easing function
  },
  
  // Label animations
  label: {
    appear: { 
      tension: 280, 
      friction: 12 
    },
    hover: { 
      tension: 300, 
      friction: 20 
    },
    description: { 
      tension: 280, 
      friction: 20 
    }
  }
}

// === EASING FUNCTIONS ===
export const easings = {
  // Explosion easing - smoother stop
  explosionEase: (t) => {
    // Starts extremely fast and glides to a stop smoothly
    return 1 - Math.pow(1 - t, 3);
  },
  
  // Reform easing - smoother start
  reformEase: (t) => {
    // Smooth start and end for reform
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }
}

// === VISUAL EFFECTS ===
export const effects = {
  // Idle animation
  idle: {
    float: {
      baseAmplitude: 0.007,  // Base floating movement amount
      overviewMultiplier: 3, // Additional movement when all facets float
      xMultiplier: 0.6,      // X-axis movement multiplier
      zMultiplier: 0.5,      // Z-axis movement multiplier
      yFrequency: 1.2,       // Y-axis wave frequency
      xFrequency: 0.9,       // X-axis wave frequency
      zFrequency: 0.7,       // Z-axis wave frequency
    },
    // Overview cursor magnetism: a facet near the pointer leans toward it.
    // Distance is measured on screen so the reach tracks the composition, not
    // the camera; the pull itself is in world units. See facetMagnet.js.
    magnet: {
      enabled: true,
      radius: 0.4,       // Reach, as a fraction of viewport height
      strength: 0.25,    // Share of the facet→cursor gap closed at full influence
      maxOffset: 0.28,   // Cap on the pull, world units (~40px at the overview camera)
      response: 3,       // Per-second rate the pull eases toward its target (lower = lazier)
      // The other facets give way as the cursor closes in on one: pushed away
      // from the cursor, a little softer than the pull. 0 turns it off.
      repel: 0.2,        // Push at full engagement, world units (~70% of maxOffset)
      repelRadius: 0.7,  // Reach of the push, as a fraction of viewport height
    },
    glow: {
      pulseBase: 0.2,        // Base glow intensity
      pulseStrength: 1.5,    // Amount of pulse variation
      frequencyMultiplier: 0.1, // How much frequency varies per facet
      baseFrequency: 0.75,    // Base pulse frequency
      phaseOffset: 0.5       // Phase difference between facets
    }
  },
  
  // Fracture effect
  fracture: {
    maxScaleFactor: 0.1,     // Maximum scale increase during fracture (10%)
    initialGlow: fracture.emissive.intensity, // Initial bright glow
    secondaryGlow: 1.0       // Secondary glow after initial pulse
  }
}

// === MATERIALS ===
export const materials = {
  // Base crystal material configuration
  crystal: {
    color: new THREE.Color('#cccccc'),
    transparent: true,
    transmission: 0.91,
    // NOTE: On MeshPhysicalMaterial, `reflectivity` is a getter/setter linked to
    // `ior` (ior = (1 + 0.4·reflectivity)/(1 − 0.4·reflectivity)). Do NOT also set
    // `reflectivity` here or it will clobber `ior` and the IOR control will do
    // nothing. `ior: 1.78` reproduces the previous look (reflectivity ≈ 0.70).
    ior: 1.8,
    thickness: 1.5,
    iridescence: 1.4,
    iridescenceIOR: 1.3,
    metalness: 0.0,
    roughness: 0.02,
    attenuationColor: new THREE.Color('#00ddff'),
    attenuationDistance: 0.5,
    clearcoat: 0.8,
    clearcoatRoughness: 0.05,
    envMapIntensity: 17.0,
    // reflectivity intentionally omitted — it is derived from `ior` on
    // MeshPhysicalMaterial (see ior note above). Setting it breaks the IOR control.
    specularIntensity: 2.0,
    specularColor: new THREE.Color('#ffffff'),
    emissive: new THREE.Color('#000e8c'),
    emissiveIntensity: 0, // Default, will be changed dynamically
    opacity: 0.9,

    // Fresnel-driven internal core glow (additive emissive injected via shader).
    // Independent of the built-in emissive above; see components/materials/internalGlow.js
    glow: {
      color: '#090084',         // non-project (default) internal glow color
      emissiveIntensity: 0.30,  // 'high' reference; device tiers scale this
      activeIntensity: 1.25,    // glow brightness when a facet is hovered or is the selected project (device tiers scale this too)
      fresnelPower: 0.95,        // higher = tighter, more centered core
      glowBias: 0.16,            // 0 = tight center core; higher reaches toward edges
      pulseSpeed: 2.25,          // Hero pulse frequency (rad/sec); 0 = no pulse
      pulseAmount: 0.84          // Hero pulse depth (0..1): intensity swings ±(amount·base)
    },

    // Beveled-edge wear, driven by the Blender `edgeWear` vertex-colour mask that
    // ships in the crystal GLB (facets = 0, bevels = 1). Shifts roughness and
    // transmission on the masked bevels, plus an optional additive emissive glow —
    // no drawn lines, no extra geometry/materials/draw calls.
    // See components/materials/edgeWear.js.
    //
    // Only applies on tiers that use MeshPhysicalMaterial (high + medium). The low
    // tier renders MeshPhongMaterial, which has neither property, and is skipped —
    // it also loads the mask-free crystal (see crystalWholePathForTier), so none of
    // the settings below reach it however this flag is set.
    edgeWear: {
      enabled: true,
      // Added to roughness on the bevels. Base crystal roughness is 0.0, so this is
      // the bevel's absolute roughness. Also blurs refraction through those faces,
      // since three feeds material.roughness into getIBLVolumeRefraction.
      roughnessBoost: 0.125,
      // Fraction of transmission removed on the bevels (0 = none, 1 = opaque).
      // 0.10 takes transmission 0.91 -> ~0.82 there.
      transmissionReduction: 0.075,
      // Object-space width of the soft falloff that carries the wear off the bevel
      // and onto the neighbouring facet, via the precomputed `aEdgeDist` attribute.
      // 0 = no spill (the original hard-edged mask behaviour).
      //
      // Scale reference from the shipped mesh: the bevel strip is ~0.005 units wide
      // and facet triangles are ~0.65 units across, so 0.02 is ~4x the bevel and
      // ~3% of a facet. Keep it well under the facet size — the ramp is measured
      // inside each triangle and would clip at a triangle edge if pushed too far.
      falloff: 0.003,

      // Additive emissive glow on the worn edges. Follows the same wear value as the
      // roughness/transmission shift, so it feathers along the `falloff` ramp rather
      // than stopping hard at the bevel.
      //
      // This is light ADDED to the edge, not a surface property — it will read as
      // brightness painted on rather than as physical wear, and it feeds the bloom
      // pass. Keep it low unless you specifically want a glowing rim.
      //
      // 0 = off, and numerically identical to the pre-brightness behaviour.
      // Injected additively into totalEmissiveRadiance, independent of the material's
      // animated `emissive`/`emissiveIntensity` (fracture + reform glow) and of the
      // internalGlow fresnel core, so none of them clobber each other.
      // Ramps 0 -> this value with the shared intro reveal (introRevealRef), so the
      // edges light up in step with the scene fade-up instead of popping in. Only the
      // glow ramps: the roughness/transmission wear is a surface property and is
      // present from the first frame.
      brightness: 0.05,
      brightnessColor: '#0080ff',

      // Procedural break-up, so the edges read as nicks and scratches picked up over
      // time rather than as an evenly frosted band. Object-space value noise (2
      // octaves) — locked to the surface, so it doesn't swim as the crystal floats,
      // rotates or explodes.
      //
      // noiseAmount does two things at once: it makes the falloff contour ragged, and
      // it knocks holes in the band. 0 = perfectly smooth (an exact no-op, and the
      // noise is skipped entirely via a uniform branch).
      noiseAmount: 1.35,
      // Frequency in object-space units. The crystal is ~4 units tall and the bevel
      // strip ~0.005 wide, so 45 puts noise features around 0.022 units — a handful
      // across the current 0.1 falloff band. Higher = finer, busier scratches.
      noiseScale: 500
    }
  },

  // The six project facets. They render a CLONE of materials.crystal above, so
  // everything else about their surface is the crystal's — only edge wear is
  // authored separately, because the two read differently at the sizes they are
  // actually seen at: the crystal fills the hero, a facet is one of six objects
  // in the overview and then fills the frame when focused.
  facet: {
    // Same knobs as materials.crystal.edgeWear, which carries the full explanation
    // of what each one does — only the values that want to differ are commented
    // here. Seeded as a copy of the crystal's, so the split changed nothing on its
    // own and every divergence from this point is deliberate.
    //
    // The two meshes are close in scale, which is why the crystal's numbers are a
    // sane starting point rather than a guess: measured off the shipped GLBs, the
    // bevel strip is ~0.0011-0.0015 object-space units on BOTH (same Blender bevel),
    // and the facet triangles run ~0.46 across against the crystal's ~0.58. So
    // falloff and noiseScale, which are both in object space, transfer directly.
    edgeWear: {
      enabled: true,
      roughnessBoost: 0.2,
      transmissionReduction: 0.025,
      falloff: 0.01,
      brightness: 0.1,
      brightnessColor: '#0080ff',
      noiseAmount: 1.5,
      noiseScale: 80
    },

    // Authored grayscale mask over the project artwork: where it darkens, the photo
    // gives way to the crystal face rendered beneath it. White keeps the photo.
    // Per-fragment assets, high and medium tiers only (see projectFaceMaskPathForTier
    // in config/assetPaths.js); see components/materials/artworkMask.js.
    artworkMask: {
      enabled: true,
      // Scales the mask: 0 is the unmasked artwork exactly, 1 the mask as painted.
      // A uniform, so it tunes live.
      strength: 1.0
    },

    // What the mask does to the photo (components/materials/artworkMask.js). All
    // uniforms, so they tune live. `enabled: false` is the mask as it was before
    // these: its full transparency, no shift, no split.
    artworkOptics: {
      enabled: true,
      // Share of the mask's transparency kept. 1 shows as much crystal as the mask
      // is painted for; 0 leaves the photo fully opaque.
      opacityEffect: 0.55,
      // Largest shift of the photo inside the painted planes, in CSS pixels, so it
      // reads the same on every fragment, photo and screen. 0 samples the photo
      // exactly as before.
      refractionStrength: 12.5,
      // Red and blue sampled this many CSS pixels either side of green, along the
      // same shift, and never more than half of it. 0 = off.
      dispersionStrength: 10
    }
  },

  // Texture settings
  textures: {
    normalMap: {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeat: [8, 8] // Tiling to make scratches smaller
    }
  }
}

// === CAMERA SETTINGS ===
export const camera = {
  zoomAmount: 4,     // How far camera moves during transitions
  startingPosition: [0, 0, 4.5],
  fov: 45,
  orbitControls: {
    rotateSpeed: 0.5,
    minPolarAngle: Math.PI / 3,
    maxPolarAngle: Math.PI / 1.5,
    enableZoom: false,
    enablePan: false
  }
}

// === DUST ===
// Which dust the scene floats: 'suspended' (SuspendedDust.jsx, motes hanging in
// the air, lit by the crystal) or 'vortex' (PersistentDustSystem.jsx, the rising
// ember spiral it replaces on this branch).
export const dustStyle = 'suspended';

// SuspendedDust. Distances are world units (the crystal is about 2 across).
export const dustMotes = {
  size: 0.011,              // a mote's diameter
  drift: 0.06,              // how far each mote wanders from its spot
  driftSpeed: 0.6,          // how fast it wanders (1 = waves of roughly 10–20 s)
  aperture: 0.04,           // the lens's aperture: how strongly motes off the focus blur
  backBlur: 0.25,           // blur behind the focus, as a share of in front (keeps far motes specks)
  maxSize: 90,              // the widest a blurred mote gets, in px
  blades: 7,                // aperture blades shaping the out-of-focus discs (0 = round)
  bladeRoundness: 0.45,     // 0 straight-sided, 1 round
  rim: 0.35,                // how much brighter a disc's rim is than its middle
  fringe: 0.012,            // colour fringe width at a disc's edge (warm outside, cool inside)
  grain: 0.12,              // grain across a disc
  nearFade: 0.25,           // motes closer to the camera than this fade out
  color: '#ffe6c7',         // warm white, the colour every mote takes at starColor 0
  starColor: 1,             // 0 all `color`; 1 each mote its own star colour (blue-white to orange)
  ambient: 0.18,            // brightness away from any light
  lightPosition: [0, 0, 0], // the light the dust catches: the crystal
  lightRadius: 3.0,         // how far that light reaches
  lightGain: 2.5,           // how bright it makes a mote right beside it
  scatter: 4,               // extra brightness when backlit (between camera and light)
  maxBrightness: 1.6,       // the brightest the light can make a mote (the hover particles' level)
  shimmer: 0.25,            // twinkle depth (0 = steady; the overview's hover particles use 0.4)
  shimmerSpeed: 3,          // twinkle speed (the hover particles use 9)
  volume: {
    center: [0, 0.5, 0],
    radii: [7, 5, 7],
    concentration: 0.55     // < 1 packs more motes towards the centre
  },
  // Around the crystal (lightPosition): none inside `core`, just a handful
  // (`inner` of the usual density) out to `radius`, a thin scattering
  // (`sparse`) from there, rising to the usual density by `fadeTo`.
  clearing: {
    core: 1.0,
    inner: 0.15,
    radius: 1.6,
    fadeTo: 3.2,
    sparse: 0.12
  },
  // Pushed out from the crystal as it explodes, drawn back in the moment it
  // re-forms (see SuspendedDust.jsx).
  expand: {
    push: 3.0,     // how far the nearest motes move
    near: 1.6,     // motes this close to the crystal move the full `push`…
    far: 10,       // …easing to not at all by here
    falloff: 1.5,  // > 1 drops the push off faster with distance
    outTime: 1.4,  // seconds to push out, only when the explosion's clock isn't running
    inTime: 3.5    // seconds to draw back in (fast, then settling; the camera can only hurry it)
  }
};

// === POST PROCESSING ===
export const postProcessing = {
  bloom: {
    luminanceThreshold: 0.05,
    luminanceSmoothing: 0.9,
    intensity: 1.0,
    radius: 1.9
  },
  chromaticAberration: {
    offset: [0.003, 0.003],
    radialModulation: true,
    modulationOffset: 0.5
  },
  noise: {
    opacity: 1.5  // UNIFIED: Set to 1.5 for all levels
  },
  // EdgeVignette (components/three/EdgeVignette.jsx) — see there for what each
  // value does. These reproduce the stock vignette the site used before
  // (offset 0.1, darkness 0.75) exactly; positive strength brightens instead.
  vignette: {
    strength: 2.0,
    radius: 0.094,
    softness: 0.847,
    wash: 0,
    tint: '#f7a922',
    roundness: 0,
    center: [0.5, 0.5]
  },
  // LensDirt (components/three/LensDirt.jsx) — unseen until bright light
  // reaches it, then flares there.
  lensDirt: {
    intensity: 0.3,        // brightness of a fully lit patch; kept low so the dirt stays subtle
    rest: 0,               // resting visibility, as a fraction of a fully lit patch (0 = only where lit)
    overviewRest: 0.025,    // the same, in the overview only (its ambient glow lights the whole frame)
    shimmer: 0.0,          // depth of the slow twinkle (0 = steady, 1 = from off to double)
    softFocus: 1.0,        // blur, in mip levels (each one halves the detail); free, it's the same single lookup
    sensitivity: 5.0,      // how readily light lights the dirt (higher = less light for a full flare)
    adaptation: 0.5,       // how much light that has held still is discounted (0 = none, 1 = all)
    adaptTime: 1.6,        // seconds for light to count as holding still
    fadeTime: 0.05,        // seconds patches take to ease in and out
    brightThreshold: 0.5,  // what counts as bright light (scene luminance)
    reach: 1,             // weight of light from further away (0 = only light right behind a patch)
    tint: 0.5,             // 0 white dirt, 1 dirt takes the light's colour
    seamWidth: 0.12,       // fade towards the gap opened when the mask's shape differs from the screen's
    transitionBoost: 0.9   // extra intensity during the explosion into Work
  },
  // The ToneMapping effect in Fixed3DCanvas's composer. The renderer's own
  // tone mapping can't be used: @react-three/postprocessing turns it off while
  // the composer is mounted, and the composer is always mounted.
  // mode: 'linear' | 'reinhard' | 'cineon' | 'aces' | 'agx' | 'neutral'.
  // exposure scales the scene before the curve (it is the renderer's
  // toneMappingExposure, which three passes to the effect's shader).
  toneMapping: {
    mode: 'neutral',
    exposure: 1.0
  }
}

// === LIGHTING ===
// UPDATED: Enhanced lighting to compensate for disabled crystal shadows
export const lighting = {
  ambient: {
    intensity: 0.4  // INCREASED: Boost ambient light to compensate for disabled shadows
  },
  directional: {
    position: [2, 8, 5],
    intensity: 10.8,
    color: "#ffdcc1",
    castShadow: false  // CHANGED: Disable shadow casting to improve transparent lighting
  },
  // ADDED: Upward directional light from below the crystal
  directionalBottom: {
    position: [0, -5, 0],    // Position below the crystal
    target: [0, 0, 0],       // Point straight up toward crystal center
    intensity: 10.2,          // Strong enough to illuminate undersides
    color: "#f2feff",        // Slightly cool blue-white
    castShadow: false        // No shadows for better transparency
  },
  pointLights: [
    {
      position: [-5, 3, -5],
      intensity: 10.0,    // INCREASED: Boost intensity
      color: "#00ad1d"
    },
    {
      position: [0, -8, -10],
      intensity: 1.8,    // INCREASED: Boost intensity
      color: "#00e380"
    },
    // ADDED: Additional fill light to brighten dark areas
    {
      position: [5, -3, 5],
      intensity: 5.6,
      color: "#FFE8CC"
    }
  ],
  spotLight: {
    position: [0, 0, 10],
    intensity: 10.2,    // INCREASED: Boost intensity
    angle: Math.PI / 4,
    penumbra: 10.2,
    color: "#ff0051"
  }
}

// === DEBUG TOGGLES ===
// Runtime on/off switches surfaced in the debug panel's "Scene" tab, used to
// isolate what actually drives the crystal's visibility during the intro. These
// all default to true (normal rendering); flipping one off lets you A/B its
// contribution live. `envMapEnabled: false` forces environment reflections off
// (scene intensity 0 + the intro reveal held at 0); each `lights.<type>` flag
// hides that specific scene light.
export const debug = {
  envMapEnabled: true,
  // Scene lights ship OFF: the crystal's look is driven by the environment map
  // (reflections) and its internal glow, not these lights — they were adding cost
  // without visible benefit. Still individually toggleable in the Scene debug tab.
  lights: {
    ambient: false,
    directional: false,
    directionalBottom: false,
    point: false,
    spot: false,
    pulsingOmni: false
  }
}

// === ENVIRONMENT ===
// The HDRI path per tier lives in config/assetPaths.js (three-free, so the boot
// code can download it early); re-exported here for existing callers.

export const environment = {
  hdri: hdriPathForTier('low'),
  showBackground: true,
  rotation: [0, Math.PI * -0.2, 0],
  // Scene-level IBL intensity. As of three r163, materials that read
  // scene.environment implicitly (envMap === null, i.e. the high tier) have
  // their envMapIntensity overridden by scene.environmentIntensity, so this is
  // the knob for high-tier reflection brightness (materials.crystal.envMapIntensity
  // still governs the medium/low tiers, which assign envMap explicitly).
  intensity: 3.0
}

// === ASSET PATHS ===
// Defined in config/assetPaths.js; re-exported so existing imports keep working.
export {
  HDRI_BASE,
  hdriPathForTier,
  crystalWholePathForTier,
  PROJECT_MODEL_KEYS,
  projectModelPathForTier,
} from './config/assetPaths';

export const assets = {
  models: {
    crystalWhole: CRYSTAL_WHOLE_MODELS.default,
    ...Object.fromEntries(
      PROJECT_MODEL_KEYS.map((key) => [key, projectModelPathForTier(key)])
    ),
    fractureRays: FRACTURE_RAYS_MODEL
  },
  textures: {
    normalMap: CRYSTAL_NORMAL_MAP
  }
}

// === UI ELEMENTS ===
export const ui = {
  button: {
    styles: {
      padding: '10px 20px',
      fontSize: '16px',
      fontWeight: '500',
      cursor: 'pointer',
      color: 'white',
      background: 'rgba(0, 0, 0, 0.5)',
      border: '1px solid rgba(255, 255, 255, 0.3)',
      borderRadius: '8px',
      backdropFilter: 'blur(10px)',
      boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
      pointerEvents: 'auto',
      fontFamily: '"acumin-variable", sans-serif',
      transition: 'all 0.3s ease'
    },
    hoverStyles: {
      background: 'rgba(40, 40, 40, 0.7)',
      transform: 'translateY(-2px)'
    },
    defaultStyles: {
      background: 'rgba(0, 0, 0, 0.5)',
      transform: 'translateY(0)'
    }
  },
  labels: {
    styles: {
      main: {
        color: 'white',
        fontFamily: '"acumin-variable", sans-serif',
        fontSize: '16px',
        fontWeight: '600',
        letterSpacing: '1px',
        textAlign: 'center',
        textTransform: 'uppercase',
        marginBottom: '8px',
        lineHeight: '1',
      },
      accent: {
        width: '60px',
        height: '1px',
        margin: '0 auto 12px',
      },
      description: {
        color: 'rgba(255,255,255,0.9)',
        fontFamily: '"acumin-variable", sans-serif',
        fontSize: '12px',
        fontWeight: '400',
        textAlign: 'center',
        maxWidth: '200px',
        lineHeight: '1.4',
        whiteSpace: 'nowrap',
      }
    }
  }
}

// Export a function to create a full set of spring configurations
export const createSpringConfig = (phase, isExploded) => {
  if (isExploded) {
    if (phase === 'fractured') {
      return springConfigs.fracture;
    } else {
      return springConfigs.explode;
    }
  } else {
    return springConfigs.reform;
  }
}

// Create a photorealistic crystal material with controllable emissive intensity
export const createCrystalMaterial = (emissiveIntensity = 0) => {
  const material = new THREE.MeshPhysicalMaterial({
    ...materials.crystal,
    emissiveIntensity
  });
  
  return material;
}
