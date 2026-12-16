// src/lib/ctaInk.js
//
// The colour a project's CTA lights its type with (hover, keyboard focus; a
// little at rest, near the line's hottest point) on the scene: the project's
// accent, at full saturation, moved only as far as it has to to clear
// CTA_INK_CONTRAST against what is actually behind it. The label is warm ivory
// and the accent is in the line (cta.css); this is only the light on the type,
// and the line keeps the raw accent.
//
// The move is lightness alone, in OKLCH: the hue is held, and so is the
// chroma, except where sRGB has no colour that light at that chroma (a
// saturated red can't get lighter without some of its chroma going), where it
// keeps all it can. Lighter over the dark skies, darker over a light one (a
// project whose scrim sets `darkText`). An accent that is all but white
// (Second Sentence's) lights it pure white: the light, not a hue, is what
// tells its engaged state from its rest.
//
// What is behind it is measured, per project, and authored in projects.js
// (`scrim.backdrop`: the relative luminance of the settled preview behind the
// label, at its brightest over a dark sky or its darkest over a light wash;
// Dec 2026, 1728 x 1080, high tier). Each is measured against the project's
// own backdrop rather than one bound for all, so two near hues (Flying Axes'
// red, Forest Giant's red-orange) are not moved onto the same colour.
//
// CTA_INK_CONTRAST is WCAG's 3:1 for large text (the CTA is 24px and up, bold)
// with a little room for the scene's drift. Set it to 0 to fill every CTA with
// its raw accent.

export const CTA_INK_CONTRAST = 3.2;

// For a project with no measured backdrop: the bounds the dark skies and the
// light wash were measured at.
const DARK_BACKDROP_DEFAULT = 0.08;
const LIGHT_BACKDROP_DEFAULT = 0.76;

// All but white: fill with white.
const NEAR_WHITE_LIGHTNESS = 0.94;
const NEAR_WHITE_CHROMA = 0.03;

const LIGHTNESS_STEP = 0.004;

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

// OKLab (Björn Ottosson's matrices), and OKLCH from it.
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

// Unclamped, so a colour outside sRGB shows as one.
const oklabToLinear = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

const lchToLinear = (L, C, h) => oklabToLinear([L, C * Math.cos(h), C * Math.sin(h)]);
const inGamut = (rgb) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

// The colour at lightness L and hue h with as much of chroma C as sRGB holds.
const inGamutAt = (L, C, h) => {
  if (inGamut(lchToLinear(L, C, h))) return lchToLinear(L, C, h).map(clamp01);
  let low = 0;
  let high = C;
  for (let i = 0; i < 20; i += 1) {
    const mid = (low + high) / 2;
    if (inGamut(lchToLinear(L, mid, h))) low = mid;
    else high = mid;
  }
  return lchToLinear(L, low, h).map(clamp01);
};

const cache = new Map();

/**
 * The colour a project's CTA lights its type with, over the scene.
 * `lightBackdrop`: the preview's scrim is light (its `darkText`).
 * `backdropLuminance`: what was measured behind the CTA (`scrim.backdrop`).
 */
export const ctaAccentTextFor = (accent, lightBackdrop = false, backdropLuminance = null) => {
  const key = `${accent}|${lightBackdrop}|${backdropLuminance}`;
  if (cache.has(key)) return cache.get(key);

  const hex = /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : '#ffffff';
  const [L0, a, b] = linearToOklab(hexToLinear(hex));
  const C = Math.hypot(a, b);
  const h = Math.atan2(b, a);
  const backdrop = backdropLuminance ?? (lightBackdrop ? LIGHT_BACKDROP_DEFAULT : DARK_BACKDROP_DEFAULT);

  let result;
  if (L0 >= NEAR_WHITE_LIGHTNESS && C <= NEAR_WHITE_CHROMA) {
    result = '#ffffff';
  } else {
    const step = lightBackdrop ? -LIGHTNESS_STEP : LIGHTNESS_STEP;
    let colour = hexToLinear(hex);
    for (let L = L0; L >= 0 && L <= 1 && contrast(luminance(colour), backdrop) < CTA_INK_CONTRAST; L += step) {
      colour = inGamutAt(L, C, h);
    }
    result = linearToHex(colour);
  }

  cache.set(key, result);
  return result;
};
