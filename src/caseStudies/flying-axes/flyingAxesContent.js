// src/caseStudies/flying-axes/flyingAxesContent.js
//
// Flying Axes' copy and media descriptors. Structured where structure helps
// (metadata, outcomes, media) and left as prose arrays everywhere else — the
// page itself is composed in FlyingAxesCaseStudy.jsx, not described here.
//
// Copy is the finishing pass (November 2026), with the overhaul's passages
// (December 2026): Around the World in place of Twenty-One, the venue system
// as one drawing with a live legend, and league night before the ending.
// "About a year in" is Jon's approximate timeline, not a dated record.
//
// New artwork is an asset slot (../assetSlots.js): FA-01 to FA-07, and the
// optional FA-08 to FA-11. In dev each shows as a placeholder; in production a
// slot with nothing in it is left out, and the hero keeps the original photo
// and caption until FA-01 is supplied.
//
// `**bold**` is supported inline. `freeform.formats` is drawn live by
// GameModesComparison.jsx; `venues.legend` is the live text beside the venue
// drawing (VenueSystem.jsx), and reads on its own without it.
import venueLanes from './assets/venue-lanes.webp';
import scoreboard from './assets/scoreboard.webp';
import coachTablet from './assets/coach-tablet.webp';
import scorecard from './assets/scorecard.webp';
import buildDisplayTest from './assets/build-display-test.webp';
import scoreboardHardware from './assets/scoreboard-hardware.webp';
import buildInstall from './assets/build-install.webp';
import { slotMedia } from '../assetSlots';

// The original hero, kept as the fallback until FA-01 is supplied: the cage,
// uncropped, a group at the table behind the throwing line, a coach among
// them, the scoreboard above the lanes. Its caption goes with it.
const ORIGINAL_HERO = {
  src: venueLanes,
  alt: 'A group at the table behind a throwing cage, a coach in a red Coach hoodie among them, as a player celebrates a throw beneath the lit scoreboard between the two lanes.',
  aspectRatio: '3 / 2',
  caption: 'Players and spectators can follow the same scoreboard from behind the throwing line.',
};

