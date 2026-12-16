// src/components/ui/Cta.jsx
//
// The portfolio's call to action: a line of display type over a lit line, no
// button chrome. The look and every tunable number are in styles/cta.css; this
// component builds the markup it expects and runs the two moving parts.
//
//   <a|button class="cta cta--{variant}">
//     [lead]                         something before the label (the hero's arrow)
//     <span class="cta__body">
//       <span class="cta__glow-text"> x3   the label again (generated content),
//                                         invisible, casting the light the label
//                                         gives off when engaged
//       <span class="cta__label">     the label (and its annotation): the name
//       <span class="cta__line">      the line, its moving light and the light
//                                         that light gives off
//
// Everything but the label is decorative and hidden from assistive technology.
//
// The line holds the colour, and its hottest point follows the mouse across
// the whole window, not just over the CTA: the mouse's x, projected onto the
// line and kept on it. Left of the CTA it sits under the first letter; across
// it, it trails the mouse; past it, it waits at the last letter. With no
// mouse (touch, or the mouse out of the window) it drifts home to the first
// letter. Engaged (a pointer that hovers, or keyboard focus), the colour moves
// into the type, on two clocks on purpose:
//
//   The type, at once, and the line it comes from. The line ignites (it flares
//   and the light it gives off swells), the type overexposes (past the accent
//   toward white) and settles into the accent, and three blurred copies of it
//   flare and settle (a burst, then a restrained glow): Web Animations from the
//   tokens, each started from wherever it is, so an interruption never jumps.
//   Once per engagement: moving about inside does nothing, and coming straight
//   back after leaving (--cta-burst-cooldown) brings the glow up without the
//   burst, so crossing CTAs doesn't flash.
//
//   The line, slowly. Its hottest point drifts after the mouse the way the
//   Work overview's energy line does (VerticalEnergyLine.jsx), with its two
//   time constants: control passes between rest and the mouse over
//   --cta-handoff-damping, and the light follows it over --cta-follow-damping.
//   Keyboard focus takes it to --cta-focus-position. One custom property on
//   the line, --cta-light-x, written from a requestAnimationFrame loop that
//   runs only while it is moving and the CTA is on screen: no React state,
//   nothing at rest. One window listener serves every CTA (sharedMouse).
//
// Touch never engages (a tap would leave it stuck lit); a press of any pointer
// sets cta--pressed for a brief flare, held long enough to be seen. Reduced
// motion: the colour changes and a restrained glow, no burst, and the light
// stays at rest.
//
// `onEngageChange` is there for the scene to listen to later (a fragment
// answering its project's CTA): called with true when a pointer enters or the
// control takes focus and false when they leave.

import React, { useCallback, useEffect, useRef } from 'react';

import { MQ_REDUCED_MOTION } from '../../config/breakpoints';
import { inPageLinkHandler } from '../../navigation/linkClick';

const VARIANTS = new Set(['primary', 'project', 'secondary']);
const GLOW_LAYERS = ['tight', 'medium', 'wide'];

// Fallbacks if the tokens can't be read (cta.css).
const DEFAULTS = {
  follow: 420, // --cta-follow-damping: the Work line's POINTER_FOLLOW_MS
  handoff: 520, // --cta-handoff-damping: its POINTER_HANDOFF_MS
  focusPosition: 0.5,
  attack: 80,
  decay: 370,
  glowExit: 320,
  cooldown: 600,
  spread: 1.06,
  sustain: { tight: 0.45, medium: 0.12, wide: 0.04 },
  overexpose: 40,
  overexposeSettle: 260,
  igniteScaleX: 2.6,
  igniteScaleY: 1.8,
  igniteBrightness: 1.9,
  igniteSettle: 420,
  lineExit: 700,
  textExit: 240,
};

// The animations this component starts, told apart from CSS transitions.
const OWN = 'cta-light';

// Settled: the loop stops.
const SETTLED_INFLUENCE = 0.002;
const SETTLED_PX = 0.1;
// Below this much control the light is home, as on the Work line.
const HOME_INFLUENCE = 0.01;
// The burst's fall from its peak: held a moment (the light opening out), then
// falling away quickly and easing into what it keeps.
const DECAY_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';
// The press flare shows for at least this long, so a quick tap is seen.
const PRESS_MIN_MS = 140;

