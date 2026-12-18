// src/data/projects.js

import {
  buildProjectFacetAssignment,
  getFacetSlotByProjectId as getFacetSlotByProjectIdFromAssignment,
  getProjectIdByFacetSlot as getProjectIdByFacetSlotFromAssignment,
  getSceneKeyByProjectId as getSceneKeyByProjectIdFromAssignment,
  getProjectIdBySceneKey as getProjectIdBySceneKeyFromAssignment,
  getFacetSlotBySceneKey as getFacetSlotBySceneKeyFromFacetSystem,
  facetSlotOrder,
  getSceneKeyByFacetSlot,
} from './facetSystem';

export const projects = [
  {
    // The first slot: its fragment, its place in the facet map and the layout
    // JSON's per-project settings are all keyed on 'project01', so the id stays.
    // Slipstream held this slot until Nov 2026; Second Sentence replaced it.
    id: 'project01',
    // URL identity: /work/secondsentence. Stable once published, since inbound
    // links and search results point at it.
    slug: 'secondsentence',
    // Earlier URLs for this slot. routes.js resolves them to this project, and
    // netlify.toml redirects them (301) so search results move over.
    legacySlugs: ['slipstream'],
    // Search result + share card. Title gets ' | Jon Shaw' appended; keep the
    // description under ~160 characters so it is not cut off.
    seo: {
      title: 'Second Sentence: Devlog',
      description:
        'The development log for Second Sentence, a movement-driven third-person action shooter in Unreal Engine about a prisoner fighting for their freedom.',
      image: '/og/secondsentence.jpg'
    },
    facetKey: 'project01',
    modelKey: 'project01',
    crystalKey: 'leadership',
    placementKey: 'exploration',
    runtimeModelKey: 'project06',
    title: 'SECOND SENTENCE',
    label: 'Second Sentence',
    subtitle: 'Third-Person Action Shooter · Unreal Engine · Preproduction',
    tagline: 'Third-Person Action Shooter · Unreal Engine · Preproduction',
    shortTagline: 'Third-Person Action · Unreal',
    // Evergreen, at both screen sizes: what the game is, whatever the latest
    // devlog entry covers. The preview never reads entries. A no-break space
    // keeps "cell." off a line of its own on phones.
    description:
      'An oppressive galactic superpower uses prisoners as instruments of planetary conquest. In this movement-driven action shooter, you fight for your freedom without ever leaving your cell.',
    cta: 'Explore the Devlog',
    // The case study is the devlog: its archive at /work/secondsentence, each
    // entry at /work/secondsentence/devlog/<slug>. See docs/devlog.md.
    caseStudySlug: 'secondsentence',
    // The devlog's two tones (see docs/case-study-system.md): A and B swap as
    // ink and ground from section to section.
    caseStudyColors: {
      a: '#D5E9E7',
      b: '#152C30'
    },
    // The case study has entries: their routes, the feed and the sitemap's
    // lastmod (routes.js, seoMeta.js). The preview does not read them.
    devlog: true,
    // Only the keys that differ: ProjectFocusSection spreads mobile over the
    // project, so anything left out here keeps its desktop value.
    mobile: {
      secondaryCopy: null,
      metrics: null,
      roles: null
    },
    // Mobile scrim + copy ink. Authored, not measured — see legibility/scrimTone.js.
    // Cream copy over the project sky. Holds 4.6:1 on a bright frame.
    scrim: {
      opacity: 0.4,
      darkText: false,
      // The CTA's backdrop (lib/ctaInk.js): measured luminance behind it, at its
      // brightest (Dec 2026).
      backdrop: 0.122,
      color: '#3c4375'
    },
    color: '#E3EFEC',
    headlineColor: '#F4F9FF',
    // The CTA's light over the scene (Cta.jsx), from the arrow's edge: white
    // into ice and pale cyan, deepening to a sky blue at the far end.
    ctaLight: { hot: '#FFFFFF', halo: '#DFEEFF', vivid: '#CFFFFC', deep: '#91EFFF', trail: '#4AD2FF', bloom: '#91EFFF' },
    // The fragment's artwork: the provisional wordmark, a placeholder until the
    // game's own art. A square of the art's navy with the wordmark already
    // turned so it reads level on the preview (desktop and phone differ by ~8°
    // of camera roll; it splits them) and clear of the mask's refraction planes.
    // This fragment's face draws its artwork turned ~196° on the default
    // export, and mirrored and turned ~35° on the low tier's, whose UVs are its
    // own, hence the second image. Measured in the scene with a labelled grid;
    // re-measure if either GLB is re-exported.
    imageUrl: '/assets/projects/preview-secondsentence.webp',
    overlayImage: '/assets/projects/preview-secondsentence.webp',
    overlayImageLow: '/assets/projects/preview-secondsentence-low.webp'
  },
  {
    id: 'project02',
    // URL identity: /work/mesa. Stable once published, since inbound links
    // and search results point at it.
    slug: 'mesa',
    // Search result + share card. Title gets ' | Jon Shaw' appended; keep the
    // description under ~160 characters so it is not cut off.
    seo: {
      title: 'Mesa: How Turns Create Tension',
      description:
        'Case study: designing Mesa, an asynchronous iOS strategy game where stronger powers hit softer. Paper prototyped, then 150K downloads in its first week.',
      image: '/og/mesa.jpg'
    },
    facetKey: 'project02',
    modelKey: 'project02',
    crystalKey: 'exploration',
    placementKey: 'craft',
    runtimeModelKey: 'project03',
    title: 'MESA',
    label: 'Mesa',
    subtitle: 'Asynchronous Multiplayer · iOS',
    tagline: 'Asynchronous Multiplayer · iOS',
    shortTagline: 'Async Multiplayer · iOS',
    description:
      'An asynchronous competitive strategy game built around one idea: turns should create tension. Stronger powers hit softer, so each move forces a choice between pressing the advantage now or playing for control. The match opens up mid-game, then tightens until every tile matters.',
    secondaryCopy: 'Paper prototyped. Full matches tested before production.',
    metrics: '150K downloads in week one · Top 5 iOS App Store Free Games in 3 days',
    roles: 'Creator · Game Design · Systems + UI/UX',
    cta: 'How Turns Create Tension',
    // Case-study level only: where to find the case study and how to theme it.
    // The case study's own content lives in src/caseStudies/mesa/.
    caseStudySlug: 'mesa',
    caseStudyColors: {
      a: '#EAFF00',
      b: '#000d1d'
    },
    mobile: {
      title: 'MESA',
      subtitle: 'Asynchronous Multiplayer · iOS',
      description:
        'An asynchronous strategy game where stronger powers hit softer, turning every move into a choice between damage and control.',
      secondaryCopy: null,
      metrics: null,
      roles: null,
      cta: 'How Turns Create Tension'
    },
    // Mobile scrim + copy ink. Authored, not measured — see legibility/scrimTone.js.
    scrim: {
      opacity: 0.55,
      darkText: false,
      // The CTA's backdrop (lib/ctaInk.js): measured luminance behind it, at its
      // brightest (Dec 2026).
      backdrop: 0.045,
      color: '#334a71'
    },
    technologies: ['Gameplay Systems', 'UX Design', 'Balancing'],
    color: '#c2cd23',
    headlineColor: '#EAFF00',
    // The CTA's light over the scene (Cta.jsx): the fill from the arrow's
    // edge (hot, also the hot spot's core; halo, round it; vivid; deep) to the
    // far edge (trail), and the light that escapes the letters. White through
    // electric yellow into a deep lime. Each project's palette is authored
    // (Dec 2026); stop positions are shared (cta.css).
    ctaLight: { hot: '#FFFFFF', halo: '#FFFF53', vivid: '#F2FF00', deep: '#DDFF00', trail: '#8CC700', bloom: '#F2FF00' },
    imageUrl: '/assets/projects/preview-mesa.webp',
    overlayImage: '/assets/projects/preview-mesa.webp'
  },
  {
    id: 'project03',
    // URL identity: /work/fundseeder. Stable once published, since inbound links
    // and search results point at it.
    slug: 'fundseeder',
    // Search result + share card. Title gets ' | Jon Shaw' appended; keep the
    // description under ~160 characters so it is not cut off.
    seo: {
      title: 'FundSeeder: Designing the Ladder',
      description:
        'Case study: redesigning FundSeeder around a competitive ladder that gives 1,000+ ranked traders meaningful goals, relevant rivals, and reasons to progress.',
      image: '/og/fundseeder.jpg'
    },
    facetKey: 'project03',
    modelKey: 'project03',
    crystalKey: 'craft',
    placementKey: 'narrative',
    runtimeModelKey: 'project02',
    title: 'FUNDSEEDER',
    label: 'FundSeeder',
    subtitle: 'Competitive Platform · Web',
    tagline: 'Competitive Platform · Web',
    shortTagline: 'Competitive Platform',
    description:
      'I redesigned FundSeeder around a competitive system that gives more than 1,000 ranked participants meaningful goals, relevant rivals, and a reason to keep progressing.',
    metrics: '20 traders seeded since relaunch · $256M allocated',
    roles: 'Principal Product Designer · Strategy, Systems + Brand',
    cta: 'Designing the Ladder',
    // Case-study level only: where to find the case study and how to theme it.
    // The case study's own content lives in src/caseStudies/fundseeder/.
    caseStudySlug: 'fundseeder',
    caseStudyColors: {
      a: '#58E0B2',
      b: '#151f32'
    },
    mobile: {
      title: 'FundSeeder',
      subtitle: 'Competitive Platform · Web',
      description:
        'I redesigned FundSeeder as a competitive progression system with clear goals, relevant rivals, and reasons to advance.',
      secondaryCopy: null,
      metrics: null,
      roles: null,
      cta: 'Designing the Ladder'
    },
    // Mobile scrim + copy ink. Authored, not measured — see legibility/scrimTone.js.
    // The section that forced the dark-text option. Its teal sky is light enough
    // that washing it over the scene lifts the backdrop into the mid greys — the
    // exact band cream copy disappears into. So it goes the other way: a near-white
    // wash and near-black copy, reading as a light panel. 6.1:1 at its worst, over a
    // BLACK frame, which is the opposite worst case to every other project here.
    scrim: {
      opacity: 0.4,
      darkText: true,
      // The CTA's backdrop (lib/ctaInk.js): measured luminance behind it, at its
      // darkest (Dec 2026).
      backdrop: 0.763,
      color: '#d6edec',
    },
    technologies: ['Product Strategy', 'UX Systems', 'Platform Design'],
    color: '#00bd8b',
    headlineColor: '#23c790',
    // The CTA's light (Cta.jsx): white through mint into a deep teal. Over
    // the light wash it is laid on with no hot spot or bloom (cta--on-light).
    ctaLight: { hot: '#00E69A', halo: '#00EA9B', vivid: '#00D0B9', deep: '#00B6C3', trail: '#007196', bloom: '#00EE9E' },
    imageUrl: '/assets/projects/fundseeder.webp',
    // The face: the leaderboard globe orbiting. The poster is the still (and
    // all the low tier gets); faceVideo plays over it while FundSeeder is the
    // project up (hooks/useFacetOverlayGeometry.js). The video is stored
    // already turned 90° counter-clockwise, the way the face draws its artwork.
    overlayImage: '/media/fundseeder/fs-crystal-orbit-poster.webp',
    faceVideo: '/media/fundseeder/fs-crystal-orbit-1024'
  },
  {
    id: 'project04',
    // URL identity: /work/flying-axes. Stable once published, since inbound links
    // and search results point at it.
    slug: 'flying-axes',
    // Search result + share card. Title gets ' | Jon Shaw' appended; keep the
    // description under ~160 characters so it is not cut off.
    seo: {
      title: 'Flying Axes: Making Room for Play',
      description:
        'Case study: a connected axe-throwing venue system. Scoreboards, coach tablets, and venue displays on one edge network, deployed across three venues.',
      image: '/og/flying-axes.jpg'
    },
    facetKey: 'project04',
    modelKey: 'project04',
    crystalKey: 'system',
    placementKey: 'system',
    runtimeModelKey: 'project04',
    title: 'FLYING AXES',
    label: 'Flying Axes',
    subtitle: 'Connected Venue System · Multi-Location',
    tagline: 'Connected Venue System · Multi-Location',
    shortTagline: 'Connected Venues',
    description:
      'A connected venue system built to make axe throwing feel tactile, social, and instantly legible. Scoreboards, coach tablets, and venue displays ran on an edge network that made the system easy to swap, reassign, and deploy across locations without losing the atmosphere of the game. The result was a more resilient platform behind the scenes and a more established game experience on the floor.',
    secondaryCopy: 'Deployed across 3 venues.',
    roles: 'Co-Founder · Experience Design · Systems + Game Design',
    cta: 'Making Room for Play',
    // Case-study level only: where to find the case study and how to theme it.
    // The case study's own content lives in src/caseStudies/flying-axes/.
    caseStudySlug: 'flying-axes',
    caseStudyColors: {
      a: '#ce2632',
      b: '#e2e0d8'
    },
    mobile: {
      description:
        'A connected venue system that made axe throwing tactile, social, and instantly legible. A resilient edge network unified scoreboards, coaching tablets, and displays across three venues.',
      secondaryCopy: null,
      metrics: null,
      roles: null
    },
    // Mobile scrim + copy ink. Authored, not measured — see legibility/scrimTone.js.
    scrim: {
      opacity: 0.2,
      darkText: false,
      // The CTA's backdrop (lib/ctaInk.js): measured luminance behind it, at its
      // brightest (Dec 2026).
      backdrop: 0.044,
      color: '#303f69'
    },
    technologies: ['TBD', 'TBD', 'TBD'],
    color: '#ce2632',
    headlineColor: '#ff0000',
    // The CTA's light over the scene (Cta.jsx): white through pure red into
    // a deep crimson.
    ctaLight: { hot: '#FF9CA7', halo: '#FF3B52', vivid: '#FF0000', deep: '#E7002E', trail: '#BA0051', bloom: '#FF0000' },
    imageUrl: '/assets/projects/preview-flying-axes.webp',
    overlayImage: '/assets/projects/preview-flying-axes.webp'
  },
  {
    id: 'project05',
    // URL identity: /work/forest-giant. Stable once published, since inbound links
    // and search results point at it.
    slug: 'forest-giant',
    // Search result + share card. Title gets ' | Jon Shaw' appended; keep the
    // description under ~160 characters so it is not cut off.
    seo: {
      title: 'Forest Giant: Building the Practice',
      description:
        'Case study: helping Forest Giant’s leadership build a shared creative practice that gave teams clearer ownership and more room to create.',
      image: '/og/forest-giant.jpg'
    },
    facetKey: 'project05',
    modelKey: 'project05',
    crystalKey: 'narrative',
    placementKey: 'leadership',
    runtimeModelKey: 'project05',
    title: 'FOREST GIANT',
    label: 'Forest Giant',
    subtitle: 'Creative Practice · Leadership + Delivery',
    tagline: 'Creative Practice · Leadership + Delivery',
    shortTagline: 'Leadership + Systems',
    description:
      'As Forest Giant grew, I helped our leadership team build a shared practice that gave people clearer ownership and more room to create. It changed how I supported teams and what I understood creative leadership to involve.',
    roles: 'Co-Founder · Creative Direction · Team Leadership',
    cta: 'Building the Practice',
    // Case-study level only: where to find the case study and how to theme it.
    // The case study's own content lives in src/caseStudies/forest-giant/.
    // Colour A is a coral off the facet orange; B a deep indigo, which holds the
    // coral at ~5.8:1 as ink where a cream ground could not.
    caseStudySlug: 'forest-giant',
    caseStudyColors: {
      a: '#ff4f46',
      b: '#150F24'
    },
    mobile: {
      description:
        'As Forest Giant grew, I helped our leadership team build a shared practice that gave people clearer ownership and more room to create.',
      secondaryCopy: null,
      metrics: null,
      roles: null
    },
    // Mobile scrim + copy ink. Authored, not measured — see legibility/scrimTone.js.
    scrim: {
      opacity: 0.4,
      darkText: false,
      // The CTA's backdrop (lib/ctaInk.js): measured luminance behind it, at its
      // brightest (Dec 2026).
      backdrop: 0.079,
      color: '#4f3c6b'
    },
    technologies: ['TBD', 'TBD', 'TBD'],
    color: '#eb5928',
    headlineColor: '#f64733',
    // The CTA's light over the scene (Cta.jsx): white through red-orange
    // into a deep brick red.
    ctaLight: { hot: '#FFD1C6', halo: '#FF9880', vivid: '#FF4B37', deep: '#FF2F00', trail: '#E61F00', bloom: '#FF4B37' },
    imageUrl: '/assets/projects/preview-fg.webp',
    // The face: the studio reel, black and white, centre-cropped to the face's
    // shape. The poster is its first frame turned like preview-fg.webp (and all
    // the low tier gets); faceVideo plays over it while Forest Giant is the
    // project up (hooks/useFacetOverlayGeometry.js). The video is stored
    // turned 90° counter-clockwise, the turn this face needs from the video's
    // UV transform. See src/caseStudies/forest-giant/assets/README.md.
    overlayImage: '/media/forest-giant/fg-reel-face-poster.webp',
    faceVideo: '/media/forest-giant/fg-reel-face'
  },
  {
    id: 'project06',
    // URL identity: /work/ge-experience-centers. Stable once published, since inbound links
    // and search results point at it.
    slug: 'ge-experience-centers',
    // Search result + share card. Title gets ' | Jon Shaw' appended; keep the
    // description under ~160 characters so it is not cut off.
    seo: {
      title: 'GE Experience Centers: A Space That Follows the Conversation',
      description:
        'Case study: evolving GE’s collaboration centers in Dubai, Shanghai, and Austin into a shared platform that guides reshape around each visit.',
      image: '/og/ge-experience-centers.jpg'
    },
    facetKey: 'project06',
    modelKey: 'project06',
    crystalKey: 'empathy',
    placementKey: 'empathy',
    runtimeModelKey: 'project01',
    title: 'GE EXPERIENCE CENTERS',
    label: 'GE Experience Centers',
    // The mobile overview's name for it: the labels there sit beside the
    // fragments, and the full name would run across the scene.
    shortLabel: 'GE Centers',
    subtitle: 'Creative Direction · Shared Experience Platform',
    tagline: 'Creative Direction · Shared Experience Platform',
    shortTagline: 'Creative Direction',
    description:
      'I led the evolution of GE’s collaboration centers into a shared platform, giving guides the freedom to reshape a space around the needs of a visit.',
    secondaryCopy: 'Deployed in Dubai, Shanghai, and Austin.',
    roles: 'Project Lead · Creative Direction',
    cta: 'Explore the Case Study',
    // Case-study level only: where to find the case study and how to theme it.
    // The case study's own content lives in src/caseStudies/ge-experience-centers/.
    // Colour A is a deeper step of the headline blue: it is the ink on every
    // cream section, and the facet blue itself is too light to read there.
    caseStudySlug: 'ge-experience-centers',
    caseStudyColors: {
      a: '#1f5bd8',
      b: '#f4f3ef'
    },
    mobile: {
      title: 'GE Experience Centers',
      subtitle: 'Creative Direction · Shared Experience Platform',
      description:
        'I led the evolution of GE’s collaboration centers into a shared platform, giving guides the freedom to reshape a space around the needs of a visit.',
      secondaryCopy: null,
      metrics: null,
      roles: null,
      cta: 'Explore the Case Study'
    },
    // Mobile scrim + copy ink. Authored, not measured — see legibility/scrimTone.js.
    // Its sky (#2c53a1) is the lightest of the cream-copy set, and washing it at any
    // opacity leaves the composite too high for cream — so the wash is that colour
    // deepened rather than the colour itself. `darkText: true` is the other answer
    // and needs no `color`, at the cost of GE reading as a light panel like
    // FundSeeder.
    scrim: {
      opacity: 0.4,
      darkText: false,
      // The CTA's backdrop (lib/ctaInk.js): measured luminance behind it, at its
      // brightest (Dec 2026).
      backdrop: 0.067,
      color: '#031028',
    },
    technologies: ['Spatial UX', 'Modular Platform Architecture', 'Production'],
    color: '#0077ff',
    headlineColor: '#008cff',
    // The CTA's light over the scene (Cta.jsx): white through azure into a
    // deep royal blue.
    ctaLight: { hot: '#FFFFFF', halo: '#91CDFF', vivid: '#3AA6FF', deep: '#0084FF', trail: '#0058FC', bloom: '#3AA6FF' },
    imageUrl: '/assets/projects/preview-gec.webp',
    overlayImage: '/assets/projects/preview-gec.webp'
  }
];


