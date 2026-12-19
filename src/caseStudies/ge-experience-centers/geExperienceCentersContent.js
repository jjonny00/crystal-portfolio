// src/caseStudies/ge-experience-centers/geExperienceCentersContent.js
//
// GE Experience Centers' copy and media descriptors. Structured where structure
// helps (metadata, outcomes, media, callouts) and left as prose arrays
// everywhere else — the page itself is composed in
// GeExperienceCentersCaseStudy.jsx, not described here.
//
// Copy is the finishing pass (November 2026): the hero, then straight to
// proximity, the selector, and the regional platform story as the ending. No
// floor plan, walk path, third trigger state or simulated partner welcome:
// they would add specificity the evidence can't establish. The overhaul
// (December 2026) adds the partner CMS to host control, outcomes beside the
// ending, and the installation photo first in the closing rail.
//
// The people leading a visit are "hosts", everywhere: copy, captions and alt
// text. ("Guiding" stays where it is Jon's leadership of the team.)
//
// `**bold**` is supported inline. Media entries without a `src` render the
// system placeholder at the correct size; supplying `src`/`fullSrc` later is the
// only change needed to drop the real asset in.
import heroImage from './assets/hero.webp';
import dubaiWall from './assets/dubai-wall.webp';
import selectorFull from './assets/selector-full.webp';
import selectorWide from './assets/selector-wide.webp';
import selectorNarrow from './assets/selector-narrow.webp';
import displayContentWall from './assets/display-content-wall.webp';
import displayAmbient from './assets/display-ambient.webp';
import wallLayers from './assets/wall-layers.webp';
import touchTable from './assets/touch-table.webp';
import conceptVisualization from './assets/concept-visualization.webp';
import shanghaiExperiences from './assets/shanghai-experiences.webp';
import locations from './assets/locations.webp';
import shanghaiInstall from './assets/shanghai-install.webp';
import ascendPlatform from './assets/ascend-platform.webp';

