// src/caseStudies/flying-axes/VenueSystem.jsx
//
// "Each Venue Could Run Independently": how a venue runs a game, drawn in code
// (it replaced the FA-04 artwork slot, December 2026). One figure, two views:
//
//   Inside one venue    the coach tablet, the local platform, and from it the
//                       scoreboards and the venue displays and printer, numbered
//                       as the legend is. Plain lines: which devices work
//                       together, not wiring, protocols or servers.
//   Across three venues Louisville, Covington and Nashville as peers, each with
//                       the same small local system inside, and one dashed path,
//                       "Same coach app update", reaching each. Nothing joins
//                       the venues to each other, and nothing central is needed
//                       to play.
//
// The same diagram primitives as FundSeeder's flow (system/diagram.jsx), in
// this section's colours. Each view is drawn twice from the same content, wide
// and narrow, picked by the figure's own width (flyingAxes.css). The legend
// under it says what each numbered part does, in HTML, once; the figure's
// description says what the drawing shows. Content: flyingAxesContent.js
// (`venues.system`).
//
// The build photos run as a strip beneath, composed by the page rather than
// here, so the rail can bleed.

import React, { useId } from 'react';
import { Box, Connector, edge } from '../system/diagram';
import './flyingAxes.css';

/** A numbered part: its legend number in a chip, then its name. */
const Part = ({ x, y, width, number, lines }) => {
  const height = lines.length > 1 ? 70 : 48;
  return (
    <>
      <Box x={x} y={y} width={width} height={height} radius={6} />
      <rect className="fa-venues__chip" x={x + 12} y={y + 15} width={18} height={18} rx={2} />
      <text className="fa-venues__chip-number" x={x + 21} y={y + 28.5} textAnchor="middle">
        {number}
      </text>
      {lines.map((line, index) => (
        <text key={line} className="type-caption cs-diagram__text" x={x + 40} y={y + 29.5 + index * 22}>
          {line}
        </text>
      ))}
    </>
  );
};

/** The local system in miniature: a tablet, the platform, two boards. */
const Motif = ({ x, y }) => (
  <g className="fa-venues__motif" transform={`translate(${x} ${y})`}>
    <Connector arrow={false} points={[[10, 20], [30, 20]]} />
    <Connector arrow={false} points={[[54, 20], [64, 20], [64, 8], [76, 8]]} />
    <Connector arrow={false} points={[[54, 20], [64, 20], [64, 32], [76, 32]]} />
    <rect className="fa-venues__motif-part" x={0} y={11} width={10} height={18} rx={2} />
    <rect className="fa-venues__motif-part" x={30} y={13} width={24} height={14} rx={2} />
    <rect className="fa-venues__motif-part" x={76} y={2} width={16} height={12} rx={2} />
    <rect className="fa-venues__motif-part" x={76} y={26} width={16} height={12} rx={2} />
  </g>
);

const nameLines = (part) => part.lines || [part.term];

// Inside one venue, across: tablet → platform, the platform → both outputs.
const OneWide = ({ parts }) => (
  <svg className="fa-venues__svg fa-venues__svg--wide" viewBox="0 0 520 210" aria-hidden="true" focusable="false">
    <Connector arrow={false} points={[[edge(141, 1), 103], [edge(176, -1), 103]]} />
    <Connector arrow={false} points={[[edge(328, 1), 103], [346, 103], [346, 33], [edge(366, -1), 33]]} />
    <Connector arrow={false} points={[[edge(328, 1), 103], [346, 103], [346, 172], [edge(366, -1), 172]]} />
    <Part x={1} y={79} width={140} number={1} lines={nameLines(parts[0])} />
    <Part x={176} y={79} width={152} number={2} lines={nameLines(parts[1])} />
    <Part x={366} y={9} width={152} number={3} lines={nameLines(parts[2])} />
    <Part x={366} y={137} width={152} number={4} lines={nameLines(parts[3])} />
  </svg>
);

// Inside one venue, down the page: tablet, platform, then the two outputs.
const OneNarrow = ({ parts }) => (
  <svg className="fa-venues__svg fa-venues__svg--narrow" viewBox="0 0 340 246" aria-hidden="true" focusable="false">
    <Connector arrow={false} points={[[170, edge(49, 1)], [170, edge(81, -1)]]} />
    <Connector arrow={false} points={[[170, edge(129, 1)], [170, 150], [84, 150], [84, edge(174, -1)]]} />
    <Connector arrow={false} points={[[170, edge(129, 1)], [170, 150], [256, 150], [256, edge(174, -1)]]} />
    <Part x={95} y={1} width={150} number={1} lines={nameLines(parts[0])} />
    <Part x={92} y={81} width={156} number={2} lines={nameLines(parts[1])} />
    <Part x={4} y={174} width={160} number={3} lines={nameLines(parts[2])} />
    <Part x={176} y={174} width={160} number={4} lines={nameLines(parts[3])} />
  </svg>
);

