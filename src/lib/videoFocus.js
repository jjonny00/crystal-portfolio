// src/lib/videoFocus.js
//
// One video playing at a time, site-wide. One listener on the document hears
// every video start (media events do not bubble, but a capture listener on the
// document still hears them) and pauses whichever other video was playing.
//
// Who started it matters:
//   - The reader (a click, a play button, the browser's own controls, opening
//     a clip in the viewer): it plays, and every other video stops.
//   - The page, on its own (a loop starting as it scrolls into view): it
//     stops other loops the page started, but it never interrupts a video the
//     reader chose. It waits instead: it is paused straight away, and the
//     player shows its play button.
// Code that starts a video by itself says so with `markAutoStart(video)` just
// before `play()`; anything unmarked is the reader's. The mark lasts until the
// video next pauses.
//
// Ambient video is left out entirely: the art wall's moving covers are
// animated pictures, several on screen at once, and carry `data-ambient`.
//
// Installed the first time a player imports it; nothing runs until a video
// plays.

const AUTO = 'auto';

let installed = false;

const isFocusable = (node) =>
  typeof HTMLVideoElement !== 'undefined' &&
  node instanceof HTMLVideoElement &&
  !node.hasAttribute('data-ambient');

const startedByReader = (video) => video.dataset.startedBy !== AUTO;

const onPlay = (event) => {
  const video = event.target;
  // Already stopped again (several started in the same moment, and an
  // earlier one’s turn stopped this): nothing to settle.
  if (!isFocusable(video) || video.paused) return;
  const others = Array.from(document.querySelectorAll('video')).filter(
    (other) => other !== video && isFocusable(other) && !other.paused
  );
  if (others.length === 0) return;
  // The page's own start never interrupts the reader's choice: it waits.
  if (!startedByReader(video) && others.some(startedByReader)) {
    video.pause();
    return;
  }
  others.forEach((other) => other.pause());
};

const onPause = (event) => {
  const video = event.target;
  if (isFocusable(video)) delete video.dataset.startedBy;
};

export const installVideoFocus = () => {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('play', onPlay, true);
  document.addEventListener('pause', onPause, true);
};

/** Before a `play()` the page makes on its own (not the reader's choice). */
export const markAutoStart = (video) => {
  if (video) video.dataset.startedBy = AUTO;
};

installVideoFocus();
