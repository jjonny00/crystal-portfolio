// src/caseStudies/flying-axes/CageScoring.jsx
//
// "Any tablet, any cage": the venue's scoring system, drawn in code from Jon's
// mockups (Flying-Axes-Scoring.svg and -Mobile.svg, December 2026). It
// replaced VenueSystem.jsx, the one-venue / three-venue drawing and its legend.
//
// Two coach tablets reach the venue's router over Wi-Fi (dashed), one with
// Cage 3 selected and one with Cage 1, and the router reaches each cage's
// scoreboard. Inside the frame, the venue scoring system: the router and the
// three scoreboards, each showing its own score. Nothing in it claims a
// protocol, a server or a link to the internet.
//
// Drawn twice, wide (1200 × 448) and narrow (390 × 505), and picked by the
// figure's own width (flyingAxes.css), with the geometry of the mockups. Lines
// and outlines are the section's ink; the words are the type classes in live
// text, and the drawing is aria-hidden: the figure's description says what it
// shows. Content: flyingAxesContent.js (`venues.scoring`).

import React, { useId } from 'react';
import './flyingAxes.css';

/** A rounded box: a device. */
const Node = ({ x, y, width, height, radius }) => (
  <rect className="fa-scoring__node" x={x} y={y} width={width} height={height} rx={radius} />
);

/** A tablet: an outline, three lines of a list and a home bar. */
const TabletIcon = () => (
  <g className="fa-scoring__icon">
    <rect x={-15} y={-20} width={30} height={40} rx={4} />
    <path d="M-4 15h8" />
    <path d="M-8 -11h16 M-8 -4h16 M-8 3h16" />
  </g>
);

/** A router: the box with its two lights, two aerials and the Wi-Fi mark. */
const RouterIcon = () => (
  <g className="fa-scoring__icon">
    <rect x={-20} y={8} width={40} height={11} rx={2} />
    <circle className="fa-scoring__dot" cx={-14} cy={13.5} r={1.35} />
    <circle className="fa-scoring__dot" cx={-9} cy={13.5} r={1.35} />
    <path d="M-16 8V-4M16 8V-4" />
    <g transform="translate(0 -10) scale(0.74)">
      <path className="fa-scoring__icon-heavy" d="M-15 -5Q0 -19 15 -5M-10 0Q0 -9 10 0M-5 5Q0 1 5 5" />
      <circle className="fa-scoring__dot" cx={0} cy={10} r={2.4} />
    </g>
  </g>
);

/** A scoreboard: two scores, one over the other. */
const BoardIcon = ({ scores }) => (
  <g className="fa-scoring__icon">
    <rect x={-13} y={-23} width={26} height={46} rx={2} />
    <text className="fa-scoring__digits" x={0} y={-5} textAnchor="middle">
      {scores[0]}
    </text>
    <path className="fa-scoring__icon-rule" d="M-8 0h16" />
    <text className="fa-scoring__digits" x={0} y={17} textAnchor="middle">
      {scores[1]}
    </text>
  </g>
);

// Each cage's scoreboard in the drawing, with the score it shows.
const BOARDS = [
  { cage: 1, scores: ['07', '12'] },
  { cage: 2, scores: ['02', '06'] },
  { cage: 3, scores: ['08', '03'] },
];

