// src/caseStudies/assetSlots.js
//
// Every piece of case-study artwork still to come, by its stable ID (the IDs
// in the overhaul's asset checklist): 16 core slots and 4 optional ones. The
// content modules ask for a slot by ID (`slotMedia('FS-01')`) and get a media
// descriptor back, or null when there is nothing to show.
//
//   core slot, no file yet     dev / editorial preview: a placeholder at the
//                              slot's final place and size, naming it and
//                              saying what belongs there.
//                              production: left out (galleries close up; a
//                              few have a fallback, noted in their content)
//   core slot, file + alt      the finished media, everywhere
//   optional slot              off everywhere until `enabled: true` (with a
//                              file and alt). In dev, previewed on request:
//                              see system/editorial.js
//
// Adding a file is a content change, in this file only:
//
//   1. Put it in the case study's assets folder, under the suggested name:
//      src/caseStudies/<case study>/assets/<file>
//   2. Import it at the top of this file, beside the others:
//      import traderDashboard from './fundseeder/assets/trader-dashboard.webp';
//   3. On its slot, set `src` to the import, write `alt` (what the picture
//      shows, for someone who can't see it: no editing instructions), check the
//      caption, and set `ratio` to the file's own width / height. A slot with a
//      `src` but no `alt` stays a placeholder: it is not ready to publish.
//   4. Optional slots also need `enabled: true`.
//
// The marks (BR-*) are single-colour SVGs, drawn in the hero's ink through a
// mask (CaseStudyHero), so the file's own fill doesn't matter; `optical` scales
// one against the others if it reads heavier or lighter.
//
// `note` is the editorial description: what the artwork should be. It is only
// ever shown in a placeholder, and guarded by SHOW_EDITORIAL so a production
// build drops the text.

import { SHOW_EDITORIAL, previewOptionalSlots } from './system/editorial';
import mesaMark from './mesa/assets/mesa-mark.svg';
import fundSeederMark from './fundseeder/assets/fundseeder-mark.svg';
import flyingAxesMark from './flying-axes/assets/flying-axes-mark.svg';
import forestGiantMark from './forest-giant/assets/forest-giant-mark.svg';
import geMark from './ge-experience-centers/assets/ge-mark.svg';
import traderDashboard from './fundseeder/assets/trader-dashboard.webp';
import traderDashboardFull from './fundseeder/assets/trader-dashboard-full.webp';
import coachInVenue from './flying-axes/assets/coach-in-venue.webp';
import aroundTheWorldSetup from './flying-axes/assets/around-the-world-setup.webp';
import aroundTheWorldReset from './flying-axes/assets/around-the-world-reset.webp';
import leagueCompetitors from './flying-axes/assets/league-competitors.webp';
import leagueReaction from './flying-axes/assets/league-reaction.webp';
import leagueFinish from './flying-axes/assets/league-finish.webp';
import geWorksheetOutcomes from './forest-giant/assets/ge-worksheet-outcomes.webp';
import geWorksheetStaff from './forest-giant/assets/ge-worksheet-staff.webp';
import mesaPowerKey from './mesa/assets/mesa-power-key.webp';

/**
 * @typedef {object} AssetSlot
 * @property {string} id            Stable ID, the key here and in content.
 * @property {string} project       The case study's slug.
 * @property {string} file          Suggested file name, in that case study's assets/.
 * @property {string} label         Short name, shown in the placeholder.
 * @property {string|false} note    What belongs here (dev and editorial builds only).
 * @property {string} ratio         Width / height to reserve. For `original`,
 *                                  a temporary frame until the file says.
 * @property {boolean} [original]   The file's own ratio is to be kept.
 * @property {'image'|'mark'} kind
 * @property {boolean} optional
 * @property {boolean} [enabled]    Optional slots only: publish it.
 * @property {string|null} src      The imported file, or null.
 * @property {string|null} [fullSrc] Larger file for the enlarged view only.
 * @property {string} alt           Final alt text ('' until written; marks are decorative).
 * @property {string|null} caption  Its own caption, where it has one.
 * @property {number} [optical]     Marks only: scale against the other marks.
 */

