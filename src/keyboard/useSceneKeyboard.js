// src/keyboard/useSceneKeyboard.js
//
// The scene's keyboard: sections, projects, case studies. Every move goes
// through App's own handlers, the ones the nav, the facet map and the overview
// labels use, so a key runs exactly the camera move a click would. Nothing
// here touches the camera or the scroll position itself, except About's own
// scroller, which no handler moves.
//
//   ↓ Page Down Space      next section, in the scroll's order: the hero, Work,
//                          the projects (while one is up), About
//   ↑ Page Up Shift+Space  the one before
//   J / K                  the same, as in a case study (sectionJump.js)
//   ← →                    previous or next project (from Work: last or first)
//   Home / End             the hero / About
//   1-6                    a project, in the map's order (character keys: off
//                          from the help dialog)
//   Enter                  the project's case study
//   Escape                 project to Work, Work to the hero (a case study and
//                          the art wall close on their own Escape)
//
// In a case study (or the devlog) the page scrolls itself: 1-6 still choose a
// project, and J / K move between its sections (sectionJump.js).
//   ?                      the help dialog
//
// See AccessibilityDialog.jsx for the list as the reader sees it.

import { useEffect, useRef } from 'react';
import { FACET_MAP_ORDER } from '../components/facetMap/facetMapData';
import { getProjectByAnyKey } from '../data/projects';
import { msUntilExplosionMoveEnds } from '../lib/explosionTime';
import {
  focusWhenShown,
  isHelpKey,
  isKeyClaimedElsewhere,
  isOnControl,
  projectNumberKey,
} from './keyTargets';
import { setAccessibilityDialogOpen } from './shortcutPrefs';
import { jumpSection, sectionJumpKey } from './sectionJump';

const PROJECT_PREFIX = 'project-';
const projectSection = (projectId) => `${PROJECT_PREFIX}${projectId}`;

/**
 * What takes focus once a section is on screen. Nothing while a case study is
 * still over the scene (closing, it fades for a while, and takes focus into
 * itself as its page mounts): the section's heading waits until it has gone.
 */
export const findSectionLanding = (sectionId) => {
  if (document.querySelector('.cs-overlay')) return null;
  if (sectionId === 'hero') return document.querySelector('.hero-layer h1');
  if (sectionId === 'overview') return document.querySelector('ul[aria-label="Selected work"]');
  if (sectionId === 'about') return document.querySelector('#about .about-section__title');
  if (sectionId?.startsWith(PROJECT_PREFIX)) return document.querySelector(`#${sectionId} h2`);
  return null;
};

// The overview is ready for a project: its labels are up, and the camera's
// hero -> overview move (the fracture, the orbit, the settle) is over. Until
// then that move has the camera, and a project asked for meanwhile gets its
// fragment's turn but not its camera move, which ends on Work. The labels come
// up a few hundred ms before the move ends, so they alone are not enough. A
// project picked from the hero, or mid-move, goes through Work and waits for
// this: what a reader clicking a label would have had to do. A short margin
// past the move's end covers its last frame.
const MOVE_END_MARGIN_MS = 250;
const overviewReady = () => {
  const list = document.querySelector('ul[aria-label="Selected work"]');
  if (!list || Number(getComputedStyle(list).opacity) <= 0.5) return false;
  return msUntilExplosionMoveEnds(performance.now() - MOVE_END_MARGIN_MS) === 0;
};

const OVERVIEW_WAIT_MS = 15000;
let cancelOverviewWait = null;

