// src/components/ui/Cta.jsx
//
// The portfolio's call to action: a label in condensed capitals and a plain
// directional arrow, no button chrome. The look and its tokens are in
// styles/cta.css; this component builds the markup it expects and runs the
// one moving part, the response to engagement.
//
//   <a|button class="cta cta--{variant} cta--arrow-{direction} type-cta">
//     [arrow]                        ↓ leads (the hero); → and ↗ trail
//     <span class="cta__text">
//       <span class="cta__bloom-mask">  the label again x2 (generated content),
//                                         blurred and each masked round the
//                                         spot: light escaping the letters
//       <span class="cta__label">      the label (and its annotation): the name,
//                                         solid ink, always
//       <span class="cta__lit">        the label again, painted with the light,
//                                         revealed from the arrow's end
//     [arrow]
//
// Everything but the label is decorative and hidden from assistive technology.
//
// The arrow is the light's source. Engaged (a pointer that hovers, or keyboard
// focus: one engagement however the two overlap) the arrow lights in 80 ms and
// starts to extend (350 ms); the light spreads from the arrow's end across the
// label (a feathered mask, 1100 ms on an exponential ease-out: thrown most of
// the way at once, then crawling over the last of it and gliding to a stop),
// the gradient under it standing still; the
// hot spot and the bloom peak near the arrow at 120 ms; by 560 the bloom has
// settled to a trace, the hot spot to nearly all of it, held while engaged.
// Released, nothing reverses: the bloom goes in 320 ms, the colour fades
// everywhere at once over 440 and the arrow comes home in 360. Left before the
// light has crossed the label, only what it had reached fades; come back while
// it fades and it carries on from there. A press keeps the colour, drops the
// bloom and pulls the arrow back to 40%.
//
// Each value is a registered custom property on the root (cta.css), moved by a
// small Web Animation from wherever it is, so an interruption never jumps:
//   --cta-mix     how lit (the light layer and the arrow), 0-1
//   --cta-reveal  how far the light has spread from the arrow, 0-1
//   --cta-core / --cta-bloom / --cta-spill   the hot spot and the bloom
//   --cta-reach   the arrow's extension, 0-1 of --cta-extend
// The burst plays once per engagement, and not again within 600 ms of the
// last: crossing between the label and the arrow, or coming straight back,
// brings the light up without it. Nothing runs at rest or while held.
//
// Touch never engages (a tap would leave it stuck lit); it gets the press,
// held just long enough to be seen. Reduced motion: the whole label lit at
// once, the ring, no burst and no extension.
//
// `onEngageChange` is there for the scene to listen to (a fragment answering
// its project's CTA): called with true when a pointer enters or the control
// takes keyboard focus and false when neither is left.

import React, { useCallback, useEffect, useRef } from 'react';

import { MQ_REDUCED_MOTION } from '../../config/breakpoints';
import { inPageLinkHandler } from '../../navigation/linkClick';
import { CtaArrow } from './Arrow';

const VARIANTS = new Set(['primary', 'project', 'secondary']);
const ARROWS = new Set(['down', 'right', 'up-right']);

// The choreography (ms). Tune here.
const LIGHT_IN = 80; // the arrow and the light come up
const REVEAL_IN = 1100; // the light spreads across the label, to its stop
const RELIGHT = 340; // caught while fading: what the light had reached comes back
const BLOOM_PEAK_AT = 120; // into the burst
const BLOOM_SETTLE = 560; // the burst's length: peak, then down to what it keeps
const BLOOM_RETURN = 200; // a return inside the cooldown: up to the held glow
const REACH_IN = 350;
const LIGHT_OUT = 440; // the colour fades back to ink
const BLOOM_OUT = 320;
const REACH_OUT = 360;
const BLOOM_PRESS = 65;
const REACH_PRESS = 70;
const BURST_COOLDOWN = 600;
// A press shows for at least this long, so a quick tap is seen. It never
// holds up the click.
const PRESS_MIN_MS = 140;
const PRESS_REACH = 0.4;

