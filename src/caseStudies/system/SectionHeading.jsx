// src/caseStudies/system/SectionHeading.jsx
//
// A section's h2, with two optional lines around it for a page told in
// chapters: an `eyebrow` above (a small label: "Year 01") and a `subheading`
// below (a quieter line: the tools of that chapter). The devlog's archive sets
// its intro the same way: eyebrow, headline, descriptor.
//
//   <SplitSection eyebrow="Year 02" title="Back to School" subheading="Unity · C#" … />
//
// With neither, it is the plain h2 every section has always rendered, class
// for class, so no existing case study changes. With either, the three are an
// <hgroup>: the eyebrow and subheading are the heading's own context, not
// headings of their own, so the outline (and a screen reader's heading list)
// keeps one entry per section. The section's own placement class (grid area,
// spacing) moves to the group, so the group sits where the heading did.

import React from 'react';

const SectionHeading = ({ id, title, eyebrow = null, subheading = null, className = '' }) => {
  if (!title) return null;

  const grouped = Boolean(eyebrow || subheading);
  const heading = (
    <h2
      className={`type-headline-sm cs-heading ${grouped ? '' : className}`.replace(/\s+/g, ' ').trim()}
      id={id}
    >
      {title}
    </h2>
  );

  if (!grouped) return heading;

  return (
    <hgroup className={`cs-heading-group ${className}`.trim()}>
      {eyebrow && <p className="type-caption-caps cs-eyebrow">{eyebrow}</p>}
      {heading}
      {subheading && <p className="type-subhead-sm cs-subheading">{subheading}</p>}
    </hgroup>
  );
};

export default SectionHeading;
