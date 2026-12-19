// src/caseStudies/forest-giant/ForestGiantCaseStudy.jsx
//
// Forest Giant, composed from the reusable case-study system. This file is the
// whole page: which sections run, in what order, in which tone, and which
// arrangement goes in a section's media slot. Everything else is content in
// forestGiantContent.js.
//
// Five sections (the December 2026 overhaul): the opening, with the studio's
// work, the tacit-knowledge problem, the project-prep guide, the pre-meeting
// worksheet for GE's centers (which leads into the GE case study, next), and
// the outcomes beside the reflection, which carries on into a rail of studio
// photographs. Tone marks a chapter change rather
// than alternating: every section sits on colour B except two that paint no
// background, so the crystal shows through — the hero, and the guide. Both
// follow from that: the registry entry must stay 'reveal', and the overlay
// keeps the renderer awake whenever either is near the viewport.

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
} from '../system';
import { forestGiantContent } from './forestGiantContent';
import { slotMark } from '../assetSlots';

const ForestGiantCaseStudy = ({ project, onClose }) => {
  const c = forestGiantContent;

  return (
    <CaseStudyPage
      colors={project?.caseStudyColors}
      label={`${c.projectName} case study: ${c.title}`}
      onClose={onClose}
    >
      {/* The studio's history is in the intro; four named examples of its
          work run as a compact, captioned 4-up across the foot. */}
      <CaseStudyHero
        tone="a"
        background="none"
        projectName={c.projectName}
        mark={slotMark('BR-04')}
        title={c.title}
        intro={c.hero.intro}
        media={c.hero.media}
        metadata={c.hero.metadata}
        after={<MediaGallery layout="4-up" items={c.hero.gallery} fit="cover" />}
      />

      <SplitSection
        tone="b"
        direction="text-left"
        title={c.explicit.title}
        body={c.explicit.body}
        media={c.explicit.media}
      />

      {/* Six whole pages of the guide as a strip, led by Phase I, swiped on a
          phone and read full size in the viewer. */}
      <FeatureSection
        tone="a"
        background="none"
        align="start"
        title={c.practice.title}
        intro={c.practice.intro}
        caption={c.practice.caption}
      >
        <MediaRail items={c.practice.pages} />
      </FeatureSection>

      {/* Three questions from the worksheet, as two readable excerpts that
          enlarge; the copy alone until they are supplied. */}
      <SequenceSection tone="b" title={c.questions.title} intro={c.questions.body}>
        {c.questions.excerpts.length > 0 ? (
          <MediaGallery
            className="fg-worksheet"
            layout="2-up"
            items={c.questions.excerpts}
            caption={c.questions.caption}
          />
        ) : null}
      </SequenceSection>

      <ConclusionSection
        tone="b"
        outcomeTitle="Outcomes"
        outcomes={c.conclusion.outcomes}
        lessonsTitle={c.conclusion.lessonsTitle}
        lessons={c.conclusion.lessons}
        // The usual 70% mix is 3.3:1 on the dark ground; 95% is 5.3:1.
        ink={'color-mix(in srgb, var(--cs-fg) 95%, transparent)'}
      />

      {/* The reflection carries on into the studio: three photographs, each
          captioned, with no heading of their own. */}
      <SequenceSection tone="b" continues>
        <MediaRail items={c.studio.photos} />
      </SequenceSection>
    </CaseStudyPage>
  );
};

export default ForestGiantCaseStudy;