const readNumber = (style, name, fallback) => {
  const value = parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
};

const readTokens = (root) => {
  const style = getComputedStyle(root);
  return {
    follow: Math.max(1, readNumber(style, '--cta-follow-damping', DEFAULTS.follow)),
    handoff: Math.max(1, readNumber(style, '--cta-handoff-damping', DEFAULTS.handoff)),
    focusPosition: readNumber(style, '--cta-focus-position', DEFAULTS.focusPosition),
    attack: readNumber(style, '--cta-glow-attack', DEFAULTS.attack),
    decay: readNumber(style, '--cta-glow-decay', DEFAULTS.decay),
    glowExit: readNumber(style, '--cta-glow-exit', DEFAULTS.glowExit),
    cooldown: readNumber(style, '--cta-burst-cooldown', DEFAULTS.cooldown),
    spread: readNumber(style, '--cta-glow-wide-spread', DEFAULTS.spread),
    overexpose: readNumber(style, '--cta-overexpose-accent', DEFAULTS.overexpose),
    overexposeSettle: readNumber(style, '--cta-overexpose-settle', DEFAULTS.overexposeSettle),
    igniteScaleX: readNumber(style, '--cta-ignite-scale-x', DEFAULTS.igniteScaleX),
    igniteScaleY: readNumber(style, '--cta-ignite-scale-y', DEFAULTS.igniteScaleY),
    igniteBrightness: readNumber(style, '--cta-ignite-brightness', DEFAULTS.igniteBrightness),
    igniteSettle: readNumber(style, '--cta-ignite-settle', DEFAULTS.igniteSettle),
    lineExit: readNumber(style, '--cta-line-exit-duration', DEFAULTS.lineExit),
    textExit: readNumber(style, '--cta-exit-duration', DEFAULTS.textExit),
    accentText: style.getPropertyValue('--cta-accent-text').trim(),
    ink: style.getPropertyValue('--cta-ink').trim(),
    emissionRest: readNumber(style, '--cta-emission-rest', 0.34),
    emissionActive: readNumber(style, '--cta-emission-active', 0.7),
    sustain: {
      tight: readNumber(style, '--cta-glow-sustain-tight', DEFAULTS.sustain.tight),
      medium: readNumber(style, '--cta-glow-sustain-medium', DEFAULTS.sustain.medium),
      wide: readNumber(style, '--cta-glow-sustain-wide', DEFAULTS.sustain.wide),
    },
  };
};

/**
 * The mouse's x anywhere in the window, for every CTA's line: one set of
 * window listeners however many CTAs there are, attached while any is
 * mounted. Touch is left out (a finger isn't a cursor to follow). Scrolling
 * moves the CTAs under a still mouse, so it notifies too.
 */
const sharedMouse = (() => {
  const state = { x: 0, inside: false };
  const subscribers = new Set();
  const notify = () => subscribers.forEach((callback) => callback());

  const onMove = (event) => {
    if (event.pointerType === 'touch') return;
    state.x = event.clientX;
    state.inside = true;
    notify();
  };
  // Out of the window (no element to go to), or the window put away.
  const onOut = (event) => {
    if (event.relatedTarget !== null || !state.inside) return;
    state.inside = false;
    notify();
  };
  const onBlur = () => {
    if (!state.inside) return;
    state.inside = false;
    notify();
  };

  return {
    state,
    subscribe(callback) {
      if (subscribers.size === 0) {
        window.addEventListener('pointermove', onMove, { passive: true });
        document.addEventListener('pointerout', onOut);
        window.addEventListener('blur', onBlur);
        window.addEventListener('scroll', notify, { capture: true, passive: true });
      }
      subscribers.add(callback);
      return () => {
        subscribers.delete(callback);
        if (subscribers.size > 0) return;
        window.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerout', onOut);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('scroll', notify, { capture: true });
      };
    },
  };
})();

