# Case study system

A small set of reusable section components under `src/caseStudies/system/`, plus
one folder per case study. Adding the next case study should mean writing
content, supplying media, and composing existing sections — not designing or
coding a new page.

Deliberately independent of the crystal/facet/project-background system. A case
study opens as a full-page layer over the portfolio; the scroll position,
camera, and crystal state underneath are untouched, so closing one returns the
reader exactly where they were.

## Layout

```
src/caseStudies/
  registry.js               slug -> dynamic import (one line per case study)
  CaseStudyOverlay.jsx      mounts the case study over the portfolio
  system/                   the reusable system (see below)
  mesa/
    MesaCaseStudy.jsx       page composition
    mesaContent.js          copy + media descriptors
    TightOpenTightStages.jsx  case-study-specific visual
    mesa.css                case-study-specific visual styling only
    assets/
```

## The catalogue

Every section component, at every variation, filled with dummy copy at a
realistic length — the way to choose a layout for a new case study by looking
rather than guessing.

```
src/caseStudies/catalog/
  CatalogCaseStudy.jsx      one instance of every section and variation
  catalogContent.js         filler copy at real lengths
  catalogProject.js         the stand-in project supplying its two greys
```

Two ways in, both rendering the same component:

- **/catalog.html** — a page of its own, no portfolio around it. Its entry is
  `src/catalog-main.jsx`, registered as a second Vite input in
  `vite.config.js`, so it neither pulls the 3D app into its bundle nor ships
  itself with the portfolio. Sections sit still here: the staggered entry
  animations are scoped to `.cs-overlay`, which a standalone page has no reason
  to wrap itself in.
- **The hidden dev menu** (the button under Hide UI in `App.jsx`) — opens it as
  an overlay over the scene, entry animations and all.

It is not a project: no facet, no crystal, no entry in `projects.js`, and
nothing on the site links to it. Adding a section component or a variation to
the system means adding it to the catalogue too, or it quietly starts lying.

## Adding a case study

1. Add `caseStudySlug` and `caseStudyColors` (exactly two colours) to the
   project in `src/data/projects.js`. Nothing else about the case study lives
   there.
2. Create `src/caseStudies/<slug>/` with a content module and a JSX module that
   composes sections inside `<CaseStudyPage>`.
3. Add one line to `src/caseStudies/registry.js`.

A case study can also have pages of its own, each with a URL under the
project's: Second Sentence's is its devlog (an archive and an entry per page,
`docs/devlog.md`). The overlay takes a `subpath` and passes it, with the host's
`onNavigateSubpath`, through `CaseStudyNavContext`; every other case study
ignores it.

That is the whole wiring. The project's "read the case study" CTA already routes
through `App.jsx` → `CaseStudyOverlay`, and the module is dynamically imported,
so an unopened case study adds nothing to the initial bundle.

## Theming

Every case study has exactly two colours, published as `--cs-color-a` /
`--cs-color-b` on `.cs-root`. Sections choose which one is the background:

| tone | background | foreground |
| --- | --- | --- |
| `a` | colour A | colour B |
| `b` | colour B | colour A |

Components never name a colour — they resolve `--cs-bg` / `--cs-fg` from the
tone. Text weights come from `color-mix()` on the foreground, so muted body copy,
captions, and metadata labels stay correct in both tones automatically.

