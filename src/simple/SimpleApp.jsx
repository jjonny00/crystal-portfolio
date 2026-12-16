// src/simple/SimpleApp.jsx
//
// Simple view: the site without the 3D scene. What a browser without WebGL 2
// gets, what the page falls back to when the scene fails, and what a reader can
// ask for (`?view=simple`). See viewMode.js for when.
//
// Its own chunk, with no three.js in it. Every page is a real page: the links
// between them are plain links, and each URL loads its own prerendered HTML and
// comes back here. The routes are the scene's:
//
//   /, /work, /about        one page: hero, the work, About (SimpleHome),
//                           scrolled to the section the URL names
//   /work/<slug>[/devlog…]  the case study, through the same overlay the app
//                           uses, as the prerendered page already shows it
//   /about/comics           the art wall, through the app's own layer
//   /about/learning-to-make-games
//                           Learning to Make Games, through the same overlay
//                           as a case study
//
// The document scrolls (not a layer inside it), so the keyboard's Page Down,
// Space and arrows work from the first moment. html.simple-view undoes the
// scene's no-scroll rules for that (simpleView.css).

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './simpleView.css';
import Navigation from '../components/ui/Navigation';
import AboutSection from '../components/sections/AboutSection';
import { FACET_MAP_ORDER } from '../components/facetMap/facetMapData';
import Arrow, { CtaDownArrow } from '../components/ui/Arrow';
import Cta from '../components/ui/Cta';
import ArtWallLayer from '../artWall/ArtWallLayer';
import CaseStudyOverlay, { preloadCaseStudy } from '../caseStudies/CaseStudyOverlay';
import { ARRIVAL_EXIT_LABEL } from '../caseStudies/system/caseStudyExit';
import {
  LEARNING_TO_MAKE_GAMES,
  RETROSPECTIVE_ORIGINS,
  RETROSPECTIVE_SLUG,
  devlogArchivePath,
  devlogReferrer,
  readArrivalOrigin,
} from '../caseStudies/learning-to-make-games/learningToMakeGames';
import { backgroundColorForTone, foregroundColorForTone } from '../caseStudies/system/caseStudyTheme';
import { getProjectByAnyKey } from '../data/projects';
import {
  HERO_BODY_COPY,
  HERO_BODY_EMPHASIS,
  HERO_CTA_LABEL,
  HERO_HEADLINE_LINES,
} from '../data/siteCopy';
import { preloadEntryBody } from '../devlog/entries';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { MQ_MOBILE, MQ_REDUCED_MOTION } from '../config/breakpoints';
import { projectCardColors } from '../lib/projectCardColors';
import { NAVIGATION_DESTINATIONS } from '../navigation/navigationIntent';
import { getProjectBySlug, parsePath, pathFor, projectPath } from '../navigation/routes';
import { getPrerenderedScrollTop, removePrerenderedContent } from '../seo/prerenderedContent';
import { useDocumentHead } from '../seo/useDocumentHead';
import { SIMPLE_REASON, leaveSimpleView, retrySceneAfterFailure } from './viewMode';
import AccessibilityDialog from '../keyboard/AccessibilityDialog';
import { isHelpKey, isKeyClaimedElsewhere, projectNumberKey } from '../keyboard/keyTargets';
import { setAccessibilityDialogOpen } from '../keyboard/shortcutPrefs';
import { jumpSection, sectionJumpKey } from '../keyboard/sectionJump';

const WORK_PATH = pathFor(NAVIGATION_DESTINATIONS.OVERVIEW);
const ABOUT_PATH = pathFor(NAVIGATION_DESTINATIONS.ABOUT);
const HOME_PATH = pathFor(NAVIGATION_DESTINATIONS.HERO);

const go = (path) => () => window.location.assign(path);

/**
 * Fetches what the route's page needs before it mounts, so a case study taking
 * over its prerendered HTML does so in one pass, as the app's fast path does.
 */
export const preloadSimpleRoute = async (route) => {
  if (route?.retrospective) {
    await preloadCaseStudy(RETROSPECTIVE_SLUG);
    return;
  }
  if (route?.destination !== NAVIGATION_DESTINATIONS.CASE_STUDY) return;
  await Promise.all([
    preloadCaseStudy(getProjectBySlug(route.slug)?.caseStudySlug),
    route.entrySlug ? preloadEntryBody(route.entrySlug) : null,
  ]);
};

