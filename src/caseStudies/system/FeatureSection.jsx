// src/caseStudies/system/FeatureSection.jsx
//
// Full-width visual centrepiece: centred title, short intro, an unrestricted
// content slot, caption, and an optional takeaway.
//
//   <FeatureSection title="The Board Teaches the Opening…" intro={…} caption={…} takeaway={…}>
//     <TightOpenTightStages stages={…} />
//   </FeatureSection>
//
// The stage is intentionally a blank canvas: its height comes from whatever it
// contains, never from the viewport, and the feature owns its own responsive
// behaviour.

import React, { useId } from 'react';
import CaseStudySection from './CaseStudySection';
import CaseStudyBody from './CaseStudyText';
import SectionHeading from './SectionHeading';
import CaseStudyMedia, { renderMedia } from './CaseStudyMedia';

const FeatureSection = ({
  title,
  /** A small label over the title (a chapter: "Year 03"). See SectionHeading. */
  eyebrow = null,
  /** A quieter line under the title. See SectionHeading. */
  subheading = null,
  intro = null,
  media = null,
  caption = null,
  takeaway = null,
  tone = 'a',
  /** 'none' paints no background, so the 3D scene shows through. See CaseStudySection. */
  background = 'tone',
  /**
   * 'center' matches the reference design. 'start' left-aligns the copy and
   * pulls the stage onto the same gutter, so every left edge in the section
   * agrees and the space either side of the stage is equal.
   */
  align = 'center',
  /** Carries on the section before it. See CaseStudySection. */
  continues = false,
  id = null,
  children = null,
}) => {
  const headingId = useId();

  return (
    <CaseStudySection
      tone={tone}
      background={background}
      continues={continues}
      id={id}
      className="cs-feature"
      innerClassName="cs-feature__inner"
      aria-labelledby={title ? headingId : null}
      data-align={align === 'start' ? 'start' : undefined}
    >
      <SectionHeading
        id={headingId}
        title={title}
        eyebrow={eyebrow}
        subheading={subheading}
        className="cs-feature__heading"
      />

      {intro && <CaseStudyBody content={intro} className="cs-feature__intro" />}

      {(children || media) && (
        <div className="cs-feature__stage">
          {children ? (
            <CaseStudyMedia autoHeight caption={caption}>
              {children}
            </CaseStudyMedia>
          ) : (
            renderMedia(media, { caption })
          )}
        </div>
      )}

      {takeaway && <CaseStudyBody content={takeaway} className="cs-feature__takeaway" />}
    </CaseStudySection>
  );
};

export default FeatureSection;