export const geExperienceCentersContent = {
  projectName: 'GE EXPERIENCE CENTERS',
  title: 'Let the Space Follow the Visit',

  hero: {
    intro: [
      'Visitors could read a display from across the room, walk toward a subject to reveal more, then follow their host into a working session. I led Forest Giant’s contribution across Dubai, Shanghai, and Austin, guiding one of our largest teams as the first installation became a platform all three centers could improve.',
    ],
    media: {
      src: heroImage,
      alt: 'Two people in the Shanghai center’s immersion area, one pointing at a curved wall-sized display showing the city skyline beside panels of content, with a large GE monogram lit on the wall to the left.',
    },
    metadata: [
      { label: 'Role', values: ['Project Lead', 'Creative Direction'] },
      {
        label: 'Collaboration',
        values: ['Design and Development Leads', 'GE Stakeholders', 'Regional Leads'],
      },
      { label: 'Platform', values: ['Ascend Global Platform'] },
      { label: 'Locations', values: ['Dubai', 'Shanghai', 'Austin'] },
    ],
  },

  approach: {
    title: 'Walking Closer Reveals the Detail',
    intro: [
      'The wall needed to work for a group at a distance and for one person curious about a particular topic. We designed the typography to read across the room. As someone approached a content block, it expanded while the neighboring topics stayed visible.',
      'We considered laser sensing, but its narrow detection area would have required visitors to stand in a particular spot. Sonar gave us broader coverage. Someone could walk naturally toward what interested them.',
    ],
    // Rendered by MediaRail: the Dubai wall with one block expanded, then the
    // interaction as two diagram states, each readable on its own.
    // The diagram is retrospective — drawn for this case study, not a project
    // artifact — and deliberately abstract: no sensor count, spacing, angle, or
    // distance is implied. One caption for the group.
    wall: {
      key: 'dubai-wall',
      src: dubaiWall,
      alt: 'A visitor silhouetted before the Dubai interactive wall, a curved bank of displays with a row of content blocks across its middle — Taking People Further, Heart of Aviation, Welcome — in English and Arabic. The block nearest the visitor has expanded to show a photograph of an airport at dusk and a paragraph of text, while the topics around it stay in view.',
      aspectRatio: '1090 / 500',
    },
    states: [
      {
        key: 'readable',
        state: 'readable',
        number: '1',
        title: 'Read from a distance',
        description:
          'Diagram, state one of two: a visitor stands back from the wall, outside the sensors’ detection zone, and every content block is the same size, readable from where they are.',
        callouts: [],
        zoneLabel: 'Detection zone',
      },
      {
        key: 'approach',
        state: 'approach',
        number: '2',
        title: 'Approach a block',
        description:
          'Diagram, state two of two: the visitor has walked into the detection zone in front of one block, and more content has appeared in that block.',
        callouts: [{ key: 'expanded', label: 'More content appears' }],
      },
    ],
    caption:
      'Approaching a topic expands its content on the wall. Diagrams: retrospective, not to scale.',
  },

  hosts: {
    title: 'Give Hosts Control of the Space',
    intro: [
      'I proposed making experiences switchable between stations. From a tablet, a host could choose what a display showed and move from ambient content into education or collaboration as the conversation changed.',
      'We also built a custom CMS that let staff add visiting partners, upload their logos, define brand colors and prepare content ahead of a visit. When the partner arrived, a host could change the lobby’s branding, content, interface colors and lighting with a single selection.',
    ],
    // Rendered by ExperienceSelectorStage: the selector, then one display in
    // two of its experiences.
    selector: {
      // What the enlarged view opens: the whole screen, as shipped.
      full: {
        src: selectorFull,
        alt: 'The AscendGP Experience Selector on a tablet: seven areas of the center, each paired with the experience it is showing — Immersion Wall with Interactive Visualization, Lobby with Education, Small Room A with Collaboration, Breakout with Education, Reception with Welcome, Large Room A with Collaboration, and Large Room B with Concept Visualization. The header carries the visiting partner’s logo.',
      },
      // Two crops of the same screen, one per breakpoint: both columns of
      // areas at desktop, the left column alone on phones, where the full
      // width would shrink the labels past reading. Callout x/y are the point
      // being labelled, as a share of that crop — the bottom edge of the
      // Breakout row, under its area name and under its experience. The chip
      // hangs below, in the empty screen under the last row.
      crops: [
        {
          key: 'wide',
          src: selectorWide,
          aspectRatio: '2332 / 1250',
          callouts: [
            { key: 'area', label: 'Area', x: '16.7%', y: '82.2%' },
            { key: 'experience', label: 'Selected experience', x: '38.2%', y: '82.2%' },
          ],
        },
        {
          key: 'narrow',
          src: selectorNarrow,
          aspectRatio: '1140 / 1250',
          callouts: [
            { key: 'area', label: 'Area', x: '30.7%', y: '82.2%' },
            { key: 'experience', label: 'Selected experience', x: '74.6%', y: '82.2%' },
          ],
        },
      ],
    },
    // Two views of one area — the Shanghai immersion area — showing what it
    // could offer, not a recorded transition from a live visit.
    states: [
      {
        key: 'content-wall',
        label: 'Content wall',
        src: displayContentWall,
        alt: 'Content wall: the Shanghai immersion area’s curved display showing the city skyline beside panels of content, as two visitors stand in front of it.',
        aspectRatio: '3 / 2',
      },
      {
        key: 'ambient',
        label: 'Ambient display',
        src: displayAmbient,
        alt: 'Ambient display: the same curved display filled with an animated brand treatment of bright diagonal bands and a network of light, with the GE monogram on the wall beside it.',
        aspectRatio: '3 / 2',
      },
    ],
    caption:
      'The Experience Selector, and two experiences the Shanghai immersion area could offer.',
    // Under the selector, with no heading of its own: more of what the
    // displays could show, each captioned. Rendered by MediaRail.
    more: [
      {
        key: 'wall-layers',
        src: wallLayers,
        alt: 'An illustration of four long display walls in a row, each a different kind of content: a dark starfield with the GE monogram, scattered coloured arcs, glowing data peaks, and streams of light with a person walking past as squares of light step along the floor.',
        aspectRatio: '2000 / 1386',
        caption: 'One wall, from ambient content to data',
      },
      {
        key: 'touch-table',
        src: touchTable,
        alt: 'A hand reaching across an angled touchscreen showing a turning silver globe on a gear, beside panels of Arabic text.',
        aspectRatio: '1010 / 430',
        caption: 'A touchscreen, in Arabic',
      },
      {
        key: 'concept-visualization',
        src: conceptVisualization,
        alt: 'A rendered scene: a model aircraft over a dark runway beside a pool of water, with glowing bar charts rising from the runway and a ring of bars around a rising chart.',
        aspectRatio: '1010 / 561',
        caption: 'Concept visualization',
      },
      {
        key: 'shanghai-experiences',
        src: shanghaiExperiences,
        alt: 'Three views of the Shanghai center: a visitor before the curved immersion wall showing the city skyline and panels of content; a close-up of the ambient display’s diagonal bands of light; and a woman at a laptop at a long desk before a wall of flight routes and charts.',
        aspectRatio: '2000 / 1517',
        caption: 'Shanghai: the immersion wall, the ambient display, and a working session',
      },
    ],
  },

  // The ending: the regional platform story and what hosts did with it, with
  // the two outcomes beside it.
  conclusion: {
    outcomes: [
      { value: '3 centers', detail: 'Dubai, Shanghai and Austin' },
      { value: 'One shared platform', detail: 'Improvements available across locations' },
    ],
    lessonsTitle: 'Let Each Location Improve the Others',
    lessons: [
      'After we proved the concept in Dubai, GE approved two more centers. I worked with regional leads in Shanghai and Austin to accommodate different layouts, display sizes and ideas. As we expanded the platform, an improvement developed for one location could become available to all three.',
      'As hosts and engineers grew more comfortable with the platform, we saw them change what was on the walls in the middle of a conversation. A question from a visitor could change the direction of the visit, and the room could follow along.',
    ],
    // Under the reflection, with no heading of its own: on site in Shanghai,
    // the platform the centers shared, then the three cities. Rendered by
    // MediaRail.
    photos: [
      {
        key: 'shanghai-install',
        src: shanghaiInstall,
        alt: 'Black and white: Jon, in a hard hat, stands on an unfinished floor before the curved Shanghai wall, which reads “Welcome to the GE Shanghai Collaborative Center!” in English and Chinese.',
        aspectRatio: '2400 / 1350',
        caption: 'On site during installation of the Shanghai experience wall.',
      },
      {
        key: 'ascend-platform',
        src: ascendPlatform,
        alt: 'Screens of the AscendGP platform laid out on blue: the Experience Selector on a tablet at the centre, with the immersion wall’s controls, a plotting tool, and a room’s library of walls and playlists around it.',
        aspectRatio: '2000 / 1511',
        caption: 'AscendGP: the Experience Selector and the tools around it',
      },
      {
        key: 'locations',
        src: locations,
        alt: 'The three cities: the Shanghai skyline across the river at dusk, the Burj Khalifa rising over Dubai, and the Texas State Capitol in Austin.',
        aspectRatio: '2000 / 1506',
        caption: 'Shanghai, Dubai, and Austin',
      },
    ],
  },
};

export default geExperienceCentersContent;
