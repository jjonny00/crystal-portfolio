// src/lib/ctaInk.js
//
// The colour a project's CTA is drawn in on the scene (desktop), and the one it
// brightens to on hover and focus.
//
// It starts as the project's accent and moves only as far as it has to to clear
// CTA_INK_CONTRAST against what is actually behind it: lighter over the dark
// skies, darker over a light one (a project whose scrim sets `darkText`). The
// project's title keeps the accent exactly; the CTA is the one place the
// accent has to work as text on a bare scene. The knockout pill it replaced
// guaranteed its label's contrast with a fill, and a line of type has only its
// own colour to do that with.
//
// What is behind it is measured, per project, and authored in projects.js
// (`scrim.backdrop`: the relative luminance of the settled preview behind the
// label, at its brightest over a dark sky or its darkest over a light wash;
// Dec 2026, 1728 x 1080, high tier). Unadjusted, Flying Axes' red measured
// 2.8:1 there, Forest Giant's 2.3, GE's 2.6 and FundSeeder's green 1.7; Mesa
// and Second Sentence clear it many times over and don't move. Each lift is
// measured against the project's own backdrop rather than one bound for all,
// so two near hues (Flying Axes' red, Forest Giant's red-orange) are not
// lifted onto the same coral. The lift keeps the hue: a mix in OKLab toward
// white (or black), the least that clears the bar.
//
// CTA_INK_CONTRAST is WCAG's 3:1 for large text (the CTA is 24px and up, bold)
// with a little room for the scene's drift. Set it to 0 to draw every CTA in
// its raw accent.

export const CTA_INK_CONTRAST = 3.2;

// For a project with no measured backdrop: the bounds the dark skies and the
// light wash were measured at.
const DARK_BACKDROP_DEFAULT = 0.08;
const LIGHT_BACKDROP_DEFAULT = 0.76;

// How far toward white (or black) the highlight sits from the ink.
const HIGHLIGHT_ON_DARK = 0.42;
const HIGHLIGHT_ON_LIGHT = 0.3;

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

const hexToLinear = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => toLinear(c / 255));
};

const linearToHex = (rgb) => `#${rgb
  .map((c) => Math.round(clamp01(toGamma(clamp01(c))) * 255).toString(16).padStart(2, '0'))
  .join('')}`;

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// OKLab (Björn Ottosson's matrices).
const linearToOklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const oklabToLinear = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(clamp01);
};

const mixOklab = (from, to, t) => oklabToLinear(from.map((v, i) => v + (to[i] - v) * t));

const WHITE = linearToOklab([1, 1, 1]);
const BLACK = linearToOklab([0, 0, 0]);
const cache = new Map();

/**
 * `{ ink, highlight }` for a project's CTA over the scene.
 * `lightBackdrop`: the preview's scrim is light (its `darkText`).
 * `backdropLuminance`: what was measured behind the CTA (`scrim.backdrop`).
 */
export const ctaInkFor = (accent, lightBackdrop = false, backdropLuminance = null) => {
  const key = `${accent}|${lightBackdrop}|${backdropLuminance}`;
  if (cache.has(key)) return cache.get(key);

  const hex = /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#ffffff';
  const base = linearToOklab(hexToLinear(hex));
  const toward = lightBackdrop ? BLACK : WHITE;
  const backdrop = backdropLuminance ?? (lightBackdrop ? LIGHT_BACKDROP_DEFAULT : DARK_BACKDROP_DEFAULT);

  let ink = hexToLinear(hex);
  for (let t = 0; t <= 1.0001 && contrast(luminance(ink), backdrop) < CTA_INK_CONTRAST; t += 0.01) {
    ink = mixOklab(base, toward, t);
  }
  const inkLab = linearToOklab(ink);
  const highlight = mixOklab(inkLab, toward, lightBackdrop ? HIGHLIGHT_ON_LIGHT : HIGHLIGHT_ON_DARK);

  const result = { ink: linearToHex(ink), highlight: linearToHex(highlight) };
  cache.set(key, result);
  return result;
};
