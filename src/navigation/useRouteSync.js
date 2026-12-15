// src/navigation/useRouteSync.js
//
// Keeps the address bar on the page the reader is actually looking at, and makes
// Back and Forward move through the site the way a reader expects.
//
//   Scrolling between sections   replaceState. The URL follows along so it can
//                                always be copied, but scrolling does not pile
//                                up history entries.
//   Opening a case study         pushState. Back (or the phone's back swipe)
//                                closes it rather than leaving the site.
//   Moving within a case study   pushState (a devlog's archive and its entries,
//                                which share the layer: `caseStudySubpath`). Back
//                                returns to the page before, still inside it.
//   Closing it from the page     history.go(-depth), to step off every entry the
//                                case study pushed, so Back afterwards goes where
//                                it went before the case study was opened.
//   The art wall                 the same as a case study, one page deep: opening
//                                it pushes /about/comics, closing it from the page
//                                steps back off that entry, and Back closes it.
//   Learning to Make Games       the same again, over whatever it was opened
//                                from: About, or the devlog's case study, which
//                                stays open underneath it. Its entry records
//                                that case study (so Back and Forward know it is
//                                still there) and the origin, About or devlog,
//                                which names the way back and survives a reload.
//                                Closing it from the page steps back off its one
//                                entry; leaving both at once (the nav) steps
//                                back off the case study's entries too.
//
// Each case-study entry records its `depth`: how many entries this visit to the
// case study has pushed, up to and including it. The entry a reader arrived on
// from outside is 0, since it is not ours to step off.
//
// The scene and the content layer stay the source of truth; this only mirrors
// them into history, and turns a popped entry back into a navigation.

import { useCallback, useEffect, useRef, useState } from 'react';
import { NAVIGATION_DESTINATIONS } from './navigationIntent';
import { ART_WALL_PATH, RETROSPECTIVE_PATH, parsePath, pathFor } from './routes';

/** The URL for a settled scroll section id ('hero', 'project-project02', ...). */
export const settledSectionToPath = (sectionId) => {
  if (!sectionId) return null;
  if (sectionId === 'hero') return pathFor(NAVIGATION_DESTINATIONS.HERO);
  if (sectionId === 'overview') return pathFor(NAVIGATION_DESTINATIONS.OVERVIEW);
  if (sectionId === 'about') return pathFor(NAVIGATION_DESTINATIONS.ABOUT);
  if (sectionId.startsWith('project-')) {
    return pathFor(NAVIGATION_DESTINATIONS.PROJECT, sectionId.slice('project-'.length));
  }
  return null;
};

/** The scroll section a route lands on. Inverse of settledSectionToPath. */
export const routeToSectionId = (route) => {
  switch (route?.destination) {
    case NAVIGATION_DESTINATIONS.OVERVIEW:
      return 'overview';
    case NAVIGATION_DESTINATIONS.ABOUT:
      return 'about';
    case NAVIGATION_DESTINATIONS.PROJECT:
    case NAVIGATION_DESTINATIONS.CASE_STUDY:
      return route.projectId ? `project-${route.projectId}` : 'hero';
    default:
      return 'hero';
  }
};

// `retrospective`: Learning to Make Games' origin ('about' | 'devlog') on its
// own entries, null everywhere else. `caseStudy` beside it is the case study
// open underneath it (the devlog), if any.
const historyState = (caseStudyProjectId, depth = 0, artWall = false, retrospective = null) => ({
  crystalRoute: true,
  caseStudy: caseStudyProjectId || null,
  artWall: Boolean(artWall),
  retrospective: retrospective || null,
  depth: caseStudyProjectId || artWall || retrospective ? depth : 0,
});

/** How many entries back the layer's open began. Entries written before depth was recorded count as one. */
const entryDepth = (state) => {
  if (!state?.caseStudy && !state?.artWall && !state?.retrospective) return 0;
  return Number.isInteger(state.depth) ? state.depth : 1;
};

/**
 * @returns {string} the path the reader is on, for the document head.
 */
