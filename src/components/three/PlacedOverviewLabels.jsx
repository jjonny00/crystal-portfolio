// src/components/three/PlacedOverviewLabels.jsx
//
// The overview's labels when the layout places them beside their fragments
// (`overviewLabels.mode: 'placed'`): each project's title and descriptor on one
// of two rails, with a short connector to a glowing dot on its fragment.
//
// Plain DOM: the labels are the links (to each project's URL) that screen
// readers and keyboards use, and the rects OverviewTouchPicker hit-tests on
// touch. They do not follow the fragments' idle drift; FacetLabels measures the
// fragments once as the labels come up (and again on resize) and hands the
// points in, so labels and lines sit still.
//
// Every connector is drawn the same way (overviewLabelPlacement.connectorRoute):
// a level run out of the title's inner edge, one rounded right-angle corner,
// and straight into the dot. The only per-project choice is where the dot sits.

import React, { useLayoutEffect, useRef, useState } from 'react';
import Headline from '../ui/Headline';
import { inPageLinkHandler } from '../../navigation/linkClick';
import { projectPath } from '../../navigation/routes';
import { OVERVIEW_TITLE_INK, connectorColor, connectorRoute, liftColor } from './overviewLabelPlacement';
import { MARK_GLOW, MARK_OUTLINE } from '../facetMap/facetMapData';

// The least room kept between a label and the screen's right edge: where the
// nav's last link ends.
const EDGE_CLEARANCE_PX = 16;

// How far round a connector's dot its glow is drawn: past where the widest
// halo (25px blur) fades out.
const DOT_GLOW_REACH_PX = 48;

// Holding the line over bright artwork (Flying Axes' red, Forest Giant's
// coral, GE's light sky) as well as dark: a dark glow under it, not an edge. A
// stroke this much wider than the line, blurred, so the shade falls off softly
// either side.
const SHADE_EXTRA_PX = 3;
const SHADE_OPACITY = 0.1;
const SHADE_BLUR_PX = 4.6; // standard deviation
// Room round the line for the blur, past where it fades out.
const SHADE_REACH_PX = 10;
// The dot's own dark glow, close round it (inside its coloured halos).
// Spread a little past the dot first, so the shade shows round it rather than
// hiding under it.
const DOT_SHADE = { spreadPx: 0.25, blurPx: 0.5, opacity: 0.45 };
// The dot at the fragment, lifted toward white past the line's own colour so
// the end reads brighter than the run.
const DOT_LIFT = 0.35;