export const projectFacetAssignment = buildProjectFacetAssignment(projects);

export const getFacetSlotByProjectId = (projectId) =>
  getFacetSlotByProjectIdFromAssignment(projectId, projectFacetAssignment);

export const getProjectIdByFacetSlot = (facetSlot) =>
  getProjectIdByFacetSlotFromAssignment(facetSlot, projectFacetAssignment);

export const getSceneFacetKeyByProjectId = (projectId) =>
  getSceneKeyByProjectIdFromAssignment(projectId, projectFacetAssignment);

export const getProjectIdBySceneFacetKey = (sceneFacetKey) =>
  getProjectIdBySceneKeyFromAssignment(sceneFacetKey, projectFacetAssignment);

export const getFacetSlotBySceneFacetKey = (sceneFacetKey) =>
  getFacetSlotBySceneKeyFromFacetSystem(sceneFacetKey);


export const getProjectIdByAnyKey = (key) => {
  const project = getProjectByFacetKey(key) || projects.find((item) => item.id === key);
  return project?.facetKey || project?.id || key;
};

export const projectKeys = projects.map((project) => project.facetKey || project.id);
export const orderedProjectKeys = [...projectKeys];

export const facetKeys = facetSlotOrder
  .map((slot) => getSceneKeyByFacetSlot(slot))
  .filter(Boolean);
