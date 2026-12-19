// src/caseStudies/system/diagram.jsx
//
// Small primitives for the process diagrams a case study draws in live SVG
// (FundSeeder's decision flow, Flying Axes' venues): boxes with live type,
// orthogonal connectors with rounded bends, and arrowheads, so every diagram
// shares one vocabulary of line weights, corners and heads. Styling is in
// caseStudy.css (.cs-diagram__*) and follows the section's tone, so the same
// drawing works on any palette.
//
// Geometry is in the SVG's user units. Each diagram is drawn at about the size
// it is shown (its viewBox width close to the width it gets), so a unit is
// about a CSS pixel and the type classes it uses land near their real sizes.
//
// Connectors:
//   - `points` is an orthogonal polyline; its last point is the arrow's TIP,
//     placed on the destination's outer edge (see `edge`). The line stops at
//     the head's base, so no stroke runs under or past the head.
//   - Bends are rounded (BEND_RADIUS). Keep at least MIN_SHAFT of straight line
//     between the last bend and the head's base, as well as the head itself:
//     `assertShaft` checks it in development.
//   - Dashed connectors space their dashes so the line both starts and ends on
//     a dash, and the last dash meets the head.

import React from 'react';
import { createLogger } from '../../utils/logger';

const log = createLogger('diagram');

/** Arrowhead length and width, in user units. */
export const HEAD = { length: 9, width: 9 };
/** Corner radius where a connector bends. */
export const BEND_RADIUS = 6;
/** Straight line wanted between the last bend and the head's base. */
export const MIN_SHAFT = 16;
/** Box outline width; a tip stops on its outer edge (see `edge`). */
export const OUTLINE = 1.5;
const DASH = 6;
const GAP = 5;

/** A coordinate on a box's outer edge, for an arrow arriving at it. */
export const edge = (value, direction) => value + (direction < 0 ? -1 : 1) * (OUTLINE / 2);

const sign = (value) => (value > 0 ? 1 : value < 0 ? -1 : 0);

/**
 * An orthogonal polyline with rounded bends: its SVG path and its length.
 * Consecutive points must share an x or a y.
 */
const distance = (a, b) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);

export const orthogonalPath = (points, radius = BEND_RADIUS) => {
  if (points.length < 2) return { d: '', length: 0 };
  let d = `M${points[0][0]} ${points[0][1]}`;
  let length = 0;
  let current = points[0];

  for (let index = 1; index < points.length; index += 1) {
    const corner = points[index];
    const next = points[index + 1];
    if (!next) {
      d += ` L${corner[0]} ${corner[1]}`;
      length += distance(current, corner);
      break;
    }
    const previous = points[index - 1];
    const r = Math.min(radius, distance(previous, corner) / 2, distance(corner, next) / 2);
    const inDir = [sign(corner[0] - previous[0]), sign(corner[1] - previous[1])];
    const outDir = [sign(next[0] - corner[0]), sign(next[1] - corner[1])];
    // Stop short of the corner, then turn through a quarter circle.
    const into = [corner[0] - inDir[0] * r, corner[1] - inDir[1] * r];
    const out = [corner[0] + outDir[0] * r, corner[1] + outDir[1] * r];
    // Turning right on screen (y down) is a clockwise sweep.
    const sweep = inDir[0] * outDir[1] - inDir[1] * outDir[0] > 0 ? 1 : 0;
    d += ` L${into[0]} ${into[1]} A${r} ${r} 0 0 ${sweep} ${out[0]} ${out[1]}`;
    length += distance(current, into) + (Math.PI * r) / 2;
    current = out;
  }
  return { d, length };
};

/** Dash and gap lengths that start and end a run of `length` on a dash. */
const dashPattern = (length) => {
  if (length <= DASH) return `${length} 0`;
  const count = Math.max(2, Math.round((length + GAP) / (DASH + GAP)));
  const gap = (length - count * DASH) / (count - 1);
  return gap > 1 ? `${DASH} ${gap.toFixed(3)}` : `${DASH} ${GAP}`;
};

const headPath = (tip, from) => {
  const dx = sign(tip[0] - from[0]);
  const dy = sign(tip[1] - from[1]);
  const base = [tip[0] - dx * HEAD.length, tip[1] - dy * HEAD.length];
  const half = HEAD.width / 2;
  return `M${tip[0]} ${tip[1]} L${base[0] - dy * half} ${base[1] + dx * half} L${base[0] + dy * half} ${base[1] - dx * half} Z`;
};

/** In development, warns when a connector's last straight run is too short. */
const assertShaft = (points, arrow) => {
  if (!import.meta.env.DEV || points.length < 2) return;
  const tip = points[points.length - 1];
  const prev = points[points.length - 2];
  const run = Math.abs(tip[0] - prev[0]) + Math.abs(tip[1] - prev[1]);
  const bent = points.length > 2 ? BEND_RADIUS : 0;
  const shaft = run - bent - (arrow ? HEAD.length : 0);
  if (arrow && shaft < MIN_SHAFT) {
    log.warn(`connector ending at ${tip.join(',')} has a ${shaft}-unit shaft`);
  }
};

/** A connector along `points`, solid or dashed, with or without a head. */
export const Connector = ({ points, dashed = false, arrow = true, className = '' }) => {
  assertShaft(points, arrow);
  const tip = points[points.length - 1];
  const from = points[points.length - 2];
  const linePoints = arrow
    ? [
        ...points.slice(0, -1),
        [tip[0] - sign(tip[0] - from[0]) * HEAD.length, tip[1] - sign(tip[1] - from[1]) * HEAD.length],
      ]
    : points;
  const { d, length } = orthogonalPath(linePoints);

  return (
    <g className={`cs-diagram__connector ${dashed ? 'cs-diagram__connector--dashed' : ''} ${className}`.trim()}>
      <path className="cs-diagram__line" d={d} strokeDasharray={dashed ? dashPattern(length) : undefined} />
      {arrow && <path className="cs-diagram__head" d={headPath(tip, from)} />}
    </g>
  );
};

/** Lines of live text, one baseline apart. */
export const TextLines = ({ x, y, lines, step = 22, anchor = 'start', className = 'type-caption' }) =>
  lines.map((line, index) => (
    <text
      key={`${index}-${line}`}
      x={x}
      y={y + index * step}
      textAnchor={anchor}
      className={`${className} cs-diagram__text`}
    >
      {line}
    </text>
  ));

/** A box: an outlined, softly rounded rectangle. */
export const Box = ({ x, y, width, height, radius = 8, variant = 'node', className = '' }) => (
  <rect
    className={`cs-diagram__box cs-diagram__box--${variant} ${className}`.trim()}
    x={x}
    y={y}
    width={width}
    height={height}
    rx={radius}
  />
);