/** The line's light and the type's glow: engagement, the burst, the drift. */
const useCtaLight = (rootRef, onEngageChangeRef) => {
  useEffect(() => {
    const root = rootRef.current;
    const line = root?.querySelector('.cta__line');
    if (!root || !line || typeof window === 'undefined') return undefined;
    const glows = GLOW_LAYERS.map((name) => [name, root.querySelector(`.cta__glow-text--${name}`)])
      .filter(([, node]) => node);
    const rule = root.querySelector('.cta__rule');
    const emission = root.querySelector('.cta__emission');
    const reducedMotionQuery = window.matchMedia?.(MQ_REDUCED_MOTION);
    const reducedMotion = () => Boolean(reducedMotionQuery?.matches);

    let tokens = readTokens(root);

    /* -- the line: Work's pointer follow, along x, from anywhere ---------- */

    const mouse = sharedMouse.state;
    let pointerInside = false; // over this CTA (lights the type)
    let focused = false;
    let onScreen = true;
    let influence = 0; // how much the pointer (or focus) has the light
    let current = 0; // where the light is chasing, px from the line's start
    let frame = 0;
    let lastTime = 0;
    let written = null;

    const write = (x) => {
      const value = `${x.toFixed(2)}px`;
      if (value === written) return;
      written = value;
      line.style.setProperty('--cta-light-x', value);
    };

    // Where the light is wanted, px from the line's start, kept on the line:
    // focus's place, else the mouse's x projected onto it.
    const target = () => {
      const rect = line.getBoundingClientRect();
      if (focused) return tokens.focusPosition * rect.width;
      return Math.min(rect.width, Math.max(0, mouse.x - rect.left));
    };

    // Rest is 0, the line's start, so the light is current x influence.
    const tick = (now) => {
      if (!onScreen) {
        frame = 0;
        lastTime = 0;
        return;
      }
      const delta = lastTime ? Math.min(250, now - lastTime) : 16;
      lastTime = now;
      const wants = focused || mouse.inside ? 1 : 0;
      const aim = wants ? target() : 0;

      influence += (wants - influence) * (1 - Math.exp(-delta / tokens.handoff));
      if (influence < HOME_INFLUENCE && !wants) current = 0;
      else current += (aim - current) * (1 - Math.exp(-delta / tokens.follow));

      const settledOff = !wants && influence < SETTLED_INFLUENCE;
      const settledOn = wants && 1 - influence < SETTLED_INFLUENCE && Math.abs(aim - current) < SETTLED_PX;
      if (settledOff || settledOn) {
        influence = wants;
        current = aim;
        write(current * influence);
        frame = 0;
        lastTime = 0;
        return;
      }
      write(current * influence);
      frame = requestAnimationFrame(tick);
    };

    const run = () => {
      if (frame || !onScreen || reducedMotion()) return;
      lastTime = 0;
      frame = requestAnimationFrame(tick);
    };

    const unsubscribe = sharedMouse.subscribe(run);
    // Off screen, its light waits where it was and catches up on return.
    const visibility = typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        run();
      });
    visibility?.observe(line);

    /* -- the type: lit, the burst and the settle ------------------------- */

    let lit = false;
    let releasedAt = -Infinity;

    // From wherever the element is now (its computed values for `props`),
    // replacing any animation of ours already on it. CSS transitions underneath
    // are left to run: ours sit over them while they play.
    const animateFrom = (element, props, keyframes, duration, options = {}) => {
      if (!element) return null;
      const style = getComputedStyle(element);
      const from = Object.fromEntries(props.map((prop) => [prop, style.getPropertyValue(prop)]));
      element.getAnimations().forEach((animation) => {
        if (animation.id === OWN) animation.cancel();
      });
      const animation = element.animate([from, ...keyframes], {
        duration: Math.max(1, duration),
        ...options,
      });
      animation.id = OWN;
      return animation;
    };

    const glowTo = (layer, keyframes, duration) => animateFrom(layer, ['opacity', 'transform'], keyframes, duration, { fill: 'forwards' });

    // The burst's other parts. The line ignites: it flares and the light it
    // gives off swells, settling as the type does. The type overexposes, past
    // the accent toward white, and settles into the accent (cta--lit's colour,
    // underneath, once it ends).
    const ignite = () => {
      const { attack, igniteScaleX, igniteScaleY, igniteBrightness, igniteSettle, emissionActive } = tokens;
      const lineTotal = attack + igniteSettle;
      const linePeak = attack / lineTotal;
      animateFrom(rule, ['filter'], [
        { filter: `brightness(${igniteBrightness})`, offset: linePeak, easing: DECAY_EASING },
        { filter: 'brightness(1)' },
      ], lineTotal);
      animateFrom(emission, ['opacity', 'transform'], [
        { opacity: 1, transform: `scale(${igniteScaleX}, ${igniteScaleY})`, offset: linePeak, easing: DECAY_EASING },
        { opacity: emissionActive, transform: 'scale(1)' },
      ], lineTotal);

      if (!tokens.accentText) return;
      const textTotal = attack + tokens.overexposeSettle;
      animateFrom(root, ['color'], [
        {
          color: `color-mix(in oklab, ${tokens.accentText} ${tokens.overexpose}%, white)`,
          offset: attack / textTotal,
          easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
        },
        { color: tokens.accentText },
      ], textTotal);
    };

    // Engagement over mid-burst: everything eases back from where it is.
    const extinguish = () => {
      if (tokens.ink) {
        animateFrom(root, ['color'], [{ color: tokens.ink }], reducedMotion() ? 1 : tokens.textExit, { easing: 'ease-out' });
      }
      animateFrom(rule, ['filter'], [{ filter: 'brightness(1)' }], reducedMotion() ? 1 : tokens.textExit);
      animateFrom(emission, ['opacity', 'transform'], [
        { opacity: tokens.emissionRest, transform: 'scale(1)' },
      ], reducedMotion() ? 1 : tokens.lineExit, { easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)' });
    };

    const lightUp = () => {
      if (lit) return;
      lit = true;
      tokens = readTokens(root);
      root.classList.add('cta--lit');
      onEngageChangeRef.current?.(true);

      const now = performance.now();
      const burst = !reducedMotion() && now - releasedAt > tokens.cooldown;
      const { attack, decay, sustain, spread } = tokens;
      const total = attack + decay;
      if (burst) ignite();
      glows.forEach(([name, layer]) => {
        if (!burst) {
          glowTo(layer, [{ opacity: sustain[name], transform: 'none' }], reducedMotion() ? 1 : attack);
          return;
        }
        // On at once, overexposed, then falling away to what it keeps. The
        // wide spill also opens out a little as it goes.
        const peak = attack / total;
        const grow = name === 'wide';
        glowTo(layer, [
          { opacity: 1, offset: peak, easing: DECAY_EASING, transform: 'none' },
          { opacity: sustain[name], transform: grow ? `scale(${spread})` : 'none' },
        ], total);
      });
    };

    const lightDown = () => {
      if (!lit) return;
      lit = false;
      releasedAt = performance.now();
      root.classList.remove('cta--lit');
      onEngageChangeRef.current?.(false);
      extinguish();
      glows.forEach(([, layer]) => {
        const fade = glowTo(layer, [{ opacity: 0, transform: 'none' }], reducedMotion() ? 1 : tokens.glowExit);
        // Gone: hand the layer back to its stylesheet (the press flare).
        fade.onfinish = () => fade.cancel();
      });
    };

    const engagedChanged = () => {
      if (pointerInside || focused) lightUp();
      else lightDown();
      run();
    };

    /* -- input ------------------------------------------------------------ */

    const onEnter = (event) => {
      if (event.pointerType === 'touch') return;
      tokens = readTokens(root);
      pointerInside = true;
      engagedChanged();
    };

    const onLeave = () => {
      if (!pointerInside) return;
      pointerInside = false;
      engagedChanged();
    };

    // Keyboard focus only (:focus-visible): a click focuses too, and the
    // pointer already has it.
    const onFocus = () => {
      if (!root.matches(':focus-visible')) return;
      focused = true;
      engagedChanged();
    };

    const onBlur = () => {
      if (!focused) return;
      focused = false;
      engagedChanged();
    };

    // Pressed, by any pointer. :active alone isn't enough: on touch, Chrome
    // holds it back while it decides whether the finger is scrolling, and
    // iOS Safari doesn't apply it at all without a touch listener.
    let pressedAt = 0;
    let releaseTimer = 0;
    const onDown = () => {
      window.clearTimeout(releaseTimer);
      pressedAt = performance.now();
      root.classList.add('cta--pressed');
    };
    const onUp = () => {
      if (!pressedAt) return;
      const held = performance.now() - pressedAt;
      pressedAt = 0;
      releaseTimer = window.setTimeout(
        () => root.classList.remove('cta--pressed'),
        Math.max(0, PRESS_MIN_MS - held),
      );
    };
    const onLeaveOrCancel = (event) => {
      onUp();
      onLeave(event);
    };

    root.addEventListener('pointerenter', onEnter);
    root.addEventListener('pointerleave', onLeaveOrCancel);
    root.addEventListener('pointercancel', onLeaveOrCancel);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('focus', onFocus);
    root.addEventListener('blur', onBlur);
    return () => {
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointerleave', onLeaveOrCancel);
      root.removeEventListener('pointercancel', onLeaveOrCancel);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('focus', onFocus);
      root.removeEventListener('blur', onBlur);
      window.clearTimeout(releaseTimer);
      unsubscribe();
      visibility?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      [...glows.map(([, layer]) => layer), rule, emission, root].forEach((element) => {
        element?.getAnimations().forEach((animation) => {
          if (animation.id === OWN) animation.cancel();
        });
      });
    };
  }, [rootRef, onEngageChangeRef]);
};

