// src/caseStudies/system/ConclusionSection.jsx
//
// Outcomes on the left, reflection on the right; stacked on mobile.
//
// Outcomes are a plain repeating structure — { value, detail } — with no cap on
// how many a case study lists. Every case study sets them the same way: the
// value in the section heading's face, a step under the headings beside it
// (type.css): a figure ("150K", "3 venues") a little larger than a result in
// words ("Recurring league nights"), every figure alike so peers carry equal
// weight. A value with a digit in it is a figure; `kind: 'figure'` or
// `'statement'` on an outcome says otherwise. The detail beneath it is the
// quieter line of evidence ("in the first week", "Reported in follow-up
// interviews"). `outcomeNote` is one line under the set (a reporting date,
// said once for all of them). The outcomes column sits beside the reflection
// on desktop and above it on a phone, in reading order.
//
// `ink` is the colour for the conclusion's quieter text (the details, the
// note and the reflection), for a palette whose usual muted mix falls short
// of 4.5:1 at those sizes: one colour, or one per tone ({ b: '#B51D2A' }),
// since a colour that reads on one tone may not on the other. Without one
// they take the section's own mixes.
//
// Kept for compatibility, unused by the case studies: `outcomeStyle="figure"`
// (large numerals), an outcome's `from` ("0 → 20") and `secondary`.
// With no outcomes, the reflection runs alone at the body copy's measure
// rather than leaving the outcomes column empty.

import React, { useId } from 'react';
import CaseStudySection from './CaseStudySection';
import CaseStudyBody, { CaseStudyInline } from './CaseStudyText';

const inkFor = (ink, tone) => (ink && typeof ink === 'object' ? ink[tone] || null : ink);

/** 'figure' for a count or amount, 'statement' for a result in words. */
const outcomeKind = (outcome) =>
  outcome.kind || (/\d/.test(String(outcome.value)) ? 'figure' : 'statement');

const valueClass = (outcome, figureStyle) => {
  if (figureStyle) return 'type-headline-lg';
  return outcomeKind(outcome) === 'figure' ? 'type-outcome-figure' : 'type-outcome-statement';
};

const ConclusionSection = ({
  outcomeTitle = 'Outcome',
  outcomes = [],
  /** 'text' (default) or 'figure': large numerals, the unit underneath. */
  outcomeStyle = 'text',
  /** One line under the outcomes, e.g. the date the figures are as of. */
  outcomeNote = null,
  lessonsTitle = 'Lessons Learned',
  lessons = null,
  /** Closing statement rendered at full emphasis under the reflection. */
  takeaway = null,
  /** The quieter text's colour, where the palette needs its own (see above). */
  ink = null,
  tone = 'b',
  id = null,
  children = null,
}) => {
  const outcomeHeadingId = useId();
  const lessonsHeadingId = useId();
  const hasOutcomes = Array.isArray(outcomes) && outcomes.length > 0;
  const figure = outcomeStyle === 'figure';

  return (
    <CaseStudySection
      tone={tone}
      id={id}
      className={hasOutcomes ? 'cs-conclusion' : 'cs-conclusion cs-conclusion--lessons-only'}
      innerClassName="cs-conclusion__inner"
      style={inkFor(ink, tone) ? { '--cs-conclusion-ink': inkFor(ink, tone) } : undefined}
      aria-labelledby={hasOutcomes ? outcomeHeadingId : lessonsHeadingId}
    >
      {hasOutcomes && (
        <div className="cs-conclusion__outcomes" data-style={outcomeStyle}>
          <h2 className="type-headline-sm cs-heading cs-conclusion__heading" id={outcomeHeadingId}>
            {outcomeTitle}
          </h2>
          <dl className="cs-outcomes">
            {outcomes.map((outcome, index) => (
              <div
                key={outcome.key || `${outcome.value}-${index}`}
                data-secondary={outcome.secondary ? '' : undefined}
              >
                <dt
                  className={`${valueClass(outcome, figure)} cs-outcome__value`}
                  data-kind={outcomeKind(outcome)}
                >
                  {outcome.from && (
                    <>
                      <span className="cs-outcome__from">{outcome.from}</span>
                      <span className="cs-outcome__arrow" aria-label="to">
                        →
                      </span>
                    </>
                  )}
                  <CaseStudyInline text={outcome.value} keyPrefix={`outcome-${index}`} />
                </dt>
                {outcome.detail && (
                  <dd className={`${figure ? 'type-body' : 'type-body-sm'} cs-outcome__detail`}>
                    <CaseStudyInline
                      text={outcome.detail}
                      keyPrefix={`outcome-detail-${index}`}
                    />
                  </dd>
                )}
              </div>
            ))}
          </dl>
          {outcomeNote && <p className="type-caption cs-outcome__note">{outcomeNote}</p>}
        </div>
      )}

      <div className="cs-conclusion__lessons">
        {lessonsTitle && (
          <h2 className="type-headline-sm cs-heading cs-conclusion__heading" id={lessonsHeadingId}>
            {lessonsTitle}
          </h2>
        )}
        <CaseStudyBody content={lessons} />
        {takeaway && (
          <p className="type-body cs-conclusion__takeaway">
            <CaseStudyInline text={takeaway} keyPrefix="conclusion-takeaway" />
          </p>
        )}
        {children}
      </div>
    </CaseStudySection>
  );
};

export default ConclusionSection;
