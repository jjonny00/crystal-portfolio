// src/caseStudies/fundseeder/TierComparison.jsx
//
// "Reviewers Choose Who Enters S Tier": what determines a tier, at a glance.
// Two groups side by side, not a climb: Performance (D, C, B, A, placed by the
// daily rank) and, apart from it across one fine rule, Selection (S, chosen by
// reviewers). Every letter sits in a circle of the same size on one baseline;
// S alone is filled. Reaching A is not a step towards S, so nothing joins the
// two groups.
//
// Live HTML: each group is labelled and its tiers are a list, so the
// comparison reads the same without the drawing. On a phone the groups stack,
// one labelled row each. The product's own badges stay in its screenshots;
// the letters here are the portfolio's type.

import React, { useId } from 'react';
import './fundseeder.css';

const Group = ({ group, kind }) => {
  const labelId = useId();
  return (
    <div className="fs-tiers__group" data-kind={kind} role="group" aria-labelledby={labelId}>
      <p className="type-caption-caps fs-tiers__label" id={labelId}>
        {group.label}
      </p>
      <ul className="fs-tiers__marks">
        {group.tiers.map((tier) => (
          <li className="type-headline-sm fs-tiers__mark" key={tier}>
            {tier}
            <span className="cs-visually-hidden"> tier</span>
          </li>
        ))}
      </ul>
      <p className="type-caption fs-tiers__note">{group.note}</p>
    </div>
  );
};

const TierComparison = ({ performance, selection }) => (
  <div className="fs-tiers">
    <Group group={performance} kind="performance" />
    <div className="fs-tiers__rule" aria-hidden="true" />
    <Group group={selection} kind="selection" />
  </div>
);

export default TierComparison;
