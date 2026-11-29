import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getWizardSmokeTexture } from '../../loader/preloadFractureAssets';
import { createLogger } from '../../utils/logger';
import { advanceExplosionClock } from '../../lib/explosionTime';
import { getExplosionLookScale } from '../../lib/explosionLook';

const logger = createLogger('fracture-smoke-puff');

const smoothstep = (edge0, edge1, x) => {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
};

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

// How long the puff takes to clear once `active` goes false.
const CLEAR_FADE_S = 0.35;

// The fragment shader discards anything fainter than this. A sprite whose
// opacity is below it draws nothing, so it is collapsed instead of rasterised.
const DISCARD_ALPHA = 0.002;

// The sprite's outline, in UVs: the octagon around every texel of
// wizard-smoke02.webp with any alpha at all, plus a 1.5% margin for the coarser
// mips. A plain quad is 30% bare corner that every sprite still shaded and
// blended (each grows to most of the screen); this covers the same pixels with
// ~70% of the area. Re-derive it if the texture changes.
const SPRITE_HULL_UV = [
  [0.3526, 0.9967], [0.6745, 0.9967], [0.9464, 0.7247], [0.9464, 0.3032],
  [0.6569, 0.0137], [0.3774, 0.0137], [0.0671, 0.3239], [0.0671, 0.7112],
];

const makeSpriteGeometry = () => {
  // Positions are centred on the full tile (u, v − 0.5), so the roll and the
  // scale still pivot on the texture's centre exactly as the quad's did.
  const positions = new Float32Array(SPRITE_HULL_UV.length * 3);
  const uvs = new Float32Array(SPRITE_HULL_UV.length * 2);
  SPRITE_HULL_UV.forEach(([u, v], i) => {
    positions.set([u - 0.5, v - 0.5, 0], i * 3);
    uvs.set([u, v], i * 2);
  });
  const index = [];
  for (let i = 1; i < SPRITE_HULL_UV.length - 1; i += 1) index.push(0, i + 1, i);
  return { positions, uvs, index };
};

// Fold instance-facing state so we always reuse the same typed arrays across
// explosions rather than allocating fresh objects each trigger.
const makeState = (count) => ({
  velocities: new Float32Array(count * 3), // radial drift (x/z used; y handled by lift)
  upLift: new Float32Array(count),         // peak upward speed, ramped in over life
  lifetimes: new Float32Array(count),
  ages: new Float32Array(count),
  baseScale: new Float32Array(count),
  endScale: new Float32Array(count),
  rollSpeed: new Float32Array(count),
  maxOpacity: new Float32Array(count),
  drag: new Float32Array(count),
});

/**
 * Magical smoke for the crystal fracture: instanced camera-facing billboards
 * (single draw call) that expand while rising, tinted a cool pale blue-violet.
 * Triggered by a changing `trigger` id (fired at the explosion beat). Slower and
 * more contained than the shimmering FractureBurstParticles.
 *
 * All tunables come from crystalConfig `fracture.smoke` (count, size, spread,
 * outwardSpeed, upwardLift, lifetime, color, opacity). Respects reduced motion:
 * with `reducedMotion` the effect renders nothing.
 *
 * `active` false (the crystal has reformed) fades out whatever is still alive and
 * stops it, so a puff never outlives its explosion: left running, an interrupted
 * explosion's smoke drifted on in front of the next one's rays.
 */