// The reveal: a true exponential ease-out (1 - 2^-10t, as a linear() curve
// where the browser has it): half the label in the first tenth, seven eighths
// by 30%, then a crawl, and a glide into a stop. Elsewhere the nearest cubic.
// The light coming up and the bloom's return:
// decelerating, but not spent in the first frames. The exit: a gentle start
// and a long tail. The arrow keeps its own, snappier extension.
const REVEAL_EXPO = 10;
const EASE_REVEAL_FALLBACK = 'cubic-bezier(0.16, 1, 0.3, 1)';
let easeReveal = null;
const revealEasing = () => {
  if (easeReveal) return easeReveal;
  const expoOut = (t) => (1 - 2 ** (-REVEAL_EXPO * t)) / (1 - 2 ** -REVEAL_EXPO);
  const curve = `linear(${Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    return `${expoOut(t).toFixed(4)} ${(t * 100).toFixed(1)}%`;
  }).join(', ')})`;
  easeReveal = typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', curve)
    ? curve
    : EASE_REVEAL_FALLBACK;
  return easeReveal;
};
const EASE_ENTER = 'cubic-bezier(0.3, 0.4, 0.3, 1)';
const EASE_EXIT = 'cubic-bezier(0.35, 0, 0.25, 1)';
const EASE_REACH = 'cubic-bezier(0.22, 1, 0.36, 1)';
const PEAK_RISE = 'ease-out';
const PEAK_FALL = 'cubic-bezier(0.2, 0.7, 0.25, 1)';

// The light at its peak and what it keeps, before the variant's strength.
// The hot spot (core) stays nearly at its peak for the whole hover: peak and
// held differ mostly in the light round the letters (bloom, spill).
const GLOW = [
  // property, held, peak, strength token
  ['--cta-core', 0.9, 1, '--cta-core-strength'],
  ['--cta-bloom', 0.24, 0.68, '--cta-bloom-strength'],
  ['--cta-spill', 0.09, 0.36, '--cta-bloom-strength'],
];

// A project's light (`light`) and the custom property each colour sets.
const FILL = [
  ['hot', '--cta-hot'],
  ['halo', '--cta-halo'],
  ['vivid', '--cta-vivid'],
  ['deep', '--cta-deep'],
  ['trail', '--cta-trail'],
  ['bloom', '--cta-emit'],
];

const readNumber = (style, name, fallback) => {
  const value = parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
};