const Wide = ({ tablets, wifi, frame, router, boardLabel }) => (
  <svg className="fa-scoring__svg fa-scoring__svg--wide" viewBox="0 0 1200 448" aria-hidden="true" focusable="false">
    <rect className="fa-scoring__frame" x={364} y={19} width={808} height={406} rx={13} />
    <text className="type-caption-caps cs-diagram__text" x={393} y={57}>
      {frame}
    </text>

    <path className="fa-scoring__line" d="M602 215L704 157M602 259L704 317M934 215L832 157M934 259L832 317" />
    <path className="fa-scoring__line" d="M602 237H761M775 237H934M768 157V317" />
    <path
      className="fa-scoring__line fa-scoring__line--wifi"
      d="M233 161H290Q304 161 304 175V208Q304 222 318 222H396 M233 313H290Q304 313 304 299V266Q304 252 318 252H396"
    />
    <text className="type-caption cs-diagram__text" x={273} y={244} textAnchor="middle">
      {wifi}
    </text>

    {tablets.map((tablet, index) => (
      <g key={tablet.selected} transform={`translate(133 ${index === 0 ? 161 : 313})`}>
        <Node x={-100} y={-37} width={200} height={74} radius={7} />
        <g transform="translate(-66 0)">
          <TabletIcon />
        </g>
        <text className="type-body-sm fa-scoring__name cs-diagram__text" x={-36} y={-3}>
          {tablet.name}
        </text>
        <text className="type-caption fa-scoring__status cs-diagram__text" x={-36} y={20}>
          {tablet.selected}
        </text>
      </g>
    ))}

    <g transform="translate(499 237)">
      <Node x={-103} y={-37} width={206} height={74} radius={7} />
      <g transform="translate(-37 0)">
        <RouterIcon />
      </g>
      <text className="type-body-sm fa-scoring__name cs-diagram__text" x={-1} y={7}>
        {router}
      </text>
    </g>

    {BOARDS.map(({ cage, scores }) => {
      const at = { 1: [768, 120], 2: [1037, 237], 3: [768, 354] }[cage];
      return (
        <g key={cage} transform={`translate(${at[0]} ${at[1]})`}>
          <Node x={-103} y={-37} width={206} height={74} radius={7} />
          <g transform="translate(-78 0)">
            <BoardIcon scores={scores} />
          </g>
          <text className="type-body-sm fa-scoring__name cs-diagram__text" x={-54} y={7}>
            {boardLabel(cage)}
          </text>
        </g>
      );
    })}
  </svg>
);

const Narrow = ({ tablets, wifi, frame, router, cageLabel }) => (
  <svg className="fa-scoring__svg fa-scoring__svg--narrow" viewBox="0 0 390 505" aria-hidden="true" focusable="false">
    <rect className="fa-scoring__frame" x={10} y={133} width={370} height={360} rx={10} />
    <text className="type-caption-caps cs-diagram__text" x={195} y={471} textAnchor="middle">
      {frame}
    </text>

    <path
      className="fa-scoring__line fa-scoring__line--wifi"
      d="M103 70V90Q103 99 112 99H168Q179 99 179 110V158 M287 70V90Q287 99 278 99H222Q211 99 211 110V158"
    />
    <text className="type-caption cs-diagram__text" x={195} y={92} textAnchor="middle">
      {wifi}
    </text>
    <path
      className="fa-scoring__line"
      d="M138 217L81 260M252 217L309 260M138 377L81 334M252 377L309 334M138 297H189M201 297H252M195 232V362"
    />

    {tablets.map((tablet, index) => (
      <g key={tablet.selected} transform={`translate(${index === 0 ? 103 : 287} 40)`}>
        <Node x={-79} y={-30} width={158} height={60} radius={6} />
        <g transform="translate(-54 0) scale(0.82)">
          <TabletIcon />
        </g>
        <text className="type-body-sm fa-scoring__name cs-diagram__text" x={-32} y={-2}>
          {tablet.name}
        </text>
        <text className="type-caption fa-scoring__status cs-diagram__text" x={-32} y={17}>
          {tablet.selected}
        </text>
      </g>
    ))}

    <g transform="translate(195 195)">
      <Node x={-57} y={-37} width={114} height={74} radius={6} />
      <g transform="translate(0 -11) scale(0.78)">
        <RouterIcon />
      </g>
      <text className="type-body-sm fa-scoring__name cs-diagram__text" x={0} y={25} textAnchor="middle">
        {router}
      </text>
    </g>

    {BOARDS.map(({ cage, scores }) => {
      const at = { 1: [81, 297], 2: [309, 297], 3: [195, 399] }[cage];
      return (
        <g key={cage} transform={`translate(${at[0]} ${at[1]})`}>
          <Node x={-57} y={-37} width={114} height={74} radius={6} />
          <g transform="translate(0 -11) scale(0.78)">
            <BoardIcon scores={scores} />
          </g>
          <text className="type-body-sm fa-scoring__name cs-diagram__text" x={0} y={25} textAnchor="middle">
            {cageLabel(cage)}
          </text>
        </g>
      );
    })}
  </svg>
);

const CageScoring = ({ label, description, frame, wifi, router, tablets = [] }) => {
  const descriptionId = useId();
  const drawing = {
    tablets,
    wifi,
    frame,
    router,
    boardLabel: (cage) => `Cage ${cage} scoreboard`,
    cageLabel: (cage) => `Cage ${cage}`,
  };

  return (
    <figure className="fa-scoring cs-diagram" aria-label={label} aria-describedby={descriptionId}>
      <p className="cs-visually-hidden" id={descriptionId}>
        {description}
      </p>
      <Wide {...drawing} />
      <Narrow {...drawing} />
    </figure>
  );
};

export default CageScoring;