/** @type {Record<string, AssetSlot>} */
export const ASSET_SLOTS = {
  // --- Marks, opposite each case study's title -------------------------------

  'BR-01': {
    id: 'BR-01',
    project: 'mesa',
    file: 'mesa-mark.svg',
    label: 'Mesa mark',
    note: SHOW_EDITORIAL && 'Use the game mark at the right of the Mesa title. Keep the title in the portfolio typeface.',
    ratio: '1 / 1',
    kind: 'mark',
    optional: false,
    src: mesaMark,
    alt: '',
    caption: null,
    optical: 1,
  },
  'BR-02': {
    id: 'BR-02',
    project: 'fundseeder',
    file: 'fundseeder-mark.svg',
    label: 'FundSeeder mark',
    note: SHOW_EDITORIAL && 'Use the FundSeeder symbol. Check that the negative space stays open at mobile size.',
    ratio: '1 / 1',
    kind: 'mark',
    optional: false,
    src: fundSeederMark,
    alt: '',
    caption: null,
    optical: 1,
  },
  'BR-03': {
    id: 'BR-03',
    project: 'flying-axes',
    file: 'flying-axes-mark.svg',
    label: 'Flying Axes mark',
    note: SHOW_EDITORIAL && 'Use the compact venue mark. Keep fine lines legible against the red hero.',
    ratio: '1 / 1',
    kind: 'mark',
    optional: false,
    src: flyingAxesMark,
    alt: '',
    caption: null,
    optical: 1,
  },
  'BR-04': {
    id: 'BR-04',
    project: 'forest-giant',
    file: 'forest-giant-mark.svg',
    label: 'Forest Giant mark',
    note: SHOW_EDITORIAL && 'Use the studio mark. Balance its visual weight against the other four symbols.',
    ratio: '1 / 1',
    kind: 'mark',
    optional: false,
    src: forestGiantMark,
    alt: '',
    caption: null,
    optical: 1,
  },
  'BR-05': {
    id: 'BR-05',
    project: 'ge-experience-centers',
    file: 'ge-mark.svg',
    label: 'GE mark',
    note: SHOW_EDITORIAL && 'Use the single-color GE monogram. Allow the two-line project title to wrap freely.',
    ratio: '1 / 1',
    kind: 'mark',
    optional: false,
    src: geMark,
    alt: '',
    caption: null,
    optical: 1,
  },

  // --- FundSeeder ------------------------------------------------------------

  'FS-01': {
    id: 'FS-01',
    project: 'fundseeder',
    file: 'trader-dashboard.webp',
    label: 'Trader analytics dashboard',
    note: SHOW_EDITORIAL && 'Show the track record, benchmark comparison and drawdown for one sample strategy. Lead the gallery with this view, followed by the existing leaderboard.',
    ratio: '2000 / 1798',
    kind: 'image',
    optional: false,
    src: traderDashboard,
    fullSrc: traderDashboardFull,
    alt: 'The trader’s analytics dashboard for a sample strategy, AroundTheWorld, in the top 6% of FundSeeder strategies. Across the top, Absolute Performance: an FS Score of 81.23, a 47.72% annualized return, an adjusted Sortino ratio of 1.40 and a return to max drawdown of 1.00, over the strategy’s performance curve from 2020 to 2024, beside a column of statistics including a 47.64% max drawdown and its correlation to the S&P 500. On the right, its ranking: an A-tier badge, a current rank of 102, and the strategy’s own row pinned among its neighbours on the leaderboard. Below, the month-by-month track record, an underwater curve tracing its drawdowns, a correlation matrix against benchmarks such as the S&P 500, gold and Bitcoin, and a statistical comparison of its adjusted Sortino ratio.',
    caption: 'A trader can compare their track record with a benchmark and see where drawdowns occurred.',
  },
  'FS-02': {
    id: 'FS-02',
    project: 'fundseeder',
    file: 'signal-review.webp',
    label: 'Signal review dashboard',
    note: SHOW_EDITORIAL && 'Rebuild a safe crop using fictional data. Show review stages, counts and a clear route into one strategy. Omit identities, internal criteria and sensitive controls.',
    ratio: '16 / 10',
    kind: 'image',
    optional: false,
    src: null,
    alt: '',
    caption: 'Signal brings every stage of review into one view. Shown with sample data.',
  },

  // --- Flying Axes -----------------------------------------------------------

  'FA-01': {
    id: 'FA-01',
    project: 'flying-axes',
    file: 'coach-in-venue.webp',
    label: 'Coach in the venue',
    note: SHOW_EDITORIAL && 'Use 356A4435.webp. Preserve the coach, tablet, thrower and upper-right scoreboard. Test both hero crops. Use the original hero if the crop loses the story.',
    ratio: '3 / 2',
    kind: 'image',
    optional: false,
    src: coachInVenue,
    alt: 'Inside the venue, a coach in a green cap holds up a tablet and points down the lane beside a thrower waiting with an axe. Out of focus in the foreground, a second man with a tablet points the same way; a group sits at a high table on the right, and the lane’s scoreboard is lit in the upper right.',
    caption: 'A coach walks a thrower through the game while the group follows the score.',
  },
  'FA-02': {
    id: 'FA-02',
    project: 'flying-axes',
    file: 'around-the-world-setup.webp',
    label: 'Around the World · Setup',
    note: SHOW_EDITORIAL && 'Export page 20 of Index_Prep_Cards(1).pdf. Keep the heading, the 1 → 3 → 5 sequence and the section on adjusting difficulty legible.',
    ratio: '5 / 3',
    original: true,
    kind: 'image',
    optional: false,
    src: aroundTheWorldSetup,
    alt: 'Page 20 of the coaches’ booklet, Around the World: a game of sequencing and skill for any number of players. There is no set number of rounds; the coach names an order of sticks the player or team must follow, such as the 1, 3 and 5-point values in turn. It can be as hard or as easy as the players’ skill calls for: a harder sequence names boards as well as point values, and at its hardest a player must stick every section of every board in order.',
    caption: null,
  },
  'FA-03': {
    id: 'FA-03',
    project: 'flying-axes',
    file: 'around-the-world-reset.webp',
    label: 'Around the World · Reset',
    note: SHOW_EDITORIAL && 'Export page 21 of the booklet. Include the reset rule and win condition. Keep the optional safe-area variation clearly labeled.',
    ratio: '5 / 3',
    original: true,
    kind: 'image',
    optional: false,
    src: aroundTheWorldReset,
    alt: 'Page 21 of the coaches’ booklet, Around the World continued: sticking out of sequence sends the player or team back to the start of the sequence. An optional rule makes any area that is stuck safe, so it can be stuck again without resetting. The first player or team to complete the sequence wins.',
    caption: null,
  },
  // FA-04 (how a venue runs a game) is retired: it is drawn in code by
  // flying-axes/VenueSystem.jsx (December 2026). The ID is not reused.
  'FA-05': {
    id: 'FA-05',
    project: 'flying-axes',
    file: 'league-competitors.webp',
    label: 'League night · Competitors',
    note: SHOW_EDITORIAL && 'Pull 356A4683.jpg from the originals. Frame both competitors and targets. Keep the gesture between them in view.',
    ratio: '3 / 2',
    kind: 'image',
    optional: false,
    src: leagueCompetitors,
    alt: 'Two throwers inside a lane, tapping the heads of their red axes together before a match, with the wooden walls and blue-and-red targets behind them.',
    caption: null,
  },
  'FA-06': {
    id: 'FA-06',
    project: 'flying-axes',
    file: 'league-reaction.webp',
    label: 'League night · Reaction',
    note: SHOW_EDITORIAL && 'Pull 356A4851.jpg. Keep the spectators’ expressions and enough of the venue to connect them to the game.',
    ratio: '3 / 2',
    kind: 'image',
    optional: false,
    src: leagueReaction,
    alt: 'Spectators at a bar table on league night: one throws his head back and shouts with a fist clenched, the man beside him grins, and the crowd behind looks on toward the lanes.',
    caption: null,
  },
  'FA-07': {
    id: 'FA-07',
    project: 'flying-axes',
    file: 'league-finish.webp',
    label: 'League night · Finish',
    note: SHOW_EDITORIAL && 'Pull 356A4916.jpg. Preserve the raised hands and faces. Use this as the closing photograph unless the group shot follows.',
    ratio: '3 / 2',
    kind: 'image',
    optional: false,
    src: leagueFinish,
    alt: 'After a match, a man in a Flying Axes shirt raises a thrower’s arm in victory as both smile at the camera, with players clapping behind them in front of the lanes and their lit scoreboards.',
    caption: null,
  },

  // --- Forest Giant ----------------------------------------------------------

  'FG-01': {
    id: 'FG-01',
    project: 'forest-giant',
    file: 'ge-worksheet-outcomes.webp',
    label: 'What visitors take away',
    note: SHOW_EDITORIAL && 'Crop question 4 on page 2 of FG-WordDoc-PreMeetingWorksheet(1).pdf. Keep the audience distinction. Remove contact details and any unapproved answers.',
    // The supplied crop (1351×580) with 46px of the page's white above and
    // below, so it matches FG-02's ratio beside it.
    ratio: '1351 / 672',
    kind: 'image',
    optional: false,
    src: geWorksheetOutcomes,
    alt: 'Question four of the pre-meeting worksheet: what takeaways or outcomes would you like each audience segment to have after experiencing your center? Airline executives: airlines to commit more data and more engineering time for collaboration projects. Engineers: this is where we can come and collaborate, and leave with concrete actions that work toward solving these challenges.',
    caption: null,
  },
  'FG-02': {
    id: 'FG-02',
    project: 'forest-giant',
    file: 'ge-worksheet-staff.webp',
    label: 'Who runs the space',
    note: SHOW_EDITORIAL && 'Crop questions 13 and 15 on page 4 of the same worksheet. Show staff needs and physical constraints. Keep the original numbering and check the enlarged view.',
    ratio: '1423 / 708',
    kind: 'image',
    optional: false,
    src: geWorksheetStaff,
    alt: 'Questions thirteen and fourteen of the worksheet: tell us about the people who will occupy or staff the center on a daily basis; what are their roles, and what are their needs with the space? And which languages would you like to support for visitors and staff?',
    caption: null,
  },

  // --- Mesa ------------------------------------------------------------------

  'ME-01': {
    id: 'ME-01',
    project: 'mesa',
    file: 'mesa-power-key.webp',
    label: 'Six-power comparison',
    note: SHOW_EDITORIAL && 'Crop power-key.webp from the column headings through Steal. Retain all six rows, damage and remaining counts. Remove the blurred margins and return button.',
    ratio: '1280 / 1346',
    kind: 'image',
    optional: false,
    src: mesaPowerKey,
    // Written from power-key.webp and checked against this crop (December
    // 2026): every damage value and remaining count matches.
    alt: 'Mesa’s power key, listing each power’s damage and how many of its 21 matching tiles remain: Bomb −5, 1 remaining; Destroy −10, 0 remaining; Shuffle −15, 2 remaining; Draw −15, 2 remaining; Freeze −20, 0 remaining; Steal −5, 2 remaining.',
    caption: 'Steal deals five damage. Freeze deals twenty.',
  },

  // --- Optional (off until enabled) ------------------------------------------

  'FA-08': {
    id: 'FA-08',
    project: 'flying-axes',
    file: 'coach-prototype.webp',
    label: 'Coach app prototype',
    note: SHOW_EDITORIAL && 'Find a sharper original of the dark wireframe. Lift shadows gently. Include only if the prototype flow is readable beside the coach controls.',
    ratio: '4 / 3',
    kind: 'image',
    optional: true,
    enabled: false,
    src: null,
    alt: '',
    caption: null,
  },
  'FA-09': {
    id: 'FA-09',
    project: 'flying-axes',
    file: 'led-detail.webp',
    label: 'LED panel detail',
    note: SHOW_EDITORIAL && 'Use the LED close-up after the exposed prototype. Keep this small if the 721 px source is the best available.',
    ratio: '16 / 9',
    kind: 'image',
    optional: true,
    enabled: false,
    src: null,
    alt: '',
    caption: null,
  },
  'FA-10': {
    id: 'FA-10',
    project: 'flying-axes',
    file: 'league-group.webp',
    label: 'League community',
    note: SHOW_EDITORIAL && 'Pull 356A4943.jpg as a fourth frame if the wider group adds something beyond the finish.',
    ratio: '3 / 2',
    kind: 'image',
    optional: true,
    enabled: false,
    src: null,
    alt: '',
    caption: null,
  },
  'FA-11': {
    id: 'FA-11',
    project: 'flying-axes',
    file: 'venue-concept.webp',
    label: 'Venue expansion concept',
    note: SHOW_EDITORIAL && 'Use the wider isometric venue illustration only as a clearly labeled early concept. Keep it separate from the shipped system diagram.',
    ratio: '16 / 9',
    original: true,
    kind: 'image',
    optional: true,
    enabled: false,
    src: null,
    alt: '',
    caption: 'An early exploration of how the platform could extend beyond the throwing cages.',
  },
};

