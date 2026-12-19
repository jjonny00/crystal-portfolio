// src/caseStudies/system/useNavClearance.js
//
// How far a case study's first section (a case study's hero, the devlog's
// landing or an entry) starts below the site nav, measured rather than assumed.
// The nav stays where it is; the page leaves NAV_GAP_PX of clear space between
// the wordmark's lowest ink and the first content's ink (a title's capitals,
// the devlog's back link), whatever the wordmark does: one line on most phones,
// two where the nav's items leave it too little room (390px with the
// accessibility button showing), and the line under it from 768px up.
//
// Publishes `--cs-nav-clearance-measured` on the page's root. caseStudy.css
// uses it as the phone's clearance and as a floor under the desktop's own.
//
// Measured from layout (offsetTop, line metrics), not from on-screen boxes, so
// the entrance animations' transforms and the page's scroll never move it. It
// is measured again when fonts load and when the wordmark or the page changes
// size (wrapping, zoom, rotation, a scrollbar). The nav takes no safe-area
// inset and neither does this, so a notch is counted once, in the nav's own
// position, if ever.

import { useLayoutEffect } from 'react';

/** Clear space between the wordmark's ink and the first content's ink, in CSS px. */
export const NAV_GAP_PX = 22;

let canvasContext = null;
const measureContext = () => {
  if (!canvasContext) canvasContext = document.createElement('canvas').getContext('2d');
  return canvasContext;
};

const textMetrics = (text, style) => {
  const context = measureContext();
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const shown = style.textTransform === 'uppercase' ? text.toUpperCase() : text;
  return context.measureText(shown);
};

const firstTextNode = (root) => {
  if (!root) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.data.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      // Visually hidden text (a skip link, a label for assistive tech) is no ink.
      if (!parent || parent.closest('.cs-visually-hidden, .visually-hidden, .cs-skip-link')) {
        return NodeFilter.FILTER_REJECT;
      }
      const box = parent.getBoundingClientRect();
      return box.width > 1 && box.height > 1 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  return walker.nextNode();
};

/** The words of a text node, grouped into its rendered lines, top first. */
const textLines = (node) => {
  const range = document.createRange();
  const lines = [];
  const pattern = /\S+/g;
  let match;
  while ((match = pattern.exec(node.data))) {
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const box = range.getBoundingClientRect();
    if (!box.width && !box.height) continue;
    const line = lines.find((candidate) => Math.abs(candidate.top - box.top) < 2);
    if (line) line.words.push(match[0]);
    else lines.push({ top: box.top, words: [match[0]] });
  }
  return lines.sort((a, b) => a.top - b.top);
};

/** The lowest ink of an element's text, in page coordinates. */
const inkBottomOf = (element) => {
  const node = firstTextNode(element);
  if (!node) return null;
  const lines = textLines(node);
  const last = lines[lines.length - 1];
  if (!last) return null;
  const metrics = textMetrics(last.words.join(' '), getComputedStyle(node.parentElement));
  // A text range's box is the font's content area: its top is the baseline
  // less the font's ascent, the same ascent the canvas reports.
  return last.top + window.scrollY + metrics.fontBoundingBoxAscent + metrics.actualBoundingBoxDescent;
};

/** The wordmark's lowest ink, and the line under it where it shows. */
const wordmarkInkBottom = () => {
  const brand = document.querySelector('.site-nav__brand');
  if (!brand) return null;
  const name = inkBottomOf(brand.querySelector('a'));
  const descriptor = brand.querySelector('.site-nav__descriptor');
  const line =
    descriptor && getComputedStyle(descriptor).display !== 'none' ? inkBottomOf(descriptor) : null;
  if (name == null) return line;
  return line == null ? name : Math.max(name, line);
};

const layoutTop = (element) => {
  let top = 0;
  for (let current = element; current; current = current.offsetParent) top += current.offsetTop;
  return top;
};

/**
 * Where the first ink of a section sits below the top of its content box: the
 * top of the first line's capitals (or tallest letters), from layout alone.
 */
const firstInkOffset = (section) => {
  const node = firstTextNode(section);
  if (!node) return null;
  const element = node.parentElement;
  const style = getComputedStyle(element);
  const firstLine = textLines(node)[0];
  if (!firstLine) return null;
  const metrics = textMetrics(firstLine.words.join(' '), style);
  const ascent = metrics.fontBoundingBoxAscent;
  const capAscent = metrics.actualBoundingBoxAscent;

  let inkTop;
  if (style.display === 'inline') {
    // An inline box's top is its content area's: the baseline less the ascent.
    inkTop = layoutTop(element) + ascent - capAscent;
  } else {
    const contentTop =
      layoutTop(element) + element.clientTop + (parseFloat(style.paddingTop) || 0);
    const lineHeight = parseFloat(style.lineHeight);
    const contentArea = ascent + metrics.fontBoundingBoxDescent;
    const halfLeading = Number.isFinite(lineHeight) ? (lineHeight - contentArea) / 2 : 0;
    inkTop = contentTop + halfLeading + ascent - capAscent;
  }

  const sectionStyle = getComputedStyle(section);
  const sectionContentTop =
    layoutTop(section) + section.clientTop + (parseFloat(sectionStyle.paddingTop) || 0);
  return inkTop - sectionContentTop;
};

const FIRST_SECTION = '.cs-hero, .dl-top';

const useNavClearance = (rootRef) => {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return undefined;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const inkBottom = wordmarkInkBottom();
      const section = root.querySelector(FIRST_SECTION);
      const offset = section ? firstInkOffset(section) : null;
      if (inkBottom == null || offset == null) {
        root.style.removeProperty('--cs-nav-clearance-measured');
        return;
      }
      const value = `${Math.round(inkBottom + NAV_GAP_PX - offset)}px`;
      if (root.style.getPropertyValue('--cs-nav-clearance-measured') !== value) {
        root.style.setProperty('--cs-nav-clearance-measured', value);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    measure();

    // The wordmark wrapping or growing, and the page's own content changing
    // (the devlog moving between its landing and an entry) both resize one of
    // these; setting the same value again changes nothing, so this settles.
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    const brand = document.querySelector('.site-nav__brand');
    if (brand) observer.observe(brand);
    window.addEventListener('resize', schedule);
    const fonts = document.fonts;
    fonts?.ready.then(schedule);
    fonts?.addEventListener?.('loadingdone', schedule);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      fonts?.removeEventListener?.('loadingdone', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [rootRef]);
};

export default useNavClearance;
