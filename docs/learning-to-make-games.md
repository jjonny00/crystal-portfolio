# Learning to Make Games

A personal retrospective at `/about/learning-to-make-games`: four years of
learning to make games, from the Playdate to Second Sentence. It is a page, not
a project: no fragment, no slot in the overview, the project scroll or the
facet map, no Next Project block, not a devlog entry.

## Where things are

| File | What |
|---|---|
| `src/caseStudies/learning-to-make-games/learningToMakeGamesContent.js` | All the copy, and the media slots (01 to 12; 11 retired) (each with its visual direction in a comment) |
| `src/caseStudies/learning-to-make-games/LearningToMakeGamesPage.jsx` | The composition: the case-study system's sections, in order |
| `src/caseStudies/learning-to-make-games/learningToMakeGames.css` | The few page-level touches: reading measure, closing lines, the chapter crystal (`public/assets/ui/crystal-year.svg`, inlined in the page). No breakpoints |
| `src/caseStudies/learning-to-make-games/learningToMakeGames.js` | What the hosts need without the page: the stand-in record the overlay renders it through (colours: the portfolio's dark and cream), the origins, the devlog's path |
| `src/data/siteCopy.js` | Its title and subtitle (also its search description), and the two Back labels |

The page is its own chunk (`registry.js`), so About and the devlog carry none of
it until it opens.

## Two ways in, and the way back

| Opened from | Control | Back reads | Back goes to |
|---|---|---|---|
| About | the outlined button beside the résumé (`AboutSection`) | Back to About | About, as it was |
| the devlog's archive | "Read the story" under its introduction (`DevlogArchive`'s `Story`) | Back to Devlog | the archive, at the scroll position it was left at |
| anywhere else (a shared link, a search result) | | Back to About | About |

Follow Development, at the end, always goes to the devlog's archive, from its
top: the one underneath if it was opened from there, otherwise the devlog's
case study opened on the scene's Second Sentence fragment. That way the page
fades off, the camera turns on to Second Sentence with its preview copy held
down (`heldProjectId`), and the devlog opens `RETROSPECTIVE_TO_DEVLOG_HOLD_MS`
later (`projectRouteTiming.js`) with the usual push into the fragment; at once
under reduced motion. Its history is a project's: Back from the devlog goes to
Second Sentence's preview.

## How it is hosted

On the scene, App mounts a second `CaseStudyOverlay` for it (after the main
one, so it stacks above), with `LEARNING_TO_MAKE_GAMES` as its project.
`retrospectiveOpen` / `retrospectiveOrigin` in `App.jsx` drive it, outside
`viewMode`; every nav destination closes it.

- Over the devlog, the devlog's overlay stays mounted, made inert through its
  `covered` prop, so Back finds it exactly where it was. The scroll container
  under either is inert while the page is up.
- The nav takes the page's tone while it is up; the facet map is hidden; the
  scene freezes once the page has covered it, as under a case study.
- Keys: `?`, J / K (`sectionJump.js` reads the topmost non-inert page), Escape
  (its Back). The project keys stay out of it (`useSceneKeyboard`).
- Focus: into the page on open (`CaseStudyPage`); back to the control it was
  opened by on the way out.

**History** (`useRouteSync`): opening it pushes one entry, which records the
origin (`retrospective`) and, over the devlog, the case study under it (and
counts the devlog's own entries in its depth). Its Back steps off that one
entry; a nav link, which closes both, steps off the devlog's too. Back and
Forward onto its entry reopen it, with the devlog underneath where the entry
says so. A reload keeps the origin (it is on the entry); a direct visit without
one reads `document.referrer`, then falls back to About.

**Arriving on its URL**: as the art wall and the case-study fast path do. The
prerendered page (`entry-server.jsx`, its head in `seoMeta.js`) is on screen
first, `main.jsx` preloads the page's chunk and mounts App on it, and the
scene loads behind it onto About.

**Simple view** (`SimpleApp`'s `SimpleRetrospective`): the same overlay as a
page of its own. Back uses the browser's Back when the reader came from the
page it names (so it comes back where they left it), and otherwise loads that
page; Follow Development loads the devlog.

## Adding the media

The finished files arrive in `Documents/PortfolioProject/Working/learningToMakeGames`, numbered by slot (`01-workbench.webp`), and go into `src/caseStudies/learning-to-make-games/assets/` under a plain name (`workbench.webp`). Loops go to `public/media/learning-to-make-games/` as `<name>.webm` (VP9), `<name>.mp4` (H.264) and `<name>-poster.webp` (the first frame), silent and with no metadata. Filled so far: 01 (the hero) and 02 (the first ideas, which enlarges), 03 (the Playdate, landscape), 04 (the Lua screenshot, lossless: its left 4:3 in the strip, `learning-lua-strip.webp`, the whole of it enlarged, `fullSrc`), 05 (Arkanoid: 0:34 to 0:46 of `arkanoid.mp4`, the PICO-8 screen cropped square), 06 (the Unity Learn progress screenshot, lossless and uncropped at its own ratio), 07 (Slipstream: `slipstreamPrototypeClip01`, 30 seconds of 1080p60 from the Premiere web preset, the MP4 as it came and the WebM made from it, as `slipstream`), 08 to 10 (the crystal’s three layers, cropped to one 5:4 frame with the crystal registered across them) and 12 (Second Sentence: 0:00.3 to 0:12.3 of the devlog’s `target-practice.mp4`, as `second-sentence`), each at its own ratio. 11 (the finished portfolio in motion) is retired: the reader came through the site to get here. Its number is not reused.

Every slot is filled. A slot waiting for its asset is `{ placeholder: '<number> — <label>', aspectRatio }`: the system's placeholder, a
crossed box that reserves the asset's shape (no request, nothing to enlarge).
Its number and label show on it in dev builds; in a production build the box
stays and only assistive tech hears the label. To fill one, keep its key and ratio and
replace it with a still (`src` imported from `./assets/`, `alt`, and
`expandable: true` to let it enlarge) or a loop (`video`, as the other case
studies do). The comment above each slot is the brief for the asset; it is
never published.

## Changing the URL

`RETROSPECTIVE_PATH` in `src/navigation/routes.js` is the only place it is
spelled (and the prerendered file name beside it in `getPrerenderRoutes`).
