// src/caseStudies/fundseeder/FundSeederCaseStudy.jsx
//
// FundSeeder, composed entirely from the reusable case-study system. This file
// is the whole page: which sections run, in what order, in which tone, and what
// goes in each section's media slot. Everything else is content in
// fundseederContent.js.
//
// Nine sections (globe media pass, November 2026; Signal rewritten as "Look
// Beyond the Rank" in the December 2026 overhaul). The hero and the tiers
// paint no background, so the crystal shows through them, as on every case
// study; the rest sit on colour B. Those two are load-bearing: the registry
// entry must stay `reveal`, and the overlay keeps the renderer awake whenever
// one is near the viewport.

import React from 'react';
import {
  CaseStudyPage,
  CaseStudyHero,
  CaseStudyOverview,
  SplitSection,
  SequenceSection,
  FeatureSection,
  ConclusionSection,
  MediaRail,
} from '../system';
import { slotMark } from '../assetSlots';
import StrategyPaths from './StrategyPaths';
import TierComparison from './TierComparison';
import { fundseederContent } from './fundseederContent';

const FundSeederCaseStudy = ({ project, onClose }) => {
  const c = fundseederContent;

  return (
    <CaseStudyPage
      colors={project?.caseStudyColors}
      label={`${c.projectName} case study: ${c.title}`}
      onClose={onClose}
    >
      {/* The "Since your last visit" loop, bleeding off the right at desktop,
          full width above the copy on phones; the sample-data line under it. */}
      <CaseStudyHero
        tone="a"
        background="none"
        projectName={c.projectName}
        mark={slotMark('BR-02')}
        title={c.title}
        intro={c.hero.intro}
        media={c.hero.media}
        metadata={c.hero.metadata}
      />

      {/* One row: the copy, and beside it what happens when a trader adds a
          strategy. Under both, the two views a strategy opens, in one strip
          across the section: the trader's analytics dashboard (FS-01, left out
          until supplied), then the whole leaderboard view. The strip's height
          fits both across a desktop screen without scrolling; on a phone it is
          the usual swipe. */}
      <CaseStudyOverview
        tone="b"
        title={c.overview.title}
        body={c.overview.body}
        aside={<StrategyPaths {...c.overview.paths} />}
        asideLayout="figure"
      />
      <SequenceSection tone="b" continues>
        <MediaRail items={[c.overview.dashboard, c.overview.traderView]} height="29.5vw" />
      </SequenceSection>

      <SplitSection
        tone="b"
        direction="text-left"
        title={c.rivals.title}
        body={c.rivals.body}
        media={c.rivals.media}
      />

      {/* What determines a tier, on mint, the crystal behind it. */}
      <FeatureSection
        tone="a"
        background="none"
        align="center"
        title={c.tiers.title}
        intro={c.tiers.intro}
      >
        <TierComparison {...c.tiers.comparison} />
      </FeatureSection>

      <FeatureSection
        tone="b"
        align="center"
        title={c.seeded.title}
        intro={c.seeded.intro}
        media={c.seeded.media}
        caption={c.seeded.media.caption}
        takeaway={c.seeded.takeaway}
      />

      <SplitSection
        tone="b"
        direction="text-right"
        title={c.countries.title}
        body={c.countries.body}
        media={c.countries.media}
      />

      {/* The leaderboard in the wide stage, so the table text stays readable. */}
      <SequenceSection
        tone="b"
        title={c.compare.title}
        intro={c.compare.body}
        media={c.compare.pinned}
        caption={c.compare.pinned.caption}
      />

      {/* Signal, one view in the wide stage so it reads (FS-02). Until it is
          supplied, production shows the copy alone. */}
      <SequenceSection
        tone="b"
        title={c.signal.title}
        intro={c.signal.intro}
        media={c.signal.media}
      />

      {/* The shared outcome treatment: two peer figures, the date said once. */}
      <ConclusionSection
        tone="b"
        outcomeTitle="Outcomes"
        outcomes={c.conclusion.outcomes}
        outcomeNote={c.conclusion.outcomeNote}
        lessonsTitle={c.conclusion.lessonsTitle}
        lessons={c.conclusion.lessons}
      />
    </CaseStudyPage>
  );
};

export default FundSeederCaseStudy;
