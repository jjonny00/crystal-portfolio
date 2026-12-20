# Forest Giant case study assets

Shipped media for the Forest Giant case study, imported by
`forestGiantContent.js` rather than served from `/public` — see
`src/caseStudies/mesa/assets/README.md` for why, and for how a placeholder is
replaced (`src`, not `placeholder`).

Every file here was made from the supplied originals in
`Documents/PortfolioProject/Working/projects/fg` and `Downloads`, not re-exported from them:
cropped where the page needs a particular frame, converted to WebP, and sized to
roughly what a retina screen can use (photographs at q72, graphics at q80).
Images credited to `FGCaseStudies.pdf` were **extracted from it** (the embedded
image, without the slide around it), not rendered. Page numbers are the file's
page order, starting at 1.

## Asset slots (December 2026)

The overhaul's missing artwork is listed in the slot manifest,
`src/caseStudies/assetSlots.js` (BR-04, FG-01, FG-02): file name, crop, ratio, drafted
alt text and caption for each. Until a slot has its file, development builds
show a labelled placeholder with the crop note, and production builds leave it
out (or fall back, where noted below). To fill one, put the file here under the
manifest's name, import it in `assetSlots.js` and set the slot's `src` (and
`alt`).

## Status

Slots follow the finishing pass (November 2026), with the December 2026 media pass
(new hero, guide pages, Storywise, the studio rail).

