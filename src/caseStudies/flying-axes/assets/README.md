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
| `hero.media` | `venue-lanes.webp` (the fallback until FA-01 arrives) | `flying axes-60.jpg`, resized, 3:2 — the cage, uncropped (the package's `axes-cage.webp` is a smaller crop of the same photo) |
| `coach.scoreboard` | `scoreboard.webp` | `board_fa.jpg`, cropped to 943×629 (3:2) around the board, native resolution. Callout positions in the content file are measured against this crop, so re-cropping means re-measuring them. |
| `coach.gallery` | `coach-tablet.webp` · `scorecard.webp` | `flying axes-101.jpg` · `scorecard_01.jpg`, resized |
| `freeform.formats` | — | Drawn live by `GameModesComparison.jsx` |
| `freeform.booklet` | FA-02 · FA-03 (slots) | Around the World, booklet pages 20 and 21, beside the page-10 quote. Left out until the files arrive. |
| `venues.system` | — | Drawn live by `VenueSystem.jsx` (inside one venue; across three venues, each running alone, the same coach app update reaching each), with the numbered legend under it. FA-04 is retired and its ID not reused. |
| `venues.steps` | `build-display-test.webp` · `scoreboard-hardware.webp` · `build-install.webp` | The build strip under the diagram, rendered by `MediaRail`: tested, wired, installed. `scoreboard-hardware` is `backside.jpg`, unchanged frame. |

| `league.photos` | FA-05 · FA-06 · FA-07 (slots), FA-10 optional | League night, a 3-up (4-up with FA-10). The section is left out until at least one arrives. |

Not imported any more: `booklet-twenty-one.webp` (Twenty-One gave way to
Around the World, December 2026; the file stays here, unreferenced, so no
build ships it), `hero.webp` (the group photo), `scoreboard-in-venue.webp`,
`booklet-handicaps.webp`, `booklet-games.webp` and `session-mapping.webp`. The
score-entry placeholder is gone; a straight-on capture of the original coach
controls, if one is archived, is the first optional capture.