const slotFor = (id) => {
  const slot = ASSET_SLOTS[id];
  if (!slot) throw new Error(`Unknown case-study asset slot: ${id}`);
  return slot;
};

/** Has its file and its words, and (if optional) has been switched on. */
export const isSlotReady = (slot) =>
  Boolean(slot.src) && (slot.kind === 'mark' || Boolean(slot.alt)) && (!slot.optional || slot.enabled === true);

// Whether a slot that isn't ready renders at all: as a placeholder, in dev and
// editorial builds only, and an optional one only while it is being previewed.
const showsUnready = (slot) => SHOW_EDITORIAL && (!slot.optional || previewOptionalSlots());

/** What a placeholder needs to say. */
const placeholderFor = (slot) => ({ id: slot.id, label: slot.label, note: slot.note || null });

/**
 * A slot as a media descriptor for any section, gallery or rail, or null when
 * nothing should render (so `.filter(Boolean)` closes the gap). `extra` adds
 * slot-independent props (frame, fit, expandable…); a caption in `extra`
 * replaces the slot's own.
 */
export const slotMedia = (id, extra = {}) => {
  const slot = slotFor(id);
  const ready = isSlotReady(slot);
  if (!ready && !showsUnready(slot)) return null;

  const base = {
    key: slot.id,
    aspectRatio: slot.ratio,
    caption: slot.caption,
    ...extra,
  };

  // A supplied optional file being previewed shows as itself.
  if (ready || (slot.src && slot.optional && slot.alt)) {
    return {
      ...base,
      src: slot.src,
      ...(slot.fullSrc ? { fullSrc: slot.fullSrc } : null),
      alt: slot.alt,
    };
  }

  return { ...base, slot: placeholderFor(slot) };
};

/**
 * A mark for CaseStudyHero's `mark`: { src, optical } once supplied, a
 * placeholder description in dev, or null.
 */
export const slotMark = (id) => {
  const slot = slotFor(id);
  if (isSlotReady(slot)) return { id: slot.id, src: slot.src, optical: slot.optical || 1 };
  if (!showsUnready(slot)) return null;
  return { id: slot.id, slot: placeholderFor(slot) };
};

export default ASSET_SLOTS;
