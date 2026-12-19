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
| `CaseStudyHero` | Project name, case study title, intro, hero media, and the project's `metadata` (role, team, platform…) under the intro as a spec sheet: one ruled row per category, the label in small muted caps in its own column, the values stacked beside it. An optional `mark` sets the project's mark opposite the name, exactly the name's font size tall (1em, square, centred on its capitals), in the section's foreground colour (a monochrome SVG used as a mask; `slotMark` in `assetSlots.js`); Second Sentence has none. An optional `after` is a full-width row under it all (Forest Giant's compact gallery). Mobile is a different composition, not a shrunk grid. |
| `CaseStudyOverview` | Narrative + media in a content column. An optional `aside` puts one more piece of media in a right-hand column (46/54), level with the first paragraph and bleeding off the right edge; it stacks after the narrative below 1200px. `asideLayout="figure"` is for a drawn figure instead (FundSeeder's strategy paths): text 45 / figure 55, inside the gutters, the text block and the figure centred on each other, the figure's caption kept with it. |
| `SplitSection` | `direction="text-left"` / `"text-right"`. Media bleeds off the outer edge. Mobile collapses to title → body → media → caption. An optional `takeaway` closes the text column, since the media is beside it rather than above. |
| `SequenceSection` | Title, intro, a wide stage, caption, optional takeaway. |
| `FeatureSection` | Centred title, intro, a full-bleed stage, caption, optional takeaway. |
| `ConclusionSection` | Outcome items and reflection; two columns on desktop, stacked on mobile. Every case study sets outcomes the same way: the value as a line in the heading face and the detail under it as a line of evidence. A value with a digit in it is a figure (`type-outcome-figure`, about 83% of the section title; 80% on phones); a result in words is a statement (`type-outcome-statement`, about 77%; 75% on phones); an outcome's `kind` overrides the guess. Details, the note and the reflection read the tone's foreground at 70% and 90%; a palette where that falls under 4.5:1 passes `ink` (a colour, or `{ a, b }` per tone) and they all take it (Flying Axes `#B51D2A`, Forest Giant 95%, GE full strength). `outcomeNote` is one line under them (a reporting date, said once). With no outcomes the reflection runs alone at the overview's measure. (`outcomeStyle="figure"`, `from` and `secondary` still work, but no case study uses them.) |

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
item peeking past the edge; no item is wider than 90% of the rail, so a landscape
picture is never cut off at the edge and each arrow press shows the next whole
item (the item's height gives way for a wide one, through `--cs-rail-item-ratio`); `height` and `mobileHeight` are the two dials, because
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
for. From 768px up an item's caption is inset from the picture's edge by
`--cs-bleed-inset`, since the rail runs edge to edge; phones keep the stage's own
inset.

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

### Diagrams

A process diagram is drawn in live SVG with the primitives in
`system/diagram.jsx` and styled by the `.cs-diagram` rules: `Box` (a step, or a
`frame` round other parts), `Connector` (orthogonal points with rounded bends;
the last point is the tip, which sits on the target box's outer edge, `edge()`;
the line stops at the head's base; `dashed` for a secondary path), `TextLines`.
One line weight, one head, one dash, all in the tone's colours, and the text
takes the type classes. Every arrow keeps at least `MIN_SHAFT` (16 units) of
straight line after its last bend (dev warns otherwise). A diagram draws a
wide and a narrow arrangement and picks one with a container query, so it
answers to the width it is given rather than the viewport; the drawing itself
is `aria-hidden` and the figure carries one written description of the same
facts. FundSeeder's `StrategyPaths` and `TierComparison` (plain HTML) and Flying
Axes' `VenueSystem` are the examples.

Media with no `src` renders `PlaceholderMedia` at the exact size the real asset
will occupy, naming the expected asset (always to assistive tech, and on screen
in dev builds). Replacing a placeholder is a content change, never a layout one.

### Asset slots

Artwork that is still to be made is listed once, in `src/caseStudies/assetSlots.js`:
an ID (`BR-01`, `FS-02`…), the file name it will have, its ratio, the crop or
drawing note, and the drafted alt text and caption. Content asks for one with
`slotMedia(id, extra)` (or `slotMark(id)` for a hero mark), which returns:

- the real media descriptor, once the slot has a `src` (and `alt`, unless it is a
  mark) and, for an optional slot, `enabled: true`;
- in dev and editorial builds, a labelled placeholder at the slot's ratio with
  the note under it (`SlotPlaceholder`, `SlotNote` in `PlaceholderMedia.jsx`): never
  a link, focus target, zoom or download;
- in a default production build, `null`. Galleries and rails drop `null` items, and
  a case study can fall back to an existing picture (`slotMedia('FA-01') ?? …`)
  or leave a section out when it has nothing to show.

The notes are written as `SHOW_EDITORIAL && '…'` (`system/editorial.js`), so a
production build drops them along with the placeholders. `SHOW_EDITORIAL` is
true in dev and in `npx vite build --mode editorial` (then `npm run preview`),
for showing the placeholders to someone without a dev server. Optional slots
are hidden even there until `localStorage.caseStudyOptionalSlots = 'on'` and a
reload.

To fill a slot: put the file in the case study's `assets/` folder under the
manifest's name, import it in `assetSlots.js`, set the slot's `src` (and check
its `alt`, `caption` and `ratio` against the real picture); for an optional
slot, also `enabled: true`.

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

The first heading (or a devlog entry's back link) clears the site's wordmark by
22px of visible space at scroll 0. `useNavClearance` (`CaseStudyPage`) measures
the wordmark's ink, however many lines it wraps to, and the first content's
ink offset, and sets `--cs-nav-clearance-measured` on the root; it re-measures
on resize and font load. The CSS keeps a fallback for the first paint.
