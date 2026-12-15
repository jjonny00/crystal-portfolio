// src/caseStudies/system/SplitSection.jsx
//
//   <SplitSection direction="text-left" … />   text column left, media bleeds right
//   <SplitSection direction="text-right" … />  media bleeds left, text column right
//
// One component, two directional variants — the grid areas swap, the markup
// does not. On mobile both variants collapse to the reading order the reference
// uses: title, body, media, caption.

import React, { useId } from 'react';
import CaseStudySection from './CaseStudySection';
import CaseStudyBody from './CaseStudyText';
import SectionHeading from './SectionHeading';
import { renderMedia } from './CaseStudyMedia';

export const SPLIT_DIRECTIONS = ['text-left', 'text-right'];

const SplitSection = ({
  title,
  /** A small label over the title (a chapter: "Year 02"). See SectionHeading. */
  eyebrow = null,
  /** A quieter line under the title. See SectionHeading. */
  subheading = null,
  direction = 'text-left',
  media = null,
  tone = 'b',
  /** 'none' paints no background, so the 3D scene shows through. See CaseStudySection. */
  background = 'tone',
  body = null,
  /** Closing line under the text column, as SequenceSection and FeatureSection have. */
  takeaway = null,
  /** Carries on the section before it. See CaseStudySection. */
  continues = false,
  id = null,
  children = null,
}) => {
  const headingId = useId();
  const usableDirection = SPLIT_DIRECTIONS.includes(direction) ? direction : 'text-left';

  return (
    <CaseStudySection
      tone={tone}
      background={background}
      continues={continues}
      id={id}
      className="cs-split"
      innerClassName="cs-split__inner"
      aria-labelledby={title ? headingId : null}
      data-direction={usableDirection}
    >
      <SectionHeading
        id={headingId}
        title={title}
        eyebrow={eyebrow}
        subheading={subheading}
        className="cs-split__heading"
      />

      <div className="cs-split__body">
        <CaseStudyBody content={body} />
        {children}
        {takeaway && <CaseStudyBody content={takeaway} className="cs-split__takeaway" />}
      </div>

      {media && <div className="cs-split__media">{renderMedia(media)}</div>}
    </CaseStudySection>
  );
};

export default SplitSection;
