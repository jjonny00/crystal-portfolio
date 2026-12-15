// src/caseStudies/registry.js
//
// Slug -> case study module. Each entry is a dynamic import, so a case study
// (and its content, media metadata, and custom diagrams) only enters the bundle
// when a reader actually opens it.
//
// Adding a case study: create src/caseStudies/<slug>/, then add one line here
// and `caseStudySlug` + `caseStudyColors` to the project in src/data/projects.js.

/**
 * `entry` picks how the layer arrives:
 *   'wash'   — the project colour fades up over the scene, then content lands on
 *              it. The default, and what any hero with its own background wants.
 *   'reveal' — nothing covers the scene. For case studies whose hero has
 *              `background="none"` and sits directly on the crystal facet, a
 *              wash would paint over the very thing the hero is sitting on.
 */
const CASE_STUDY_MODULES = {
  // Second Sentence's case study is its devlog: the archive, and each entry at
  // a subpath of the project's URL (src/devlog/, docs/devlog.md). Its intro
  // paints no background of its own, as every hero here does, so the crystal
  // shows through it.
  secondsentence: {
    load: () => import('./secondsentence/SecondSentenceCaseStudy.jsx'),
    entry: 'reveal',
  },
  mesa: {
    load: () => import('./mesa/MesaCaseStudy.jsx'),
    entry: 'reveal',
  },
  fundseeder: {
    load: () => import('./fundseeder/FundSeederCaseStudy.jsx'),
    // Its hero and "The Next Rival Matters More Than First Place" paint no
    // background — they show the crystal — so nothing may cover the scene on
    // the way in.
    entry: 'reveal',
  },
  'flying-axes': {
    load: () => import('./flying-axes/FlyingAxesCaseStudy.jsx'),
    // Its hero and "Each Venue Could Run Independently" paint no background — they show the
    // crystal — so nothing may cover the scene on the way in.
    entry: 'reveal',
  },
  'ge-experience-centers': {
    load: () => import('./ge-experience-centers/GeExperienceCentersCaseStudy.jsx'),
    // Its hero and "Give Hosts Control of the Space" paint no background —
    // they show the crystal — so nothing may cover the scene on the way in.
    entry: 'reveal',
  },
  'forest-giant': {
    load: () => import('./forest-giant/ForestGiantCaseStudy.jsx'),
    // Its hero and "Give Project Leads Something They Can Use" paint no
    // background — they show the crystal — so nothing may cover the scene on
    // the way in.
    entry: 'reveal',
  },
  // Not a project either. Learning to Make Games, the personal retrospective at
  // /about/learning-to-make-games (learning-to-make-games/learningToMakeGames.js),
  // rendered through the same overlay over About or the devlog. Its hero paints
  // its own ground: there is no fragment behind it to show, so it washes in.
  'learning-to-make-games': {
    load: () => import('./learning-to-make-games/LearningToMakeGamesPage.jsx'),
    entry: 'wash',
  },
  // Not a project. A catalogue of every section component and variation, opened
  // from the hidden dev menu rather than linked from the site — see
  // CATALOG_PROJECT in App.jsx. Its own chunk, so it never ships to a reader.
  catalog: {
    load: () => import('./catalog/CatalogCaseStudy.jsx'),
    entry: 'wash',
  },
};

export const caseStudySlugs = Object.keys(CASE_STUDY_MODULES);

export const hasCaseStudy = (slug) =>
  Boolean(slug) && Object.prototype.hasOwnProperty.call(CASE_STUDY_MODULES, slug);

export const loadCaseStudy = (slug) =>
  hasCaseStudy(slug)
    ? CASE_STUDY_MODULES[slug].load()
    : Promise.reject(new Error(`Unknown case study slug: ${slug}`));

export const getCaseStudyEntry = (slug) =>
  (hasCaseStudy(slug) ? CASE_STUDY_MODULES[slug].entry : null) || 'wash';

export default CASE_STUDY_MODULES;
