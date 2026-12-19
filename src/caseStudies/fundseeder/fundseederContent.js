// src/caseStudies/fundseeder/fundseederContent.js
//
// FundSeeder's copy and media descriptors. Structured where structure helps
// (metadata, outcomes, media) and left as prose arrays everywhere else — the
// page itself is composed in FundSeederCaseStudy.jsx, not described here.
//
// Copy is the finishing pass (November 2026), with the overhaul's passages
// (December 2026): the overview, ranking that is daily, and Signal as "Look
// Beyond the Rank". The figures are FundSeeder's own, as of October 7, 2026:
// 20 traders seeded since relaunch and $256M allocated to seeded traders, two
// separate figures (not every seeded trader has an allocation). "Seeded",
// never "funded".
//
// Artwork still to come (FS-01, FS-02) is an asset slot (../assetSlots.js):
// a placeholder in dev, left out of production until supplied. Signal's
// earlier screens (assets/signal/) are no longer imported, so no build ships
// them.
//
// The product images and loops show sample data, and the page says so once,
// under the hero. The outcomes are real, and carry their own date.
//
// Loops are ordinary media descriptors with `video` in place of `src`
// (CaseStudyMedia, system/LoopVideo.jsx), served from public/media/fundseeder/.
// Every globe capture is frameless: hard edges, no radius, shadow or border,
// like the photos on the other case studies, and the footage only cropped.
// Text marked [JON: …] is a
// placeholder for copy still to come; the text it replaces is in a comment
// beside it.
//
// The product media's demo data: trader ChartSlug, strategy InformationNominal,
// rank #19 (up 4 from #23), FS 62.14, next rival VolLynx at #18, 0.17 ahead.
//
// `**bold**` is supported inline. One diagram is drawn live from the data
// here: `overview.paths`, by StrategyPaths.jsx.

const MEDIA = '/media/fundseeder';
// A globe capture: no frame, hard edges.
const GLOBE = { frame: 'none' };

import { slotMedia } from '../assetSlots';
// The product's tier badges (assets/tiers/) belong in its screenshots; the
// tiers section draws its own letters (TierComparison.jsx).