const PlacedLabel = ({
  project,
  point,
  item,
  config,
  railLeft,
  maxRight,
  revealed,
  revealDelayMs,
  fadeMs,
  active,
  onHover,
  onClick,
  liRef,
}) => {
  const runtimeKey = project.facetKey || project.id;
  const side = item.side === 'right' ? 'right' : 'left';
  const titleRef = useRef(null);
  const nodeRef = useRef(null);
  const pathRef = useRef(null);
  const [box, setBox] = useState(null);
  const [pathLength, setPathLength] = useState(0);

  // The label's own size and its title's, for the right-edge clamp and the
  // connector. Watched, since the webfont arriving changes both.
  useLayoutEffect(() => {
    const node = nodeRef.current;
    // The headline itself (inline-block), not its block wrapper, which spans
    // the whole label.
    const title = titleRef.current?.firstElementChild;
    if (!node || !title) return undefined;
    const measure = () => {
      setBox((previous) => {
        const next = {
          width: node.offsetWidth,
          height: node.offsetHeight,
          titleLeft: title.offsetLeft,
          titleWidth: title.offsetWidth,
          titleMiddle: title.offsetTop + title.offsetHeight / 2,
        };
        const same = previous
          && Object.keys(next).every((key) => Math.abs(previous[key] - next[key]) < 0.5);
        return same ? previous : next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(title);
    return () => observer.disconnect();
  }, []);

  // Right-aligned (`rightAlign`), a right-rail label hangs from its right edge,
  // set `edgeMargin` in from the screen's right edge, mirroring the left rail.
  const alignRight = side === 'right' && config.rightAlign;
  let left = railLeft;
  if (box) {
    left = alignRight
      ? Math.min(maxRight - config.edgeMargin + (item.dx || 0), maxRight - EDGE_CLEARANCE_PX) - box.width
      : Math.min(railLeft + (item.dx || 0), maxRight - box.width - EDGE_CLEARANCE_PX);
  }
  const centreY = point ? point.y + (item.dy || 0) : 0;
  const top = box ? centreY - box.height / 2 : centreY;
  const placed = Boolean(box && point);

  // The connector, in the label's own coordinates (its top-left is 0,0).
  let connector = null;
  if (placed) {
    const [dotX, dotY] = item.dot || [0, 0];
    const end = { x: point.x + dotX - left, y: point.y + dotY - top };
    connector = { end, ...connectorRoute(box, side, end, config, item.exit) };
  }

  useLayoutEffect(() => {
    if (pathRef.current) setPathLength(pathRef.current.getTotalLength());
  }, [connector?.d]);

  const color = connectorColor(project, config);
  const dotColor = liftColor(color, DOT_LIFT);
  const gradientId = `overview-connector-${runtimeKey}`;
  const glowId = `overview-connector-glow-${runtimeKey}`;
  const shadeId = `overview-connector-shade-${runtimeKey}`;

  return (
    <li
      ref={(el) => {
        nodeRef.current = el;
        liRef?.(el);
      }}
      className={`facet-label-optimized placed-label${revealed ? ' is-revealed' : ''}`}
      // Read by OverviewTouchPicker (and the rail, on desktop) for this
      // label's bounds.
      data-rail-project={runtimeKey}
      onPointerEnter={() => onHover?.(runtimeKey, true)}
      onPointerLeave={() => onHover?.(runtimeKey, false)}
      style={{
        left,
        top,
        textAlign: alignRight ? 'right' : 'left',
        // Mounted (so its fade runs) but hidden until both it and its fragment
        // have been measured, so it never shows a frame in the wrong place.
        visibility: placed ? 'visible' : 'hidden',
        opacity: revealed ? 1 : 0,
        transition: `opacity ${fadeMs}ms ease ${revealed ? revealDelayMs : 0}ms`,
        '--headline-ink': active ? project.headlineColor : OVERVIEW_TITLE_INK,
        '--connector-delay': `${revealDelayMs + 250}ms`,
      }}
    >
      {/* Under the type, so a line that runs past a descriptor never covers it. */}
      {connector && (
        <svg className="placed-connector" aria-hidden="true" width="1" height="1">
          <defs>
            {/* A little lighter at the label, full at the fragment. */}
            <linearGradient
              id={gradientId}
              gradientUnits="userSpaceOnUse"
              x1={connector.start.x}
              y1={connector.start.y}
              x2={connector.end.x}
              y2={connector.end.y}
            >
              <stop offset="0" stopColor={color} stopOpacity="0.8" />
              <stop offset="1" stopColor={color} stopOpacity="1" />
            </linearGradient>
            {/* The line's dark glow: the under-stroke blurred. In user space,
                round the line's ends (its one turn stays between them), since
                a 1px svg gives the filter no box of its own. */}
            <filter
              id={shadeId}
              filterUnits="userSpaceOnUse"
              x={Math.min(connector.start.x, connector.end.x) - SHADE_REACH_PX}
              y={Math.min(connector.start.y, connector.end.y) - SHADE_REACH_PX}
              width={Math.abs(connector.end.x - connector.start.x) + SHADE_REACH_PX * 2}
              height={Math.abs(connector.end.y - connector.start.y) + SHADE_REACH_PX * 2}
            >
              <feGaussianBlur stdDeviation={SHADE_BLUR_PX} />
            </filter>
            {/* The facet map's mark: two soft halos in the dot's own colour
                under it, and a close dark one between them and the dot. In
                user space, around the dot, so the wide halo has room on a 1px
                svg. */}
            <filter
              id={glowId}
              filterUnits="userSpaceOnUse"
              x={connector.end.x - DOT_GLOW_REACH_PX}
              y={connector.end.y - DOT_GLOW_REACH_PX}
              width={DOT_GLOW_REACH_PX * 2}
              height={DOT_GLOW_REACH_PX * 2}
              colorInterpolationFilters="sRGB"
            >
              {MARK_GLOW.map(({ blurPx, opacity }, index) => (
                <React.Fragment key={blurPx}>
                  <feFlood floodColor={color} floodOpacity={opacity} result={`flood${index}`} />
                  <feComposite in={`flood${index}`} in2="SourceAlpha" operator="in" result={`shape${index}`} />
                  {/* A box-shadow's blur is about two standard deviations. */}
                  <feGaussianBlur in={`shape${index}`} stdDeviation={blurPx / 2} result={`glow${index}`} />
                </React.Fragment>
              ))}
              <feFlood floodColor={MARK_OUTLINE} floodOpacity={DOT_SHADE.opacity} result="shadeFlood" />
              <feComposite in="shadeFlood" in2="SourceAlpha" operator="in" result="shadeShape" />
              <feMorphology in="shadeShape" operator="dilate" radius={DOT_SHADE.spreadPx} result="shadeSpread" />
              <feGaussianBlur in="shadeSpread" stdDeviation={DOT_SHADE.blurPx} result="shade" />
              <feMerge>
                {[...MARK_GLOW.keys()].reverse().map((index) => <feMergeNode key={index} in={`glow${index}`} />)}
                <feMergeNode in="shade" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {/* The dark glow under it: same path, same draw-in, blurred. */}
          <path
            className="placed-connector-line placed-connector-under"
            d={connector.d}
            stroke={MARK_OUTLINE}
            strokeOpacity={SHADE_OPACITY}
            strokeWidth={config.connectorWidth + SHADE_EXTRA_PX}
            filter={`url(#${shadeId})`}
            style={{ '--connector-length': `${pathLength}px` }}
          />
          <path
            ref={pathRef}
            className="placed-connector-line"
            d={connector.d}
            stroke={`url(#${gradientId})`}
            strokeWidth={config.connectorWidth}
            style={{ '--connector-length': `${pathLength}px` }}
          />
          {/* No rim: its dark glow (in the filter) sets it off instead. */}
          <circle
            className="placed-connector-dot"
            cx={connector.end.x}
            cy={connector.end.y}
            r="2.75"
            fill={dotColor}
            filter={`url(#${glowId})`}
          />
        </svg>
      )}

      <a href={projectPath(runtimeKey)} onClick={inPageLinkHandler(onClick)}>
        <div ref={titleRef} data-facet-key={runtimeKey} className="placed-label-title">
          <Headline as="p" className="type-headline-xs label-title" style={{ margin: 0 }}>
            {project.shortLabel || project.label}
          </Headline>
        </div>
        <p className="type-subhead-xs label-description">{project.shortTagline || project.tagline}</p>
      </a>
    </li>
  );
};

/**
 * @param {object} props
 * @param {Record<string, {x: number, y: number}>|null} props.points  each fragment's
 *   point, in viewport px, keyed like the projects
 * @param {{ left: number, width: number }} props.canvas  the canvas's left edge and
 *   width in viewport px, which the rails are measured across
 */
const PlacedOverviewLabels = React.forwardRef(function PlacedOverviewLabels({
  projects,
  points,
  config,
  canvas,
  visible,
  fadeMs,
  staggerMs,
  activeKey,
  interactive,
  onHover,
  onSelect,
  labelRef,
  onTransitionEnd,
}, ref) {
  const rails = {
    left: canvas.left + config.edgeMargin,
    right: canvas.left + canvas.width * config.rightColumn,
  };
  const maxRight = canvas.left + canvas.width;

  return (
    <ul
      ref={ref}
      onTransitionEnd={onTransitionEnd}
      className="placed-labels"
      aria-label="Selected work"
      data-rail-list
      style={{
        opacity: visible ? 1 : 0,
        transition: `opacity ${fadeMs}ms`,
        // Mouse only; on touch the labels stay inert so a swipe that starts on
        // one still scrolls, and OverviewTouchPicker resolves taps by rect.
        pointerEvents: interactive && visible ? 'auto' : 'none',
      }}
    >
      {projects.map((project, index) => {
        const runtimeKey = project.facetKey || project.id;
        const point = points?.[runtimeKey] || null;
        const item = config.items?.[runtimeKey] || {};
        return (
          <PlacedLabel
            key={runtimeKey}
            project={project}
            point={point}
            item={item}
            config={config}
            railLeft={item.side === 'right' ? rails.right : rails.left}
            maxRight={maxRight}
            revealed={visible}
            revealDelayMs={index * staggerMs}
            fadeMs={fadeMs}
            active={activeKey === runtimeKey}
            onHover={onHover}
            onClick={() => onSelect(runtimeKey)}
            liRef={(el) => labelRef?.(runtimeKey, el)}
          />
        );
      })}
    </ul>
  );
});

export default PlacedOverviewLabels;
