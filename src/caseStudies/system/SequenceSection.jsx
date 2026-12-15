// src/caseStudies/system/SequenceSection.jsx
//
// For flows, processes, gameplay sequences, and interaction steps.
//
// The component knows nothing about how a sequence is drawn: the stage takes
// arbitrary children (SVG, a React diagram, an image, video, an animation, a
// custom interaction) and the child owns its own internal responsive
// behaviour. Supply `media` instead of children to fall back to the standard
// image/placeholder treatment.
//
// Without a title it is the rest of the section before it (`continues`): the
// copy and stage after that section's own, with no heading of its own.

import React, { useId } from 'react';
import CaseStudySection from './CaseStudySection';
import CaseStudyBody from './CaseStudyText';
import SectionHeading from './SectionHeading';
import CaseStudyMedia, { renderMedia } from './CaseStudyMedia';

const SequenceSection = ({
  title,
  /** A small label over the title (a chapter: "Year 01"). See SectionHeading. */
  eyebrow = null,
  /** A quieter line under the title. See SectionHeading. */
  subheading = null,
  intro = null,
  media = null,
  caption = null,
  takeaway = null,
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
      className="cs-sequence"
      innerClassName="cs-sequence__inner"
      aria-labelledby={title ? headingId : null}
    >
      <SectionHeading
        id={headingId}
        title={title}
        eyebrow={eyebrow}
        subheading={subheading}
        className="cs-sequence__heading"
      />

      {intro && <CaseStudyBody content={intro} className="cs-sequence__intro" />}

      {(children || media) && (
        <div className="cs-sequence__stage">
          {children ? (
            <CaseStudyMedia autoHeight caption={caption}>
              {children}
            </CaseStudyMedia>
          ) : (
            renderMedia(media, { caption })
          )}
        </div>
      )}

      {takeaway && <CaseStudyBody content={takeaway} className="cs-sequence__takeaway" />}
    </CaseStudySection>
  );
};

export default SequenceSection;
