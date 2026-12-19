// src/caseStudies/system/CaseStudyHero.jsx
//
// Opening section: project name, case study title, intro copy, hero media, and
// the project's metadata (role, team, platform…).
//
// Desktop places the project name across the full width, the copy in a narrow
// left column with the metadata under it (one ruled row per category), and the media
// bleeding off the right edge. Mobile is a different composition, not a shrunk grid:
// project name, case study title, media, copy, then the metadata. Both come out of the same markup — only the grid areas change.
//
// `mark` sets the project's mark opposite the name (assetSlots.js' slotMark):
// one colour, the title's ink, decorative (hidden from assistive tech; the h1
// is the name). Without one the title row is exactly as it always was.

import React, { useId } from 'react';
import CaseStudySection from './CaseStudySection';
import CaseStudyBody from './CaseStudyText';
import CaseStudyMetadata from './CaseStudyMetadata';
import { renderMedia } from './CaseStudyMedia';
import { SlotPlaceholder, SlotNote } from './PlaceholderMedia';
import { SHOW_EDITORIAL } from './editorial';

/** The project's mark, or the square it will fill (dev and editorial builds). */
const HeroMark = ({ mark }) => {
  if (mark.src) {
    return (
      <span className="cs-hero__mark" aria-hidden="true">
        <span
          className="cs-hero__mark-art"
          style={{
            '--cs-mark-src': `url("${mark.src}")`,
            ...(mark.optical && mark.optical !== 1 ? { '--cs-mark-optical': mark.optical } : null),
          }}
        />
      </span>
    );
  }
  if (!mark.slot || !SHOW_EDITORIAL) return null;
  return (
    <span className="cs-hero__mark" aria-hidden="true">
      <SlotPlaceholder slot={mark.slot} />
    </span>
  );
};

const CaseStudyHero = ({
  projectName,
  title,
  intro = null,
  media = null,
  /** The project's mark: { src, optical } or a slot placeholder; see slotMark. */
  mark = null,
  /** [{ label, values }] — see CaseStudyMetadata. */
  metadata = null,
  /** A full-width row under the hero (a compact gallery, say), on desktop and
   *  phone alike. */
  after = null,
  tone = 'a',
  /** 'none' lets the hero sit directly on the 3D scene. See CaseStudySection. */
  background = 'tone',
  id = 'case-study-hero',
  children = null,
}) => {
  const headingId = useId();

  return (
    <CaseStudySection
      tone={tone}
      background={background}
      id={id}
      className="cs-hero"
      innerClassName="cs-hero__inner"
      aria-labelledby={headingId}
    >
      {mark ? (
        <div className="type-headline cs-hero__titlebar">
          <h1 className="type-headline cs-title cs-hero__title" id={headingId}>
            {projectName}
          </h1>
          <HeroMark mark={mark} />
          {SHOW_EDITORIAL && mark.slot && <SlotNote slot={mark.slot} className="cs-hero__mark-note" />}
        </div>
      ) : (
        <h1 className="type-headline cs-title cs-hero__title" id={headingId}>
          {projectName}
        </h1>
      )}

      {title && <p className="type-headline-sm cs-subtitle cs-hero__subtitle">{title}</p>}

      <div className="cs-hero__text">
        <CaseStudyBody content={intro} />
        {children}
      </div>

      {media && (
        <div className="cs-hero__media">
          {renderMedia(media, { priority: true, fit: 'cover' })}
        </div>
      )}

      {/* Under the h1, so its hidden heading is an h2 like every section's. */}
      <CaseStudyMetadata metadata={metadata} className="cs-hero__meta" headingAs="h2" />

      {after && <div className="cs-hero__after">{after}</div>}
    </CaseStudySection>
  );
};

export default CaseStudyHero;
