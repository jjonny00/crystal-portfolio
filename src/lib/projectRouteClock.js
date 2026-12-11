// src/lib/projectRouteClock.js
//
// The project move running now (config/projectRouteTiming.js): which route,
// for which project (and, project to project, from which), and when it started
// (performance.now ms). Published by the
// camera the moment the move's target is set; read by the copy and labels that
// come in during it, and by the scene to turn the fragment in step with it.
// Null when no such move is running (one cut short is cleared).

import { PROJECT_ROUTES } from '../config/projectRouteTiming';

let current = null;
const listeners = new Set();

export const markProjectRouteMove = (move) => {
  current = move
    ? {
      route: move.route,
      projectId: move.projectId ?? null,
      fromProjectId: move.fromProjectId ?? null,
      startedAt: move.startedAt,
      durationMs: move.durationMs,
    }
    : null;
  listeners.forEach((listener) => listener());
};

export const getProjectRouteMove = () => current;

export const subscribeProjectRouteMove = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const matching = (route, projectId) =>
  current &&
  current.route === route &&
  (projectId == null || current.projectId == null || current.projectId === projectId)
    ? current
    : null;

/**
 * Milliseconds from now until `route` (for `projectId`, if given) reaches its
 * copy's entry point (PROJECT_ROUTES[route].contentAt), never negative; null
 * when that move is not the one running.
 */
export const msUntilProjectRouteContent = (route, projectId = null) => {
  const move = matching(route, projectId);
  if (!move) return null;
  const at = move.startedAt + move.durationMs * PROJECT_ROUTES[route].contentAt;
  return Math.max(0, at - performance.now());
};

// Home from a case study leaves the way Work does for a moment, then hands over
// to the hero return (App's handleHomeClick), which was tuned on the camera's
// plain chase out of the close-up. App sets this from the click until the hero
// has the zone (or the exit is cancelled), and meanwhile the camera takes no
// timed move out of a case study.
let caseStudyExitChase = false;
export const keepCaseStudyExitChase = (on) => {
  caseStudyExitChase = Boolean(on);
};
export const isCaseStudyExitChaseKept = () => caseStudyExitChase;

// The camera's arrival at About, so About's copy comes in as the camera settles
// into its orbit rather than as the scroll lands (useAboutCopyReady). Published
// by the camera: `landsAt` (performance.now ms) as a timed move into About
// starts (projectToAbout, caseStudyToAbout, the hero's orbit to About), and
// `settled` once it has come to rest there and the orbit has begun, the only
// word a plain chase into About gives. Null away from About.
let aboutArrival = null;
const aboutListeners = new Set();

export const markAboutArrival = (next) => {
  if (next === aboutArrival) return;
  aboutArrival = next;
  aboutListeners.forEach((listener) => listener());
};

export const getAboutArrival = () => aboutArrival;

export const subscribeAboutArrival = (listener) => {
  aboutListeners.add(listener);
  return () => aboutListeners.delete(listener);
};

/** The running `route`'s dolly progress (0–1, eased), or null if it is not running. */
export const projectRouteProgress = (route, projectId = null) => {
  const move = matching(route, projectId);
  if (!move) return null;
  const u = (performance.now() - move.startedAt) / move.durationMs;
  return PROJECT_ROUTES[route].dollyEase(Math.min(1, Math.max(0, u)));
};
