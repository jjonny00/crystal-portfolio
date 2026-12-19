// src/caseStudies/system/CaseStudyOverview.jsx
//
// Narrative + media in the content column. The project's metadata lives in the
// hero (CaseStudyHero's `metadata`), not here.
//
// `aside` (optional): one more piece of media in a right-hand column, its top
// level with the first paragraph, the narrative and its media kept together on
// the left. It stacks under them (after the content's media) once the two
// columns would crowd each other. Without it the section is unchanged.
//
// `asideLayout="figure"` is for a drawing rather than a picture: one editorial
// row, the heading and copy on the left and the figure on the right (about
// 45/55), centred against the whole text block and held on the page gutter
// rather than bleeding. Below 1200px it follows the copy, full width.

import React, { useId } from 'react';
import CaseStudySection from './CaseStudySection';
import CaseStudyBody from './CaseStudyText';
import SectionHeading from './SectionHeading';
import { renderMedia } from './CaseStudyMedia';

const CaseStudyOverview = ({
  title,
  /** A small label over the title. See SectionHeading. */
  eyebrow = null,
  /** A quieter line under the title. See SectionHeading. */
  subheading = null,
  body = null,
  media = null,
  aside = null,
  /** 'media' (default): bleeds off the right edge; 'figure': see above. */
  asideLayout = 'media',
  tone = 'b',
  /** Carries on the section before it. See CaseStudySection. */
  continues = false,
  id = null,
  children = null,
}) => {
  const headingId = useId();

  return (
    <CaseStudySection
      tone={tone}
      continues={continues}
      id={id}
      className={
        aside
          ? `cs-overview cs-overview--aside${asideLayout === 'figure' ? ' cs-overview--aside-figure' : ''}`
          : 'cs-overview'
      }
      innerClassName="cs-overview__inner"
      aria-labelledby={title ? headingId : null}
    >
      <SectionHeading
        id={headingId}
        title={title}
        eyebrow={eyebrow}
        subheading={subheading}
        className="cs-overview__heading"
      />

      <div className="cs-overview__content">
        <CaseStudyBody content={body} />
        {media && (
          <div className="cs-overview__media">{renderMedia(media)}</div>
        )}
        {children}
      </div>

      {aside && <div className="cs-overview__aside">{renderMedia(aside)}</div>}
    </CaseStudySection>
  );
};

export default CaseStudyOverview;