export const useRouteSync = ({
  initialRoute,
  // Where the reader is headed while the scene loads (App queues nav clicks
  // made before it exists). Defaults to the arrival route.
  preSceneRoute = initialRoute,
  sceneMounted,
  settledSection,
  caseStudyOpen,
  activeProjectId,
  // The page within the open case study (a devlog entry: 'devlog/<slug>'), or null.
  caseStudySubpath = null,
  onOpenCaseStudy,
  onCloseCaseStudy,
  onCaseStudySubpathChange,
  // The art wall: open, and how to open or close it from a popped entry.
  artWallOpen = false,
  onOpenArtWall,
  onCloseArtWall,
  // Learning to Make Games: open, where it was opened from, and how to open
  // (with that origin) or close it from a popped entry.
  retrospectiveOpen = false,
  retrospectiveOrigin = 'about',
  onOpenRetrospective,
  onCloseRetrospective,
  onNavigate,
}) => {
  const [routePath, setRoutePath] = useState(initialRoute.path);
  // Bumped when a history.go() we issued has landed, so the sync below runs
  // again against the entry it landed on.
  const [historyTick, setHistoryTick] = useState(0);

  const awaitingPopRef = useRef(false);
  const openedFromHistoryRef = useRef(false);
  const lastCaseStudyOpenRef = useRef(caseStudyOpen);
  const lastSubpathRef = useRef(caseStudyOpen ? caseStudySubpath : null);
  const routePathRef = useRef(initialRoute.path);
  const caseStudyOpenRef = useRef(caseStudyOpen);
  caseStudyOpenRef.current = caseStudyOpen;
  const lastArtWallOpenRef = useRef(artWallOpen);
  const artWallOpenRef = useRef(artWallOpen);
  artWallOpenRef.current = artWallOpen;
  const artWallFromHistoryRef = useRef(false);
  const lastRetrospectiveOpenRef = useRef(retrospectiveOpen);
  const retrospectiveOpenRef = useRef(retrospectiveOpen);
  retrospectiveOpenRef.current = retrospectiveOpen;
  const retrospectiveFromHistoryRef = useRef(false);

  const callbacksRef = useRef({
    onOpenCaseStudy,
    onCloseCaseStudy,
    onCaseStudySubpathChange,
    onOpenArtWall,
    onCloseArtWall,
    onOpenRetrospective,
    onCloseRetrospective,
    onNavigate,
  });
  callbacksRef.current = {
    onOpenCaseStudy,
    onCloseCaseStudy,
    onCaseStudySubpathChange,
    onOpenArtWall,
    onCloseArtWall,
    onOpenRetrospective,
    onCloseRetrospective,
    onNavigate,
  };

  // The scroll container restores itself (it is not the document), and the
  // browser's own restoration would only fight the scene on a popped entry.
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    // Tag the entry the reader arrived on, so returning to it with Forward/Back
    // knows whether it was a case study.
    window.history.replaceState(
      historyState(
        caseStudyOpen ? activeProjectId : null,
        0,
        artWallOpen,
        retrospectiveOpen ? retrospectiveOrigin : null
      ),
      '',
      window.location.pathname
    );
    // Arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Before the scene exists the reader is wherever they arrived, or wherever
  // they have since asked to go; after, the settled section says. Mid-scroll
  // (null) holds the last URL.
  const subpath = caseStudyOpen ? caseStudySubpath || null : null;
  const derivedPath = retrospectiveOpen
    ? RETROSPECTIVE_PATH
    : artWallOpen
      ? ART_WALL_PATH
      : caseStudyOpen && activeProjectId
        ? pathFor(NAVIGATION_DESTINATIONS.CASE_STUDY, activeProjectId, subpath)
        : sceneMounted
          ? settledSectionToPath(settledSection)
          : preSceneRoute.path === ART_WALL_PATH || preSceneRoute.path === RETROSPECTIVE_PATH
            ? pathFor(NAVIGATION_DESTINATIONS.ABOUT)
            : preSceneRoute.path;

  useEffect(() => {
    if (awaitingPopRef.current) return;

    // Learning to Make Games: pushed over whatever it was opened from (the
    // case study under it keeps its own entries, and this one counts them, so
    // leaving both at once steps back off all of them), stepped back off when
    // closed from the page. A popped entry is already where it should be.
    const retrospectiveWasOpen = lastRetrospectiveOpenRef.current;
    lastRetrospectiveOpenRef.current = retrospectiveOpen;
    if (retrospectiveOpen && !retrospectiveWasOpen) {
      if (retrospectiveFromHistoryRef.current) {
        retrospectiveFromHistoryRef.current = false;
      } else {
        const beneath = caseStudyOpen ? activeProjectId : null;
        const beneathDepth = beneath ? entryDepth(window.history.state) : 0;
        window.history.pushState(
          historyState(beneath, beneathDepth + 1, false, retrospectiveOrigin),
          '',
          RETROSPECTIVE_PATH
        );
      }
      if (RETROSPECTIVE_PATH !== routePathRef.current) {
        routePathRef.current = RETROSPECTIVE_PATH;
        setRoutePath(RETROSPECTIVE_PATH);
      }
    }
    if (retrospectiveOpen) {
      // Held while it is up: the case study under it (if any) is already on
      // the entry, and the scene settling under a direct visit changes nothing.
      lastCaseStudyOpenRef.current = caseStudyOpen;
      lastSubpathRef.current = subpath;
      openedFromHistoryRef.current = false;
      return;
    }
    if (retrospectiveWasOpen) {
      const state = window.history.state;
      if (state?.retrospective) {
        const depth = entryDepth(state);
        // The case study under it closed in the same move (a nav link): off
        // its entries as well. Otherwise just this page's one.
        const steps = state.caseStudy && !caseStudyOpen ? depth : Math.min(depth, 1);
        if (steps > 0) {
          awaitingPopRef.current = true;
          window.history.go(-steps);
          return;
        }
      }
    }

    // The art wall: pushed when opened from the page, stepped back off when
    // closed from it. A popped entry is already where it should be.
    const artWallWasOpen = lastArtWallOpenRef.current;
    lastArtWallOpenRef.current = artWallOpen;
    if (artWallOpen && !artWallWasOpen) {
      if (artWallFromHistoryRef.current) {
        artWallFromHistoryRef.current = false;
      } else {
        window.history.pushState(historyState(null, 1, true), '', ART_WALL_PATH);
      }
      if (ART_WALL_PATH !== routePathRef.current) {
        routePathRef.current = ART_WALL_PATH;
        setRoutePath(ART_WALL_PATH);
      }
      return;
    }
    if (!artWallOpen && artWallWasOpen) {
      const wallDepth = window.history.state?.artWall ? entryDepth(window.history.state) : 0;
      if (wallDepth > 0) {
        awaitingPopRef.current = true;
        window.history.go(-wallDepth);
        return;
      }
    }

    const wasOpen = lastCaseStudyOpenRef.current;
    lastCaseStudyOpenRef.current = caseStudyOpen;
    const lastSubpath = lastSubpathRef.current;
    lastSubpathRef.current = subpath;
    const depth = entryDepth(window.history.state);

    if (caseStudyOpen && !wasOpen) {
      if (openedFromHistoryRef.current) {
        openedFromHistoryRef.current = false;
      } else if (derivedPath) {
        window.history.pushState(historyState(activeProjectId, 1), '', derivedPath);
      }
    } else if (!caseStudyOpen && wasOpen && depth > 0) {
      awaitingPopRef.current = true;
      window.history.go(-depth);
      return;
    } else if (
      caseStudyOpen &&
      wasOpen &&
      subpath !== lastSubpath &&
      derivedPath &&
      derivedPath !== window.location.pathname
    ) {
      // The reader moved within the case study (a devlog's archive to an entry,
      // one entry to the next). A popped entry already has the URL, so it never
      // gets here.
      window.history.pushState(historyState(activeProjectId, depth + 1), '', derivedPath);
    } else if (derivedPath) {
      // Also when only the case-study flag changed: a case study and its project
      // share a URL, and the entry has to say which one it is for Back/Forward.
      const caseStudyId = caseStudyOpen ? activeProjectId : null;
      if (
        derivedPath !== window.location.pathname ||
        (window.history.state?.caseStudy || null) !== caseStudyId
      ) {
        window.history.replaceState(historyState(caseStudyId, depth), '', derivedPath);
      }
    }

    if (derivedPath && derivedPath !== routePathRef.current) {
      routePathRef.current = derivedPath;
      setRoutePath(derivedPath);
    }
  }, [
    derivedPath,
    caseStudyOpen,
    activeProjectId,
    subpath,
    artWallOpen,
    retrospectiveOpen,
    retrospectiveOrigin,
    historyTick,
  ]);

  const handlePopState = useCallback((event) => {
    if (awaitingPopRef.current) {
      awaitingPopRef.current = false;
      setHistoryTick((tick) => tick + 1);
      return;
    }

    const route = parsePath(window.location.pathname);
    const caseStudyProjectId = event.state?.caseStudy || null;

    if (event.state?.retrospective || route?.retrospective) {
      // Forward onto Learning to Make Games, or Back onto it from the devlog
      // its button opened. The case study the entry records is under it.
      if (caseStudyProjectId && !caseStudyOpenRef.current) {
        openedFromHistoryRef.current = true;
        lastSubpathRef.current = null;
        callbacksRef.current.onOpenCaseStudy?.(caseStudyProjectId, null);
      } else if (caseStudyProjectId) {
        callbacksRef.current.onCaseStudySubpathChange?.(null);
      } else if (caseStudyOpenRef.current) {
        lastCaseStudyOpenRef.current = false;
        lastSubpathRef.current = null;
        callbacksRef.current.onCloseCaseStudy?.();
      }
      if (!retrospectiveOpenRef.current) {
        retrospectiveFromHistoryRef.current = true;
        callbacksRef.current.onOpenRetrospective?.(event.state?.retrospective || null);
      }
      return;
    }

    if (retrospectiveOpenRef.current) {
      // Back off it, onto About or the devlog underneath.
      lastRetrospectiveOpenRef.current = false;
      callbacksRef.current.onCloseRetrospective?.();
      if (
        !caseStudyProjectId &&
        !caseStudyOpenRef.current &&
        route?.destination === NAVIGATION_DESTINATIONS.ABOUT
      ) {
        routePathRef.current = route.path;
        setRoutePath(route.path);
        return;
      }
    }

    if (event.state?.artWall || route?.artWall) {
      // Forward onto the art wall (or Back onto it from a page it opened).
      if (!artWallOpenRef.current) {
        artWallFromHistoryRef.current = true;
        callbacksRef.current.onOpenArtWall?.();
      }
      return;
    }

    if (artWallOpenRef.current) {
      // Back off the art wall, onto About underneath it.
      lastArtWallOpenRef.current = false;
      callbacksRef.current.onCloseArtWall?.();
      if (route?.destination === NAVIGATION_DESTINATIONS.ABOUT) {
        routePathRef.current = route.path;
        setRoutePath(route.path);
        return;
      }
    }

    if (caseStudyProjectId) {
      // Forward into a case study, or Back onto one (or between its pages): it
      // is open on the entry's page. The entry's depth says how far back
      // closing it has to step.
      const entrySubpath = route?.subpath || null;
      lastSubpathRef.current = entrySubpath;
      if (!caseStudyOpenRef.current) {
        openedFromHistoryRef.current = true;
        callbacksRef.current.onOpenCaseStudy?.(caseStudyProjectId, entrySubpath);
      } else {
        callbacksRef.current.onCaseStudySubpathChange?.(entrySubpath);
      }
      return;
    }

    if (caseStudyOpenRef.current) {
      // Back out of a case study. The entries it pushed are behind us now.
      lastCaseStudyOpenRef.current = false;
      lastSubpathRef.current = null;
      callbacksRef.current.onCloseCaseStudy?.();
    }

    // Only move the scene if the entry is somewhere other than where it is.
    if (route && route.path !== routePathRef.current) {
      callbacksRef.current.onNavigate?.(route);
    }
  }, []);

  useEffect(() => {
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handlePopState]);

  return routePath;
};

export default useRouteSync;
