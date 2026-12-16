# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install      # install dependencies
npm run dev      # start Vite dev server
npm run build    # production build + prerender (also the de facto type/compile check)
npm run build:share-images  # regenerate public/og/*.jpg + favicons (commit the output)
npm run build:facet-map     # regenerate src/data/facetMap.json from the fragment GLBs (commit the output; `build` fails if it is stale)
npm run devlog:new -- "Title"  # start a Second Sentence devlog entry (a draft) from the template; see docs/devlog.md
npm run preview  # serve the dist/ build for smoke testing
```

There is no test runner or `lint` script configured (no Jest/Vitest, no `lint` entry in package.json). ESLint config (`eslint.config.js`) exists but must be invoked directly: `npx eslint .`. Before committing, the project's own quality bar (per README) is `npm run build` followed by `npm run preview` for a manual smoke test — there is no automated test suite to lean on, so UI-affecting changes should be verified in the browser.

The codebase is JS/JSX except `src/ui/LoaderV2.tsx` (one TypeScript component, no `tsconfig.json` — Vite transpiles it directly).

## Architecture overview

This is a single-page 3D portfolio built with React + react-three-fiber/drei/postprocessing + Vite. The whole experience is one continuously-scrolling page: a crystal model whole→exploded→whole through four scroll zones (`hero` → `overview` → `projects` (6 sub-sections) → `about`), with a synchronized 3D camera and a parallel DOM-scroll content layer.

### Two parallel layers, one scroll position

- **`ScrollablePortfolio`** (`src/components/layout/`) is the real scrollable DOM content (text sections, project cards).
- **`Fixed3DCanvas`** (`src/components/layout/Fixed3DCanvas.jsx`) is a fixed-position `<Canvas>` that renders the crystal scene on top/behind the DOM layer; it is *not* itself scrolled. It reads the same scroll-derived state instead.
- Both are driven by one state machine, so changes to zone boundaries or project ordering need to stay consistent across both layers.
- The six project sections are in the scroll only while a project is up (`src/navigation/projectSectionsFlow.js`): from the overview, scrolling down reaches About. Choosing a project (`selectProjectAndNavigate`, App's `landProjectInScene`) puts them back; settling on hero/overview/About takes them out, holding the on-screen section still. Code that walks `.scroll-section`s must skip hidden ones with `isSectionInFlow`.

### Animation/state pipeline (read in this order to understand a bug)

1. **`useScrollProgress`** — turns raw container scroll position into a normalized progress value + velocity/fast-scroll flags.
2. **`MasterAnimationCoordinator`** (`src/components/three/MasterAnimationCoordinator.jsx`) — glue component. Feeds scroll progress into the animation controller, builds the `animationData` object, and clones its children (`Fixed3DCanvas`) with that data as props.
3. **`useUnifiedAnimationController`** (`src/hooks/useUnifiedAnimationController.js`) — the actual state machine. Maps scroll progress to `state`/`zone`/`cameraState`/`crystalForm`/`focusedFacet`/`focusedProject`, exposes direct-override escape hatches (`setDirectZoneOverride`, `setDirectProjectOverride`) used by nav clicks, and computes per-project scroll-section boundaries.
4. **`Fixed3DCanvas`** merges, in order: hardcoded `crystalConfig.js` defaults → device layout config (`src/config/layout/desktop.json` / `mobile.json`, validated by `src/lib/layout/parseLayout.js`, picked via `useLayoutConfig`) → live runtime overrides from the debug control panel (`App.jsx`'s `cameraRuntimeOverrides`/`projectRuntimeOverrides`) → per-project camera settings (`projectCameraSettings`). It then renders the crystal scene, lights, postprocessing, and the camera controller, and exposes an imperative ref API (`directSelectZone`, `modelsLoaded`, `updateBackground`) consumed by `App.jsx`'s nav handlers.
5. **`UnifiedCameraController`** (`src/components/three/UnifiedCameraController.jsx`, ~8000 lines) is the camera's `useFrame` writer — by far the largest and most failure-prone file in the repo. See "Camera system" below before touching it.

### Navigation intent

`src/navigation/navigationIntent.js` defines canonical destinations (`intro`/`hero`/`overview`/`about`/`project`/`caseStudy`) and a small requester factory. Top-nav clicks in `App.jsx` go through `requestNavigationIntent(...)`, which still ultimately calls the legacy `directSelectZone` + DOM `scrollToSection` pair — this is an intentionally incomplete migration (see `docs/navigation-intent-map.md`). Scroll-driven navigation does **not** go through this intent layer; it talks directly to `useUnifiedAnimationController`.

### URLs, prerendering and SEO

Every destination has a URL (`/`, `/work`, `/about`, `/work/<slug>`), defined only in `src/navigation/routes.js`. `npm run build` also runs an SSR build of `src/seo/entry-server.jsx` and `scripts/prerender.mjs`, which writes one flat HTML file per route (`work/mesa.html`) with its own head tags (`src/seo/seoMeta.js`) and readable body in `#prerender`, plus `sitemap.xml`, `robots.txt` and a static `404.html`. A case-study URL opens the case study immediately and loads the scene behind it (the "fast path"); other routes keep the loader, then land in place without the intro. `useRouteSync` mirrors scroll/case-study state into history. Read `docs/seo-and-routing.md` before touching routing, the loader gate in `App.jsx`, or `CaseStudyOverlay`'s `initiallyOpen` path. Slugs in `projects.js` are public URLs; don't rename them casually.

