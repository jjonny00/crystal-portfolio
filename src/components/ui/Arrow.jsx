// src/components/ui/Arrow.jsx
//
// The site's arrow: straight strokes with square ends and an open chevron
// head, turned to point any way. Drawn in the text's
// colour (currentColor) and sized by its container (CSS), so one shape serves
// a 16px link and a headline alike, its strokes in proportion.
//
// The calls to action draw the same arrow in two pieces, so it can extend
// (CtaArrow below).

import React from 'react';

// The hero arrow's path, pointing down, in its 19 x 21 box.
const DOWN_PATH = 'M1.0625 10.3394L10.5601 19.8388M17.9413 10.3395L8.44279 19.838M9.50194 0V19';

// Turned about the middle of a square box, so it fits pointing any way.
// 'up-right' is the ↗ of a link that leads on to another page.
const ROTATION = { down: 0, left: 90, up: 180, right: -90, 'up-right': -135 };

const Arrow = ({ direction = 'right', className, style }) => (
  <svg
    className={className}
    style={style}
    viewBox="-1 -0.5 21 21"
    fill="none"
    overflow="visible"
    aria-hidden="true"
    focusable="false"
  >
    <path
      d={DOWN_PATH}
      transform={`rotate(${ROTATION[direction] ?? 0} 9.5 10)`}
      stroke="currentColor"
      strokeWidth="3"
    />
  </svg>
);

export default Arrow;

// DOWN_PATH's chevron, turned to point right: x along the arrow, y across it,
// the tip at x 19.84. Its box starts at x 9, where the shaft runs under it.
const RIGHT_CHEVRON_PATH = 'M10.3394 -8.4375L19.8388 1.0601M10.3395 8.4413L19.838 -1.0572';

/**
 * The calls to action's arrow (Cta.jsx, cta.css): DOWN_PATH split into its
 * shaft, a box from the tail, and its chevron, so the chevron can move along
 * the arrow while the shaft lengthens by the same amount and the tail stays
 * put. Drawn pointing right; cta.css turns the whole for ↓ and ↗, and places
 * and moves the pieces in units of the 21-long arrow.
 */
export const CtaArrow = ({ direction = 'right', className = '', ...rest }) => (
  <span
    className={`cta__arrow cta__arrow--${direction} ${className}`.trim()}
    aria-hidden="true"
    {...rest}
  >
    <span className="cta__shaft" />
    <svg className="cta__head" viewBox="9 -9.5 12 19" fill="none" focusable="false">
      <path d={RIGHT_CHEVRON_PATH} stroke="currentColor" strokeWidth="3" />
    </svg>
  </span>
);
