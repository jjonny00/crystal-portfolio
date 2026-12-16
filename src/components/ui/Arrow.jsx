// src/components/ui/Arrow.jsx
//
// The site's arrow: straight strokes with square ends and an open chevron
// head, turned to point any way. Drawn in the text's
// colour (currentColor) and sized by its container (CSS), so one shape serves
// a 16px link and a headline alike, its strokes in proportion.
//
// The hero CTA's arrow is the taller CtaDownArrow below: a longer stem, so it
// stands as tall as the label beside it and its point reaches the label's line.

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

// The hero CTA's arrow (HeroSection, and Simple view's hero): a long stem and
// an open chevron, 2:3, sized by its container. Its stem is its centre, which
// is where the hero's vertical line runs down from it.
export const CtaDownArrow = ({ className }) => (
  <svg
    className={className}
    viewBox="0 0 24 36"
    fill="none"
    preserveAspectRatio="xMidYMax meet"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M12 0V34.6M2.6 25.2L12 34.6L21.4 25.2" stroke="currentColor" strokeWidth="3" />
  </svg>
);
