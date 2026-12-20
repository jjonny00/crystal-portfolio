// src/caseStudies/forest-giant/forestGiantContent.js
//
// Forest Giant's copy and media descriptors. Structured where structure helps
// (metadata, outcomes, media) and left as prose arrays everywhere else — the
// page itself is composed in ForestGiantCaseStudy.jsx, not described here.
//
// Copy is the finishing pass (November 2026), reworked in the overhaul
// (December 2026): the critique section is gone, the guide opens on Phase I,
// and the pre-meeting worksheet for GE's centers leads into the GE case study
// that follows. First-person reflections are Jon's to approve; nothing is
// credited to a participant.
//
// "Project manager" in the narrative; the guide's own pages say "Product
// Manager", and their descriptions keep what the pages say.
//
// The worksheet excerpts (FG-01, FG-02) are asset slots (../assetSlots.js):
// placeholders in dev, left out of production until supplied. Only the three
// questions are shown: never the whole worksheet, its contact details or
// answers.
//
// `**bold**` is supported inline. The studio gallery is studio credits, with
// individual project roles added only where confirmed.
import heroImage from './assets/hero.webp';
import quantified from './assets/quantified.webp';
import rothRiver from './assets/roth-river.webp';
import gross from './assets/gross.webp';
import storywise from './assets/storywise.webp';
import studioFloor from './assets/studio-floor.webp';
import guidePage06 from './assets/guide/page-06.webp';
import guidePage06Full from './assets/guide/page-06-full.webp';
import guidePage09 from './assets/guide/page-09.webp';
import guidePage09Full from './assets/guide/page-09-full.webp';
import guidePage18 from './assets/guide/page-18.webp';
import guidePage18Full from './assets/guide/page-18-full.webp';
import guidePage19 from './assets/guide/page-19.webp';
import guidePage19Full from './assets/guide/page-19-full.webp';
import guidePage31 from './assets/guide/page-31.webp';
import guidePage31Full from './assets/guide/page-31-full.webp';
import guidePage44 from './assets/guide/page-44.webp';
import guidePage44Full from './assets/guide/page-44-full.webp';
import onSite from './assets/studio-life/on-site.webp';
import warmItUp from './assets/studio-life/warmitupfg.webp';
import gridlockShow from './assets/studio-life/gridlock-show.webp';
import { slotMedia } from '../assetSlots';