### Camera system — read the docs before editing

`UnifiedCameraController.jsx` is being incrementally replaced by a newer `CameraDirector`/"pilot" system (`src/camera/CameraDirector.js`, `src/camera/destinationResolver.js`, `src/camera/cameraPoseCompare.js`), but the legacy file still owns most transitions and contains the pilot activation/execution branches inline. Per-route ownership is controlled by DEV-only globals checked at runtime, e.g. `globalThis.__OVERVIEW_PROJECT_CAMERA_MODE__ = 'legacy'` forces the old code path; omitting it uses the pilot. Current defaults (see `docs/camera-pilot-selection.md`, `docs/camera-owner-map.md`):

| route | default owner |
|---|---|
| Overview ↔ Project, Project ↔ Project, Project ↔ Case study, Case study → Overview / About (the nav), Project → About, About → Overview | legacy controller, as timed project route moves (`driveProjectRouteMove`; timings in `src/config/projectRouteTiming.js`, clock in `src/lib/projectRouteClock.js`). The pilots for these routes are DEV opt-in only (`__OVERVIEW_PROJECT_CAMERA_MODE__ = 'pilot'` etc.); legacy is the default because it re-aims mid-flight. DEV `__PROJECT_ROUTE_MOVES__ = false` restores the plain chase for A/B. |
| Hero → About | orbit on the hero return's machinery (`driveHeroToAboutMove`, `ABOUT_ENTRY_CINEMATIC`) |
| Case study → Hero (the logo) | legacy chase out of the close-up (`1 − e^(−6t)` at the end of `useFrame`; `keepCaseStudyExitChase`), then the hero return |
| Hero → Overview | owning `HERO_OVERVIEW_PILOT` (`__HERO_OVERVIEW_CAMERA_MODE__`) |
| Anything else touching **About** | legacy only — known-buggy and explicitly out of scope for pilot migration |

Before changing camera behavior:
- Read `docs/camera-owner-map.md` (writer inventory + known conflict zones) and `docs/camera-pilot-selection.md` (why About and Hero↔Overview are excluded from migration).
- A DEV-only conflict detector exists: `src/camera/cameraWriteGuard.js`, exposed via `globalThis.__printCameraWriteGuardSummary()` / `__printCameraWriteGuardConflictDetails()`. Use it to check whether a change introduces a new dual-writer conflict on `position`/`orientation`/`fov`/`filmOffset`/`currentTarget` in the same frame.
- `docs/camera-legacy-state-audit.md`, `docs/camera-suppression-matrix.md`, and `docs/camera-director-pilot-*.md` document specific known bugs (About exit corruption, Hero↔Overview "end blip") — check whether your bug is already a documented, intentionally-deferred issue before re-diagnosing it.

