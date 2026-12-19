// src/caseStudies/fundseeder/StrategyPaths.jsx
//
// "What happens when a trader adds a strategy", the decision flow beside "One
// Strategy Enters Two Systems". Both branches begin at submission:
// Competition ranks the strategy and ends there; Signal review starts at once,
// whatever the rank. A rank can prompt a closer look (the one dashed line,
// from Competition into review). Only review goes on, to the reviewers'
// decision and then S tier. There is no line from Competition to S.
//
// Live SVG with live type, drawn twice from the same content: a wide
// arrangement for the column beside the copy (and the stacked tablet layout),
// a narrow one for phones, switched on the figure's own width (fundseeder.css)
// rather than the screen's. Each is drawn at about the size it is shown, so
// labels stay at caption size instead of shrinking with the drawing. The lines,
// boxes and heads are the shared diagram primitives (system/diagram.jsx);
// every arrow has a straight run of at least MIN_SHAFT before its head.
//
// The drawings are hidden from assistive tech; the figure's caption names it
// and a description beside it says what the drawing shows.

import React, { useId } from 'react';
import { Box, Connector, TextLines, edge } from '../system/diagram';
import './fundseeder.css';

const LINE = 22; // one caption line to the next
const ITEM = 26; // one item to the next, where an item has wrapped

/** The baselines of a box's items, each item a list of lines. */
const itemLines = (items, top) => {
  const lines = [];
  let y = top;
  items.forEach((item) => {
    item.forEach((line, index) => {
      lines.push({ line, y: y + index * LINE });
    });
    y += (item.length - 1) * LINE + ITEM;
  });
  return lines;
};

const Node = ({ x, y, width, height, title, items = [], lines = null, pad = 18 }) => (
  <>
    <Box x={x} y={y} width={width} height={height} />
    {title && (
      <text className="type-subhead-sm cs-diagram__text" x={x + pad} y={y + 30}>
        {title}
      </text>
    )}
    {lines
      ? <TextLines x={x + pad} y={y + 30} lines={lines} step={LINE} />
      : itemLines(items, y + 56).map(({ line, y: baseline }) => (
          <text key={line} className="type-caption cs-diagram__text" x={x + pad} y={baseline}>
            {line}
          </text>
        ))}
  </>
);

const Start = ({ x, y, width, label }) => (
  <>
    <Box x={x} y={y} width={width} height={46} radius={23} />
    <text className="type-subhead-sm cs-diagram__text" x={x + width / 2} y={y + 28.5} textAnchor="middle">
      {label}
    </text>
  </>
);

const Outcome = ({ cx, cy, mark, label, labelAt }) => (
  <>
    <circle className="cs-diagram__mark" cx={cx} cy={cy} r={28} />
    <text className="type-headline-xs cs-diagram__mark-letter" x={cx} y={cy + 8.5} textAnchor="middle">
      {mark}
    </text>
    <text className="type-subhead-sm cs-diagram__text" x={labelAt.x} y={labelAt.y} textAnchor={labelAt.anchor}>
      {label}
    </text>
  </>
);

// Beside the copy: the fork on the left, Competition above review, the
// decision under review and S to its right.
const Wide = ({ paths }) => (
  <svg className="fs-flow__svg fs-flow__svg--wide" viewBox="0 0 580 458" aria-hidden="true" focusable="false">
    <Start x={1} y={138} width={172} label={paths.start} />
    <Connector points={[[edge(173, 1), 161], [200, 161], [200, 64], [edge(236, -1), 64]]} />
    <Connector points={[[edge(173, 1), 161], [200, 161], [200, 258], [edge(236, -1), 258]]} />

    <Node x={236} y={2} width={240} height={124} title={paths.competition.title} items={paths.competition.items} />
    <Node x={236} y={196} width={240} height={124} title={paths.review.title} items={paths.review.items} />

    <Connector dashed points={[[300, edge(126, 1)], [300, edge(196, -1)]]} />
    <text className="type-caption cs-diagram__text cs-diagram__text--note" x={314} y={166}>
      {paths.link}
    </text>

    <Connector points={[[412, edge(320, 1)], [412, edge(360, -1)]]} />
    <Node x={236} y={360} width={240} height={72} lines={paths.decision} />

    <Connector points={[[edge(476, 1), 396], [edge(520, -1), 396]]} />
    <Outcome
      cx={548}
      cy={396}
      mark={paths.outcome.mark}
      label={paths.outcome.label}
      labelAt={{ x: 548, y: 450, anchor: 'middle' }}
    />
  </svg>
);

// Phones: the start centred over two balanced branches, the dashed return in
// its own lane under the boxes, and the decision leaving review from a port of
// its own on the right.
const Narrow = ({ paths }) => (
  <svg className="fs-flow__svg fs-flow__svg--narrow" viewBox="0 0 360 512" aria-hidden="true" focusable="false">
    <Start x={95} y={1} width={170} label={paths.start} />
    <Connector points={[[180, edge(47, 1)], [180, 74], [88, 74], [88, edge(116, -1)]]} />
    <Connector points={[[180, edge(47, 1)], [180, 74], [272, 74], [272, edge(116, -1)]]} />

    <Node x={4} y={116} width={168} height={124} pad={14} title={paths.competition.title} items={paths.competition.items} />
    <Node x={188} y={116} width={168} height={124} pad={14} title={paths.review.title} items={paths.review.items} />

    <Connector dashed points={[[88, edge(240, 1)], [88, 284], [232, 284], [232, edge(240, 1)]]} />
    <text className="type-caption cs-diagram__text cs-diagram__text--note" x={160} y={311} textAnchor="middle">
      {paths.link}
    </text>

    <Connector points={[[314, edge(240, 1)], [314, edge(340, -1)]]} />
    <Node x={188} y={340} width={168} height={72} pad={14} lines={paths.decision} />

    <Connector points={[[272, edge(412, 1)], [272, edge(452, -1)]]} />
    <Outcome
      cx={272}
      cy={480}
      mark={paths.outcome.mark}
      label={paths.outcome.label}
      labelAt={{ x: 232, y: 485.5, anchor: 'end' }}
    />
  </svg>
);

const StrategyPaths = ({ label, description, ...paths }) => {
  const id = useId();
  return (
    <figure className="fs-flow cs-diagram" aria-labelledby={`${id}-title`} aria-describedby={`${id}-desc`}>
      <figcaption className="type-subhead-sm fs-flow__title" id={`${id}-title`}>
        {label}
      </figcaption>
      <p className="cs-visually-hidden" id={`${id}-desc`}>
        {description}
      </p>
      <Wide paths={paths} />
      <Narrow paths={paths} />
    </figure>
  );
};

export default StrategyPaths;
