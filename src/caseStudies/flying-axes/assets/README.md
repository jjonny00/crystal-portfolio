# Flying Axes case study assets

Shipped media for the Flying Axes case study, imported by
`flyingAxesContent.js` rather than served from `/public` — see
`src/caseStudies/mesa/assets/README.md` for why, and for how a placeholder is
replaced (`src`, not `placeholder`).

Every file here was made from the supplied originals, not re-exported from
them: cropped where the page needs a particular frame, converted to WebP, and
sized to roughly what a retina screen can use (photographs at q72, graphics at
q80).

## Asset slots (December 2026)

The overhaul's missing artwork is listed in the slot manifest,
`src/caseStudies/assetSlots.js` (BR-03, FA-01 to FA-07, optional FA-08 to FA-11): file name, crop, ratio, drafted
alt text and caption for each. Until a slot has its file, development builds
show a labelled placeholder with the crop note, and production builds leave it
out (or fall back, where noted below). To fill one, put the file here under the
manifest's name, import it in `assetSlots.js` and set the slot's `src` (and
`alt`).

## Status

Slots follow the finishing pass (November 2026).

| Slot | Asset | Made from |
| --- | --- | --- |
| `hero.media` | FA-01: `coach-in-venue.webp` (2400×1600) | `356A4435.jpg` (3600×2587), cropped to 3:2 (40px off the top, the rest off the bottom, so the scoreboard keeps its top), resized. `venue-lanes.webp` (`flying axes-60.jpg`, the cage uncropped) stays the fallback in the content file |
| `coach.scoreboard` | `scoreboard.webp` | `board_fa.jpg`, cropped to 943×629 (3:2) around the board, native resolution. Callout positions in the content file are measured against this crop, so re-cropping means re-measuring them. |
| `coach.gallery` | `coach-tablet.webp` · `scorecard.webp` | `flying axes-101.jpg` · `scorecard_01.jpg`, resized |
| `freeform.formats` | — | Drawn live by `GameModesComparison.jsx` |
| `freeform.booklet` | FA-02 · FA-03: `around-the-world-setup.webp` · `around-the-world-reset.webp` (1440×864 each) | Around the World, booklet pages 20 and 21 (`aroundtheworld01.png` · `02.png`, 1645×987, the first trimmed 2px), beside the page-10 quote. Graphics, q80 |
| `venues.scoring` | — | Drawn live by `CageScoring.jsx` from Jon's mockups (December 2026): two coach tablets over the venue's Wi-Fi to its router, and each cage's scoreboard from the router, wide and narrow. It replaced `VenueSystem.jsx` and its legend. FA-04 is retired and its ID not reused. |
| `venues.steps` | `build-install.webp` · `build-display-test.webp` · `scoreboard-hardware.webp` | The build strip under the copy, rendered by `MediaRail`: installed first, then tested and wired. `scoreboard-hardware` is `backside.jpg`, unchanged frame. |

| `league.photos` | FA-05 · FA-06 · FA-07: `league-competitors.webp` · `league-reaction.webp` · `league-finish.webp` (2000×1333 each); FA-10 optional | League night, a 3-up (4-up with FA-10), from `356A4683.jpg` · `356A4851.jpg` · `356A4916.jpg`, each cropped to 3:2 (FA-05 mostly off the top, above the targets) and resized |

Not imported any more: `booklet-twenty-one.webp` (Twenty-One gave way to
Around the World, December 2026; the file stays here, unreferenced, so no
build ships it), `hero.webp` (the group photo), `scoreboard-in-venue.webp`,
`booklet-handicaps.webp`, `booklet-games.webp` and `session-mapping.webp`. The
score-entry placeholder is gone; a straight-on capture of the original coach
controls, if one is archived, is the first optional capture.