### Project route moves

The moves between the index, the selected projects, their case studies and About (overview → project, project → project, project → case study, case study → project, case study → overview, case study → About, project → overview, project → About, About → overview) are timed moves from the live camera, not the legacy chase: per-route duration, a dolly ease for position and a framing ease for look target/FOV, and any motion the camera already has carried in (so a new destination mid-flight turns it rather than snapping it). `projectRouteTiming.js` is the one place to retime them, including when the copy waiting at the other end comes in (`contentAt`). The camera publishes each move to `projectRouteClock`; `ProjectFocusSection` (project copy), `FacetLabels` (index labels), `UnifiedCrystalScene` (the fragment's turn) and the case study's entrance (`caseStudies/transitionTiming.js`) all schedule off it, so keep them on that clock rather than adding timers. Reduced motion keeps the chase.

### Hero → Overview explosion sequence

`useHeroOverviewRuntime` (`src/hooks/useHeroOverviewRuntime.js`) is a small phase-based clock (`fractureCharge` → `explosionImpulse` → `bulletTimeSlowdown` → `overviewSettle`) started on the hero→overview zone crossing and reset when scrolling back to hero. Its timing constants live in `crystalConfig.js`'s `timing.heroOverviewRuntime` (also overridable via layout JSON). It's read by the camera controller and the fragment/particle burst components (`FractureBurstParticles`, `FractureRingImage`) to keep camera pushback and fragment motion synchronized — they must stay driven by the same shared clock rather than independent timers.

### Project/facet identity (two independent ID spaces, intentionally decoupled)

- **Project identity**: `project01`...`project06`, defined with content (title, description, images, tech list, mobile variants) in `src/data/projects.js`.
- **Scene facet identity**: `empathy`/`narrative`/`craft`/`system`/`leadership`/`exploration` — the semantic keys used throughout `crystalConfig.js` for positions/rotations/camera targets, and `facetA`...`facetF` — abstract slot order used by `src/data/facetSystem.js`.
- `facetSystem.js` provides the mapping helpers (`buildProjectFacetAssignment`, `getSceneKeyByProjectId`, etc.) that glue project IDs to scene facet keys. When adding/reordering projects, update the assignment via this module rather than hardcoding facet keys elsewhere.

### Performance & asset loading (V2 systems)

- `usePerformanceV2` / `PerformanceManagerV2` (`src/hooks/`, `src/utils/`) benchmark the device at startup (medium tier first, then attempts high if FPS thresholds are met, falls back to low) and produce a performance `profile` consumed for renderScale/PBR/texture/postprocessing settings. Tiers are defined in `src/utils/deviceProfiles.js`. Results are cached against app version + hardware fingerprint. Press **P** at runtime to open the live debug panel (`window.__PERF_DEBUG__`).
- The loader (`src/ui/LoaderV2.tsx`, `src/loader/`) shows three measured stages: bytes downloaded (app chunk + scene files, fetched once and handed to three's loaders through `THREE.Cache`), the performance test, and the scene being prepared behind it (mounted with the camera intro held via `introHold`). `main.jsx` paints it before the app chunk (`App.jsx`, split out) arrives. Read `docs/loader-v2-spec.md` before changing scene asset URLs (`src/config/assetPaths.js`) or what mounts when.
- Full behavior details (FPS thresholds, tier criteria) are documented in the README — don't restate them from memory, re-check `README.md` if tuning this system.

### Case studies

`src/caseStudies/` is a self-contained system, intentionally decoupled from the crystal/facet/project-background rendering. A project opts in with `caseStudySlug` + `caseStudyColors` (exactly two colours) in `projects.js`; `src/caseStudies/registry.js` maps the slug to a dynamically-imported module, and `CaseStudyOverlay` (mounted from `App.jsx` when `viewMode === 'caseStudy'`) renders it as a full-page layer over the portfolio without touching the scroll/camera state underneath. Reusable sections, the media/lightbox abstraction, and all responsive CSS live in `src/caseStudies/system/`; project content lives in `src/caseStudies/<slug>/`. Read `docs/case-study-system.md` before adding a case study or changing a section component — in particular, case studies should not need their own breakpoint CSS, and only `MediaViewerLightbox.jsx` may import the lightbox library. `CaseStudyPage` ends every case study with `NextProjectSection` (next and previous project in the facet map's order, and View All Work), which learns the project and App's handlers from `CaseStudyNavContext`; a case study never composes it.

### Second Sentence devlog

Second Sentence (`project01`, Slipstream's slot until Nov 2026; `/work/slipstream` redirects) has a devlog as its case study: the archive at `/work/secondsentence`, entries at `/work/secondsentence/devlog/<slug>`, which the overlay renders from its `subpath` (`CaseStudyNavContext`; history depth in `useRouteSync`). Entries are MDX in `src/devlog/content/entries/`, discovered and validated at build time by `scripts/devlog/vitePlugin.mjs` (`virtual:devlog`; drafts and future dates left out of production builds). `src/devlog/entries.js` is the only list. The project's preview is evergreen copy from `projects.js` and never reads entries; drafts that should not show even in dev are kept in `src/devlog/content/shelved/`. `npm run devlog:new -- "Title"` starts one. Read `docs/devlog.md` before changing it.

### Facet map

`src/components/facetMap/` is the small map of the six fragments that marks the current project on the previews and case studies (not the hero, overview or About), and opens the project index. It always has the screen's bottom right: a 104px dock on 768px and up, a disc in the phone's bottom row beside the card's CTA. Which project it marks comes from App's own state through `useFacetMapSelection` (no observer of its own), and it moves on the camera's route clock. The outlines are generated from the fragment GLBs (`npm run build:facet-map`, into `src/data/facetMap.json`; the build fails if it is stale). Choosing a project from it goes to that project's preview (App's `handleFacetMapProjectSelect`), closing a case study first; the camera's move out of a case study onto another project takes `caseStudyToProject.otherProjectDurationMs`. Read `docs/facet-map.md` before changing it.

### Learning to Make Games

`/about/learning-to-make-games` is a personal retrospective built from the case-study system, not a project (no fragment, no slot in the overview, the facet map or Next Project). App hosts it as a second `CaseStudyOverlay` (`retrospectiveOpen`/`retrospectiveOrigin`), opened from About's button beside the résumé or the devlog archive's "Read the story" line; its Back returns to whichever it came from (over the devlog, the devlog stays mounted and inert underneath), and its history entry records that origin. Copy and the twelve media slots are in `src/caseStudies/learning-to-make-games/learningToMakeGamesContent.js`. Read `docs/learning-to-make-games.md` before changing it.

### About and the art wall

About's copy, links and metrics are in `siteCopy.js`. Its comic panel opens **Comics & Other Bad Ideas** (`src/artWall/`), a full-page layer over About at `/about/comics` (`ArtWallLayer`, mounted from `App.jsx`; `artWallOpen`, with its own history entry in `useRouteSync` and the case-study fast path on a direct visit). The wall is folder-driven: every image in `src/artWall/artwork/` is a tile, every subfolder a series, ordered by numeric prefix; sizes come from `scripts/artWall/vitePlugin.mjs` at build time. Tiles open the case studies' lightbox (`MediaViewer`). Read `src/artWall/README.md` before changing it.

### Overview labels

`FacetLabels` renders the overview's project labels in one of two modes, picked per device by `overviewLabels.mode` in the layout JSON. `list` (the default; desktop) is the column beside the vertical energy line. `placed` (mobile) is `PlacedOverviewLabels`: each label sits beside its fragment on one of two rails, with an SVG connector to a dot on the fragment. Per-project rail, nudge, vertical offset, dot position and connector exit live in `overviewLabels.items` in `mobile.json`; the shared connector geometry (one rounded right-angle turn) is in `overviewLabelPlacement.js`. Fragment positions are measured as the labels come up and after a resize, then held, so labels don't ride the fragments' idle drift. The labels are real links either way: `OverviewTouchPicker` hit-tests their rects on touch.

### Simple view (the WebGL fallback)

`src/simple/` is the site without the scene: the hero, the six projects and About as one plain page, with case studies and the art wall through their real components, and plain links between pages. `viewMode.js` decides at boot, before the app chunk or any scene file is requested: no WebGL 2 (three r163 needs it), a failure earlier this session, the reader's choice (`?view=simple`, kept in localStorage until `?view=3d`), or a device set to reduce motion whose reader has not chosen the 3D version (the scene's motion is not calmed yet, so reduced motion gets Simple view; its notice offers the scene, and taking it is remembered). The accessibility dialog's Simple view switch sets the same choice either way and reloads (`chooseSimpleView` / `leaveSimpleView`). After boot, `SceneErrorBoundary` (around App in `main.jsx`, and kept mounted when App comes out) and `WebGLContextWatch` (inside the Canvas: a context not restored within 5 s of visible time) swap App for Simple view in place. The prerendered case-study and art-wall pages preload App's chunks only after the same WebGL 2 probe (`scripts/prerender.mjs`, reused via `window.__webgl2Probe`). The document scrolls in Simple view (`html.simple-view` overrides `scroll-snap.css`), and its ids are `simple-*` because that stylesheet pins `#about` and `[id^="project-"]`. DEV: `?view=nowebgl`, `__simulateSceneFailure()`, `__loseWebGLContext(ms?)`.

The single-letter debug shortcuts (U, P, L, A, C) answer only in DEV or once the dev UI is revealed (`src/lib/devShortcuts.js`); gate any new one the same way (WCAG 2.1.4), and add it to `AccessibilityDialog`'s one-line dev reminder (`DEV_KEYS`), shown while they answer.

### Keyboard

`src/keyboard/` is the reader's keyboard, on the scene and in Simple view. On the scene (`useSceneKeyboard`, wired in `App.jsx`): ↓/Page Down/Space and ↑/Page Up/Shift+Space move through the sections in the scroll's order (J/K too), ←/→ between projects (map order), Home/End to the hero/About, 1–6 to a project, Enter opens the case study, Escape steps back a level. Every move goes through App's own handlers (`handleWorkClick`, `handleFacetMapProjectSelect`, ...), never the camera or the scroll directly; focus then lands on the destination's heading once it is shown (`focusWhenShown`). A project asked for from the hero, or before the hero → overview camera move has ended, goes through Work and waits for that move (`msUntilExplosionMoveEnds` in `lib/explosionTime.js`): until then the move has the camera, and a project selected meanwhile turns its fragment but leaves the camera on Work. A case study or the devlog over the scene, and every page of Simple view, scroll natively; J/K jump between their h1/h2 sections (`sectionJump.js`; headings in a list item or article are cards, so the devlog archive moves between its parts, not entries), and Simple view adds 1–6 and `?`. `AccessibilityNavButton` (the nav's last item, after CONTACT, the universal access icon; hidden on touch-only screens) and `?` open and close `AccessibilityDialog`: the Simple view and single-key shortcut switches, then the shortcut list, one per context (`mode`: scene, caseStudy, artWall, simple), kept in the component, so update it with the keys. Character-key shortcuts (J/K, 1–6, `?`) must stay switchable from that dialog (`shortcutPrefs.js`, WCAG 2.1.4). Hidden hero and About copy is `inert`, so Tab never lands on it.

### Config layering, in general

A recurring pattern in this codebase: a hardcoded JS default (`crystalConfig.js`) is overlaid by a validated JSON layout config (`src/config/layout/*.json`, schema-checked by `src/lib/layout/parseLayout.js`, picked desktop vs. mobile by `useLayoutConfig`), which is then overlaid by live runtime overrides from the in-app debug panel (`TabbedControlPanel`/`CrystalControls` in `App.jsx`). When debugging "wrong" camera/crystal values, check all three layers — the bug is often a stale or missing key at one layer rather than wrong math.

### Type scale

All copy uses one of thirteen classes in `src/styles/type.css` (`type-headline-lg`/`-subhead-lg`/`-body-lg` for the hero; `type-headline`, `type-headline-sm`, `type-subhead-sm`, `type-body`, `type-body-sm`, `type-caption` everywhere else; `type-headline-xs`/`type-subhead-xs` for the mobile overview's placed labels; `type-caption-caps`, caption in capitals, for the loader status; `type-cta` for the calls to action, sized by `--cta-font-size`). They own the face, size, weight, width axis, leading, tracking and case. Element CSS sets only colour and spacing, so don't restate font metrics locally. Headings follow the document outline: the hero headline is the page's only `h1`, project titles and About are `h2`, and the overview labels are a list, not headings. A case study is its own outline (`h1` project name, `h2` sections).

### Calls to action and the accent

The hero's, each project's and About's actions are one component, `Cta` (`src/components/ui/Cta.jsx`): a line of display type (`type-cta`) over one continuous lit line exactly as long as the label, with no fill or outline. The line is a light and the type is lit by it. Its white-hot point (colour-dodged on the scene, plus a soft ellipse of light it gives off) follows the mouse's x anywhere in the window, kept on the line (under the first letter while the mouse is left of it, the last while right of it), and rests under the first letter with no mouse. The label is warm ivory, and over it a copy painted with an ellipse of the light on that point (`background-clip: text`, its half-width `--cta-lit-reach`, a registered property) gives the nearest letters the light's colour: a little at rest, so it runs through them as the mouse crosses the page. Engaged (a hovering pointer, keyboard focus) the reach opens along the label, flaring past where it settles, the line ignites, and two blurred copies of the lit copy bloom and spill, so nothing glows that the light hasn't reached (light from below, not a neon sign); all Web Animations started from wherever each part is, the copies' text drawn from generated content. Blend modes can't reach the scene from a CTA (its ancestors isolate it), so its light reads as light by its colours; the hot point trails the mouse on the Work energy line's own time constants (420 / 520 ms): one shared window listener (`sharedMouse`), one custom property (`--cta-light-x`, on `.cta__body`) per on-screen CTA from a rAF loop that stops when settled. Type fast, line slow, on purpose. Variants: `primary` (the crystal's warm rim light, `#FFB98A` into rose `#C24A6E`; hero, résumé), `project` (the project's colour) and `secondary` (the primary, quieter). Touch never engages (a press lights the whole label, `cta--pressed`); reduced motion lights the whole label at once with a restrained bloom and no follow. Every tunable number is a `--cta-*` token in `src/styles/cta.css`; the CTA's colours are its own and don't read the site's accent. The portfolio's interface colours are `--accent-*` in `index.css`'s `:root` (glacial blue `#A8DFFF` since Dec 2026, replacing the old teal: focus rings, About's metrics, the art wall); project colours, the CTAs, the scene and the debug panels don't read them. On the scene a project's light on the type is `ctaAccentTextFor` (`src/lib/ctaInk.js`): its accent, moved in lightness only (OKLCH) as far as it takes to clear 3.2:1 against the backdrop measured behind it (`scrim.backdrop` in `projects.js`), so re-measure that if a project's scene or scrim changes; over a light wash (FundSeeder) the resting type is the copy's dark ink and the light isn't bloomed, since ivory and bloom would vanish. The hero CTA's arrow is the vertical line's anchor (`data-hero-rail-anchor`).

### Logging convention

Prefer `src/utils/logger.js`'s `createLogger(scope)` (`debug`/`info` gated behind `import.meta.env.DEV` + an optional `localStorage.crystalDebugLogs` scope filter; `warn` DEV-only; `error` always-on) over raw `console.*`. The codebase has a known backlog of ungated `console.log` calls in hot paths (see `docs/console-log-cleanup-plan.md`) — don't add new ones; migrate to `logger` when touching nearby code.