const Cta = React.forwardRef(({
  children,
  /** primary (electric blue), project (`accent`), secondary (primary, quieter). */
  variant = 'primary',
  /** The project's colour, full strength: the line, its light, the glow. */
  accent = null,
  /** What the type fills with when engaged, if not `accent` (made legible). */
  accentText = null,
  /** The type at rest, if not the warm ivory (a light backdrop's dark ink). */
  ink = null,
  /** Over a light backdrop: the light is laid on, not dodged, and not white. */
  onLight = false,
  /** A link to this URL; a plain click still runs `onClick` in place. */
  href = null,
  onClick = null,
  target,
  rel,
  /** Before the label, decorative (aria-hidden): the hero's arrow. */
  lead = null,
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
  useCtaLight(rootRef, onEngageChangeRef);

  const kind = VARIANTS.has(variant) ? variant : 'primary';
  const classes = [
    'cta',
    `cta--${kind}`,
    onLight && 'cta--on-light',
    className,
  ].filter(Boolean).join(' ');

  const colours = {
    ...(accent && { '--cta-accent': accent }),
    ...(accentText && { '--cta-accent-text': accentText }),
    ...(ink && { '--cta-ink': ink }),
  };

  // A real space before the annotation, so the name reads "View Résumé PDF".
  const text = (
    <>
      {children}
      {annotation && <>{' '}<span className="cta__annotation">{annotation}</span></>}
    </>
  );

  // The glow's copies draw the label as generated content (cta.css), so the
  // page holds its words once: not three more times for find-in-page, copying
  // or the prerendered HTML. A label that isn't plain text has no glow.
  const glowText = typeof children === 'string' || typeof children === 'number'
    ? `${children}${annotation ? ' ' : ''}`
    : null;
  const glowNote = typeof annotation === 'string' ? annotation : undefined;

  const content = (
    <>
      {lead && <span className="cta__lead" aria-hidden="true">{lead}</span>}
      <span className="cta__body">
        {glowText !== null && GLOW_LAYERS.map((name) => (
          <span
            key={name}
            className={`cta__glow-text cta__glow-text--${name} type-cta`}
            aria-hidden="true"
            data-text={glowText}
            data-annotation={glowNote}
          />
        ))}
        <span className="cta__label type-cta">{text}</span>
        <span className="cta__line" aria-hidden="true">
          <span className="cta__rule"><span className="cta__heat" /></span>
          <span className="cta__emission" />
        </span>
      </span>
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
