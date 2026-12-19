// src/caseStudies/secondsentence/secondSentenceContent.js
//
// The devlog archive's own copy: the introduction, the status rail and About the
// Game. Entries are not here; they are MDX files in src/devlog/content/entries/.
// The project's title, descriptor and colours are in src/data/projects.js.
//
// Everything here is the game's established design, not progress: no
// milestones, no results. Progress is what entries are for.

export const secondSentenceContent = {
  intro: [
    'Second Sentence is a movement-driven action shooter about a prisoner fighting for their freedom aboard a ship designed for planetary conquest. This devlog follows the game’s development and the systems-design decisions behind it.',
  ],

  // A line under the introduction, outside the entries: the story before this
  // one (Learning to Make Games). `link` is the linked part, after `text`.
  story: {
    text: 'Before Second Sentence, I spent four years teaching myself game development.',
    link: 'Read the story',
  },

  // CaseStudyMetadata's { label, values }.
  status: [
    { label: 'Status', values: ['Preproduction'] },
    { label: 'Current focus', values: ['Movement and combat foundation'] },
    { label: 'Engine', values: ['Unreal Engine'] },
  ],

  emptyMessage: 'The first entry is on its way.',

  about: {
    title: 'About the Game',
    body: [
      'An oppressive galactic superpower deploys massive prison ships to weaken planets ahead of their conquest. Each ship holds a single prisoner tasked with laying waste to the world below in exchange for time off their sentence.',
    ],
    // In the order the game introduces them. An odd last term spans the row
    // (devlog.css), so Zero Day closes the section on a line of its own.
    terms: [
      {
        name: 'The Cell',
        text: 'A single enormous cell occupies the majority of the prison ship. You never leave it. Instead, sections of the planet are warped into your cell, turning your prison into a battlefield.',
      },
      {
        name: 'The Planet',
        text: 'A massive window at the rear of the cell looks out onto the planet. Available contracts and territories are displayed directly over its surface, allowing you to see how the world changes as a result of your actions.',
      },
      {
        name: 'Contracts',
        text: 'Take on increasingly difficult objectives. At each qualifying tier, you can initiate warp shutdown to secure the time you’ve earned or push further for a greater reduction to your sentence. Get downed before shutdown completes and you lose that progress.',
      },
      {
        name: 'Echo Suits',
        text: 'Equipment that changes the relationship between movement and combat, introducing distinct abilities, opportunities and tradeoffs.',
      },
      {
        name: 'Zero Day',
        text: 'The day your sentence reaches zero. Freedom is not yet guaranteed.',
      },
    ],
  },
};

export default secondSentenceContent;