export const forestGiantContent = {
  projectName: 'FOREST GIANT',
  title: 'Helping Teams Lead Without Waiting on the Founders',

  hero: {
    intro: [
      'When I co-founded Forest Giant, our CTO and I were involved in nearly every project. Fifteen years later, we had grown to more than thirty people and too many decisions were still coming back to the two of us.',
      'As Chief Creative Officer, I wanted our teams to have the same freedom to shape the work that we’d had when we started.',
    ],
    media: {
      src: heroImage,
      alt: 'A talk in the Forest Giant studio: a man in a hoodie, holding a bottle of water, speaks to about twenty people sitting on chairs and sofas in front of a large abstract painting.',
    },
    metadata: [
      { label: 'Role', values: ['Co-Founder', 'Chief Creative Officer'] },
      { label: 'Time', values: ['15+ years'] },
      {
        label: 'Contributions',
        values: [
          'Interactive Design',
          'Creative Direction',
          'Team Leadership',
          'Practice Development',
        ],
      },
      {
        label: 'Collaborators',
        values: ['CEO', 'CTO', 'Project Managers', 'Design, UX, and Technology Leads'],
      },
    ],
    // The studio's history, folded into the opening: four named examples of
    // its work as a compact 4-up under the hero. Studio credits, not claims
    // about Jon's part in each.
    gallery: [
      {
        key: 'quantified',
        src: quantified,
        alt: 'Quantified on an iPhone and an Apple Watch lying on a concrete ledge: the phone shows a grid of coloured counters — meditate, angry, call Mom, drink 8oz of water, try something new, used Facebook — and the watch shows the water counter at 6.',
        aspectRatio: '3 / 2',
        caption: 'Quantified · An iPhone and Apple Watch app for tracking habits.',
      },
      {
        key: 'roth-river',
        src: rothRiver,
        alt: 'A person gestures at a large screen showing a Woodford Reserve barrel’s environment data — internal temperature, volume and pressure, the angel’s share, and external humidity — laid over a photograph of the barrel.',
        aspectRatio: '3 / 2',
        caption: 'Roth River · A display showing conditions inside a Woodford Reserve barrel.',
      },
      {
        key: 'gross',
        src: gross,
        alt: 'Gross on an iPhone held over a runner’s shoes: the last seven days, each with its step count, today at the top.',
        aspectRatio: '3 / 2',
        caption: 'Gross · A mobile activity tracker that totals the day’s movement.',
      },
      {
        key: 'storywise',
        src: storywise,
        alt: 'Storywise for Atria: two iPhones floating on grey, one opening on “Stories connect people” and the other listing storytellers and their stories, beside a phone held sideways recording a laughing woman as she answers a question.',
        aspectRatio: '3 / 2',
        caption: 'Storywise · An app for Atria that records family stories, one question at a time.',
      },
    ],
  },

  explicit: {
    title: 'What We Knew Instinctively Had to Be Explicit',
    body: [
      'Our CTO and I had been making things together since we were sixteen. We knew when to bring each other in. A new project lead had no way to know which technical question needed answering before a client meeting, or who was responsible for getting the answer.',
      'Our leadership team mapped the work from the first client conversation through launch and support. Along with design, I helped define the responsibilities of sales and project management. I’d spent years helping land projects, shape proposals and get teams ready to start the work. A lot of what I knew about those early conversations had never been written down.',
      'Together, we worked through what each person needed from the others and when they needed it.',
    ],
    // Context for the scale of the studio, not evidence of a troubled project:
    // several kinds of work at once. 16:9 rather than the usual 3:2, because a
    // 3:2 frame can't hold both the pair at the laptop and the whiteboard
    // session.
    media: {
      src: studioFloor,
      alt: 'The bright open studio: people at desks along the windows, two talking over a laptop at a round table, two more at a whiteboard of sticky notes under the mezzanine, and someone coming down the stairs from the upper floor.',
      aspectRatio: '1913 / 1076',
    },
  },

  practice: {
    title: 'Give Project Leads Something They Can Use',
    intro: [
      'At the beginning of each phase, the project leads met to review the work ahead. They walked through the milestones together, agreed on who was responsible for each one and identified where they needed help from another lead.',
      'During project prep, the project manager identified the client stakeholders, agreed on how they wanted to communicate and clarified the team’s responsibilities. Technology leads shared constraints, and design brought developers into feasibility discussions.',
    ],
    // Rendered by MediaRail: six whole pages of the process guide
    // (FG-Process-FlowChart-V0-0-1.pdf, pages 6, 9, 18, 19, 31 and 44),
    // uncropped, in the guide's order, led by the Product Manager's Phase I
    // milestones: then the Phase II overview, the Technology and UX Leads'
    // Phase III, the Design Lead's Phase V, and the Phase VII overview. (The
    // guide's opening quotation, page 3, is no longer shown.) Each opens at
    // full resolution in the viewer.
    pages: [
      {
        key: 'guide-page-06',
        src: guidePage06,
        fullSrc: guidePage06Full,
        alt: 'Process guide, Phase I, Product Manager milestones: give the sales team questions to ask the client in initial meetings, provide a project scope worksheet for the sales team, a proposal review and project handoff meeting, have team leads verify proposals before they go to the client, gather the team to scope the project once its type is identified, and identify product opportunities that align with Forest Giant’s strategy.',
        aspectRatio: '1600 / 1237',
      },
      {
        key: 'guide-page-09',
        src: guidePage09,
        fullSrc: guidePage09Full,
        alt: 'Process guide, Phase II, Project Prep: an introduction to the phase beside its goals — define client stakeholders, define team roles and responsibilities, verify the client’s problem and goals, how success will be measured, the type of engagement and project, and establish communication channels.',
        aspectRatio: '1600 / 1237',
      },
      {
        key: 'guide-page-18',
        src: guidePage18,
        fullSrc: guidePage18Full,
        alt: 'Process guide, Phase III, Technology Lead milestones: challenge or confirm any technology assumptions already made, research the technologies available to solve the problem, and identify technologies that fit the internal team’s existing knowledge and future goals.',
        aspectRatio: '1600 / 1237',
      },
      {
        key: 'guide-page-19',
        src: guidePage19,
        fullSrc: guidePage19Full,
        alt: 'Process guide, Phase III, UX Lead milestones: research methods, planning, and logistics; research and data collection; synthesis and insights; a findings presentation; next steps and recommendations; accessibility findings; and, at the start of the phase, agreeing objectives, outcomes, and a schedule with the team.',
        aspectRatio: '1600 / 1237',
      },
      {
        key: 'guide-page-31',
        src: guidePage31,
        fullSrc: guidePage31Full,
        alt: 'Process guide, Phase V, Design Lead milestones: define the scenarios to test and outline a script, create the right prototype and its design artifacts for testing, wireframe and design with the Technology Lead within the project’s scope, and a design critique with a technology review.',
        aspectRatio: '1600 / 1237',
      },
      {
        key: 'guide-page-44',
        src: guidePage44,
        fullSrc: guidePage44Full,
        alt: 'Process guide, Phase VII, Launch, Support, and Handoff: an introduction to the phase beside its goals — a support plan, time for launch and support tasks, managing the product through launch, a team critique of its performance and success, and choosing what to include in the case study.',
        aspectRatio: '1600 / 1237',
      },
    ],
    caption:
      'The guide connected each project stage to responsibilities for individual leads and the wider team.',
  },

  // The questions a lead brought to a first client meeting, from the worksheet
  // for GE's experience centers: question 4 (what visitors should take
  // away; FG-01), then 13 (who runs the space) and 14 (its languages; FG-02),
  // in the worksheet's own numbering. The GE case study comes next.
  questions: {
    title: 'Ask the Right Questions Before the Work Begins',
    body: [
      'A project lead preparing for an initial client meeting had a collection of tools to draw from. One was a worksheet that helped the team identify what they needed to understand before getting started.',
      'For GE’s experience centers, we asked what airline executives and engineers should take away from a visit. We also wanted to know who would run the space every day, what they needed to do their jobs and what physical constraints we would be working within.',
      'Those questions gave the team a starting point for conversations that would shape everything from the software to the hardware installed in the room.',
    ],
    excerpts: [
      slotMedia('FG-01', { fit: 'contain' }),
      slotMedia('FG-02', { fit: 'contain' }),
    ].filter(Boolean),
    caption: 'The pre-meeting worksheet for GE’s experience centers.',
  },

  // The team's results as outcomes, qualitative (no figures were kept), and
  // the personal reflection beside them. The outcomes don't repeat the
  // heading.
  conclusion: {
    outcomes: [
      {
        value: 'Greater team autonomy',
        detail: 'Fewer decisions required founder involvement',
      },
      {
        value: 'More confident project leads',
        detail: 'Project managers explained progress directly to clients',
      },
    ],
    lessonsTitle: 'What I Would Ask of Leadership Today',
    lessons: [
      'I had time to contribute directly to design again. Looking back, I would have made leadership’s obligations just as explicit, including regular conversations about where the practice was helping and where it needed to change.',
    ],
  },

  // Under the reflection, with no heading of its own: back in the work, and the
  // studio around it. Each photo captions itself; see the assets README for
  // what is still to confirm.
  studio: {
    photos: [
      {
        key: 'on-site',
        src: onSite,
        alt: 'A man in a dark jacket and red tie gestures while talking with a colleague in a grey suit in a warehouse, with road cases of display equipment stacked behind them.',
        aspectRatio: '3 / 2',
        caption: 'Installation testing for GE’s experience centers',
      },
      {
        key: 'warmitupfg',
        src: warmItUp,
        alt: 'An evening party in the studio: a crowd under low pendant lamps, and above them a lit window with a sasquatch figure, the letters FG, and #WARMITUPFG written on the glass.',
        aspectRatio: '2400 / 1597',
        caption: '#WARMITUPFG at the studio',
      },
      {
        key: 'gridlock-show',
        src: gridlockShow,
        alt: 'Two men talk in front of a wall hung with a grid of small square paintings, with a card reading Gridlock among them.',
        aspectRatio: '3 / 2',
        caption: 'Gridlock, an art show in the studio',
      },
    ],
  },
};

export default forestGiantContent;