const Venue = ({ x, y, width, height, name, nameAt, motifAt }) => (
  <>
    <Box x={x} y={y} width={width} height={height} radius={6} variant="frame" />
    <text className="type-subhead-sm cs-diagram__text" x={nameAt.x} y={nameAt.y} textAnchor={nameAt.anchor}>
      {name}
    </text>
    <Motif x={motifAt.x} y={motifAt.y} />
  </>
);

// Across three venues, across: the update from above, one path to each.
const ThreeWide = ({ venues, update }) => {
  const centres = [93, 280, 467];
  return (
    <svg className="fa-venues__svg fa-venues__svg--wide" viewBox="0 0 560 206" aria-hidden="true" focusable="false">
      <text className="type-caption cs-diagram__text cs-diagram__text--note" x={280} y={16} textAnchor="middle">
        {update}
      </text>
      <Connector dashed points={[[280, 26], [280, edge(94, -1)]]} />
      <Connector dashed points={[[280, 48], [centres[0], 48], [centres[0], edge(94, -1)]]} />
      <Connector dashed points={[[280, 48], [centres[2], 48], [centres[2], edge(94, -1)]]} />
      {venues.map((name, index) => (
        <Venue
          key={name}
          x={centres[index] - 82.5}
          y={94}
          width={165}
          height={110}
          name={name}
          nameAt={{ x: centres[index], y: 126, anchor: 'middle' }}
          motifAt={{ x: centres[index] - 46, y: 148 }}
        />
      ))}
    </svg>
  );
};

// Across three venues, down the page: the update down the left, one path in
// to each venue.
const ThreeNarrow = ({ venues, update }) => {
  const centres = [78, 170, 262];
  return (
    <svg className="fa-venues__svg fa-venues__svg--narrow" viewBox="0 0 340 302" aria-hidden="true" focusable="false">
      <text className="type-caption cs-diagram__text cs-diagram__text--note" x={0} y={16}>
        {update}
      </text>
      <Connector dashed points={[[14, 28], [14, centres[2]], [edge(48, -1), centres[2]]]} />
      <Connector dashed points={[[14, centres[0]], [edge(48, -1), centres[0]]]} />
      <Connector dashed points={[[14, centres[1]], [edge(48, -1), centres[1]]]} />
      {venues.map((name, index) => (
        <Venue
          key={name}
          x={48}
          y={centres[index] - 38}
          width={291}
          height={76}
          name={name}
          nameAt={{ x: 64, y: centres[index] + 5.5, anchor: 'start' }}
          motifAt={{ x: 228, y: centres[index] - 20 }}
        />
      ))}
    </svg>
  );
};

const VenueSystem = ({ label, views, venues = [], update, caption, description, legend = [] }) => {
  const labelId = useId();
  const descriptionId = useId();
  const parts = legend.slice(0, 4);

  return (
    <section className="fa-venues" aria-labelledby={labelId}>
      <h3 className="type-subhead-sm fa-venues__label" id={labelId}>
        {label}
      </h3>

      <figure className="fa-venues__figure cs-diagram" aria-labelledby={labelId} aria-describedby={descriptionId}>
        <p className="cs-visually-hidden" id={descriptionId}>
          {description}
        </p>
        <div className="fa-venues__views">
          <div className="fa-venues__view">
            <p className="type-caption-caps fa-venues__view-label">{views.one}</p>
            <OneWide parts={parts} />
            <OneNarrow parts={parts} />
          </div>
          <div className="fa-venues__view">
            <p className="type-caption-caps fa-venues__view-label">{views.three}</p>
            <ThreeWide venues={venues} update={update} />
            <ThreeNarrow venues={venues} update={update} />
          </div>
        </div>
        {caption && <figcaption className="type-caption cs-caption fa-venues__caption">{caption}</figcaption>}
      </figure>

      <ol className="fa-venues__legend">
        {legend.map((item, index) => (
          <li className="type-body-sm fa-venues__item" key={item.key}>
            <span className="fa-venues__number" aria-hidden="true">
              {index + 1}
            </span>
            <span>
              <strong className="fa-venues__term">{item.term}</strong>{' '}
              <span className="fa-venues__muted">— {item.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
};

export default VenueSystem;
