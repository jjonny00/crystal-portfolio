// src/caseStudies/flying-axes/FlyingAxesCaseStudy.jsx
//
// Flying Axes, composed from the reusable case-study system. This file is the
// whole page: which sections run, in what order, in which tone, and which
// custom visual (if any) goes in a section's media slot. Everything else is
// content in flyingAxesContent.js.
//
// Five sections, the finishing pass (November 2026), and league night before
// the ending (the December 2026 overhaul). Tone marks a chapter
// change rather than alternating: every section sits on colour B except two
// that paint no background, so the crystal shows through — the hero, and the
// turn from the game to how the venues ran. Both follow from that: the
// registry entry must stay 'reveal', and the overlay keeps the renderer awake
// whenever either is near the viewport.

import React from 'react';
import {
  CaseStudyPage,
  CaseStudyHero,
  SplitSection,
  SequenceSection,
  FeatureSection,
  ConclusionSection,
  MediaGallery,
  MediaRail,
  renderMedia,
} from '../system';
import ScoreboardCallouts from './ScoreboardCallouts';
import GameModesComparison from './GameModesComparison';
import CageScoring from './CageScoring';
import { flyingAxesContent } from './flyingAxesContent';
import { slotMark } from '../assetSlots';
import './flyingAxes.css';

const FlyingAxesCaseStudy = ({ project, onClose }) => {
  const c = flyingAxesContent;

  const coachSteps = (
    <MediaGallery
      layout="3-up"
      items={[
        c.coach.tablet,
        {
          key: 'scoreboard',
          autoHeight: true,
          children: <ScoreboardCallouts {...c.coach.scoreboard} />,
        },
        c.coach.scorecard,
      ]}
    />
  );

  return (
    <CaseStudyPage
      colors={project?.caseStudyColors}
      label={`${c.projectName} case study: ${c.title}`}
      onClose={onClose}
    >
      {/* A coach with the group beside the introduction (the original cage
          photo until that is supplied). */}
      <CaseStudyHero
        tone="a"
        background="none"
        projectName={c.projectName}
        mark={slotMark('BR-03')}
        title={c.title}
        intro={c.hero.intro}
        media={c.hero.media}
        metadata={c.hero.metadata}
      />

      {/* A session in three steps: the coach enters a score, the group reads
          the annotated scoreboard, and takes home the scorecard. The board
          carries its own callouts, so its item is a custom child rather than
          a plain image. With the coach app's prototype (optional), the copy
          sits beside it and the three steps follow. */}
      {c.coach.prototype ? (
        <>
          <SplitSection
            tone="b"
            direction="text-left"
            title={c.coach.title}
            body={c.coach.intro}
            media={c.coach.prototype}
          />
          <FeatureSection tone="b" align="start" continues>
            {coachSteps}
          </FeatureSection>
        </>
      ) : (
        <FeatureSection tone="b" align="start" title={c.coach.title} intro={c.coach.intro}>
          {coachSteps}
        </FeatureSection>
      )}

      {/* The two formats, then Around the World from the booklet that spread
          the coaches' games, with a line from it. */}
      <SequenceSection tone="b" title={c.freeform.title} intro={c.freeform.intro}>
        <GameModesComparison {...c.freeform.formats} booklet={c.freeform.booklet} />
      </SequenceSection>

      {/* On the crystal: the story turns from the game to the venues. The
          first paragraph and the scoring drawing; then, carrying on, the rest
          of the copy, an early concept if there is one (optional), and how the
          scoreboard was made as a strip beneath: a direct child of the stage,
          so it runs edge to edge like every rail. */}
      <FeatureSection
        tone="a"
        background="none"
        align="start"
        title={c.venues.title}
        intro={c.venues.intro}
      >
        <CageScoring {...c.venues.scoring} />
      </FeatureSection>
      <FeatureSection tone="a" background="none" align="start" continues intro={c.venues.after}>
        {c.venues.concept && (
          <div className="fa-venues-concept">{renderMedia(c.venues.concept)}</div>
        )}
        <MediaRail className="fa-venues-strip" items={c.venues.steps} caption={c.venues.caption} />
      </FeatureSection>

      {/* League night, just before the ending; left out until its photos are
          supplied. */}
      {c.league.photos.length > 0 && (
        <SequenceSection tone="b">
          <MediaGallery
            layout={c.league.photos.length > 3 ? '4-up' : '3-up'}
            items={c.league.photos}
            caption={c.league.caption}
          />
        </SequenceSection>
      )}

      <ConclusionSection
        tone="b"
        outcomeTitle="Outcomes"
        outcomes={c.conclusion.outcomes}
        lessonsTitle={c.conclusion.lessonsTitle}
        lessons={c.conclusion.lessons}
        // The red at full strength is 4.02:1 on the light ground; this is 5.0:1.
        ink={{ b: '#B51D2A' }}
      />
    </CaseStudyPage>
  );
};

export default FlyingAxesCaseStudy;