A section can also paint no background at all with `background="none"`, letting
the 3D scene show through it; foreground colours still come from its tone —
which works because the facet behind is already colour A, so tone-A ink lands on
the colour it was chosen against. `CaseStudyHero`, `FeatureSection` and
`SplitSection` take the prop. Every case study uses it twice: the hero sits
directly on the crystal facet, and one later section, at a turn in the story,
opens the page back onto it (Mesa's board progression, for one). Every other
section sits on colour B, so tone marks a chapter change rather than alternating
section by section. Two things follow automatically, and both matter if you add
another one:

- The case study must declare `entry: 'reveal'` in the registry, or the colour
  wash would paint over the very thing the hero is sitting on.
- The scene cannot freeze while any such section is near the viewport. The
  overlay reports that to `App.jsx`, so the freeze waits for the reader to scroll
  past it and resumes early enough (`SCENE_KEEPALIVE_MARGIN`) that scrolling back
  never lands on an empty frame.

## Sections

| Component | Shape |
| --- | --- |
| `CaseStudyHero` | Project name, case study title, intro, hero media, and the project's `metadata` (role, team, platform…) under the intro as a spec sheet: one ruled row per category, the label in small muted caps in its own column, the values stacked beside it. An optional `after` is a full-width row under it all (Forest Giant's compact gallery). Mobile is a different composition, not a shrunk grid. |
| `CaseStudyOverview` | Narrative + media in a content column. An optional `aside` puts one more piece of media in a right-hand column (46/54), level with the first paragraph and bleeding off the right edge; it stacks after the narrative below 1200px. |
| `SplitSection` | `direction="text-left"` / `"text-right"`. Media bleeds off the outer edge. Mobile collapses to title → body → media → caption. An optional `takeaway` closes the text column, since the media is beside it rather than above. |
| `SequenceSection` | Title, intro, a wide stage, caption, optional takeaway. |
| `FeatureSection` | Centred title, intro, a full-bleed stage, caption, optional takeaway. |
| `ConclusionSection` | Outcome items and reflection; two columns on desktop, stacked on mobile. `outcomeStyle="figure"` sets counts as large numerals with the unit beneath; `outcomeNote` is one line under them (a reporting date, said once). With no outcomes the reflection runs alone at the overview's measure. |

A body is a string, an array of strings, or React nodes mixed into that array —
which is how a list, a pull quote, or a one-off element enters a section without
a new component. Inline markup is `**bold**` and `*italic*` (a title, a
thought). Lists are styled by the
system, so a case study never needs CSS of its own for one.

`CaseStudyOverview`, `SplitSection`, `SequenceSection` and `FeatureSection`
also take, all optional:

