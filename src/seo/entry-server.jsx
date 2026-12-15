// src/seo/entry-server.jsx
//
// Build-time renderer for scripts/prerender.mjs (built with `vite build --ssr`).
// Produces each route's readable body, the part a crawler or a link preview can
// read without running the 3D app:
//
//   a case study    the real case study, rendered through the same overlay and
//                   components the app uses, so it is the page itself on first
//                   paint and the app takes it over without a visible change
//   the art wall    likewise: the real wall, through the same layer the app uses
//   Learning to Make Games
//                   likewise, a case-study page over About
//   anything else   the page's copy as plain semantic HTML: name, role, intro,
//                   every project linking to its own URL, and About. Hidden
//                   from sighted readers (the loader and then the scene are what
//                   they see) but present for screen readers, crawlers, and
//                   anyone without JavaScript.

import React from 'react';
import { renderToString } from 'react-dom/server';
import projects from '../data/projects';
import {
  ABOUT_BLUESKY,
  ABOUT_PARAGRAPHS,
  ABOUT_RESUME,
  ABOUT_STATS,
  ABOUT_TITLE,
  ART_WALL_TITLE,
  HERO_BODY_COPY,
  HERO_HEADLINE_LINES,
  RETROSPECTIVE_TITLE,
} from '../data/siteCopy';
import ArtWallLayer from '../artWall/ArtWallLayer';
import CaseStudyOverlay, { preloadCaseStudy } from '../caseStudies/CaseStudyOverlay';
import { ARRIVAL_EXIT_LABEL } from '../caseStudies/system/caseStudyExit';
import {
  LEARNING_TO_MAKE_GAMES,
  RETROSPECTIVE_ORIGINS,
  RETROSPECTIVE_SLUG,
} from '../caseStudies/learning-to-make-games/learningToMakeGames';
import { foregroundColorForTone, normalizeCaseStudyColors } from '../caseStudies/system/caseStudyTheme';
import Navigation from '../components/ui/Navigation';
import { NAVIGATION_DESTINATIONS } from '../navigation/navigationIntent';
import {
  ART_WALL_PATH,
  RETROSPECTIVE_PATH,
  getPrerenderRoutes,
  getProjectBySlug,
  projectPath,
} from '../navigation/routes';
import { devlogFeedPath, devlogShareImagePath, getRouteMeta, renderHeadTagsHtml } from './seoMeta';
import { PERSON, SITE_NAME, SITE_URL } from './site';
import { devlogEntries, getEntryModulePath, preloadEntryBody } from '../devlog/entries';

export { SITE_URL, getPrerenderRoutes, getRouteMeta, renderHeadTagsHtml };

// For the devlog's feed and share cards (scripts/prerender.mjs).
export { SITE_NAME, devlogEntries, devlogFeedPath, devlogShareImagePath, projects };

const noop = () => {};

