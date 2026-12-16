// src/components/ui/Cta.jsx
//
// The portfolio's call to action: a line of display type over a lit line, no
// button chrome. The look, the tokens and the lit states are in styles/cta.css;
// this component builds the markup they expect and moves the light.
//
//   <a|button class="cta cta--{variant}">
//     [lead]                       something before the label (the hero's arrow)
//     <span class="cta__body">
//       <span class="cta__label type-cta">Label <span>annotation</span></span>
//       <span class="cta__line">    the line, its extension, the light, the particle
//
// The line and everything on it are decorative and hidden from assistive
// technology; the label (and its annotation) is the accessible name.
//
// The light. A small particle and the white peak of a gradient sit on the line
// where it becomes its extension. A pointer over the CTA draws them along the
// line to the point under it, easing with a little inertia (the Work overview's
// energy line follows the pointer the same way, VerticalEnergyLine.jsx), and
// lets them ease back when it leaves. That is one custom property on the root,
// --cta-light-dx (how far left of its resting place the light is, in px),
// written from a requestAnimationFrame loop that runs only while the light is
// moving and stops once it has settled: no React state, no loop at rest.
// Brightness (hover, focus, press) is CSS, the press flagged by a class
// (cta--pressed) this sets for any pointer, since :active is unreliable on
// touch. Touch, keyboard focus and reduced motion never move the light; they
// only brighten it.
//
// `onEngageChange` is there for the scene to listen to later (a fragment
// answering its project's CTA). It is called with true when a pointer enters or
// the control takes focus and false when they leave, and nothing is attached
// unless it is passed.

import React, { useCallback, useEffect, useRef } from 'react';

import { MQ_REDUCED_MOTION } from '../../config/breakpoints';
import { inPageLinkHandler } from '../../navigation/linkClick';

const VARIANTS = new Set(['primary', 'project', 'secondary']);

// If the tokens can't be read (cta.css: --cta-follow-damping, --cta-return-damping).
const FOLLOW_MS = 130;
const RETURN_MS = 120;
// Within this of its target the light is settled and the loop stops.
const SETTLED_PX = 0.15;
// The press flare (cta--pressed) shows for at least this long, so a quick tap
// is seen.
const PRESS_MIN_MS = 140;

const readMs = (element, name, fallback) => {
  const value = parseFloat(getComputedStyle(element).getPropertyValue(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

/** Draws the light along the line toward the pointer, and back to rest. */
const useFollowingLight = (rootRef) => {
  useEffect(() => {
    const root = rootRef.current;
    const line = root?.querySelector('.cta__line');
    if (!root || !line || typeof window === 'undefined') return undefined;
    const reducedMotion = window.matchMedia?.(MQ_REDUCED_MOTION);

    let current = 0; // px from rest; 0 at the line's end, negative leftward
    let target = 0;
    let following = false;
    let followMs = FOLLOW_MS;
    let returnMs = RETURN_MS;
    let frame = 0;
    let lastTime = 0;

    const write = () => root.style.setProperty('--cta-light-dx', `${current.toFixed(2)}px`);

    // Time constants rather than per-frame factors, so it feels the same at
    // any frame rate, slow frames included (an exponential ease can't
    // overshoot however long the step).
    const tick = (now) => {
      const delta = lastTime ? Math.min(250, now - lastTime) : 16;
      lastTime = now;
      current += (target - current) * (1 - Math.exp(-delta / (following ? followMs : returnMs)));
      if (Math.abs(target - current) < SETTLED_PX) {
        current = target;
        write();
        frame = 0;
        lastTime = 0;
        return;
      }
      write();
      frame = requestAnimationFrame(tick);
    };

    const run = () => {
      if (frame) return;
      lastTime = 0;
      frame = requestAnimationFrame(tick);
    };

    // The pointer projected onto the line, kept on it.
    const aimAt = (clientX) => {
      const rect = line.getBoundingClientRect();
      const x = Math.min(rect.width, Math.max(0, clientX - rect.left));
      target = x - rect.width;
    };

    const onEnter = (event) => {
      if (event.pointerType === 'touch' || reducedMotion?.matches) return;
      following = true;
      followMs = readMs(root, '--cta-follow-damping', FOLLOW_MS);
      returnMs = readMs(root, '--cta-return-damping', RETURN_MS);
      aimAt(event.clientX);
      run();
    };

    const onMove = (event) => {
      if (!following) return;
      aimAt(event.clientX);
      run();
    };

    // Back to rest from wherever it is: a quick re-entry picks it up mid-way.
    const onLeave = () => {
      if (!following) return;
      following = false;
      target = 0;
      run();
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
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeaveOrCancel);
    root.addEventListener('pointercancel', onLeaveOrCancel);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    return () => {
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeaveOrCancel);
      root.removeEventListener('pointercancel', onLeaveOrCancel);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      window.clearTimeout(releaseTimer);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [rootRef]);
};

const Cta = React.forwardRef(({
  children,
  /** primary (ivory and electric blue), project (`accent`), secondary (quieter ivory). */
  variant = 'primary',
  /** The type's colour, for the project variant: the line and light follow it. */
  accent = null,
  /** What the type brightens to when lit, with `accent`; else the variant's. */
  highlight = null,
  /** A link to this URL; a plain click still runs `onClick` in place. */
  href = null,
  onClick = null,
  target,
  rel,
  /** Before the label, decorative (aria-hidden): the hero's arrow. */
  lead = null,
  /** A smaller, raised note after the label, part of its name: "PDF". */
  annotation = null,
  /** Run the line's extension to the edge of the nearest inline-size container. */
  extendToEdge = false,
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
  useFollowingLight(rootRef);

  const kind = VARIANTS.has(variant) ? variant : 'primary';
  const classes = [
    'cta',
    `cta--${kind}`,
    extendToEdge && 'cta--to-edge',
    className,
  ].filter(Boolean).join(' ');

  const engage = onEngageChange
    ? {
      onPointerEnter: (event) => { if (event.pointerType !== 'touch') onEngageChange(true); },
      onPointerLeave: () => onEngageChange(false),
      onFocus: () => onEngageChange(true),
      onBlur: () => onEngageChange(false),
    }
    : null;

  const content = (
    <>
      {lead && <span className="cta__lead" aria-hidden="true">{lead}</span>}
      <span className="cta__body">
        <span className="cta__label type-cta">
          {children}
          {/* A real space before it, so the name reads "View Résumé PDF". */}
          {annotation && <>{' '}<span className="cta__annotation">{annotation}</span></>}
        </span>
        <span className="cta__line" aria-hidden="true">
          <span className="cta__solid"><span className="cta__light" /></span>
          <span className="cta__tail"><span className="cta__light" /></span>
          <span className="cta__particle">
            <span className="cta__bloom" />
            <span className="cta__reflection" />
            <span className="cta__core" />
          </span>
        </span>
      </span>
    </>
  );

  const shared = {
    ...rest,
    ...engage,
    ref: setRef,
    className: classes,
    style: accent || highlight
      ? {
        ...style,
        ...(accent && { '--cta-ink': accent }),
        ...(highlight && { '--cta-ink-hi': highlight }),
      }
      : style,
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
