// src/keyboard/keyTargets.js
//
// Who a key press belongs to, and where focus lands after a keyboard move.
// Shared by the scene (useSceneKeyboard) and Simple view.

import { characterKeysEnabled, isAccessibilityDialogOpen } from './shortcutPrefs';

// Typing, and widgets with arrow keys of their own.
const OWNS_ITS_KEYS =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], ' +
  '[role="slider"], [role="listbox"], [role="menu"], [role="menubar"], [role="tablist"], ' +
  '[role="radiogroup"], [role="grid"], [role="tree"], dialog, video, audio';

// Space and Enter activate these; the page's shortcuts leave them alone.
const ACTIVATES = 'a[href], button, summary, label, [role="button"], [role="link"], [role="checkbox"], [role="switch"]';

/** A press the page's shortcuts must not take, whatever the key. */
export const isKeyClaimedElsewhere = (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return true;
  if (isAccessibilityDialogOpen()) return true;
  const root = document.documentElement;
  // The case studies' lightbox has the screen (and its own arrows).
  if (root.dataset.mediaViewer === 'open') return true;
  // The facet map's index is open: its list, its Escape.
  if (document.querySelector('.facet-map[data-open]')) return true;
  const target = event.target;
  return Boolean(target instanceof Element && target.closest(OWNS_ITS_KEYS));
};

/** Focus is on something Space or Enter would activate. */
export const isOnControl = (event) =>
  event.target instanceof Element && Boolean(event.target.closest(ACTIVATES));

/** `?`: the shortcuts list. A character key, so it can be turned off. */
export const isHelpKey = (event) => event.key === '?' && characterKeysEnabled();

/** 1-6: a project, by its place in the map's order. Null for any other key. */
export const projectNumberKey = (event, count) => {
  if (!characterKeysEnabled() || event.shiftKey) return null;
  const number = Number(event.key);
  return Number.isInteger(number) && number >= 1 && number <= count ? number : null;
};

// Focus nobody chose: the page itself, a heading an earlier move landed on (a
// case study closing hands focus back to the one it was opened from), or a
// case study's own root, which takes focus as its page mounts.
const isResting = (element) =>
  !element ||
  element === document.body ||
  element === document.documentElement ||
  element.classList?.contains('scroll-container') ||
  element.classList?.contains('cs-root') ||
  element.hasAttribute?.('data-key-landing');

const isShown = (element) => {
  if (!element.isConnected || element.closest('[inert]')) return false;
  if (!element.getClientRects().length) return false;
  return getComputedStyle(element).visibility === 'visible';
};

let cancelPending = null;

/**
 * After a keyboard move, focus the destination's heading (or list) once it is
 * on screen: the scene brings copy in on the camera's beat, and hidden copy
 * cannot take focus. The heading gets tabindex -1 and no ring (accessibility.css):
 * it marks the reading position, it doesn't act. Gives up if the reader moves
 * focus somewhere themselves first, or after a few seconds; a newer move
 * replaces an older one.
 *
 * Once landed it holds for a moment: a case study closing under a move can
 * mount its page once more on the way out, and that page takes focus as it
 * mounts. Focus taken by nobody's choice (isResting) in that moment comes back.
 */
const HOLD_MS = 1200;

export const focusWhenShown = (find, { timeoutMs = 8000 } = {}) => {
  cancelPending?.();
  const startedAt = performance.now();
  const startFocus = document.activeElement;
  let frame = 0;
  let landed = null;
  let landedAt = 0;
  const step = () => {
    const active = document.activeElement;
    if (landed) {
      if (active !== landed && !isResting(active)) {
        cancelPending = null;
        return;
      }
      if (active !== landed && isShown(landed)) landed.focus({ preventScroll: true });
      if (performance.now() - landedAt < HOLD_MS) frame = requestAnimationFrame(step);
      else cancelPending = null;
      return;
    }
    if (active !== startFocus && !isResting(active)) {
      cancelPending = null;
      return;
    }
    const element = find();
    if (element && isShown(element)) {
      if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
      element.setAttribute('data-key-landing', '');
      element.focus({ preventScroll: true });
      landed = element;
      landedAt = performance.now();
      frame = requestAnimationFrame(step);
      return;
    }
    if (performance.now() - startedAt < timeoutMs) frame = requestAnimationFrame(step);
    else cancelPending = null;
  };
  frame = requestAnimationFrame(step);
  cancelPending = () => cancelAnimationFrame(frame);
  return cancelPending;
};