const FractureSmokePuff = ({
  trigger,
  active = true,
  enabled = true,
  reducedMotion = false,
  position = [0, 0, 0],
  count = 15,
  size = 0.85,
  expand = 3.4,
  spread = 0.35,
  outwardSpeed = 0.6,
  upwardLift = 1.05,
  // The rise over each sprite's life, as a share of upwardLift: from
  // liftRampStart at birth to liftRampEnd at the end. Growing (0.35 → 1) is a
  // mist lifting off; falling (1 → 0.25) is a burst whose upward push dies away.
  liftRampStart = 0.35,
  liftRampEnd = 1,
  drag = 0.9,
  lifetimeMin = 0.6,
  lifetimeMax = 1.1,
  opacity = 0.4,
  // A later, smaller wave: lateCount more sprites born lateStart–lateEnd
  // seconds (on the explosion's age) after the trigger, from close to the core
  // (lateSpread), drifting out at lateSpeedScale× the burst's speed, so the
  // smoke is seen to come out of the centre once the fragments have opened.
  lateCount = 0,
  lateStart = 0.6,
  lateEnd = 1.6,
  lateSpread = 0.25,
  lateSpeedScale = 0.5,
}) => {
  const mainCount = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const resolvedCount = mainCount + Math.max(0, Math.floor(Number.isFinite(lateCount) ? lateCount : 0));
  const meshRef = useRef();
  const activeRef = useRef(false);
  const clearFadeRef = useRef(1);
  const lastFrameMsRef = useRef(null);
  const stateRef = useRef(makeState(resolvedCount));

  const texture = getWizardSmokeTexture();

  // Latest props snapshot read at spawn time so config edits take effect on the
  // next explosion without rebuilding the geometry/material.
  const latestPropsRef = useRef({});
  useEffect(() => {
    latestPropsRef.current = {
      size, expand, spread, outwardSpeed, upwardLift, drag, lifetimeMin, lifetimeMax, opacity, liftRampStart, liftRampEnd,
      lateStart, lateEnd, lateSpread, lateSpeedScale,
    };
  }, [size, expand, spread, outwardSpeed, upwardLift, drag, lifetimeMin, lifetimeMax, opacity, liftRampStart, liftRampEnd,
    lateStart, lateEnd, lateSpread, lateSpeedScale]);

  const geometry = useMemo(() => {
    const sprite = makeSpriteGeometry();
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(sprite.index);
    g.setAttribute('position', new THREE.BufferAttribute(sprite.positions, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(sprite.uvs, 2));
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(new Float32Array(resolvedCount * 3), 3));
    g.setAttribute('aScale', new THREE.InstancedBufferAttribute(new Float32Array(resolvedCount), 1));
    g.setAttribute('aRotation', new THREE.InstancedBufferAttribute(new Float32Array(resolvedCount), 1));
    g.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(new Float32Array(resolvedCount), 1));
    g.setAttribute('aDissolve', new THREE.InstancedBufferAttribute(new Float32Array(resolvedCount), 1));
    g.instanceCount = resolvedCount;
    return g;
  }, [resolvedCount]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: texture || null },
        },
        vertexShader: `
          attribute vec3 aOffset;
          attribute float aScale;
          attribute float aRotation;
          attribute float aOpacity;
          attribute float aDissolve;
          varying vec2 vUv;
          varying float vOpacity;
          varying float vDissolve;

          void main() {
            vUv = uv;
            vOpacity = aOpacity;
            vDissolve = aDissolve;
            // Camera-facing billboard: place the instance center in view space and
            // add the (rolled, scaled) quad corner on the camera-aligned XY plane.
            float c = cos(aRotation);
            float s = sin(aRotation);
            vec2 p = position.xy * aScale;
            vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
            vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
            mv.xy += rp;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          varying vec2 vUv;
          varying float vOpacity;
          varying float vDissolve;

          void main() {
            vec4 tex = texture2D(uMap, vUv);
            // Respect the image's own alpha channel as the smoke density.
            float density = tex.a;
            // Uneven dissolve: as the sprite ages, erode the thinnest density first
            // so it dissipates raggedly rather than fading as a flat disc.
            float mask = smoothstep(vDissolve, vDissolve + 0.35, density);
            float alpha = density * mask * vOpacity;
            if (alpha < ${DISCARD_ALPHA.toFixed(4)}) discard;
            // No tint — use the texture's own colors; any color treatment lives in the image.
            gl_FragColor = vec4(tex.rgb, alpha);
          }
        `,
        transparent: true,
        blending: THREE.NormalBlending,
        depthTest: true,
        depthWrite: false,
      }),
    [texture],
  );

  useEffect(() => {
    stateRef.current = makeState(resolvedCount);
  }, [resolvedCount]);

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  // Spawn a fresh puff whenever the trigger id changes.
  useEffect(() => {
    if (!trigger || reducedMotion || resolvedCount === 0 || !texture) return;

    const st = stateRef.current;
    const p = latestPropsRef.current;
    const offsets = geometry.attributes.aOffset.array;
    const scales = geometry.attributes.aScale.array;
    const rotations = geometry.attributes.aRotation.array;
    const opacities = geometry.attributes.aOpacity.array;
    const dissolves = geometry.attributes.aDissolve.array;

    const rspread = Math.max(0, p.spread ?? spread);
    const rsize = Math.max(0.0001, p.size ?? size);
    const rexpand = Math.max(1, p.expand ?? expand);
    const rout = Math.max(0, p.outwardSpeed ?? outwardSpeed);
    const rlift = Math.max(0, p.upwardLift ?? upwardLift);
    const rdrag = THREE.MathUtils.clamp(p.drag ?? drag, 0, 1);
    const lmin = Math.max(0.05, p.lifetimeMin ?? lifetimeMin);
    const lmax = Math.max(lmin, p.lifetimeMax ?? lifetimeMax);
    const ropacity = THREE.MathUtils.clamp(p.opacity ?? opacity, 0, 1);

    const lateTotal = resolvedCount - mainCount;
    const lateFrom = Math.max(0, p.lateStart ?? lateStart);
    const lateTo = Math.max(lateFrom, p.lateEnd ?? lateEnd);
    for (let i = 0; i < resolvedCount; i += 1) {
      const i3 = i * 3;
      const late = i >= mainCount;
      const angle = Math.random() * Math.PI * 2;
      // Spawn in a ring around the core (inner radius keeps sprites off dead-center)
      // so the mist frames the explosion instead of getting lost in its brightest
      // part; the late wave from close to the core itself.
      const ringSpread = late ? Math.max(0, p.lateSpread ?? lateSpread) : rspread;
      const r = ringSpread * (late ? 0.2 + Math.random() * 0.8 : 0.45 + Math.random() * 0.55);
      offsets[i3] = Math.cos(angle) * r;
      offsets[i3 + 1] = (Math.random() - 0.25) * ringSpread * 0.8; // slight vertical scatter, biased up
      offsets[i3 + 2] = Math.sin(angle) * r;

      const speed = rout * (0.55 + Math.random() * 0.6) * (late ? Math.max(0, p.lateSpeedScale ?? lateSpeedScale) : 1);
      st.velocities[i3] = Math.cos(angle) * speed;
      st.velocities[i3 + 1] = 0;
      st.velocities[i3 + 2] = Math.sin(angle) * speed;
      st.upLift[i] = rlift * (0.6 + Math.random() * 0.7);
      st.drag[i] = rdrag;

      st.lifetimes[i] = THREE.MathUtils.lerp(lmin, lmax, Math.random());
      // The late wave is born spread evenly over its window: until then its
      // age is negative and it neither shows nor moves.
      st.ages[i] = late ? -THREE.MathUtils.lerp(lateFrom, lateTo, (i - mainCount + Math.random()) / lateTotal) : 0;
      st.baseScale[i] = rsize * (0.6 + Math.random() * 0.6);
      st.endScale[i] = st.baseScale[i] * rexpand * (0.8 + Math.random() * 0.5);
      st.rollSpeed[i] = (Math.random() - 0.5) * 0.7; // slow, contained roll
      st.maxOpacity[i] = ropacity * (0.7 + Math.random() * 0.5);

      scales[i] = st.baseScale[i];
      rotations[i] = Math.random() * Math.PI * 2;
      opacities[i] = 0;
      dissolves[i] = 0;
    }

    geometry.attributes.aOffset.needsUpdate = true;
    geometry.attributes.aScale.needsUpdate = true;
    geometry.attributes.aRotation.needsUpdate = true;
    geometry.attributes.aOpacity.needsUpdate = true;
    geometry.attributes.aDissolve.needsUpdate = true;
    activeRef.current = true;
    clearFadeRef.current = 1;
    logger.debug('[smoke] spawned', resolvedCount, 'sprites');
  }, [trigger]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (meshRef.current) meshRef.current.frustumCulled = false;
  });

  useFrame((_, dtRaw) => {
    if (!activeRef.current) {
      lastFrameMsRef.current = null;
      return;
    }
    const realDt = Math.min(dtRaw, 1 / 30); // clamp so a stutter can't teleport sprites
    // The puff lives on the explosion's bullet-time clock: its drift, rise and
    // roll advance on simulated time, its age (growth, fading, dissolve) on the
    // explosion's age (lib/explosionTime). The clearing fade stays on real time.
    const now = performance.now();
    const step = advanceExplosionClock(lastFrameMsRef.current ?? now - dtRaw * 1000, now, 'smoke');
    lastFrameMsRef.current = now;
    const stutterClamp = step.real > 0 ? Math.min(1, realDt / step.real) : 1;
    const dt = step.motion * stutterClamp;
    const ageDt = step.age * stutterClamp;
    const lookScale = getExplosionLookScale('smoke');

    const st = stateRef.current;
    const offsets = geometry.attributes.aOffset.array;
    const scales = geometry.attributes.aScale.array;
    const rotations = geometry.attributes.aRotation.array;
    const opacities = geometry.attributes.aOpacity.array;
    const dissolves = geometry.attributes.aDissolve.array;

    // Clearing (see `active`): fade everything still alive, then stop it.
    if (!active) clearFadeRef.current = Math.max(0, clearFadeRef.current - realDt / CLEAR_FADE_S);
    const clearFade = clearFadeRef.current;

    let anyAlive = false;

    for (let i = 0; i < resolvedCount; i += 1) {
      const life = st.lifetimes[i];
      if (life <= 0) continue;
      if (clearFade <= 0) {
        st.lifetimes[i] = 0;
        opacities[i] = 0;
        scales[i] = 0;
        continue;
      }

      st.ages[i] += ageDt;
      if (st.ages[i] < 0) {
        anyAlive = true;
        opacities[i] = 0;
        continue;
      }
      const t = st.ages[i] / life;

      if (t >= 1) {
        st.lifetimes[i] = 0;
        opacities[i] = 0;
        scales[i] = 0;
        continue;
      }
      anyAlive = true;

      const i3 = i * 3;
      // The rise, ramped over life (liftRampStart → liftRampEnd).
      const riseRamp = THREE.MathUtils.lerp(liftRampStart, liftRampEnd, t);
      offsets[i3 + 1] += st.upLift[i] * riseRamp * dt;

      // Radial drift, damped so the cloud stays contained.
      offsets[i3] += st.velocities[i3] * dt;
      offsets[i3 + 2] += st.velocities[i3 + 2] * dt;
      const dragF = Math.pow(st.drag[i], dt * 60);
      st.velocities[i3] *= dragF;
      st.velocities[i3 + 2] *= dragF;

      // Expand significantly across the lifetime.
      scales[i] = THREE.MathUtils.lerp(st.baseScale[i], st.endScale[i], easeOutCubic(t));
      rotations[i] += st.rollSpeed[i] * dt;

      // Quick fade-in, then dissolve out over the back ~45% of life.
      // Up within a few hundredths of a second (or 12% of life, if shorter), so
      // the puff is seen bursting out rather than only once its slowed-down age
      // has crept through a share of its life.
      const fadeIn = smoothstep(0, Math.min(0.12 * life, 0.04), st.ages[i]);
      const fadeOut = 1 - smoothstep(0.55, 1, t);
      opacities[i] = st.maxOpacity[i] * fadeIn * fadeOut * clearFade * lookScale;
      dissolves[i] = t; // drives the uneven shader erosion
      // Too faint to pass the shader's discard anywhere: draw nothing rather
      // than rasterise a near-full-screen sprite that discards every pixel.
      if (opacities[i] < DISCARD_ALPHA) scales[i] = 0;
    }

    activeRef.current = anyAlive;

    geometry.attributes.aOffset.needsUpdate = true;
    geometry.attributes.aScale.needsUpdate = true;
    geometry.attributes.aRotation.needsUpdate = true;
    geometry.attributes.aOpacity.needsUpdate = true;
    geometry.attributes.aDissolve.needsUpdate = true;
  });

  if (!enabled || reducedMotion || resolvedCount === 0 || !texture) return null;

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      position={position}
      renderOrder={6}
    />
  );
};

export default FractureSmokePuff;