export const flyingAxesContent = {
  projectName: 'FLYING AXES',
  title: 'Let Coaches Shape the Game',

  hero: {
    intro: [
      'A Flying Axes coach taught people to throw, helped beginners find their footing, and kept a whole group involved between turns. I led the design of the venue experience, the scoreboard, and the controls coaches used to run a game. About a year in, coaches were inventing their own games, so we added a freeform mode to support them.',
    ],
    // A coach with the group (FA-01), and its own caption; until it is
    // supplied, production keeps the original hero and its caption.
    media: slotMedia('FA-01') ?? ORIGINAL_HERO,
    metadata: [
      {
        label: 'Role',
        values: [
          'Chief Creative Officer',
          'Customer Experience',
          'Product Design',
          'Creative Direction',
        ],
      },
      {
        label: 'Collaborators',
        values: [
          'CEO',
          'CTO',
          'CMO',
          'UX Researcher',
          'UI/UX Designer',
          'Developers',
          'Scoreboard carpenter',
        ],
      },
      { label: 'Foundation', values: ['Decentralized edge platform developed at Forest Giant'] },
      { label: 'Locations', values: ['Louisville', 'Covington', 'Nashville'] },
    ],
  },

  // One section for what the journey, the scoreboard and quick entry each
  // showed before, in the order of a session: the coach entering a score, the
  // annotated scoreboard the group reads, and the scorecard they take home.
  // Each item captions itself; the set has no caption of its own.
  coach: {
    title: 'Keep the Coach’s Attention on the Group',
    intro: [
      'We built a prototype cage before opening the first venue. The scoreboard had to be readable from behind the throwing line, stay clear of the axes, and leave the target visible. We narrowed it to the active player, lane, throw count, and score. The coach could enter a score on the tablet and get their eyes back on the thrower. At the end of the session, the group took home a printed scorecard.',
    ],
    // Rendered by ScoreboardCallouts. The image is cropped to 3:2 around the
    // board so it sits level with the photos beside it. Callout x/y are the
    // point being labelled, as a share of that crop (943×629) — `side` is
    // which edge the label runs out to. Ordered top to bottom, because narrow
    // layouts number them. The pictured state shows P1/P2 rather than player
    // names, hence "Player identifier".
    scoreboard: {
      media: {
        src: scoreboard,
        alt: 'The shipped Flying Axes scoreboard: a narrow dark housing with an LED panel showing P1 with a lane arrow and a score of 5, a row of throw indicators, and P2 with a score of 3. Callouts mark the player identifier, the lane, the score, and the throw count.',
        aspectRatio: '943 / 629',
      },
      callouts: [
        { key: 'player', label: 'Player identifier', side: 'left', x: '47.9%', y: '11.9%' },
        { key: 'lane', label: 'Lane', side: 'right', x: '57.6%', y: '12.1%' },
        { key: 'score', label: 'Score', side: 'left', x: '46.7%', y: '23.8%' },
        { key: 'throws', label: 'Throw count', side: 'right', x: '58%', y: '39%' },
      ],
    },
    tablet: {
      key: 'coach-tablet',
      src: coachTablet,
      alt: 'A coach in a Flying Axes hoodie tapping a score into the coach app on a small tablet, with a thrower waiting in the lane behind.',
      aspectRatio: '3 / 2',
      caption: 'A score entered on the coach’s tablet',
    },
    scorecard: {
      key: 'scorecard',
      src: scorecard,
      alt: 'A printed Flying Axes scorecard beside an axe, listing six players with their total score, bullseye hits, scoring streak, accuracy average, and win–loss record.',
      aspectRatio: '3 / 2',
      caption: 'The scorecard the group took home',
    },
    // Optional (FA-08): the coach app's prototype, beside the copy about the
    // coach's controls and apart from the three-step sequence. Off until
    // enabled with a readable source.
    prototype: slotMedia('FA-08', { fit: 'contain', expandable: true }),
  },

  freeform: {
    title: 'Coaches Invented Games. We Changed the App.',
    intro: [
      'Our original app expected a five-throw game. About a year after opening, we discovered our coaches were inventing their own.',
      'In Around the World, a coach might challenge a group to hit the one, three and five-point rings in order. Hit a bullseye when you’re supposed to hit a three and you’re back to the beginning. For experienced throwers, the coach could make the sequence considerably more difficult.',
      'After interviewing the coaches, we introduced a freeform mode that let them enter custom scores, continue beyond five throws and decide when someone had won. League nights kept the official format.',
      'We collected the games in a booklet so a coach could pick up someone else’s idea and try it with their next group.',
    ],
    // Drawn by GameModesComparison: the two formats as steps, side by side,
    // stacked on narrow screens. The coach runs freeform: sets the challenge,
    // enters the scores, calls the winner. The app keeps score; it doesn't
    // detect hits, and has no mode of its own for any one game.
    formats: {
      label: 'Who decides when play ends?',
      modes: [
        {
          key: 'official',
          title: 'Official game',
          steps: [
            'Two throwers go one-on-one.',
            'The coach enters a score for each of their five throws.',
            'Official scoring determines the winner.',
          ],
        },
        {
          key: 'freeform',
          title: 'Freeform',
          steps: [
            'The coach sets the challenge, such as a sequence to hit and when to start over.',
            'The coach enters custom scores for as many throws as the game needs.',
            'The coach declares the winner.',
          ],
        },
      ],
    },
    // Around the World's two pages from the coaches' booklet (FA-02, FA-03),
    // side by side, with a line from the booklet beside them.
    booklet: {
      pages: [
        slotMedia('FA-02', { fit: 'contain' }),
        slotMedia('FA-03', { fit: 'contain' }),
      ].filter(Boolean),
      caption: 'Around the World, from the coaches’ booklet.',
      quote: {
        text: 'A Coach is limited solely by their imagination and the tools available to them.',
        source: 'Flying Axes coaches’ booklet, page 10',
      },
    },
  },

  venues: {
    title: 'Each Venue Could Run Independently',
    intro: [
      'Forest Giant was already developing a decentralized edge platform. We chose it as the venue’s backbone from the beginning, connecting the coach controls, scoreboards, and venue displays.',
      'Louisville, Covington, and Nashville each ran a local system. We could carry a change to the coach app across venues, and staff could swap a failed scoreboard for a backup within minutes. That let us keep improving the game after the cages were built.',
    ],
    // Drawn by VenueSystem.jsx (it replaced the FA-04 slot): one venue's
    // devices, numbered as the legend is, and the three venues as peers with
    // the same app update reaching each. The legend says what each part does,
    // in live text, once. Local devices only: nothing here claims wiring, a
    // protocol, a central service or links between the venues.
    system: {
      label: 'How a venue runs a game',
      views: { one: 'Inside one venue', three: 'Across three venues' },
      venues: ['Louisville', 'Covington', 'Nashville'],
      update: 'Same coach app update',
      caption: 'Each venue ran its own games. We could roll out the same app improvement across all three.',
      description:
        'In each venue, the coach’s tablet connects to the venue’s local platform, which runs the scoreboards and the venue displays and printer. Louisville, Covington and Nashville each run their own local system, with no links between them and nothing central needed to play. The same coach app update reaches all three.',
      // The legend, in the drawing's order; `lines` is how a name breaks in
      // the drawing.
      legend: [
        { key: 'tablet', term: 'Coach tablet', text: 'The coach enters scores and controls the game.' },
        { key: 'platform', term: 'Local platform', text: 'Connects the devices within a venue.' },
        {
          key: 'scoreboards',
          term: 'Scoreboards',
          text: 'Show the active player, lane, score and throw count.',
        },
        {
          key: 'displays',
          term: 'Venue displays and printer',
          lines: ['Venue displays', 'and printer'],
          text: 'Share information around the venue and give the group a printed scorecard.',
        },
      ],
    },
    // Optional (FA-11): an early concept, apart from the shipped system and
    // captioned as one.
    concept: slotMedia('FA-11', { fit: 'contain', frame: 'none', expandable: true }),
    // Rendered by MediaRail under the drawing, in the order the scoreboard
    // was made: the exposed LED prototype, its panel up close (optional,
    // FA-09), the open enclosure and its electronics, then the installation.
    // Each ratio is the photo's own: the hardware shot is two photographs side
    // by side, and the rail keeps the row level at any mix of shapes. It
    // supports reproducibility and replacement; it does not explain the
    // network.
    steps: [
      {
        key: 'display-test',
        src: buildDisplayTest,
        alt: 'The LED panel propped against a wall during development, cables trailing, showing both players’ scores, the throw indicators, and the round indicator.',
        aspectRatio: '3 / 4',
      },
      slotMedia('FA-09'),
      {
        key: 'hardware',
        src: scoreboardHardware,
        alt: 'The back of a finished scoreboard with its panel open: wiring and ribbon cables running across the plywood housing, and a close-up of the small controller that drives the display.',
        aspectRatio: '2400 / 1254',
      },
      {
        key: 'install',
        src: buildInstall,
        alt: 'Two of the team installing a scoreboard in a venue: one on a ladder at the top of the cage, the other lifting the open housing up to him.',
        aspectRatio: '3 / 2',
      },
    ].filter(Boolean),
    caption:
      'The scoreboard was designed to be reproduced across venues and replaced within minutes when a unit failed.',
  },

  // League night, just before the ending (FA-05 to FA-07, and optionally
  // FA-10). The league played the official format.
  league: {
    photos: [
      slotMedia('FA-05'),
      slotMedia('FA-06'),
      slotMedia('FA-07'),
      slotMedia('FA-10'),
    ].filter(Boolean),
    caption: 'League night at Flying Axes.',
  },

  conclusion: {
    // The interview result is said here once, not again in the reflection.
    outcomes: [
      { value: '3 venues', detail: 'Louisville, Covington and Nashville' },
      {
        value: 'Recurring league nights',
        detail: 'Across multiple seasons of the American Axe Throwing League',
      },
      { value: 'Coaches enjoyed the role more', detail: 'Reported in follow-up interviews' },
    ],
    lessonsTitle: 'Design for the Person Running the Game',
    lessons: [
      'My job was to give coaches controls that supported their judgment. They could tell when a beginner needed another throw or a group wanted a different challenge.',
    ],
  },
};

export default flyingAxesContent;
