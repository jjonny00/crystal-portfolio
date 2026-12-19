// src/ui/LoaderV2.tsx
// The loading screen: three rings, one per stage of real work (see
// src/loader/loadProgress.js for what each one measures), the diamond the rings
// break around, and the current stage's label in the rings' centre. Mounted once,
// by main.jsx; App shows and dismisses it through the progress store.

import React, { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import styles from './LoaderV2.module.css';
import { getLoadProgress, subscribeLoadProgress } from '../loader/loadProgress';
import { NAV_DESCRIPTOR } from '../data/siteCopy';

export const LOADER_CONTENT_FADE_MS = 420;
export const LOADER_SCENE_REVEAL_DELAY_MS = 520;
export const LOADER_OVERLAY_FADE_MS = 3360;
// App holds the hand-off this long once every ring is full: the last ring's
// colours run across the crystal's four facets (900ms, FACET_COLOUR_MS) and the
// whole thing holds a beat before the loader fades.
export const LOADER_COMPLETE_PULSE_MS = 1100;

type Stage = 'download' | 'device' | 'scene';

// Two lines each, broken where the comp breaks them.
const STATUS_COPY: Record<Stage, [string, string]> = {
  download: ['Loading', 'portfolio'],
  device: ['Tuning for', 'your device'],
  scene: ['Preparing', 'scene'],
};

// How long an outgoing status label takes to fade (matches .labelOut).
const LABEL_OUT_MS = 260;

// Outermost first, in the order the stages run. Spaced as the comp has them: a
// ring's gap is about 6.8% of the middle ring's radius.
const RINGS: { stage: Stage; radius: number }[] = [
  { stage: 'download', radius: 61.7 },
  { stage: 'device', radius: 57.75 },
  { stage: 'scene', radius: 53.8 },
];

// The SVG draws at 1:1 CSS px with the rings' centre at the origin. The crystal
// (public/assets/ui/crystal-loader.svg, inlined so its facets can animate) hangs
// from just under the status label and runs past the bottom of the rings, which
// break around it: its outline is cut out of them. It is drawn in the file's own
// units: its viewBox (DIAMOND_SOURCE_*) is scaled to DIAMOND_HEIGHT.
const VIEW_LEFT = -72;
const VIEW_TOP = -72;
const VIEW_WIDTH = 144;
const VIEW_HEIGHT = 168;
const DIAMOND_HEIGHT = 78;
const DIAMOND_TOP = 16;
const DIAMOND_SOURCE_X = 0;
const DIAMOND_SOURCE_Y = 0;
const DIAMOND_SOURCE_WIDTH = 47;
const DIAMOND_SOURCE_HEIGHT = 108;
const DIAMOND_SCALE = DIAMOND_HEIGHT / DIAMOND_SOURCE_HEIGHT;
const DIAMOND_TRANSFORM = `translate(${(-DIAMOND_SOURCE_WIDTH / 2) * DIAMOND_SCALE} ${DIAMOND_TOP}) scale(${DIAMOND_SCALE}) translate(${-DIAMOND_SOURCE_X} ${-DIAMOND_SOURCE_Y})`;

// crystal-loader.svg: the outline (#exteriorOutline), the lines inside it
// (#interiorOutline), each with its own stroke weight, and the four facets
// (_x30_1 to _x30_4): 1 the right face, 2 the crown, 3 the tip, 4 the left face.
// Stacked with both outlines at the back, then the glow, then the facets 04 up
// to 01, so the lines show only where the facets leave them room.
const DIAMOND_OUTLINE = 'M27.2,1.9l15.1,14.3,3.4,33.6-6.4,40.4-15.6,15.9-13.1-18-3.9-16.4L1.3,43.1l5.2-20.2L27.2,1.9Z';
const DIAMOND_FACETS = 'M6.5,22.9l22.2,12.5,13.6-19.2M28.7,35.4v41.6M10.6,88.1l18.2-11.1,10.5,13.2';
const FACET_POLYGONS = [
  '42.1 16.9 28.9 35.5 29.1 76.9 39.1 89.6 45.5 49.8 42.1 16.9',
  '28.6 35.1 41.9 16.2 27.2 2.2 6.9 22.8 28.6 35.1',
  '38.9 90.2 28.8 77.3 11 88.2 23.7 105.8 38.9 90.2',
  '1.5 43.1 6.9 71.7 10.8 87.7 28.6 76.9 28.4 35.5 6.6 23.3 1.5 43.1',
];

// --- fonts -------------------------------------------------------------------
// The loader doesn't appear until its two faces are in, so its type never swaps
// in front of the reader. The Typekit kit serves them with font-display: auto,
// which would otherwise hide the text for a moment and then pop it in. Loading
// starts as soon as this module runs (main.jsx imports it at boot).
//
// The wait is capped, at about where the browser would give up and show a
// fallback anyway: past it the loader comes in regardless, and its Acumin text
// is set in a system face until Acumin arrives (the one case that still swaps).
const IVY = '400 33px "ivypresto-display"';
const ACUMIN = '400 16px "acumin-variable"';
const FONT_WAIT_CAP_MS = 3000;

const hasFontApi = typeof document !== 'undefined' && Boolean(document.fonts);
const loadFont = (spec: string) =>
  hasFontApi ? document.fonts.load(spec).then(() => undefined, () => undefined) : Promise.resolve();

const acuminLoaded = loadFont(ACUMIN);
let acuminLoadedNow = !hasFontApi;
acuminLoaded.then(() => { acuminLoadedNow = true; });

const fontsSettled = Promise.race([
  Promise.all([loadFont(IVY), acuminLoaded]),
  new Promise((resolve) => setTimeout(resolve, FONT_WAIT_CAP_MS)),
]);
let fontsSettledNow = !hasFontApi;
fontsSettled.then(() => { fontsSettledNow = true; });

/** Resolves once the loader can appear (its fonts are in, or the wait ran out). */
export const loaderFontsReady = fontsSettled;

const useSettledPromise = (promise: Promise<unknown>, settledNow: () => boolean) => {
  const [settled, setSettled] = useState(settledNow);
  useEffect(() => {
    if (settled) return undefined;
    let cancelled = false;
    promise.then(() => { if (!cancelled) setSettled(true); });
    return () => { cancelled = true; };
  }, [promise, settled]);
  return settled;
};

// --- status label --------------------------------------------------------------
// The current label rises in as the previous one fades out. The first label
// arrives with the loader's own entrance instead.
interface Label { key: number; stage: Stage; leaving: boolean; initial: boolean }

const useStatusLabels = (stage: Stage) => {
  const [labels, setLabels] = useState<Label[]>(() => [{ key: 0, stage, leaving: false, initial: true }]);

  useEffect(() => {
    setLabels((prev) => {
      const current = prev[prev.length - 1];
      if (current.stage === stage) return prev;
      return [
        // Anything already on its way out goes now; only one label leaves at a time.
        ...prev.filter((label) => !label.leaving).map((label) => ({ ...label, leaving: true })),
        { key: current.key + 1, stage, leaving: false, initial: false },
      ];
    });
  }, [stage]);

  useEffect(() => {
    if (!labels.some((label) => label.leaving)) return undefined;
    const timeoutId = setTimeout(() => {
      setLabels((prev) => prev.filter((label) => !label.leaving));
    }, LABEL_OUT_MS);
    return () => clearTimeout(timeoutId);
  }, [labels]);

  return labels;
};

// --- crystal -------------------------------------------------------------------
// Starts unlit: four muted purples just off the ground. Each ring, as it
// completes, colours the four facets in its own palette of four
// (--facet-<stage>-<n> in the CSS), one facet after another in the file's order,
// so the crystal ends in the colours of the last stage to finish. A glow made
// from the facets themselves (blurred copies behind them, so each facet's light
// is its own colour and turns with it) comes up with the first ring and, with
// each one after, gets brighter (GLOW_BY_RINGS) and reaches further out
// (GLOW_REACH_BY_RINGS: twice as far by the last).
// Each facet takes FACET_STEP_MS to turn, FACET_STAGGER_MS after the one before:
// the whole change takes FACET_COLOUR_MS, as long as the gradient wash it replaced took. Reduced
// motion turns all four together.
const STAGE_ORDER: Stage[] = RINGS.map(({ stage }) => stage);
const FACET_STEP_MS = 450;
const FACET_STAGGER_MS = 150;
export const FACET_COLOUR_MS = FACET_STEP_MS + FACET_STAGGER_MS * (FACET_POLYGONS.length - 1);
// The glow's strength by rings completed: none while the crystal is unlit.
const GLOW_BY_RINGS = [0, 0.15, 0.35, 0.5];
// How far it reaches, as a multiple of its two blurs, by rings completed.
const GLOW_REACH_BY_RINGS = [1, 1, 1.5, 2];
const GLOW_REACH_MS = 900; // with the facets' change (FACET_COLOUR_MS)
// Its two blurs at their first reach, in the crystal's units (108 is 78px): a
// close halo and a wide bloom.
const GLOW_BLURS = [
  { name: 'glowNear', deviation: 3.2 },
  { name: 'glowFar', deviation: 9 },
];
// The filters' region, around the crystal's box, wide enough for the bloom at
// its full reach (three deviations of 18 past the edge).
const GLOW_REGION = { x: '-125%', y: '-55%', width: '350%', height: '210%' };

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Widens the glow's blurs to the reach for the rings completed, from wherever
// they are, over GLOW_REACH_MS (at once under reduced motion). A deviation can't
// be transitioned in CSS, so it is written to the blurs frame by frame.
const useGlowReach = (target: number, reducedMotion: boolean) => {
  const blurs = useRef<(SVGFEGaussianBlurElement | null)[]>([]);
  const current = useRef(target);
  useLayoutEffect(() => {
    const apply = (reach: number) => {
      current.current = reach;
      blurs.current.forEach((blur, index) => {
        blur?.setAttribute('stdDeviation', String(GLOW_BLURS[index].deviation * reach));
      });
    };
    const from = current.current;
    if (reducedMotion || from === target) {
      apply(target);
      return undefined;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / GLOW_REACH_MS);
      apply(from + (target - from) * easeInOut(t));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reducedMotion]);
  return blurs;
};

// The four facets, 04 at the back up to 01, as the file stacks them. Each keeps
// its number for its colour (--f1 to --f4) and its place in the stagger.
const FACETS_BACK_TO_FRONT = FACET_POLYGONS.map((points, index) => ({ points, index })).reverse();
const Facets: React.FC = () => (
  <>
    {FACETS_BACK_TO_FRONT.map(({ points, index }) => (
      <polygon
        key={points}
        className={styles.facet}
        points={points}
        style={{ '--facet': `var(--f${index + 1})`, '--facet-index': index } as React.CSSProperties}
      />
    ))}
  </>
);

const useCompletionOrder = (doneByStage: Record<Stage, boolean>) => {
  const [order, setOrder] = useState<Stage[]>(() => STAGE_ORDER.filter((stage) => doneByStage[stage]));
  const { download, device, scene } = doneByStage;
  useEffect(() => {
    const done = { download, device, scene };
    setOrder((prev) => {
      const newly = STAGE_ORDER.filter((stage) => done[stage] && !prev.includes(stage));
      return newly.length ? [...prev, ...newly] : prev;
    });
  }, [download, device, scene]);
  return order;
};

// --- rings while loading ---------------------------------------------------------
// While a ring's stage is working, a pulse sweeps its filled part from the start to
// the leading edge: the travelling peak from the hero's energy line (vertical-
// energy-line.css), turned into a comet so the bright spot leads: a white head,
// cyan behind it, an indigo tail. Three dashes whose fronts line up. A full ring
// is still. Masked to the arc, so it never shows past the edge.
const PULSE_LAYERS = [
  { name: 'pulseOuter', length: 34 },
  { name: 'pulseMid', length: 20 },
  { name: 'pulseCore', length: 7 },
];

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const LoaderV2: React.FC = () => {
  const progress = useSyncExternalStore(subscribeLoadProgress, getLoadProgress, getLoadProgress);
  const { shown, exiting } = progress.presentation;
  if (!shown) return null;
  return <LoaderScreen exiting={exiting} />;
};

const LoaderScreen: React.FC<{ exiting: boolean }> = ({ exiting }) => {
  const progress = useSyncExternalStore(subscribeLoadProgress, getLoadProgress, getLoadProgress);
  const entered = useSettledPromise(fontsSettled, () => fontsSettledNow);
  const acuminReady = useSettledPromise(acuminLoaded, () => acuminLoadedNow);
  const labels = useStatusLabels(progress.activeStage as Stage);
  const [reducedMotion] = useState(prefersReducedMotion);
  const id = useId();
  const ringsMaskId = `${id}-rings`;

  const complete = progress.complete || exiting;
  const percent = complete ? 100 : Math.floor(progress.overall * 100);
  const completed = useCompletionOrder({
    download: complete || progress.download.done,
    device: complete || progress.device.done,
    scene: complete || progress.scene.done,
  });
  const latestStage = completed[completed.length - 1];
  const glowBlurs = useGlowReach(GLOW_REACH_BY_RINGS[completed.length], reducedMotion);

  return (
    <div
      className={[
        styles.overlay,
        entered ? styles.entered : '',
        exiting ? styles.overlayExiting : '',
        acuminReady ? '' : styles.fallbackSans,
      ].join(' ')}
    >
      <div className={`${styles.content} ${exiting ? styles.contentExiting : ''}`}>
        <div className={styles.lockup}>
          <p className={styles.wordmark}>J. Jon Shaw</p>
          <p className={styles.descriptor}>{NAV_DESCRIPTOR}</p>
        </div>

        <div
          className={styles.meter}
          role="progressbar"
          aria-label="Loading"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <svg
            className={styles.svg}
            viewBox={`${VIEW_LEFT} ${VIEW_TOP} ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            width={VIEW_WIDTH}
            height={VIEW_HEIGHT}
            aria-hidden="true"
          >
            <defs>
              {/* The rings break around the diamond: cut out, not painted over, so
                  the background gradient shows through the gap. */}
              <mask
                id={ringsMaskId}
                maskUnits="userSpaceOnUse"
                x={VIEW_LEFT}
                y={VIEW_TOP}
                width={VIEW_WIDTH}
                height={VIEW_HEIGHT}
              >
                <rect x={VIEW_LEFT} y={VIEW_TOP} width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="#fff" />
                <path
                  className={styles.diamondCutout}
                  d={DIAMOND_OUTLINE}
                  transform={DIAMOND_TRANSFORM}
                />
              </mask>
              {GLOW_BLURS.map(({ name, deviation }, index) => (
                <filter
                  key={name}
                  id={`${id}-${name}`}
                  {...GLOW_REGION}
                  colorInterpolationFilters="sRGB"
                >
                  {/* Its deviation is useGlowReach's to write after the first
                      render. */}
                  <feGaussianBlur
                    ref={(node) => { glowBlurs.current[index] = node; }}
                    stdDeviation={deviation}
                  />
                  {/* Brighter than a plain blur: the alpha pushed up so the light
                      carries past the outline. */}
                  <feComponentTransfer>
                    <feFuncA type="linear" slope="1.6" />
                  </feComponentTransfer>
                </filter>
              ))}
            </defs>

            <g mask={`url(#${ringsMaskId})`}>
              {/* Rotated a quarter turn so each ring starts at the bottom, behind
                  the diamond, and fills clockwise. */}
              <g transform="rotate(90)">
                {RINGS.map(({ stage, radius }) => {
                  const circumference = 2 * Math.PI * radius;
                  const value = complete ? 1 : progress[stage].progress;
                  const dashOffset = circumference * (1 - value);
                  const loading = !reducedMotion && !complete && !progress[stage].done && value > 0;
                  const arcMaskId = `${id}-${stage}-arc`;
                  return (
                    <g
                      key={stage}
                      className={styles[`ring_${stage}`]}
                      style={{
                        '--circumference': circumference,
                        '--arc': circumference * value,
                      } as React.CSSProperties}
                    >
                      <circle className={styles.track} r={radius} />
                      <circle
                        className={styles.arc}
                        r={radius}
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                      />
                      {loading && (
                        <>
                          <mask id={arcMaskId}>
                            <circle
                              className={styles.arcMask}
                              r={radius}
                              strokeDasharray={circumference}
                              strokeDashoffset={dashOffset}
                            />
                          </mask>
                          <g className={styles.pulse} mask={`url(#${arcMaskId})`}>
                            {PULSE_LAYERS.map(({ name, length }) => (
                              <circle
                                key={name}
                                className={`${styles.pulseLayer} ${styles[name]}`}
                                r={radius}
                                strokeDasharray={`${length} ${circumference - length}`}
                                // Its length places its tail; every layer's front is
                                // the same point (see @keyframes pulse).
                                style={{ '--len': length } as React.CSSProperties}
                              />
                            ))}
                          </g>
                        </>
                      )}
                    </g>
                  );
                })}
              </g>
            </g>

            <g
              transform={DIAMOND_TRANSFORM}
              className={[
                styles.diamond,
                latestStage ? styles[`facets_${latestStage}`] : styles.facetsEmpty,
              ].join(' ')}
              style={{
                '--glow': GLOW_BY_RINGS[completed.length],
                '--facet-step': `${FACET_STEP_MS}ms`,
                '--facet-stagger': `${FACET_STAGGER_MS}ms`,
              } as React.CSSProperties}
            >
              <path className={`${styles.diamondLinework} ${styles.diamondOutline}`} d={DIAMOND_OUTLINE} />
              <path className={`${styles.diamondLinework} ${styles.diamondFacets}`} d={DIAMOND_FACETS} />
              {/* The glow, over the outlines and behind the facets: the facets
                  again, blurred, each in its facet's colour and turning with it. */}
              {GLOW_BLURS.map(({ name }) => (
                <g key={name} className={`${styles.glow} ${styles[name]}`} filter={`url(#${id}-${name})`}>
                  <Facets />
                </g>
              ))}
              {/* Unlit at rest: each completed ring colours the facets. */}
              <Facets />
            </g>
          </svg>

          <p className={`type-status ${styles.status}`} aria-live="polite">
            {labels.map((label) => {
              const [line1, line2] = STATUS_COPY[label.stage];
              const motion = label.leaving ? styles.labelOut : label.initial ? '' : styles.labelIn;
              return (
                <span
                  key={label.key}
                  className={`${styles.label} ${motion}`}
                  aria-hidden={label.leaving || undefined}
                >
                  <span>{line1}</span>
                  <span>{line2}</span>
                </span>
              );
            })}
          </p>
        </div>
      </div>
    </div>
  );
};

export default LoaderV2;