const sentenceCase = (lines) => lines.join(' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

// The live preview's copy.
const ProjectSummary = ({ project, headingLevel: Heading = 'h2' }) => (
  <article>
    <Heading>
      <a href={projectPath(project.facetKey || project.id)}>{project.label}</a>
    </Heading>
    <p>{project.subtitle}</p>
    <p>{project.description}</p>
    {project.metrics && <p>{project.metrics}</p>}
    {project.roles && <p>{project.roles}</p>}
  </article>
);

const AboutContent = ({ headingLevel: Heading = 'h2' }) => (
  // No id="about": the live page owns that one, and both are in the DOM for a
  // moment while the app takes over.
  <section aria-labelledby="prerender-about">
    <Heading id="prerender-about">{ABOUT_TITLE}</Heading>
    {ABOUT_PARAGRAPHS.map((paragraph) => (
      <p key={paragraph.slice(0, 24)}>{paragraph}</p>
    ))}
    <p>
      <a href={ABOUT_RESUME.href}>{ABOUT_RESUME.label}</a> ·{' '}
      <a href={RETROSPECTIVE_PATH}>{RETROSPECTIVE_TITLE}</a> ·{' '}
      <a href={ABOUT_BLUESKY.href}>{ABOUT_BLUESKY.label}</a> ·{' '}
      <a href={ART_WALL_PATH}>{ART_WALL_TITLE}</a>
    </p>
    <ul>
      {ABOUT_STATS.map((stat) => (
        <li key={stat.value}>
          {stat.value}: {stat.label}
        </li>
      ))}
    </ul>
  </section>
);

// Mirrors the live page's outline: the hero headline is the only h1, projects
// and About are h2.
const HomeContent = () => (
  <main>
    <h1>
      {PERSON.name}: {sentenceCase(HERO_HEADLINE_LINES)}
    </h1>
    <p>{HERO_BODY_COPY}</p>
    <section aria-label="Work">
      {projects.map((project) => (
        <ProjectSummary key={project.id} project={project} />
      ))}
    </section>
    <AboutContent />
  </main>
);

// A project without a case study: its own summary leads, then the rest of the
// work so the page is never a dead end.
const ProjectContent = ({ project }) => (
  <main>
    <article>
      <h1>{project.label}</h1>
      <p>{project.subtitle}</p>
      <p>{project.description}</p>
      {project.metrics && <p>{project.metrics}</p>}
      {project.roles && <p>{project.roles}</p>}
    </article>
    <section aria-label="More work">
      {projects
        .filter((other) => other.id !== project.id)
        .map((other) => (
          <ProjectSummary key={other.id} project={other} />
        ))}
    </section>
    <p>
      <a href="/">{PERSON.name}, {PERSON.jobTitle}</a>
    </p>
  </main>
);

/**
 * @param {object|null} route  a getPrerenderRoutes() entry, or null for the 404.
 * @returns {Promise<{ html: string, visible: boolean, caseStudySlug: string|null, modules: string[] }>}
 *   `visible` says whether the body is shown on first paint (a case study) or
 *   kept for screen readers and crawlers only. `modules` are further source
 *   modules the page renders (a devlog entry's body), whose chunks it preloads.
 */
export async function renderRoute(route) {
  if (route?.destination === NAVIGATION_DESTINATIONS.CASE_STUDY) {
    const project = getProjectBySlug(route.slug);
    const caseStudySlug = project.caseStudySlug;
    await Promise.all([
      preloadCaseStudy(caseStudySlug),
      route.entrySlug ? preloadEntryBody(route.entrySlug) : null,
    ]);
    const colors = normalizeCaseStudyColors(project.caseStudyColors);
    // The hero is tone "a", which is what the nav sits on at the top of the page.
    const navColor = foregroundColorForTone('a', colors);

    const html = renderToString(
      <>
        <Navigation color={navColor} onHomeClick={noop} onWorkClick={noop} onAboutClick={noop} onContactClick={noop} />
        <CaseStudyOverlay
          project={project}
          open
          initiallyOpen
          onClose={noop}
          arrivalExit={{ label: ARRIVAL_EXIT_LABEL, onExit: noop }}
          subpath={route.subpath}
        />
      </>
    );
    const entryModule = route.entrySlug ? getEntryModulePath(route.entrySlug) : null;
    return { html, visible: true, caseStudySlug, modules: entryModule ? [entryModule.slice(1)] : [] };
  }

  // The art wall: its own page on first paint, with the app's stylesheets
  // (`shell`), as a case study has.
  if (route?.artWall) {
    const html = renderToString(
      <>
        <Navigation activeLabel="ABOUT" onHomeClick={noop} onWorkClick={noop} onAboutClick={noop} onContactClick={noop} />
        <ArtWallLayer open initiallyOpen onBack={noop} />
      </>
    );
    return { html, visible: true, caseStudySlug: null, shell: true };
  }

  // Learning to Make Games: the page itself on first paint, as a case study
  // is. Its way back is About's until the app knows where the reader came from.
  if (route?.retrospective) {
    await preloadCaseStudy(RETROSPECTIVE_SLUG);
    const navColor = foregroundColorForTone(
      'a',
      normalizeCaseStudyColors(LEARNING_TO_MAKE_GAMES.caseStudyColors)
    );
    const html = renderToString(
      <>
        <Navigation color={navColor} onHomeClick={noop} onWorkClick={noop} onAboutClick={noop} onContactClick={noop} />
        <CaseStudyOverlay
          project={LEARNING_TO_MAKE_GAMES}
          open
          initiallyOpen
          onClose={noop}
          navigation={{ origin: RETROSPECTIVE_ORIGINS.ABOUT }}
        />
      </>
    );
    return { html, visible: true, caseStudySlug: RETROSPECTIVE_SLUG };
  }

  if (route?.destination === NAVIGATION_DESTINATIONS.PROJECT) {
    const project = getProjectBySlug(route.slug);
    return {
      html: renderToString(<ProjectContent project={project} />),
      visible: false,
      caseStudySlug: null,
    };
  }

  if (!route) {
    return {
      html: renderToString(
        <main>
          <h1>Page not found</h1>
          <p>
            There is nothing at this address. <a href="/">Go to {PERSON.name}&rsquo;s portfolio</a>.
          </p>
        </main>
      ),
      visible: true,
      caseStudySlug: null,
    };
  }

  return { html: renderToString(<HomeContent />), visible: false, caseStudySlug: null };
}
