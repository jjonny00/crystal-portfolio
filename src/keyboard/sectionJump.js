// src/keyboard/sectionJump.js
//
// J and K: the next and previous section of a page that scrolls, the way Gmail,
// Reddit and Feedly use them for the next and previous item. Case studies, the
// devlog (its archive and its entries) and Simple view's pages. The scene's own
// sections are camera moves, so there J and K are ↓ and ↑ (useSceneKeyboard).
//
// A section is one of the page's h1/h2 headings: the outline a screen reader's
// heading list shows. Headings inside a list item or an article are an item's
// title, not a section's (Simple view's project cards, the devlog's entry
// cards), so the archive moves between its parts (Latest, Earlier, About the
// devlog), not between entries.
//
// The page scrolls to the heading's section (its <section>, when the heading
// starts it, so the section's own space comes too) and the heading takes focus,
// so Tab carries on from there and a screen reader reads it. Character keys:
// off with the rest from the help dialog (WCAG 2.1.4).

import { characterKeysEnabled } from './shortcutPrefs';

/** 1 for J, -1 for K, 0 for anything else. */
export const sectionJumpKey = (event) => {
  if (!characterKeysEnabled() || event.shiftKey) return 0;
  const key = event.key?.toLowerCase();
  if (key === 'j') return 1;
  if (key === 'k') return -1;
  return 0;
};

/**
 * The page J and K move through: a case study (or the devlog) over the scene
 * or in Simple view, or Simple view's own page. Null on the scene's sections.
 */
// The topmost layer's: Learning to Make Games can be open over the devlog,
// which stays mounted (and inert) under it.
export const findReadingPage = () =>
  [...document.querySelectorAll('.cs-overlay main')].filter((main) => !main.closest('[inert]')).pop() ||
  (document.documentElement.classList.contains('simple-view') ? document.querySelector('main') : null);

const isStop = (heading) =>
  !heading.closest('li, article, [inert], [aria-hidden="true"]') && heading.getClientRects().length > 0;

// Where the page scrolls to for a heading: its section, when the heading is
// that section's first stop.
const scrollTargetFor = (heading, stops) => {
  const section = heading.closest('section');
  if (!section) return heading;
  const first = stops.find((stop) => section.contains(stop));
  return first === heading ? section : heading;
};

// The line a target sits on once scrolled to: the top of the viewport, less
// any scroll margin it asks for. A couple of px of slack for rounding.
const SLACK = 2;
const offsetFromLine = (target) =>
  target.getBoundingClientRect().top - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0);

const onScreen = (element) => {
  const rect = element.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight;
};

/**
 * Move to the next (1) or previous (-1) section of `page`. Returns whether it
 * took the key.
 */
export const jumpSection = (direction, page = findReadingPage()) => {
  if (!page || !direction) return false;
  const stops = [...page.querySelectorAll('h1, h2')].filter(isStop);
  if (!stops.length) return false;
  const targets = stops.map((stop) => scrollTargetFor(stop, stops));
  const offsets = targets.map(offsetFromLine);

  // By the scroll position: the first section below the line, or the last
  // one above it.
  let index = -1;
  if (direction > 0) index = offsets.findIndex((offset) => offset > SLACK);
  else offsets.forEach((offset, i) => { if (offset < -SLACK) index = i; });

  // By the last jump, while its heading is still on screen: at the bottom of
  // a page the last sections can't reach the line, so the scroll position
  // alone would keep choosing the same one.
  const current = stops.indexOf(document.activeElement);
  if (current >= 0 && onScreen(stops[current])) {
    if (direction > 0 && (index === -1 || index <= current)) index = current + 1;
    if (direction < 0 && index < current - 1) index = current - 1;
  }
  if (index < 0 || index >= stops.length) return true;

  const heading = stops[index];
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.setAttribute('data-key-landing', '');
  heading.focus({ preventScroll: true });
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  targets[index].scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  return true;
};