/** Engagement, the burst and the arrow: one state machine on the root. */
const useCtaMotion = (rootRef, onEngageChangeRef) => {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return undefined;
    const reducedMotionQuery = window.matchMedia?.(MQ_REDUCED_MOTION);
    const reducedMotion = () => Boolean(reducedMotionQuery?.matches);

    const running = new Map();
    const current = (prop) => parseFloat(getComputedStyle(root).getPropertyValue(prop)) || 0;

    // Stops `prop` where it is, holding that value.
    const freeze = (prop) => {
      const value = current(prop);
      running.get(prop)?.cancel();
      running.delete(prop);
      root.style.setProperty(prop, String(value));
    };

    // Takes `prop` from its current value to `goal` (through `peak` at
    // BLOOM_PEAK_AT if given). The goal is written inline first, so when the
    // animation ends (or never starts) the property is simply there. Returns
    // the animation, if one runs.
    const tween = (prop, goal, duration, { easing = EASE_ENTER, peak = null } = {}) => {
      const from = current(prop);
      running.get(prop)?.cancel();
      running.delete(prop);
      root.style.setProperty(prop, String(goal));
      if (!duration || reducedMotion() || typeof root.animate !== 'function') return null;
      if (peak === null && Math.abs(from - goal) < 1e-4) return null;
      const keyframes = peak === null
        ? [{ [prop]: String(from) }, { [prop]: String(goal) }]
        : [
          { [prop]: String(from), easing: PEAK_RISE },
          { [prop]: String(peak), offset: BLOOM_PEAK_AT / duration, easing: PEAK_FALL },
          { [prop]: String(goal) },
        ];
      const animation = root.animate(keyframes, { duration, easing: peak === null ? easing : 'linear' });
      running.set(prop, animation);
      animation.onfinish = () => {
        if (running.get(prop) === animation) running.delete(prop);
      };
      return animation;
    };

    let inside = false;
    let focused = false;
    let pressed = false;
    let engaged = false;
    let mode = 'rest';
    let lastPeak = -Infinity;

    const update = () => {
      const nowEngaged = inside || focused;
      if (nowEngaged !== engaged) {
        engaged = nowEngaged;
        onEngageChangeRef.current?.(engaged);
      }

      const next = pressed ? 'press' : engaged ? 'held' : 'rest';
      if (next === mode) return;
      const previous = mode;
      mode = next;
      root.dataset.ctaState = next;

      const reduced = reducedMotion();
      const held = next === 'held';
      const active = next !== 'rest';
      const now = performance.now();
      const burst = held && previous === 'rest' && !reduced && now - lastPeak > BURST_COOLDOWN;
      if (burst) lastPeak = now;

      if (active) {
        // The light comes up, and goes on spreading from wherever it had got
        // to, over what is left of the label. Caught while it was fading, what
        // it had reached brightens back gently rather than in a flash.
        const lit = current('--cta-mix');
        const revealed = current('--cta-reveal');
        const resuming = lit > 0.01 && revealed > 0.01;
        tween('--cta-mix', 1, resuming ? Math.max(LIGHT_IN, Math.round(RELIGHT * (1 - lit))) : LIGHT_IN);
        tween('--cta-reveal', 1, reduced ? 0 : Math.round(REVEAL_IN * (1 - revealed)), { easing: revealEasing() });
      } else {
        // Nothing reverses: the reveal stops where it is and what it had
        // reached fades as one. Once dark, it starts again from the arrow.
        freeze('--cta-reveal');
        const fade = tween('--cta-mix', 0, LIGHT_OUT, { easing: EASE_EXIT });
        const reset = () => {
          if (mode === 'rest') tween('--cta-reveal', 0, 0);
        };
        if (fade) fade.finished.then(reset, () => {});
        else reset();
      }

      const style = getComputedStyle(root);
      GLOW.forEach(([prop, hold, peak, strengthToken]) => {
        const strength = readNumber(style, strengthToken, 1);
        const goal = held && !reduced ? hold * strength : 0;
        if (burst) tween(prop, goal, BLOOM_SETTLE, { peak: peak * strength });
        else if (held) tween(prop, goal, BLOOM_RETURN);
        else if (next === 'press') tween(prop, goal, BLOOM_PRESS);
        else tween(prop, goal, BLOOM_OUT, { easing: EASE_EXIT });
      });

      const reach = reduced ? 0 : next === 'press' ? PRESS_REACH : held ? 1 : 0;
      if (next === 'press') tween('--cta-reach', reach, REACH_PRESS, { easing: EASE_REACH });
      else if (held) tween('--cta-reach', reach, REACH_IN, { easing: EASE_REACH });
      else tween('--cta-reach', reach, REACH_OUT, { easing: EASE_EXIT });
    };

    /* -- input ------------------------------------------------------------ */

    const onEnter = (event) => {
      if (event.pointerType === 'touch') return;
      inside = true;
      update();
    };

    const onLeave = () => {
      inside = false;
      update();
    };

    // Keyboard focus only (:focus-visible): a click focuses too, and the
    // pointer already has it.
    const onFocus = () => {
      focused = root.matches(':focus-visible');
      update();
    };

    const onBlur = () => {
      focused = false;
      pressed = false;
      update();
    };

    // Pressed, by any pointer or by Enter / Space. :active alone isn't enough:
    // on touch, Chrome holds it back while it decides whether the finger is
    // scrolling, and iOS Safari doesn't apply it at all without a touch
    // listener.
    let pressedAt = 0;
    let releaseTimer = 0;
    const press = () => {
      window.clearTimeout(releaseTimer);
      pressedAt = performance.now();
      pressed = true;
      update();
    };
    const release = () => {
      if (!pressedAt) return;
      const heldFor = performance.now() - pressedAt;
      pressedAt = 0;
      releaseTimer = window.setTimeout(() => {
        pressed = false;
        update();
      }, Math.max(0, PRESS_MIN_MS - heldFor));
    };
    const onDown = (event) => {
      if (event.button !== 0) return;
      press();
    };
    const onLeaveOrCancel = () => {
      release();
      onLeave();
    };
    const onKeyDown = (event) => {
      if (event.repeat) return;
      if (event.key === 'Enter' || (event.key === ' ' && root.tagName === 'BUTTON')) press();
    };
    const onKeyUp = (event) => {
      if (event.key === 'Enter' || event.key === ' ') release();
    };
    // Settles into the current state under the new rule, without a burst.
    const onReducedMotionChange = () => {
      mode = '';
      update();
    };

    root.addEventListener('pointerenter', onEnter);
    root.addEventListener('pointerleave', onLeaveOrCancel);
    root.addEventListener('pointercancel', onLeaveOrCancel);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', release);
    root.addEventListener('focus', onFocus);
    root.addEventListener('blur', onBlur);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('keyup', onKeyUp);
    reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);
    root.dataset.ctaState = mode;
    return () => {
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointerleave', onLeaveOrCancel);
      root.removeEventListener('pointercancel', onLeaveOrCancel);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', release);
      root.removeEventListener('focus', onFocus);
      root.removeEventListener('blur', onBlur);
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('keyup', onKeyUp);
      reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
      window.clearTimeout(releaseTimer);
      running.forEach((animation) => animation.cancel());
      running.clear();
    };
  }, [rootRef, onEngageChangeRef]);
};

