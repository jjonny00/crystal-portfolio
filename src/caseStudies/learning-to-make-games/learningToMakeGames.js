// src/caseStudies/learning-to-make-games/learningToMakeGames.js
//
// Learning to Make Games, the personal retrospective at
// /about/learning-to-make-games. What its hosts need without loading the page
// itself (App, Simple view, the prerender): the stand-in record the
// case-study overlay renders it through, and where the reader came from.
//
// It is not a project. Like the component catalogue (catalogProject.js) it
// borrows the case-study system's shell, which takes its colours and its module
// from a project-shaped record; it is not in projects.js, has no fragment, no
// slot in the facet map's order and no Next Project block (its slug is not in
// FACET_MAP_ORDER). The page is its own chunk (registry.js), so About and the
// devlog carry nothing of it until it is opened.
//
// Two ways in, and the way back names the one the reader took:
//   About     the button beside the résumé (AboutSection)   Back to About
//   devlog    "Read the story" in the archive's intro        Back to Devlog
// A visit with neither (a shared link, a search result) goes back to About.

import projects from '../../data/projects';
import { RETROSPECTIVE_TITLE } from '../../data/siteCopy';
import { NAVIGATION_DESTINATIONS } from '../../navigation/navigationIntent';
import { getProjectBySlug, parsePath, pathFor } from '../../navigation/routes';

export const RETROSPECTIVE_SLUG = 'learning-to-make-games';

// The portfolio's own two colours rather than a project's: the dark the scene
// sits in (index.css --page-bg) and the cream ink of the nav, About and the art
// wall. Tone A, the dark, opens the page as About does; tone B, the cream, is
// the paper the later chapters are set on.
export const LEARNING_TO_MAKE_GAMES = Object.freeze({
  id: RETROSPECTIVE_SLUG,
  label: RETROSPECTIVE_TITLE,
  caseStudySlug: RETROSPECTIVE_SLUG,
  caseStudyColors: Object.freeze({ a: '#050505', b: '#FFFCEE' }),
});

export const RETROSPECTIVE_ORIGINS = Object.freeze({ ABOUT: 'about', DEVLOG: 'devlog' });

export const normalizeRetrospectiveOrigin = (origin) =>
  origin === RETROSPECTIVE_ORIGINS.DEVLOG ? RETROSPECTIVE_ORIGINS.DEVLOG : RETROSPECTIVE_ORIGINS.ABOUT;

/** The project whose case study is its devlog (Second Sentence): its scene id. */
export const DEVLOG_PROJECT_ID = (() => {
  const project = projects.find((item) => item.devlog && item.caseStudySlug);
  return project ? project.facetKey || project.id : null;
})();

/** The devlog's archive: the project's case study, at the project's URL. */
export const devlogArchivePath = () =>
  pathFor(NAVIGATION_DESTINATIONS.CASE_STUDY, DEVLOG_PROJECT_ID);

// A path in the devlog: its archive or one of its entries.
const isDevlogPath = (pathname) => {
  const route = parsePath(pathname);
  return Boolean(
    route?.destination === NAVIGATION_DESTINATIONS.CASE_STUDY && getProjectBySlug(route.slug)?.devlog
  );
};

/**
 * The previous page, when it was the devlog on this site (a plain link from
 * Simple view or a prerendered page, which loads this page fresh). Null
 * otherwise.
 */
export const devlogReferrer = () => {
  if (typeof document === 'undefined' || !document.referrer) return null;
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin !== window.location.origin) return null;
    return isDevlogPath(referrer.pathname) ? referrer : null;
  } catch {
    return null;
  }
};

/**
 * Where a reader arriving on the page's own URL came from: the history entry
 * remembers it across a reload and Back / Forward (useRouteSync's
 * `retrospective`); failing that, the page they followed the link from;
 * failing that, About.
 */
export const readArrivalOrigin = () => {
  if (typeof window === 'undefined') return RETROSPECTIVE_ORIGINS.ABOUT;
  const remembered = window.history.state?.retrospective;
  if (remembered) return normalizeRetrospectiveOrigin(remembered);
  return devlogReferrer() ? RETROSPECTIVE_ORIGINS.DEVLOG : RETROSPECTIVE_ORIGINS.ABOUT;
};