| Slot | Asset | Made from |
| --- | --- | --- |
| `hero.media` | `hero.webp` | `7R3A4576.jpg` (a talk in the studio), native size; already 3:2, the hero's frame. It replaced `7R3A4885.jpg` (December 2026). |
| `hero.gallery` | `quantified.webp` · `roth-river.webp` · `gross.webp` · `storywise.webp` | The compact 4-up under the hero, captioned as studio credits. `gross.webp` is `Gross Header.jpg` (the week view in hand), native size. `storywise.webp` is `atria.png` with the screenshot tab on its right edge cut off (12px), at 2000px; the gallery crops it to 3:2 and the viewer shows it whole. `roth-river.webp` is still low resolution (540×360). |
| `explicit.media` | `studio-floor.webp` | `Downloads/A82A7348-hero.jpg` (2550×1076), cropped to 16:9 at full height (x 637–2550) |
| ~~`critique.media`~~ | `critique-notes.webp` (removed with its section, December 2026; unreferenced) | `7R3A5042.jpg`, native size: people writing notes over a table-sized map, the same workshop as the old hero. A general working session, labelled as one; the method is in the copy. It replaced `workshop.webp` (December 2026). |
| `practice.pages` | `page-06` · `page-09` · `page-18` · `page-19` · `page-31` · `page-44` (each + `-full`) | `FG-Process-FlowChart-V0-0-1.pdf` pages 3, 6, 9, 18, 19, 31 and 44 (Jon's choice, December 2026), rendered flat with MuPDF at 1600px and 3200px wide, WebP q80. Whole pages, never cropped; a strip rendered by `MediaRail`. Pages 11, 12 and 23 were removed, and page 3 in December 2026 (its files stay, unreferenced). |
| `questions.excerpts` | FG-01 · FG-02: `ge-worksheet-outcomes.webp` (1351×672: the 1351×580 crop with 46px of the page's white above and below, to match FG-02's ratio in the pair) · `ge-worksheet-staff.webp` (1423×708) | Two crops of the GE pre-meeting worksheet, never the whole worksheet, supplied as PNGs in `projects/fg` (December 2026) at their own size, q80: question four with its two audience answers, and questions thirteen and fourteen (staff and their needs, languages), unanswered |
| `studio.photos` | `studio-life/on-site.webp` · `warmitupfg.webp` · `gridlock-show.webp` | The rail under the reflection, each captioned. `IMG_5212.JPG`, `warmitupfg-013.jpg` (both at 2400px) and `DSCF2346.jpg` (native). |
| Crystal face (`projects.js` `faceVideo`) | `public/media/forest-giant/fg-reel-face.webm` · `.mp4` · `-poster.webp` | `reel-trimmed.mp4` (960×540, 24fps): centre-cropped to 472×540, the face's shape (its UV bounds are 0.876 wide to 1 high), turned 90° counter-clockwise for the video's UV transform, no audio; VP9 and H.264. The loop starts at 0:14.9 (the hand lettering a sign) and the first 14.9s run at the end, so the poster is a clear frame. The poster (`overlayImage`) is that first frame turned 90° clockwise, the way `preview-fg.webp` is stored. |

Not imported any more: `workshop.webp`, `studio-life/shipped-apps`,
`dashboard-review`, `talk-night` and `gridlock-2019`. `public/assets/projects/preview-fg.webp` is
still the project's `imageUrl` and share image, but no longer its crystal face.

## Still to confirm

- **Storywise caption:** "An app for Atria that records family stories, one question at a
  time" is read from the screens; confirm the client and what it did.
- **Studio rail captions:** `on-site` is captioned as GE installation testing (from the
  earlier notes on `IMG_5212`); `#WARMITUPFG` and Gridlock are named from the photographs.

- **Gallery captions:** the three are studio credits (name and what it did).
  Add Jon's role in a project only where it is confirmed. The Roth River caption
  names the client; confirm that the Woodford Reserve barrel was the real
  deployment rather than a demo.
- **`responsibility.media`:** studio location and approximate date for a caption.
- **`means.gallery[1]`:** the actual activity and occasion for a caption, and
  whether it is the same session as the worksheet.
- **`possible.rail`:** the dashboard in `DSCF3006` is a "Distillery Projections"
  screen (brands, barrels, projected yield) — if it is the Roth River project, it
  could also replace the low-resolution `roth-river.webp` in the overview. The
  talk night (`7R3A3407`) is unnamed; name the event if it had one. Gridlock 2019
  is named from the file name.

## Alternatives not used

- `7R3A4892.jpg` — a wider view of the same workshop as the hero; the hero's
  closer frame has a clearer focal point.
- `7R3A4829.jpg` · `7R3A4992.jpg` — the same workshop: mapping on a whiteboard,
  and three people over a table-sized map. Candidates for the session slot if
  that workshop turns out to be the better-documented occasion.
- `new_office_bog-11.jpg` — three people at laptops, seen through glass (black and white).
- `IMG_2213.jpg` — a team meeting around the conference table.
- `DSCF2326.jpg` — the same art show as `DSCF2346.jpg`, which is in the studio rail.
- `IMG_2389.jpg` · `2016-05-03 15.05.56.jpg` · `Office-door hero-1.jpg` — studio life
  (arcade cabinets, the sasquatch costume at the bar, the office door).
- `7R3A7069.jpg` · `IMG_0070.JPG` — GE installation work; `7R3A7069` is in the GE case study's closing rail.
- `MagicForest-Foliage.jpg` — close-up of the installation's foliage; the gesture
  photo shows the same build with the interaction.
- `FGCaseStudies.pdf` — Big Ass Fans (page 18), Storywise (27), Realtree (26) and
  Coopers' Craft (32) are other application candidates for the overview.
- `designDiscovery01.pdf` — a discovery explainer; possibly a guidance resource
  for the worksheet slot, if it was used internally.
- `jon.png` — portrait; not used here.
- Rally78 and Magbooth (`FGCaseStudies.pdf` pages 23 and 31) — the overview's
  earlier images, dropped because Jon had little part in either.
- `magic-forest/*` — the rail's first set, dropped: Jon did not work on Magic
  Forest. `mcn-4.jpg` · `mcn-9.jpg` (Arduino and LED close-ups) are from the same
  project.
- `new_office_bog-12.jpg` — the earlier `responsibility.media`: a group by a
  projected screen and people along a long table. The A82A7348 frame shows more
  kinds of work at once, and the scale of the studio.
- The early interactive (Flash-era) slot was dropped for a third project: nothing
  supplied predates the move to mobile.

### From `Downloads` (October 2026), not used

- `quantified/*` — the rest of the Quantified set: device mockups on flat colour
  (`Quantified-iphone-a.jpg`, `quantified-watch-screen.jpg`, 2000–2200px), the
  icon set, the watch on a wrist, a watch-and-logo lockup. The header photo
  matches the other photographs in the 3-up better than a flat mockup.
- `gross.webp`'s earlier source (the day view beside earbuds) gave way to
  `Gross Header.jpg`, the week view in hand (December 2026).
- `A82A7224.jpg` — the studio floor without people (colourful chairs, the
  mezzanine, sticky-note walls). A candidate for `responsibility.media` if an
  empty studio reads better than the current one with teams at work.
- `IMG_5130.JPG` · `IMG_0070 2.JPG` — GE installation testing in
  a factory (LED walls, server racks). Possible support for the GE paragraph in
  "Responsibility Grew with the Studio", but GE has its own case study.
- `7a.jpg` · `7d.jpg` — Forest Giant social graphics (whiteboard sessions under
  illustrated shapes) with the logo baked in; not usable as photographs.
- `final/production-shaded.png` · `structure-shaded.png` · `support-shaded.png` —
  illustrations (3300px). Not from the process guide, whose pages are
  photographic; don't present them as process material without knowing what they
  were made for.
- `7R3A3908.jpg` — a panel discussion in the studio; an event, not a working session.
- `IMG_2256.jpg` · `IMG_3855.JPG` · `FG_1.png` — studio life, the branded glass
  wall, the logo.
- `Shaw-OldKYHome-*.jpg` — a My Old Kentucky Home poster for the Kentucky State
  Parks Foundation, credited to Jon; reads as his own illustration, not studio work.
- `svg/*.svg` — client logos (Atria, Big Ass Solutions, Brown-Forman, Flying
  Axes, GE, iRobot, LG&E, Realtree, UPS). The system has no logo row yet.
- `reel.mp4` (90s, black and white, studio and project work) · `website_reel_3.mp4`
  (36s, studio life).

### From `Downloads` (October 20–21), not used

- `DSCF2732.jpg` · `DSCF2838.jpg` · `DSCF3003.jpg` — the same review sessions as
  the rail's dashboard photo: a close-up of an Axis Point Alliance projects
  dashboard on a tablet, a small group around a laptop, and a wider view of the
  distillery dashboard on the wall screen.
- `7R3A0222.jpg` — people at their desks with someone standing behind them.
- `7R3A0390.jpg` · `IMG_3851.JPG` — studio life: a game controller on the sofa,
  a card and video-game night.
- `ForestGiant_164.JPG` — the device spread at an angle; the overhead
  `ForestGiant_161` reads more clearly.
- `ForestGiant_136.jpg` (Mavio fuel-efficiency app) · `ForestGiant_181.jpg`
  (Michelin Prog rider-review site on laptop, tablet and phone) · `5Slides
  Presskit/in-hand images/*` (5472px) — early-mobile project shots. Overview
  candidates if Jon worked on them.
- `7R3A7479.jpg` · `IMG_0555.jpg` · `GEACC-lowres.pdf` · `myGEA02.pdf` — GE work,
  covered by the GE case study.
- `FG-Proposal-Temp-BrownForman.pdf` — a 2016 proposal: org chart, team
  portraits, a montage of studio work. The process it describes is marketing
  copy, not the guide.
- `historyOfConnection-lowres.pdf` — a capabilities booklet (Big Ass Fans,
  Flying Axes, GE).
- `Jon2.jpg` · `sinking-feels.gif` — portraits.
