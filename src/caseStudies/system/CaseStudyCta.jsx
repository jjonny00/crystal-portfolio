// src/caseStudies/system/CaseStudyCta.jsx
//
// A case study's own call to action: the site's filled button (the hero CTA,
// About's résumé, the case study's back button) in the section's ink, its
// label in the section's ground. For the one link a page ends on
// (Learning to Make Games: Follow Development), placed in a section's body or
// takeaway like any other node:
//
//   <SequenceSection … takeaway={[<CaseStudyCta key="cta" href="/work/…" label="Follow Development" />]} />
//
// A real link: `onClick` runs in-page on a plain click (the host's transition),
// and a modified click opens the URL as a link does. `arrow` is the site's
// arrow after the label ('right', or 'up-right' for a link on to another
// page); `nameSuffix` finishes its accessible name where the label alone is
// thin out of context, after the visible words so the name still starts with
// what the reader sees (WCAG 2.5.3).

import React from 'react';
import SquircleSurface from '../../components/ui/SquircleSurface';
import Arrow from '../../components/ui/Arrow';
import { inPageLinkHandler } from '../../navigation/linkClick';

const CaseStudyCta = ({ href, label, onClick = null, arrow = null, nameSuffix = null, className = '' }) => (
  <a
    className={`cs-cta ${className}`.trim()}
    data-arrow={arrow || undefined}
    href={href}
    onClick={onClick ? inPageLinkHandler(onClick) : undefined}
  >
    <SquircleSurface />
    <span className="cs-cta__label">
      {label}
      {nameSuffix && <span className="cs-visually-hidden"> {nameSuffix}</span>}
    </span>
    {arrow && <Arrow direction={arrow} className="cs-cta__arrow" />}
  </a>
);

export default CaseStudyCta;