// ---------------------------------------------------------------------------
// The notice: why this is the simple version, and the way back where there is one.

const NOTICE_COPY = {
  [SIMPLE_REASON.UNSUPPORTED]:
    'This browser can’t run the site’s 3D scene, so you’re seeing the simple version: the same work, without the crystal.',
  [SIMPLE_REASON.FAILED]:
    'The 3D scene stopped working, so you’re seeing the simple version: the same work, without the crystal.',
  [SIMPLE_REASON.CHOSEN]: 'You’re seeing the simple version of the site, without the 3D scene.',
  [SIMPLE_REASON.REDUCED_MOTION]:
    'Your device is set to reduce motion, and the 3D version moves a lot, so you’re seeing the simple version: the same work, without the crystal.',
};

const NOTICE_ACTION = {
  [SIMPLE_REASON.FAILED]: { label: 'Try the 3D version again', onClick: retrySceneAfterFailure },
  [SIMPLE_REASON.CHOSEN]: { label: 'Switch to the 3D version', onClick: leaveSimpleView },
  [SIMPLE_REASON.REDUCED_MOTION]: { label: 'Switch to the 3D version', onClick: leaveSimpleView },
};

const SimpleNotice = ({ reason }) => {
  const copy = NOTICE_COPY[reason];
  if (!copy) return null;
  const action = NOTICE_ACTION[reason];
  return (
    <aside className="simple-notice" aria-label="About this version">
      <p className="type-body-sm simple-notice__copy">{copy}</p>
      {action && (
        <button type="button" className="type-body-sm simple-notice__action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </aside>
  );
};

// ---------------------------------------------------------------------------
// Home: hero, work, About.

const EMPHASIS_PATTERN = new RegExp(`\\b(${HERO_BODY_EMPHASIS.join('|')})\\b`);

const HeroBody = () =>
  HERO_BODY_COPY.split(EMPHASIS_PATTERN).map((piece, index) =>
    // split() with a capture group puts the matches at the odd indices.
    index % 2 === 1 ? <strong key={index}>{piece}</strong> : piece
  );

const ProjectCard = ({ project }) => {
  const id = project.facetKey || project.id;
  const { bg, fg } = projectCardColors(project);
  return (
    <li className="simple-card" id={`simple-project-${id}`} style={{ '--card-bg': bg, '--card-fg': fg }}>
      <div className="simple-card__body">
        <h2 className="type-headline-sm simple-card__title">
          {/* The card's one link, stretched over the whole card (simpleView.css). */}
          <a className="simple-card__link" href={projectPath(id)}>
            {project.label}
          </a>
        </h2>
        {project.subtitle && <p className="type-subhead-sm simple-card__subtitle">{project.subtitle}</p>}
        {project.description && <p className="type-body simple-card__description">{project.description}</p>}
        {project.metrics && <p className="type-body-sm simple-card__meta">{project.metrics}</p>}
        {project.roles && <p className="type-caption simple-card__meta">{project.roles}</p>}
        {project.cta && (
          // What the link opens, in the card's own words. Part of the card's
          // click target; the title is the link a screen reader announces.
          <span className="type-body-sm simple-card__cta" aria-hidden="true">
            {project.cta}
            <Arrow className="simple-card__arrow" />
          </span>
        )}
      </div>
    </li>
  );
};

// Which section a path lands on, and the nav item it lights.
const SECTION_FOR_DESTINATION = {
  [NAVIGATION_DESTINATIONS.OVERVIEW]: 'work',
  [NAVIGATION_DESTINATIONS.ABOUT]: 'about',
};
const NAV_LABEL_FOR_SECTION = { work: 'WORK', about: 'ABOUT' };
const PATH_FOR_SECTION = { top: HOME_PATH, work: WORK_PATH, about: ABOUT_PATH };
// Ids of their own: scroll-snap.css (in the page once the scene has been)
// pins #about and every [id^="project-"] to a clipped viewport-tall box.
const sectionDomId = (section) => (section ? `simple-${section}` : null);

const SimpleHome = ({ route, reason }) => {
  const isMobile = useMediaQuery(MQ_MOBILE);
  const reducedMotion = useMediaQuery(MQ_REDUCED_MOTION);
  const [section, setSection] = useState(() => SECTION_FOR_DESTINATION[route?.destination] || 'top');
  const headingRefs = { top: useRef(null), work: useRef(null), about: useRef(null) };

  const projects = useMemo(
    () => FACET_MAP_ORDER.map((id) => getProjectByAnyKey(id)).filter(Boolean),
    []
  );

  // The address and the head follow the section on screen, as they do in the
  // scene, so a copied URL lands where the reader was.
  const path = PATH_FOR_SECTION[section] || HOME_PATH;
  useDocumentHead(useMemo(() => parsePath(path), [path]));
  useEffect(() => {
    if (window.location.pathname !== path) {
      window.history.replaceState(window.history.state, '', path);
    }
  }, [path]);

  // Arriving on /work, /about or a project: start there.
  useLayoutEffect(() => {
    const target =
      route?.destination === NAVIGATION_DESTINATIONS.PROJECT
        ? document.getElementById(`simple-project-${route.projectId}`)
        : document.getElementById(sectionDomId(SECTION_FOR_DESTINATION[route?.destination]));
    target?.scrollIntoView({ block: 'start' });
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Which section is on screen: the one across the middle of the window.
  useEffect(() => {
    const ids = ['top', 'work', 'about'];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setSection(entry.target.dataset.section);
        });
      },
      { rootMargin: '-50% 0px -50% 0px' }
    );
    ids.forEach((id) => {
      const element = document.getElementById(sectionDomId(id));
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, []);

  // A nav click: scroll there and take focus to its heading, so the keyboard
  // and a screen reader carry on from the section the reader asked for.
  const goToSection = useCallback(
    (id) => () => {
      const element = document.getElementById(sectionDomId(id));
      if (!element) return;
      element.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      const heading = headingRefs[id]?.current || element.querySelector('h1, h2');
      heading?.focus({ preventScroll: true });
    },
    // headingRefs holds stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reducedMotion]
  );

  // 1-6: a project's card, in the map's order, as the scene's keys go to its
  // preview. The card's link takes focus, so Enter opens it.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (isKeyClaimedElsewhere(event)) return;
      const number = projectNumberKey(event, projects.length);
      if (!number) return;
      const project = projects[number - 1];
      const card = document.getElementById(`simple-project-${project.facetKey || project.id}`);
      if (!card) return;
      event.preventDefault();
      card.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
      card.querySelector('.simple-card__link')?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [projects, reducedMotion]);

  // About's heading is the section's own; give it a focus target.
  useEffect(() => {
    const heading = document.querySelector('#simple-about .about-section__title');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      headingRefs.about.current = heading;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="simple-view">
      <Navigation
        activeLabel={NAV_LABEL_FOR_SECTION[section] || null}
        onHomeClick={goToSection('top')}
        onWorkClick={goToSection('work')}
        onAboutClick={goToSection('about')}
      />

      <main>
        <section id="simple-top" data-section="top" className="simple-hero" aria-labelledby="simple-hero-title">
          <div className="simple-hero__copy">
            <h1 id="simple-hero-title" className="simple-hero__title" tabIndex={-1} ref={headingRefs.top}>
              <span className="visually-hidden">Jon Shaw: </span>
              {HERO_HEADLINE_LINES.map((line, index) => (
                <React.Fragment key={line}>
                  {index > 0 && ' '}
                  <span className={`type-headline-lg simple-hero__line simple-hero__line--${index + 1}`}>
                    {line}
                  </span>
                </React.Fragment>
              ))}
            </h1>
            <p className="type-body-lg simple-hero__body">
              <HeroBody />
            </p>
            <Cta
              variant="primary"
              className="simple-hero__cta"
              href={WORK_PATH}
              onClick={goToSection('work')}
              lead={<CtaDownArrow className="simple-hero__cta-arrow" />}
            >
              {HERO_CTA_LABEL}
            </Cta>
          </div>
        </section>

        <SimpleNotice reason={reason} />

        <section id="simple-work" data-section="work" className="simple-work" aria-labelledby="simple-work-title">
          <h2 id="simple-work-title" className="type-caption-caps simple-work__title" tabIndex={-1} ref={headingRefs.work}>
            Selected Work
          </h2>
          <ul className="simple-work__list">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </ul>
        </section>

        <section id="simple-about" data-section="about" className="simple-about">
          {/* The scene's own About, in flow (simpleView.css lets it grow). The
              art wall link is a plain link to its page. */}
          <AboutSection visible isMobile={isMobile} />
        </section>
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// A case study, as its own page. The nav takes the colour of the section under
// it, as it does over the scene.

const SimpleCaseStudy = ({ route }) => {
  const project = getProjectBySlug(route.slug);
  const [tone, setTone] = useState(null);
  const activeTone = tone || 'a';
  const arrivalExit = useMemo(() => ({ label: ARRIVAL_EXIT_LABEL, onExit: go(WORK_PATH) }), []);

  return (
    <>
      <Navigation
        color={foregroundColorForTone(activeTone, project.caseStudyColors)}
        activeInk={backgroundColorForTone(activeTone, project.caseStudyColors)}
      />
      <CaseStudyOverlay
        project={project}
        open
        initiallyOpen
        initialScrollTop={getPrerenderedScrollTop()}
        onClose={go(WORK_PATH)}
        onToneChange={setTone}
        arrivalExit={arrivalExit}
        subpath={route.subpath}
      />
    </>
  );
};

// Learning to Make Games, as its own page. Back returns to the page it was
// opened from (the browser's Back, so that page comes back where the reader
// left it), or, for a reader who arrived some other way, loads it.
const homeReferrer = () => {
  if (!document.referrer) return null;
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin !== window.location.origin) return null;
    const route = parsePath(referrer.pathname);
    const home =
      route &&
      !route.artWall &&
      !route.retrospective &&
      [
        NAVIGATION_DESTINATIONS.HERO,
        NAVIGATION_DESTINATIONS.OVERVIEW,
        NAVIGATION_DESTINATIONS.ABOUT,
      ].includes(route.destination);
    return home ? referrer : null;
  } catch {
    return null;
  }
};

const SimpleRetrospective = () => {
  const [tone, setTone] = useState(null);
  const activeTone = tone || 'a';
  const colors = LEARNING_TO_MAKE_GAMES.caseStudyColors;
  const origin = useMemo(() => readArrivalOrigin(), []);
  const back = useCallback(() => {
    const fromDevlog = origin === RETROSPECTIVE_ORIGINS.DEVLOG;
    const came = fromDevlog ? devlogReferrer() : homeReferrer();
    if (came && window.history.length > 1) window.history.back();
    else window.location.assign(fromDevlog ? devlogArchivePath() : ABOUT_PATH);
  }, [origin]);
  const navigation = useMemo(
    () => ({ origin, onFollowDevelopment: go(devlogArchivePath()) }),
    [origin]
  );

  return (
    <>
      <Navigation
        color={foregroundColorForTone(activeTone, colors)}
        activeInk={backgroundColorForTone(activeTone, colors)}
      />
      <CaseStudyOverlay
        project={LEARNING_TO_MAKE_GAMES}
        open
        initiallyOpen
        initialScrollTop={getPrerenderedScrollTop()}
        onClose={back}
        onToneChange={setTone}
        navigation={navigation}
      />
    </>
  );
};

const SimpleArtWall = () => (
  <>
    <Navigation activeLabel="ABOUT" />
    <ArtWallLayer open initiallyOpen onBack={go(ABOUT_PATH)} />
  </>
);

// ---------------------------------------------------------------------------

const SimpleApp = ({ reason }) => {
  const route = useMemo(() => parsePath(window.location.pathname), []);

  // This page is the page now: the prerendered copy goes (a case study's is
  // replaced by the same markup in this commit), and the document scrolls.
  useLayoutEffect(() => {
    removePrerenderedContent();
    const root = document.documentElement;
    root.classList.add('simple-view');
    return () => root.classList.remove('simple-view');
  }, []);

  // `?`: the accessibility dialog and its shortcut list, on every page. Movement is the browser's own
  // scrolling here, with J / K for the next and previous section
  // (sectionJump.js); the list says so (AccessibilityDialog's simple mode).
  useEffect(() => {
    const onKeyDown = (event) => {
      if (isKeyClaimedElsewhere(event)) return;
      if (isHelpKey(event)) {
        event.preventDefault();
        setAccessibilityDialogOpen(true);
        return;
      }
      const jump = sectionJumpKey(event);
      if (jump && jumpSection(jump)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  let page;
  if (route?.destination === NAVIGATION_DESTINATIONS.CASE_STUDY) page = <SimpleCaseStudy route={route} />;
  else if (route?.artWall) page = <SimpleArtWall />;
  else if (route?.retrospective) page = <SimpleRetrospective />;
  else page = <SimpleHome route={route} reason={reason} />;

  return (
    <>
      {page}
      <AccessibilityDialog mode="simple" />
    </>
  );
};

export default SimpleApp;