const Cta = React.forwardRef(({
  children,
  /** primary (hero, résumé), project (`light`), secondary (the primary, quieter). */
  variant = 'primary',
  /** down (leads, the hero), right or up-right (trail), or none. */
  arrow = 'right',
  /** Extra attributes for the arrow's box: the hero's rail anchor. */
  arrowProps = null,
  /**
   * A project's light, over the scene: { hot, halo, vivid, deep, trail,
   * bloom }, the fill from the arrow's edge (hot, which is also the hot
   * spot's core, and halo, round it) to the far edge, and the light that
   * escapes the letters. Without it, the project lights with accentText.
   */
  light = null,
  /** The colour the label lights with, made legible (lib/ctaInk.js). */
  accentText = null,
  /** The type at rest, if not the warm ivory (a light backdrop's dark ink). */
  ink = null,
  /** Over a light backdrop: the light is laid on, with no pool, core or bloom. */
  onLight = false,
  /** A link to this URL; a plain click still runs `onClick` in place. */
  href = null,
  onClick = null,
  target,
  rel,
  /** A smaller, raised note after the label, part of its name: "PDF". */
  annotation = null,
  onEngageChange = null,
  className = '',
  style,
  ...rest
}, forwardedRef) => {
  const rootRef = useRef(null);
  const setRef = useCallback((node) => {
    rootRef.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }, [forwardedRef]);
  const onEngageChangeRef = useRef(onEngageChange);
  onEngageChangeRef.current = onEngageChange;
  useCtaMotion(rootRef, onEngageChangeRef);

  const kind = VARIANTS.has(variant) ? variant : 'primary';
  const direction = ARROWS.has(arrow) ? arrow : null;
  const leads = direction === 'down';
  const classes = [
    'cta',
    `cta--${kind}`,
    direction && `cta--arrow-${direction}`,
    leads && 'cta--lead',
    onLight && 'cta--on-light',
    annotation && 'cta--annotated',
    'type-cta',
    className,
  ].filter(Boolean).join(' ');

  // A project's light, or failing that its legible accent all the way across.
  const colours = {};
  FILL.forEach(([key, prop]) => {
    const value = light?.[key] ?? accentText;
    if (value) colours[prop] = value;
  });
  if (ink) colours['--cta-ink'] = ink;

  // A real space before the annotation, so the name reads "View Résumé PDF".
  const text = (
    <>
      {children}
      {annotation && <>{' '}<span className="cta__annotation">{annotation}</span></>}
    </>
  );

  // The light and the bloom draw the label as generated content (cta.css), so
  // the page holds its words once: not three more times for find-in-page,
  // copying or the prerendered HTML. A label that isn't plain text stays ink,
  // and only its arrow lights.
  const glowText = typeof children === 'string' || typeof children === 'number'
    ? `${children}${annotation ? ' ' : ''}`
    : null;
  const glowNote = typeof annotation === 'string' ? annotation : undefined;

  const arrowNode = direction && <CtaArrow direction={direction} {...arrowProps} />;

  const content = (
    <>
      {leads && arrowNode}
      <span className="cta__text">
        {glowText !== null && (
          <>
            <span className="cta__bloom-mask cta__bloom-mask--spill" aria-hidden="true">
              <span className="cta__bloom-box">
                <span className="cta__glow cta__glow--spill" data-text={glowText} data-annotation={glowNote} />
              </span>
            </span>
            <span className="cta__bloom-mask" aria-hidden="true">
              <span className="cta__bloom-box">
                <span className="cta__glow cta__glow--bloom" data-text={glowText} data-annotation={glowNote} />
              </span>
            </span>
          </>
        )}
        <span className="cta__label">{text}</span>
        {glowText !== null && (
          <span className="cta__glow cta__lit" aria-hidden="true" data-text={glowText} data-annotation={glowNote} />
        )}
      </span>
      {!leads && arrowNode}
    </>
  );

  const shared = {
    ...rest,
    ref: setRef,
    className: classes,
    style: Object.keys(colours).length ? { ...style, ...colours } : style,
  };

  if (href) {
    return (
      <a
        {...shared}
        href={href}
        target={target}
        rel={rel}
        onClick={onClick ? inPageLinkHandler(onClick) : undefined}
      >
        {content}
      </a>
    );
  }

  return (
    <button {...shared} type="button" onClick={onClick ?? undefined}>
      {content}
    </button>
  );
});

Cta.displayName = 'Cta';

export default Cta;
