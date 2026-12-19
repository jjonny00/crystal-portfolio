// src/caseStudies/system/editorial.js
//
// The one switch for editorial scaffolding in the case studies: placeholders for
// artwork still to come, the notes saying what belongs in them, and the dormant
// optional slots (src/caseStudies/assetSlots.js).
//
// On in a dev build (`npm run dev`), as the system's placeholder labels always
// were, and in a build made with `--mode editorial` (a preview build to share
// unfinished work: `npx vite build --mode editorial`, then `npm run preview`).
// Off in every default production build, where a missing asset is left out and
// none of the editorial text is shipped: these are literals once Vite has
// replaced import.meta.env, so the bundler drops the text they guard.

export const SHOW_EDITORIAL = import.meta.env.DEV || import.meta.env.MODE === 'editorial';

/**
 * The optional slots are off even here, until asked for. In the browser's
 * console, then reload:
 *
 *   localStorage.caseStudyOptionalSlots = 'on'      // preview all four
 *   delete localStorage.caseStudyOptionalSlots      // back to off
 */
export const OPTIONAL_SLOTS_KEY = 'caseStudyOptionalSlots';

export const previewOptionalSlots = () => {
  if (!SHOW_EDITORIAL || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(OPTIONAL_SLOTS_KEY) === 'on';
  } catch {
    return false;
  }
};