export const orderedFacetKeys = [...facetKeys];

const projectById = new Map(
  projects.map((project) => [project.facetKey || project.id, project])
);

const crystalKeyToProject = new Map(
  projects.map((project) => [project.crystalKey, project])
);

const placementKeyToProject = new Map(
  projects.map((project) => [project.placementKey || project.crystalKey, project])
);

const getProjectByFacetKey = (facetKey) => {
  if (!facetKey) return null;

  const byId = projectById.get(facetKey);
  if (byId) return byId;

  const bySceneProjectId = getProjectIdBySceneFacetKey(facetKey);
  if (bySceneProjectId) {
    const project = projectById.get(bySceneProjectId);
    if (project) return project;
  }

  return crystalKeyToProject.get(facetKey) || null;
};

export const getProjectModelKeyByFacetKey = (facetKey) => {
  const isSceneFacetKey = Boolean(getFacetSlotBySceneKeyFromFacetSystem(facetKey));
  const project = isSceneFacetKey
    ? placementKeyToProject.get(facetKey)
    : getProjectByFacetKey(facetKey);

  return project ? (project.runtimeModelKey || project.modelKey) : null;
};



export const getProjectPlacementKeyByFacetKey = (facetKey) => {
  if (getFacetSlotBySceneKeyFromFacetSystem(facetKey)) {
    return facetKey;
  }

  const project = getProjectByFacetKey(facetKey);
  return project?.placementKey || project?.crystalKey || facetKey;
};

export const getProjectColorByFacetKey = (facetKey) => {
  const project = getProjectByFacetKey(facetKey);
  return project ? project.color : '#028700';
};

/**
 * Full project record for a facet key, scene key, or project id. The case-study
 * overlay uses this to reach `caseStudySlug` / `caseStudyColors`.
 */
export const getProjectByAnyKey = (key) => getProjectByFacetKey(key);

/**
 * A project face's artwork. `tier` picks `overlayImageLow` on the low tier, for
 * a fragment whose low-tier export maps its face differently (Second Sentence's).
 */
export const getOverlayImageByFacetKey = (facetKey, tier = null) => {
  const project = getProjectByFacetKey(facetKey);
  if (tier === 'low' && project?.overlayImageLow) return project.overlayImageLow;
  return project?.overlayImage || null;
};

/** A project face's looping video (base path, no extension), or null. */
export const getFaceVideoByFacetKey = (facetKey) => {
  const project = getProjectByFacetKey(facetKey);
  return project?.faceVideo || null;
};

export default projects;