export const fundseederContent = {
  projectName: 'FUNDSEEDER',
  title: 'Making the Next Step Worth Competing For',

  hero: {
    intro: [
      'A leaderboard can tell a trader they’re ranked 19th. I wanted ours to give them someone worth chasing. I designed FundSeeder’s tiers and Rivals mode, along with Signal, where reviewers investigate the strategies behind the ranks.',
    ],
    // The "Since your last visit" recap on the globe, bleeding off the right
    // at desktop, presented like the other heroes' photos. (The previous hero, assets/v2/f01-hero-desktop.webp, stays in
    // the repo, unused.) The sample-data line is its caption: said once, here;
    // the outcomes are real data and keep their own date.
    media: {
      video: `${MEDIA}/fs-last-visit`,
      aspectRatio: '1272 / 708',
      alt: 'Since your last visit recap replaying rank changes on the globe.',
      caption: 'See how your rank changed since your last visit, who you passed, who passed you, and who’s next.',
      ...GLOBE,
    },
    metadata: [
      { label: 'Role', values: ['Principal Product Designer'] },
      {
        label: 'Team',
        values: [
          'Product Owner',
          'CEO',
          'Lead Developer',
          'Two Senior Backend Developers',
          'Customer Support',
        ],
      },
      { label: 'Platform', values: ['Responsive web', 'Internal operations'] },
      { label: 'Relaunched', values: ['July 31, 2025'] },
      {
        label: 'Additional responsibilities',
        values: [
          'Marketing site',
          'Activation reporting',
          'Strategy lifecycle emails',
          'Support setup and handoff',
        ],
      },
    ],
  },

  overview: {
    title: 'One Strategy Enters Two Systems',
    body: [
      'FundSeeder connects independent traders with investment capital. Working with stakeholders and developers, I replaced disconnected leaderboards with a single competition and designed the review tools that support funding decisions.',
      'Adding a strategy gives traders an analytics dashboard where they can examine their track record, compare performance against benchmarks and investigate drawdowns. Eligible strategies are also ranked daily against the rest of the field.',
      'That same action puts a strategy in front of our review team.',
    ],
    // The strip under the overview: the trader's analytics dashboard (FS-01),
    // then the full leaderboard view, each captioned.
    dashboard: slotMedia('FS-01', { frame: 'none', expandable: true }),
    // The full All Traders view, second in the strip under the overview:
    // Strategy Performance and High Scores, the globe and podium, the ranked
    // table with the trader's pinned row. Native ratio, frameless.
    traderView: {
      src: `${MEDIA}/fs-trader-view.webp`,
      aspectRatio: '2000 / 1233',
      width: 2000,
      height: 1233,
      frame: 'none',
      expandable: true,
      alt: 'The trader’s full leaderboard view. On the left, the InformationNominal strategy’s performance, an A-tier badge and a rising return curve, above High Scores: four records, each with the trader’s own figure and personal best. On the right, the trader’s standing at 19, global reach and most active countries beside the globe, the top three traders, and the ranked table of ranks 1 to 7, with the trader’s own row, 19, ChartSlug, pinned beneath it.',
      caption: 'The trader’s view, with strategy performance, personal bests, and the ranked field on one screen.',
    },
    // Drawn by StrategyPaths: what happens when a trader adds a strategy. Both
    // branches start at submission; only review leads on, to the decision and
    // S. Competition ends at its ranking. Each label is a list of lines; an
    // item that wraps is one array.
    paths: {
      label: 'What happens when a trader adds a strategy',
      description:
        'A trader adds a strategy, and two paths start from it at once. Competition: eligible strategies get a daily rank, placed in tiers D, C, B and A; that path ends with the ranking. Signal review: validate, then quantitative, then qualitative review, which starts on submission whatever the rank. A rank can prompt a closer look in review. Only the review path goes on: reviewers select traders for funding, and those traders enter S tier.',
      start: 'Adds a strategy',
      competition: {
        title: 'Competition',
        items: [['Daily rank for', 'eligible strategies'], ['Tiers D, C, B, A']],
      },
      review: {
        title: 'Signal review',
        items: [['Validate →'], ['Quantitative →'], ['Qualitative']],
      },
      link: 'A rank can prompt a closer look',
      decision: ['Reviewers select', 'traders for funding'],
      outcome: { mark: 'S', label: 'S tier' },
    },
  },

  rivals: {
    title: 'The Next Rival Matters More Than First Place',
    body: [
      'With fixed neighbors, a rival could disappear from view as soon as either trader moved up or down. I let traders choose up to five rivals so they could follow the same people as their rankings changed. For each rival, they can see how far ahead or behind they are and when one passes them.',
    ],
    // Replaces assets/v2/f04-nearby-rivals.webp (kept, unused).
    media: {
      video: `${MEDIA}/fs-rivals`,
      aspectRatio: '1464 / 708',
      alt: 'Rivals mode showing tracked rivals and how far ahead or behind each one is.',
      caption: 'VolLynx is 0.17 ahead of you.',
      ...GLOBE,
    },
  },

  tiers: {
    title: 'Reviewers Choose Who Enters S Tier',
    intro: [
      'Eligible strategies are ranked daily. D through A reflect performance. I reserved S for traders selected for funding because a score can establish where a strategy ranks, while deciding to commit capital takes a verified record and a reviewer’s judgment.',
    ],
    // Drawn by TierComparison.jsx: what determines a tier. Two groups, not a
    // climb: reaching A is not a step towards S.
    comparison: {
      performance: {
        label: 'Performance',
        tiers: ['D', 'C', 'B', 'A'],
        note: 'Daily rank determines placement.',
      },
      selection: {
        label: 'Selection',
        tiers: ['S'],
        note: 'Reviewers select traders for funding.',
      },
    },
  },

  seeded: {
    title: 'See Where the Capital Went',
    intro: ['I gave the seeded view its own color so traders could see at a glance where the rankings ended and actual allocations began.'],
    media: {
      video: `${MEDIA}/fs-seeded`,
      aspectRatio: '1794 / 708',
      alt: 'Seeded Traders mode turning the globe red and spotlighting S-tier traders.',
      caption: 'The globe shows seeded traders by location, with one trader in the spotlight and the total capital allocated alongside.',
      ...GLOBE,
    },
    // [JON: takeaway] — optional; left out while empty.
    takeaway: null,
  },

  // The globe's Countries mode.
  countries: {
    title: 'Give Traders a Team to Root For',
    body: ['Your rank tells you where you stand, and Rivals gives you someone to chase. I designed the Country Cup to give traders a team to root for. Each country competes on its traders’ average change in FS Score over the quarter, so even in 4,000th place you can help your country climb. That gives you a reason to come back even if your own rank hasn’t moved.'],
    media: {
      video: `${MEDIA}/fs-countries`,
      aspectRatio: '1450 / 708',
      ...GLOBE,
      alt: 'The leaderboard globe in Country Cup mode: the USA’s standing and points beside the top countries, Portugal, Poland and Sweden, then closer looks at the USA and Portugal.',
      caption: 'Portugal leads at +3.02 on average. Your +2.40 helps lift the US.',
    },
  },

  compare: {
    title: 'Compare First. Investigate When It Matters.',
    body: [
      'I kept the first view compact enough to compare rows. Traders can filter the field, expand a strategy, and examine performance over a date range or stress event. Their own row stays pinned, so they can look further up the table without losing their point of comparison.',
    ],
    // The whole leaderboard: globe, top traders and the table, with one
    // strategy expanded and the trader's own row pinned at the bottom. In the
    // wide stage so its text stays readable. Frameless.
    pinned: {
      src: `${MEDIA}/fs-leaderboard.webp`,
      aspectRatio: '2000 / 1463',
      width: 2000,
      height: 1463,
      // Never past 100%: at most 1000px wide on a 2x screen.
      noUpscale: true,
      frame: 'none',
      expandable: true,
      alt: 'The full leaderboard: date ranges and a stress-event menu along the top; the trader’s standing, global reach and most active countries beside the globe; the top three traders on the right. Below, the table of ranks 1 to 7, the third expanded to show its track record, returns, drawdown, volatility, Sharpe ratio and correlation to the S&P 500. Pinned beneath the rows, the trader’s own: 19, ChartSlug, marked You.',
      caption: 'Your row stays pinned at the bottom as you scroll through the field.',
    },
  },

  signal: {
    title: 'Look Beyond the Rank',
    intro: [
      'A strategy’s rank could tell us who was performing well. Deciding whether to put capital behind it required a much closer look.',
      'I sat down with our product owner to understand how he evaluated strategies, what information he needed and how a trader progressed from initial review to funding. I designed Signal around that process.',
      'From a single dashboard, he can see where every strategy stands in the review process and jump directly into an individual strategy to investigate its performance, validate its history and determine what happens next.',
      'He uses it every day.',
    ],
    // The one Signal view (FS-02): a safe rebuild with sample data, in the wide
    // stage so it reads. Once supplied, give it `width` with `noUpscale`, as
    // compare.pinned has, so it never draws past 100%.
    media: slotMedia('FS-02', { frame: 'none', expandable: true, className: 'fs-signal' }),
  },

  conclusion: {
    // Two peers, equal weight, and kept apart: seeding and allocation are
    // separate figures. Said once, the date covers both.
    outcomes: [
      { value: '20', detail: 'traders seeded since relaunch' },
      { value: '$256M', detail: 'allocated to seeded traders' },
    ],
    outcomeNote: 'As of October 7, 2026',
    lessonsTitle: 'What a Rank Can Tell You',
    lessons: [
      'The same rank serves two people. For a trader, it makes the next rival visible. For a reviewer, it’s a reason to look more closely. Performance determines tiers through A. Reviewers decide who receives funding and enters S.',
    ],
  },
};

export default fundseederContent;