const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// About scrolls inside itself when its copy is taller than the screen. A step of
// it, before the keys leave the section. Returns whether it moved.
const scrollAbout = (direction, page) => {
  const scroller = document.querySelector('#about .about-section');
  if (!scroller) return false;
  const room = direction > 0
    ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
    : scroller.scrollTop;
  if (room < 2) return false;
  const step = page ? scroller.clientHeight * 0.85 : 80;
  scroller.scrollBy({ top: direction * step, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  return true;
};

/**
 * @param {boolean} enabled  the scene is up for the reader (not behind the loader)
 * @param {() => {viewMode: string, artWallOpen: boolean, retrospectiveOpen: boolean,
 *   blocked: boolean, location: string|null}} getState  read on each press. `location` is the
 *   section the reader is on or headed to ('hero', 'overview',
 *   'project-project02', 'about'); null mid-scroll.
 * @param {{goHome, goWork, goAbout, goProject, openCaseStudy}} actions
 * @param {(sectionId: string) => void} onMove  told where a key sent the reader
 *   (App holds it as the location until the scroll settles there)
 */
const useSceneKeyboard = ({ enabled, getState, actions, onMove }) => {
  const latest = useRef(null);
  latest.current = { enabled, getState, actions, onMove };

  useEffect(() => {
    const onKeyDown = (event) => {
      const { enabled: live, getState: read, actions: act, onMove: moved } = latest.current;
      if (!live || isKeyClaimedElsewhere(event)) return;
      const state = read();
      if (state.blocked) return;

      if (isHelpKey(event)) {
        event.preventDefault();
        setAccessibilityDialogOpen(true);
        return;
      }
      if (state.artWallOpen) return;

      // Learning to Make Games reads like a case study but is no project's, so
      // the project keys stay out of it (its way out is its own Back); J and K
      // move through its sections.
      if (state.retrospectiveOpen) {
        const jump = sectionJumpKey(event);
        if (jump && jumpSection(jump)) event.preventDefault();
        return;
      }

      const order = FACET_MAP_ORDER;
      const goTo = (sectionId) => {
        event.preventDefault();
        // A newer move replaces one still waiting on the overview.
        cancelOverviewWait?.();
        cancelOverviewWait = null;
        if (sectionId === state.location) return;
        const toProject = sectionId.startsWith(PROJECT_PREFIX);
        if (
          toProject &&
          state.viewMode !== 'caseStudy' &&
          (state.location === 'hero' || state.location === 'overview') &&
          !overviewReady()
        ) {
          moved('overview');
          if (state.location === 'hero') act.goWork();
          const startedAt = performance.now();
          let frame = 0;
          const wait = () => {
            const now = latest.current.getState().location;
            // The reader went somewhere else (scrolled back up, say).
            if (now && now !== 'overview') {
              cancelOverviewWait = null;
              return;
            }
            if (now === 'overview' && overviewReady()) {
              cancelOverviewWait = null;
              latest.current.onMove(sectionId);
              latest.current.actions.goProject(sectionId.slice(PROJECT_PREFIX.length));
              focusWhenShown(() => findSectionLanding(sectionId));
              return;
            }
            if (performance.now() - startedAt < OVERVIEW_WAIT_MS) frame = requestAnimationFrame(wait);
            else cancelOverviewWait = null;
          };
          frame = requestAnimationFrame(wait);
          cancelOverviewWait = () => cancelAnimationFrame(frame);
          return;
        }
        moved(sectionId);
        if (sectionId === 'hero') act.goHome();
        else if (sectionId === 'overview') act.goWork();
        else if (sectionId === 'about') act.goAbout();
        else act.goProject(sectionId.slice(PROJECT_PREFIX.length));
        focusWhenShown(() => findSectionLanding(sectionId));
      };

      const number = projectNumberKey(event, order.length);
      if (number) {
        goTo(projectSection(order[number - 1]));
        return;
      }

      // J / K: next and previous section.
      const jump = sectionJumpKey(event);

      // A case study scrolls itself and closes on its own Escape; J and K move
      // through its sections.
      if (state.viewMode === 'caseStudy') {
        if (jump && jumpSection(jump)) event.preventDefault();
        return;
      }
      const location = state.location;
      if (!location) return;

      const projectIndex = location.startsWith(PROJECT_PREFIX)
        ? order.indexOf(location.slice(PROJECT_PREFIX.length))
        : -1;
      const onProject = projectIndex >= 0;
      const space = event.key === ' ' || event.key === 'Spacebar';
      if (space && isOnControl(event)) return;

      const forward =
        jump > 0 || (space && !event.shiftKey) || (!event.shiftKey && (event.key === 'ArrowDown' || event.key === 'PageDown'));
      const back =
        jump < 0 || (space && event.shiftKey) || (!event.shiftKey && (event.key === 'ArrowUp' || event.key === 'PageUp'));
      const page = event.key !== 'ArrowDown' && event.key !== 'ArrowUp';

      if (forward) {
        if (location === 'hero') goTo('overview');
        else if (location === 'overview') goTo('about');
        else if (onProject) goTo(projectIndex < order.length - 1 ? projectSection(order[projectIndex + 1]) : 'about');
        else if (location === 'about') {
          event.preventDefault();
          scrollAbout(1, page);
        }
        return;
      }

      if (back) {
        if (location === 'overview') goTo('hero');
        else if (onProject) goTo(projectIndex > 0 ? projectSection(order[projectIndex - 1]) : 'overview');
        else if (location === 'about') {
          if (scrollAbout(-1, page)) event.preventDefault();
          else goTo('overview');
        } else if (location === 'hero') event.preventDefault();
        return;
      }

      if (event.shiftKey) return;

      switch (event.key) {
        case 'ArrowRight':
          if (onProject) goTo(projectSection(order[(projectIndex + 1) % order.length]));
          else if (location === 'overview') goTo(projectSection(order[0]));
          return;
        case 'ArrowLeft':
          if (onProject) goTo(projectSection(order[(projectIndex - 1 + order.length) % order.length]));
          else if (location === 'overview') goTo(projectSection(order[order.length - 1]));
          return;
        case 'Home':
          goTo('hero');
          return;
        case 'End':
          goTo('about');
          return;
        case 'Enter': {
          if (!onProject || isOnControl(event)) return;
          const projectId = order[projectIndex];
          if (getProjectByAnyKey(projectId)?.caseStudySlug) {
            event.preventDefault();
            act.openCaseStudy(projectId);
          }
          return;
        }
        case 'Escape':
          if (onProject) goTo('overview');
          else if (location === 'overview') goTo('hero');
          return;
        default:
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
};

export default useSceneKeyboard;
