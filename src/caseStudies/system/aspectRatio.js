// src/caseStudies/system/aspectRatio.js
//
// Media descriptors declare their ratio as CaseStudyMedia's `aspectRatio`;
// FeaturedGallery derives its column split from it and MediaRail its phone
// sizing, so both read it the same way.

/**
 * Accepts the same values as CaseStudyMedia's `aspectRatio` — a number, '16/9',
 * or a bare '1.26' — and returns width ÷ height.
 */
export const parseAspectRatio = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string') return null;

  const [rawWidth, rawHeight] = value.split('/').map((part) => Number(part.trim()));
  if (!Number.isFinite(rawWidth) || rawWidth <= 0) return null;
  if (rawHeight === undefined) return rawWidth;
  return Number.isFinite(rawHeight) && rawHeight > 0 ? rawWidth / rawHeight : null;
};