- `eyebrow`: a small label above the heading (caption caps), and
  `subheading`: a line under it (a chapter's year, its tools). With either,
  the heading is an `<hgroup>` (`SectionHeading`); without, it is the plain
  `h2` it always was.
- `continues`: the section carries on the one before it (same tone, no
  heading), so its top padding goes and the one before closes up to it. For
  copy that runs on after a stage, or more than one stage in a chapter.

`CaseStudyCta` is the filled button for the one link a page ends on, placed in
a body or takeaway like any other node (Learning to Make Games' Follow
Development). `CaseStudyPage`'s `backIcon="back"` gives the way out an
arrow instead of a cross, for a page that goes back rather than closes.

`SequenceSection` and `FeatureSection` take arbitrary children as their stage.
Neither imposes a height — the stage is sized by whatever it contains, and that
child owns its own responsive behaviour. Supply `media` instead of children for
the standard image/placeholder treatment.

## The end of a case study

`CaseStudyPage` closes every case study with `NextProjectSection`, after the case
study's own sections, so no case study composes it: "Next Project", the next
project's name as a large link with an arrow, its subtitle, the facet map in the
section's ink with that project's fragment filled (no glow), and along a rule
"Previous · <name>" and "View All Work" (its arrow points up: All Work is the
level above a project). The arrows are the site's (`components/ui/Arrow`, the
hero CTA's shape). The order is the facet map's
(`FACET_MAP_ORDER`: Second Sentence, Mesa, FundSeeder, Flying Axes, Forest Giant, GE),
wrapping round at both ends, and every case study has the same block whether or
not the projects either side have case studies of their own.

- It is tone "a" in the next project's colours (its case study's, or its card's
  for a project without one: `lib/projectCardColors.js`), so the page hands
  over to that project; every case study ends on a tone-b section, so it stands
  apart.
  Its foot keeps clear of the bottom of the screen (the close button and the
  facet map's 104px dock on desktop, the bottom row of buttons on a phone).
- Project links go to that project's preview, as the facet map's index does: the
  host closes the case study and moves the scene on (App's
  `handleFacetMapProjectSelect`). "View All Work" goes where the nav's Work does.
- It learns the project and the host's handlers from `CaseStudyNavContext`
  (`system/caseStudyNav.js`), which `CaseStudyOverlay` provides from its
  `project` and `navigation` props. The prerendered page has no handlers, so
  there the links are plain links to the routes' URLs.
- The one place the case study system reaches into the facet map: it draws
  `FacetMapGlyph`. A project missing from the map's order (the catalogue) gets
  no block.

## Media

`CaseStudyMedia` is the single media primitive (images, and looping video by a
`video` base path: see `LoopVideo.jsx`, which also gives every loop a pause
button and an expand button into the device's own full-screen player;
`frame="screen" | "none"` for product captures): responsive sources, `contain` /
`cover`, aspect-ratio reservation (no layout shift), lazy loading below the fold,
optional enlargement, a `fullSrc` used only by the enlarged view, and
`noUpscale` (with `width`, the image's pixel width), which keeps an image at or
below 100% on the reader's screen and centres it when that caps it.
`MediaGallery` arranges several of them (`2-up`, `3-up`, `4-up` (two by two below
1200px), `stacked`, collapsing to
one column on phones) and hands the whole set to the viewer when one is opened.

`MediaRail` is the third arrangement: a row at one shared height, scrolled
horizontally when it overflows. Height is what it fixes and width follows each
item's own ratio — the reverse of `MediaGallery` — so a row of mixed ratios still
reads as one band. On phones it stays a row and becomes a scroller, with the next
item peeking past the edge; `height` and `mobileHeight` are the two dials, because
what reads well at each size depends on the media. At every width it runs the
full width of the viewport, with no inset on either side: the stages it sits in
hold other media off the edge, and the rail takes that back, so it belongs in a
`SequenceSection` or `FeatureSection` stage. Whenever the row overflows, a pair
of arrows sits above it at the top right, on the page gutter, stepping one item
at a time (each dims at its end); a row that fits renders no controls at all.
The rail measures this itself as it resizes and its images load, so a case study
never opts in. Mesa's "Every Move Changes the Board for Both Players" uses it for
the five screens of a turn. An item may caption itself (a step label): the
caption wraps to the item's picture rather than widening it, and a placeholder
item takes the rail's height and its declared ratio, like the image it stands in
for.

`FeaturedGallery` is the shape `MediaGallery` cannot make: one lead item beside a
grid of supporting ones, for a set too large for `3-up` with one member that is
the point. It derives the split between the two columns from the aspect ratios
its media declares, so the lead and the grid resolve to the same height at any
width — no case study has to tune it. On phones the lead moves above the grid and
the grid holds two columns (`mobileColumns={1}` for items that must be read in
place rather than enlarged; a landscape lead takes the full width, a portrait
one a share of it). Forest Giant uses it twice: the studio's work in its
overview, and a process-guide page beside two readable excerpts. The lead is
stretched out of flow on desktop, so it takes no caption of its own; caption the
supporting items or the set.

Media with no `src` renders `PlaceholderMedia` at the exact size the real asset
will occupy, naming the expected asset (always to assistive tech, and on screen
in dev builds). Replacing a placeholder is a content change, never a layout one.

### Enlargement

`MediaViewer.jsx` is the only module that knows which lightbox library is in use
(currently `yet-another-react-lightbox`, with the captions and zoom plugins).
Case studies only ever call `useMediaViewer().open(slides, index)` with our own
slide shape, and the implementation is lazily imported — the library and its
stylesheet stay out of the bundle until a reader enlarges something. Swapping
libraries means rewriting `MediaViewerLightbox.jsx` and nothing else.

## Enter / exit

`CaseStudyOverlay` runs a small phase machine — `closed → entering → open →
exiting → closed` — because closing cannot simply unmount: the layer has to stay
up while it fades.

Entry starts by clearing the stage: `ProjectFocusSection` fades its preview copy
(title, subhead, description, CTA) out the moment `viewMode` becomes
`caseStudy` — for projects with a full case study it does so *without* showing
the inline stub — so the crystal is briefly alone before the layer arrives.

Then two beats, after a deliberate pause:

1. **The colour wash.** After `offsetMs` of stillness, a plain backdrop in the
   hero's tone colour fades up over `washMs`. It is inline-styled rather than in
   `caseStudy.css` because it has to paint before the case study's chunk (and
   stylesheet) has loaded. The sections rise on the same curve, so the hero's own
   background joins the wash without a seam — same colour, invisible handover,
   whenever the chunk happens to arrive.
2. **The hero, staggered.** Project name → case study title → media → intro copy,
   `staggerMs` apart, each a fade plus a short rise.

All of it comes from `src/caseStudies/transitionTiming.js` — the one place to
retime the sequence. The overlay publishes those numbers onto itself as CSS
custom properties, so the stylesheet composes its delays from the same values
instead of keeping a second copy; `App.jsx` derives the scene-freeze delay from
them too. The hero's lead is not a number of its own: it is the camera's push
into the fragment (`projectToCaseStudy` in `src/config/projectRouteTiming.js`),
so the title arrives as the fragment opens on to the case study's colour. The
hero is in ~1.9s after the click.

That depends on the page mounting at the click. `App.jsx` fetches the case
study's chunk once its project has been up for the length of the camera's move
in (`preloadCaseStudy`), so the overlay renders it directly instead of waiting
on `React.lazy`; a case study opened sooner than that still loads lazily, and its
entrance starts whenever the chunk arrives.

Exit is a single fade of the whole layer, revealing the crystal — which has
already resumed rendering by then, since the scene thaws the moment `viewMode`
changes. The layer's own way out ("Close") fades a little longer
(`CASE_STUDY_RETURN_EXIT_MS`, over the first half of the camera's settle back
on to the fragment, `caseStudyToProject`), and the project's copy returns once it
has gone; the nav's ways out keep the quick `CASE_STUDY_EXIT_MS` fade.

Two constraints worth keeping if you edit these animations, both noted in the
stylesheet: never animate opacity on an ancestor of the fixed back button (an
in-flight opacity makes it a containing block, flinging the button to the bottom
of the scrolled document), and use `backwards` rather than `both` fill — every
end state here is the element's natural state, and a forwards fill would keep a
dozen elements on their own compositor layers for the whole visit.

The top nav's case-study colour is driven by the overlay, not by `viewMode`, so
it holds through the exit fade instead of snapping back to cream early.

## Scene freeze

The crystal is fully hidden behind an opaque case study, so rendering it is pure
waste — and a case study is exactly where the browser needs its budget for
images, scrolling, and the lightbox. `App.jsx` sets `paused` on `Fixed3DCanvas`
`SCENE_FREEZE_DELAY_MS` after a case study opens. That delay is derived from the
entry timing rather than guessed: the crystal is visible through the layer until
the colour wash is fully opaque, so freezing (and hiding) the canvas any earlier
would blink it out mid-transition. Retiming the entrance moves it. That switches the
Canvas to `frameloop="never"` — no `useFrame` callbacks, no draw calls, no
postprocessing — and hides the canvas with `visibility: hidden` so it is not
composited either.

`SceneFreezeGuard` (in `Fixed3DCanvas.jsx`) makes this safe. r3f's
`setFrameloop()` zeroes `clock.elapsedTime` on both stop and restart, which would
jump every `uTime` shader uniform and, worse, make the camera controller's
transition bookkeeping (`startedAt` is stored as an elapsed time) compute a
negative elapsed. The guard records the last rendered time each frame and
restores it in a layout effect the moment the loop restarts, before the first
frame renders. Do not remove it if you touch `frameloop`.

## Responsive behaviour

`system/caseStudy.css` owns every breakpoint. Fluid values are interpolated
between the two supplied reference widths (402px and 1728px) so both endpoints
land on the design. A case study should not need breakpoint CSS of its own; a
custom diagram dropped into a stage handles its own internal transformation.
