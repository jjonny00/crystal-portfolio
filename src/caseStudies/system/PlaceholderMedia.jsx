// src/caseStudies/system/PlaceholderMedia.jsx
//
// Stands in for artwork that has not been supplied yet. It fills the exact box
// the real media will occupy, so swapping it out later is a content change
// (`src` on the media prop) and never a layout change.
//
// Two kinds:
//
//   PlaceholderMedia  the original: a cross-hatched void, named to assistive
//                     tech always and on screen in dev builds.
//   SlotPlaceholder   an asset slot (src/caseStudies/assetSlots.js): a quiet
//                     tinted field in the section's ink naming the slot's ID and
//                     what it is. It only ever renders in dev and editorial
//                     builds (system/editorial.js); production leaves the slot
//                     out. Plain text, nothing to focus, open or download. What
//                     belongs there (the slot's note) is set under the frame by
//                     CaseStudyMedia (SlotNote), where a small frame can't clip it.

import React from 'react';

const PlaceholderMedia = ({ label }) => {
  const description = label || 'Placeholder — final media pending';

  return (
    <div className="cs-placeholder" role="img" aria-label={description}>
      <svg
        className="cs-placeholder__svg"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="0" y="0" width="100" height="100" className="cs-placeholder__x" />
        <line x1="0" y1="0" x2="100" y2="100" className="cs-placeholder__x" />
        <line x1="100" y1="0" x2="0" y2="100" className="cs-placeholder__x" />
      </svg>
      {import.meta.env.DEV && (
        <span className="cs-placeholder__label">{description}</span>
      )}
    </div>
  );
};

/** The field standing in for an asset slot: its ID and its short label. */
export const SlotPlaceholder = ({ slot }) => (
  <div className="cs-slot" data-slot={slot.id}>
    <span className="cs-visually-hidden">Placeholder for artwork still to come: </span>
    <span className="type-caption-caps cs-slot__id">{slot.id}</span>
    <span className="type-caption cs-slot__label">{slot.label}</span>
  </div>
);

/** What belongs in the slot, under its frame. Dev and editorial builds only. */
export const SlotNote = ({ slot, className = '' }) =>
  slot?.note ? (
    <p className={`type-caption cs-slot-note ${className}`.trim()}>
      <span className="cs-slot-note__id">{slot.id}</span> {slot.note}
    </p>
  ) : null;

export default PlaceholderMedia;
