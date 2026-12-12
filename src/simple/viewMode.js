// src/simple/viewMode.js
//
// Which version of the site this visit gets.
//
//   'scene'   the site: the crystal, the scroll-driven camera, the loader.
//   'simple'  Simple view: the same copy, work and case studies as plain pages,
//             with no WebGL at all (src/simple/SimpleApp.jsx).
//
// Simple view is what a visit gets when
//
//   unsupported  the browser has no WebGL 2. three r163 needs it, so without it
//                the canvas cannot even be created. Decided at boot, before the
//                app chunk and the scene files are requested.
//   failed       the scene broke after boot: anything thrown while rendering the
//                app (SceneErrorBoundary, which is how a renderer that cannot get
//                a context reports itself), or a WebGL context lost and never
//                given back (WebGLContextWatch). The app is swapped out in place.
//   chosen       the reader asked for it: `?view=simple`, remembered in
//                localStorage until `?view=3d`.
//
// main.jsx reads this once at boot (resolveInitialView) and renders whichever
// it says, then follows it (useView) for a later failure.

import { useSyncExternalStore } from 'react';
import { createLogger } from '../utils/logger';

const logger = createLogger('view');

export const VIEW_SCENE = 'scene';
export const VIEW_SIMPLE = 'simple';

export const SIMPLE_REASON = {
  UNSUPPORTED: 'unsupported',
  FAILED: 'failed',
  CHOSEN: 'chosen',
};

const STORAGE_KEY = 'crystalView';
// A failure is remembered for the session: Simple view's links load real pages,
// and each would otherwise boot the scene again, show the loader, and fail again.
const FAILED_SESSION_KEY = 'crystalSceneFailed';
const QUERY_KEY = 'view';
// DEV only: `?view=nowebgl` answers as a browser without WebGL 2 would, for
// this load (nothing is remembered).
const QUERY_SIMULATE_UNSUPPORTED = 'nowebgl';

/**
 * Whether a WebGL 2 context can be created. The probe's context is released
 * straight away: browsers cap live contexts, and the scene needs one.
 */
export const supportsWebGL2 = () => {
  if (typeof document === 'undefined') return false;
  // A prerendered case study or art wall page has already asked, in its head,
  // to decide whether to preload the app (scripts/prerender.mjs).
  if (typeof window.__webgl2Probe === 'boolean') return window.__webgl2Probe;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
};

const readChoice = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === VIEW_SIMPLE;
  } catch {
    return false;
  }
};

const readFailedThisSession = () => {
  try {
    return window.sessionStorage.getItem(FAILED_SESSION_KEY) === '1';
  } catch {
    return false;
  }
};

/** Remember (true) or forget (false) the reader's choice of Simple view. */
export const setSimpleViewChoice = (on) => {
  try {
    if (on) window.localStorage.setItem(STORAGE_KEY, VIEW_SIMPLE);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: the choice lasts this page only.
  }
};

// `?view=simple` / `?view=3d` set or clear the choice and then leave the
// address, so a copied URL does not carry it. Returns the value it read.
const takeQueryChoice = () => {
  const params = new URLSearchParams(window.location.search);
  const value = params.get(QUERY_KEY);
  if (value == null) return null;
  if (value === VIEW_SIMPLE) setSimpleViewChoice(true);
  else if (value === '3d' || value === VIEW_SCENE) {
    setSimpleViewChoice(false);
    try {
      window.sessionStorage.removeItem(FAILED_SESSION_KEY);
    } catch {
      // Nothing remembered.
    }
  }
  params.delete(QUERY_KEY);
  const search = params.toString();
  window.history.replaceState(
    window.history.state,
    '',
    `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
  );
  return value;
};

let view = { mode: VIEW_SCENE, reason: null };
const listeners = new Set();

const setView = (next) => {
  view = next;
  listeners.forEach((listener) => listener());
};

/** Decides this visit's version. Call once, at boot, before anything loads. */
export const resolveInitialView = () => {
  const query = takeQueryChoice();
  const simulateUnsupported = import.meta.env.DEV && query === QUERY_SIMULATE_UNSUPPORTED;
  if (simulateUnsupported || !supportsWebGL2()) {
    view = { mode: VIEW_SIMPLE, reason: SIMPLE_REASON.UNSUPPORTED };
  } else if (readFailedThisSession()) {
    view = { mode: VIEW_SIMPLE, reason: SIMPLE_REASON.FAILED };
  } else if (readChoice()) {
    view = { mode: VIEW_SIMPLE, reason: SIMPLE_REASON.CHOSEN };
  } else {
    view = { mode: VIEW_SCENE, reason: null };
  }
  return view;
};

/**
 * The scene cannot go on: swap the app for Simple view. Once only; Simple view
 * is where the visit stays until the reader reloads.
 */
export const reportSceneFailure = (error) => {
  if (view.mode === VIEW_SIMPLE) return;
  logger.error('The 3D scene failed; switching to Simple view.', error);
  try {
    window.sessionStorage.setItem(FAILED_SESSION_KEY, '1');
  } catch {
    // Storage blocked: the next page tries the scene again.
  }
  setView({ mode: VIEW_SIMPLE, reason: SIMPLE_REASON.FAILED });
};

/** After a failure: forget it and load the page again, scene and all. */
export const retrySceneAfterFailure = () => {
  try {
    window.sessionStorage.removeItem(FAILED_SESSION_KEY);
  } catch {
    // Nothing remembered.
  }
  window.location.reload();
};

export const getView = () => view;

export const subscribeView = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** `{ mode, reason }`, following a later failure. */
export const useView = () => useSyncExternalStore(subscribeView, getView, getView);

/** Back to the scene: forget the choice and load the page again. */
export const leaveSimpleView = () => {
  setSimpleViewChoice(false);
  window.location.reload();
};

if (import.meta.env.DEV && typeof window !== 'undefined') {
  // Exercise the failure path without breaking anything: __simulateSceneFailure().
  globalThis.__simulateSceneFailure = () => reportSceneFailure(new Error('Simulated scene failure'));
}
