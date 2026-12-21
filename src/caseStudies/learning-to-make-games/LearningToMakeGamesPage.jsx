// src/caseStudies/learning-to-make-games/LearningToMakeGamesPage.jsx
//
// Learning to Make Games: four years of learning to make games, from the VR
// game that never happened to Second Sentence. A personal retrospective, told
// in the case studies' own components; this file is the whole page (which
// sections, in what order, in which tone), and learningToMakeGamesContent.js is
// every word and media slot.
//
// Not a case study and not a project (learningToMakeGames.js): no metadata,
// no Outcome or Lessons, no Next Project. It ends on the way to the devlog.
//
// Chapters. Each year is a small label over its heading, with the diamond
// (the crystal's own shape, as the loader draws it) beside it, and the tools of
// that year under the heading (SectionHeading's eyebrow and subheading). The
// diamonds are drawn in outline until Now, which is filled. No rule joins them:
// the chapters change layout and tone, and a line forced through full-bleed
// media and centred features would cost more than it says.
//
// Tone rhythm: the opening (title, prologue, the spark) is tone A, the dark the
// portfolio sits in; from Year 01 the chapters alternate, so each change of
// colour is a change of year. Where a chapter runs across two components (a
// split and the copy under it, a stage and the reflection after it) the second
// `continues` the first: same tone, one block's space between them.
//
// The host (App, Simple view, the prerender) passes, through
// CaseStudyNavContext: `origin` ('about' | 'devlog', which names the way
// back) and `onFollowDevelopment` (the closing link, in-page). Without the
// handler the link is a plain link to the devlog.

import React, { useContext } from 'react';
import {
  CaseStudyPage,
  CaseStudyHero,
  CaseStudyOverview,
  SplitSection,
  SequenceSection,
  FeatureSection,
  MediaGallery,
  MediaRail,
  CaseStudyCta,
} from '../system';
import { CaseStudyNavContext } from '../system/caseStudyNav';
import { RETROSPECTIVE_BACK_LABELS } from '../../data/siteCopy';
import { learningToMakeGamesContent } from './learningToMakeGamesContent';
import { devlogArchivePath, normalizeRetrospectiveOrigin } from './learningToMakeGames';
import './learningToMakeGames.css';

// The crystal (public/assets/ui/crystal-year.svg, inlined so it takes the
// heading's colour): its outline and the facet lines inside it, the same
// crystal as the loader's and the favicon's.
const CRYSTAL_OUTLINE = 'M418 0 662 232 718 775 614 1428 362 1685 151 1394 87 1129 0 667 84 340Z';
const CRYSTAL_FACETS = 'M84 340 443 542 662 232M443 542 445 1214M151 1394 445 1214 614 1428';

const ChapterMark = ({ label, filled = false }) => (
  <span className="ltmg-chapter" data-filled={filled ? '' : undefined}>
    <svg className="ltmg-chapter__diamond" viewBox="-55 -63 828 1811" aria-hidden="true" focusable="false">
      <path className="ltmg-chapter__outline" d={CRYSTAL_OUTLINE} />
      <path className="ltmg-chapter__facets" d={CRYSTAL_FACETS} />
    </svg>
    <span>{label}</span>
  </span>
);

const LearningToMakeGamesPage = ({ project, onClose }) => {
  const c = learningToMakeGamesContent;
  const nav = useContext(CaseStudyNavContext);
  const backLabel = RETROSPECTIVE_BACK_LABELS[normalizeRetrospectiveOrigin(nav?.origin)];

  return (
    <CaseStudyPage
      colors={project?.caseStudyColors}
      label={c.hero.title}
      onClose={onClose}
      backLabel={backLabel}
      backName={backLabel}
      backIcon="back"
      mainId="learning-to-make-games-main"
    >
      <div className="ltmg">
        {/* 01 — the title. No metadata: this is not a project. */}
        <CaseStudyHero tone="a" projectName={c.hero.title} title={c.hero.subtitle} media={c.hero.media} />

        {/* 02 — the prologue, words only, at the reading measure. */}
        <CaseStudyOverview tone="a" title={c.prologue.title} body={c.prologue.body} />

        {/* 03 — the spark: the first five paragraphs beside the first ideas,
            the last three under them at the reading measure. */}
        <SplitSection
          tone="a"
          direction="text-left"
          title={c.spark.title}
          body={c.spark.body}
          media={c.spark.media}
        />
        <SequenceSection tone="a" continues intro={c.spark.continued} />

        {/* 04 — Year 01: the Playdate, Lua and PICO-8 in one band. */}
        <SequenceSection
          tone="b"
          eyebrow={<ChapterMark label={c.year01.chapter} />}
          title={c.year01.title}
          subheading={c.year01.tools}
          intro={c.year01.intro}
        >
          {/* Sized so the three fit across a desktop stage; a phone scrolls
              them at the rail's own height. */}
          <MediaRail items={c.year01.rail} height="min(560px, calc(30vw - 20px))" />
        </SequenceSection>
        <SequenceSection tone="b" continues intro={c.year01.outro} takeaway={c.year01.takeaway} />

        {/* 05 — Year 02: the mirrored split, Unity Learn bleeding off the left. */}
        <SplitSection
          tone="a"
          direction="text-right"
          eyebrow={<ChapterMark label={c.year02.chapter} />}
          title={c.year02.title}
          subheading={c.year02.tools}
          body={c.year02.body}
          media={c.year02.media}
        />

        {/* 06 — Year 03, the centrepiece: Slipstream full-bleed, then what it
            meant. */}
        <FeatureSection
          tone="b"
          eyebrow={<ChapterMark label={c.year03.chapter} />}
          title={c.year03.title}
          subheading={c.year03.tools}
          intro={c.year03.intro}
          media={c.year03.media}
        />
        <FeatureSection tone="b" continues intro={c.year03.reflection} takeaway={c.year03.takeaway} />

        {/* 07 — Year 04: the crystal's three layers side by side, then the
            rest of the year's copy. (The finished site in motion, visual 11,
            is retired: the reader has just come through it.) */}
        <FeatureSection
          tone="a"
          align="start"
          eyebrow={<ChapterMark label={c.year04.chapter} />}
          title={c.year04.title}
          subheading={c.year04.tools}
          intro={c.year04.intro}
        >
          <MediaGallery layout="3-up" items={c.year04.layers} />
        </FeatureSection>
        <SequenceSection tone="a" continues intro={c.year04.outro} />

        {/* 08 — Now: Second Sentence, and the way to its devlog. */}
        <SequenceSection
          tone="b"
          eyebrow={<ChapterMark label={c.now.chapter} filled />}
          title={c.now.title}
          subheading={c.now.tools}
          intro={c.now.intro}
          media={c.now.media}
        />
        <SequenceSection
          tone="b"
          continues
          intro={c.now.closing}
          takeaway={[
            <CaseStudyCta
              key="follow"
              href={devlogArchivePath()}
              label={c.now.cta}
              nameSuffix="on the Second Sentence devlog"
              arrow="up-right"
              onClick={nav?.onFollowDevelopment || null}
            />,
          ]}
        />
      </div>
    </CaseStudyPage>
  );
};

export default LearningToMakeGamesPage;
