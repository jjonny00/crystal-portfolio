// src/caseStudies/learning-to-make-games/learningToMakeGamesContent.js
//
// Learning to Make Games: the copy and the media slots. The page itself is
// composed in LearningToMakeGamesPage.jsx; nothing here knows about layout.
//
// Copy is the approved draft (December 2026), word for word. `*italic*` and
// `**bold**` are the inline markup (CaseStudyText.jsx).
//
// MEDIA. Every slot has its asset (December 2026; 11 retired). A slot still
// waiting for one is `{ placeholder: '07 — Slipstream VR gameplay',
// aspectRatio }` with no `src` (or `video`): CaseStudyMedia draws
// PlaceholderMedia at that ratio and names the asset (on screen in dev builds,
// to assistive tech always). Placeholders request nothing and cannot be
// enlarged. To drop an asset in, add to its descriptor:
//
//   a still   src (an import from ./assets/, as the other case studies do),
//             alt, and `expandable: true` where it should open in the viewer
//             (gallery and rail items are enlargeable already)
//   a loop    video: '/media/learning-to-make-games/<name>', with
//             <name>.webm, <name>.mp4 and <name>-poster.webp in public/
//             (LoopVideo.jsx), and alt as its label
//
// and keep `aspectRatio` as it is, or set it to the asset's exact ratio
// ('1440 / 1080'): the space is already reserved, so nothing moves. Remove
// `placeholder` once the asset is in (it is only the stand-in's name).
//
// The visual direction for each asset is in the comment above its slot. It is
// for whoever makes the asset, not copy: comments never reach the page.

import { RETROSPECTIVE_SUBTITLE, RETROSPECTIVE_TITLE } from '../../data/siteCopy';
import workbench from './assets/workbench.webp';
import firstGameIdeas from './assets/first-game-ideas.webp';
import playdate from './assets/playdate.webp';
import learningLua from './assets/learning-lua.webp';
import learningLuaStrip from './assets/learning-lua-strip.webp';
import crystalGeometry from './assets/crystal-geometry.webp';
import crystalMaterials from './assets/crystal-materials.webp';
import crystalFinishing from './assets/crystal-finishing.webp';
import unityLearnProgress from './assets/unity-learn-progress.webp';

export const learningToMakeGamesContent = {
  // ---------------------------------------------------------------------------
  // 01 Hero
  // ---------------------------------------------------------------------------
  hero: {
    title: RETROSPECTIVE_TITLE,
    // (siteCopy.js: the page's description for search and sharing too.)
    subtitle: RETROSPECTIVE_SUBTITLE,
    // VISUAL 01 — THE WORKBENCH. Photograph, 4:3.
    // A candid photograph of my current workspace that brings together physical
    // elements from different stages of the journey. Potential composition
    // includes the yellow Playdate in the foreground, my VR headset nearby, and
    // Unreal Engine visible on the monitor. The photograph should feel personal
    // and authentic. Allow enough negative space for the existing hero media
    // treatment and responsive cropping. (The hero crops to the slot with
    // `cover`: keep the subject off the edges.)
    // Supplied as 01-workbench.webp (December 2026), at its own ratio.
    media: {
      src: workbench,
      aspectRatio: '1800 / 1249',
      alt: 'A VR headset on a marble table, a black game controller beside it and a yellow Playdate in front, its screen showing a menu of games.',
    },
  },

  // ---------------------------------------------------------------------------
  // 02 The game that never happened (no media, deliberately)
  // ---------------------------------------------------------------------------
  prologue: {
    title: 'The game that never happened',
    body: [
      'A few years ago, during the pandemic, a former coworker reached out and asked if I’d be interested in working on a VR game with him.',
      'I was over the moon.',
      'I’ve loved games for as long as I can remember, and while I’d had opportunities throughout my career to work on them, the prospect of building something of our own was incredibly exciting.',
      'Unfortunately, shortly after we got started, he had to bow out.',
      'I was gutted.',
      'Throughout my career, I’d made a point of learning enough about the technologies we were working with to understand their capabilities and constraints. It made me a better designer and a better collaborator. Beyond that, I was fortunate enough to work alongside some incredibly talented developers who could bring our ideas to life.',
      'Without one of them, I couldn’t get much further than the idea.',
      'I remember thinking that I never wanted to find myself in that position again.',
      'And then, for a while, I did absolutely nothing about it.',
    ],
  },

  // ---------------------------------------------------------------------------
  // 03 I could build this.
  // ---------------------------------------------------------------------------
  spark: {
    title: 'I could build this.',
    // Beside the picture.
    body: [
      'Then I played *Vampire Survivors*.',
      'I absolutely loved it. The premise was so simple, and for the first time since the VR project fell through, I found myself thinking, *I could build something like this.*',
      'Apparently, that was all it took.',
      'I started writing down every game idea that popped into my head, and they just kept coming. I’d find myself thinking through mechanics while driving, lying in bed, sitting in meetings. I couldn’t turn it off.',
      'It was a familiar feeling, albeit one I hadn’t experienced in quite some time.',
    ],
    // Under the split, at the reading measure: the column beside a 4:3 picture
    // holds the first five paragraphs; all eight would run far past it.
    continued: [
      'When I first got into interactive design, I was absolutely consumed by it. Over the years, the problems had become familiar, and next to the ones game development presented, designing software had started to feel a little routine.',
      'Here I was, well into my career, feeling like I had when I first started.',
      'I was going to learn how to make games.',
    ],
    // VISUAL 02 — THE FIRST GAME IDEAS. Photograph or screenshot, 4:3.
    // An authentic artifact from this period. Potential material includes
    // early handwritten game ideas, sketches, mechanics, diagrams, or
    // screenshots of my original digital notes. Ideally, this captures the
    // moment when the ideas started pouring out. Keep the content legible and
    // allow the image to be enlarged (add `expandable: true` with the src).
    // Supplied as 02-theFirstGameIdeas.webp (December 2026), at its own ratio.
    media: {
      src: firstGameIdeas,
      aspectRatio: '1800 / 1249',
      expandable: true,
      alt: 'Early game ideas in pencil on a marble table. In one notebook, a hand with blades for fingers, its knuckle and thumb labelled, and beside it a bladed weapon; under it, another notebook of small symbol doodles; behind them, a sheet of boxes and arrows linking health, damage, delay and radius.',
    },
  },

  // ---------------------------------------------------------------------------
  // 04 Year 01
  // ---------------------------------------------------------------------------
  year01: {
    chapter: 'Year 01',
    title: 'Learning how to learn',
    tools: 'Playdate · Lua · PICO-8',
    intro: [
      'Around the same time, a friend introduced me to a little yellow handheld console with a crank called the Playdate.',
      'I immediately preordered one.',
      'Unfortunately, it would be over a year before I’d get my hands on it. Fortunately, the SDK was already available, so I downloaded it, got everything set up and came to a fairly immediate realization.',
      'I had no idea what the hell I was doing.',
      'The Playdate was still relatively new, and there wasn’t much out there for someone with as little programming experience as I had. I decided to start with Lua, one of the languages supported by the Playdate, which had a considerably larger pool of learning resources.',
      'That’s when I stumbled upon PICO-8.',
      'It seemed like the perfect place to start. I found a tutorial series that walked through building a version of *Arkanoid*, and I was having an absolute blast.',
    ],
    // One row at a shared height (MediaRail): two 4:3 stills and a square
    // clip read as one band, and scroll on a phone.
    rail: [
      // VISUAL 03 — PLAYDATE. Photograph, 3:4.
      // A photograph of my Playdate, ideally held in my hand with the crank
      // extended. Show the physical size, personality, and unusual controls of
      // the device.
      // Supplied as playdate.jpeg (December 2026), landscape rather than the
      // portrait planned, at its own ratio.
      {
        key: 'playdate',
        src: playdate,
        aspectRatio: '1800 / 1350',
        alt: 'My yellow Playdate held in my hand, its crank folded out at the side, a game on its black-and-white screen: a small cannon at the bottom aiming a dotted line up at a crowd of cartoon heads.',
      },
      // VISUAL 04 — LEARNING LUA. Screenshot, 4:3.
      // A screenshot of my early PICO-8 development environment showing the
      // code editor and a recognizable portion of the tutorial implementation.
      // Preserve the pixel-art aesthetic and keep the code reasonably legible.
      // (Export at a whole-number scale with nearest-neighbour, as the art
      // wall's pixel art is.)
      // Supplied as lua.png (December 2026): Lua in VS Code, from a LÖVE
      // project, lossless. In the strip, its left 4:3 (the line ends cut off);
      // enlarged, the whole screenshot.
      {
        key: 'lua',
        src: learningLuaStrip,
        fullSrc: learningLua,
        aspectRatio: '1424 / 1068',
        alt: 'Lua code in a dark code editor, lines 14 to 30 of a LÖVE game: a player table with a collider, a position and a speed, its sprite and sprite sheet, and walking animations for each direction built with the anim8 library.',
      },
      // VISUAL 05 — ARKANOID TUTORIAL. Gameplay video or screenshot, 1:1,
      // 5–8 seconds.
      // A short recording of my actual tutorial build in PICO-8. Show the
      // paddle movement, ball bouncing, and bricks disappearing. This is an
      // early learning exercise. Its modest production quality is part of the
      // story.
      // Supplied as arkanoid.mp4 (December 2026): 0:34 to 0:46 of the
      // recording, the PICO-8 screen cropped square (1072px), silent.
      {
        key: 'arkanoid',
        video: '/media/learning-to-make-games/arkanoid',
        aspectRatio: '1 / 1',
        alt: 'My PICO-8 Arkanoid tutorial build: the ball slips past the paddle and a life is lost, the next ball is served from the paddle, and a long rally knocks a run of pink bricks out of the wall.',
      },
    ],
    outro: [
      'As I got closer to the end of the series, though, something started to bother me.',
      'If I closed the tutorial, opened a blank project and tried to build something of my own, I wouldn’t have known where to start.',
      'I was learning *some* things, but much of what I was doing felt more like transcription than education.',
      'I’d spent the better part of my career teaching myself how to do things. I was pretty good at it. With programming, however, I was missing so many of the fundamentals that I didn’t even know what questions to ask.',
    ],
    takeaway: 'I needed a little more structure.',
  },

  // ---------------------------------------------------------------------------
  // 05 Year 02
  // ---------------------------------------------------------------------------
  year02: {
    chapter: 'Year 02',
    title: 'Back to school',
    tools: 'Unity · C# · Unity Learn',
    body: [
      'I found exactly what I was looking for in Unity Learn.',
      'Over the next year, I worked my way through their curriculum, covering everything from programming fundamentals to art, animation, audio and the more practical aspects of game production.',
      'One of the things I enjoyed most about learning game development was just how many different disciplines I got to play with. I’d spent years working across a number of them professionally, but rarely had I been responsible for figuring out how they all worked together under the hood.',
      'Programming was still very much the thing I needed the most help with.',
      'Slowly, though, I started developing an understanding of how to approach a problem, break it down into smaller pieces and work my way through it.',
      'By the end of that year, I felt like I knew enough to get myself into trouble.',
      'And there was still the matter of that VR game.',
    ],
    // VISUAL 06 — UNITY LEARN. Screenshot or gameplay video, 4:3.
    // A screenshot or recording of an actual Unity Learn exercise or project I
    // completed during this period. Ideally, the visual demonstrates a problem
    // I learned to solve independently. A Unity editor screenshot showing the
    // project alongside its running Game view would work well. Alternatively,
    // a screenshot of my Unity Learn progress and completed pathways could
    // establish the breadth of the curriculum.
    // Supplied as a screenshot of my Unity Learn progress (December 2026),
    // lossless and uncropped: the slot takes its own ratio, so the frame is
    // always the image's shape and nothing is cut off (the split's 16:10
    // phone frame included). It enlarges, for the small type.
    media: {
      src: unityLearnProgress,
      aspectRatio: '1524 / 1206',
      expandable: true,
      alt: 'My Unity Learn progress, 5,615 XP in total: Unity Essentials level 2 with 2,185 XP, Programming level 2 with 1,865 XP, Art & Animation level 0 with 270 XP, Audio level 1 with 265 XP, Systems Design level 1 with 270 XP and Professional Skills level 2 with 760 XP, each with a progress bar toward its next level.',
    },
  },

  // ---------------------------------------------------------------------------
  // 06 Year 03 (the centrepiece)
  // ---------------------------------------------------------------------------
  year03: {
    chapter: 'Year 03',
    title: 'Coming full circle',
    tools: 'Unreal Engine · Blueprints · Slipstream',
    intro: [
      'Two years into this little endeavor, I was ready to start building something of my own.',
      'I was also pretty determined that it was going to be a VR game.',
      'As I started weighing the pros and cons of the various engines available to me, I came across Unreal Engine’s visual scripting system, Blueprints.',
      'I’d played around with visual scripting tools a handful of times over the years and had always come away a little underwhelmed. They were fun to experiment with, but I inevitably found myself wondering how far I could actually take them.',
      'Blueprints was different.',
      'The more I learned about it, the more excited I got about the possibility of working in an environment that felt so familiar to the way I already thought through systems and interactions.',
      'So, down another rabbit hole I went.',
      'I spent the next several months learning Unreal Engine and getting comfortable with Blueprints. About halfway through the year, I started working on a VR prototype of my own called *Slipstream*.',
    ],
    // VISUAL 07 — SLIPSTREAM VR GAMEPLAY. Gameplay video, 16:9, 12–20 seconds.
    // The strongest available gameplay footage from my independent VR
    // prototype. Establish the environment, demonstrate a meaningful
    // interaction, and show the response to that interaction. The footage
    // should communicate that this is a functioning VR experience I built
    // independently. Favor deliberate movement and a comfortable viewing
    // experience for someone watching outside a headset. This should be the
    // most prominent media moment on the page (the full-bleed stage).
    // Supplied as slipstream.mp4 (December 2026): slipstreamPrototypeClip01,
    // 30 seconds, 1920×1080 at 60fps, exported from the Premiere web preset
    // and used as it came; the WebM is made from it. Silent.
    media: {
      video: '/media/learning-to-make-games/slipstream',
      aspectRatio: '16 / 9',
      alt: 'Slipstream, my VR prototype, seen from inside the headset: a hand holding a pistol races along an elevated road through a city of dark blocks and pale towers, weaves under dark overhead structures past red-eyed turrets, then speeds on past gates numbered 03 and 04.',
    },
    reflection: [
      'There’s something pretty incredible about putting on a headset and stepping into something you’ve built.',
      'A few years earlier, the prospect of losing a single teammate had brought my first attempt at making a VR game to a grinding halt.',
    ],
    takeaway: 'Now I was sitting in my office, building one.',
  },

  // ---------------------------------------------------------------------------
  // 07 Year 04
  // ---------------------------------------------------------------------------
  year04: {
    chapter: 'Year 04',
    title: 'Making a case for myself',
    tools: 'Three.js · React · Real-time graphics',
    intro: [
      'Somewhere along the way, what had started as a way to spend my evenings and weekends had turned into something I wanted to do for a living.',
      'Which presented an interesting problem.',
      'How do you convince someone to hire you to design games when the better part of your professional career has been spent designing products and interactive experiences?',
      'I had a pretty good idea of how much overlap there was between the two. I’d spent years designing systems, anticipating behavior, establishing rules, communicating feedback and trying to get people to feel something through their interactions with the things we built.',
      'I needed to figure out how to demonstrate that.',
      'I also had a long list of things I wanted to learn that I’d barely scratched the surface of while working on Slipstream. Lighting, materials, particles, post-processing, camera work. All the little things that, when done well, make an experience feel incredible.',
      'Building a new portfolio seemed like a pretty good excuse to do both.',
    ],
    // All three use the exact same camera position, composition and crystal
    // orientation, so the reader can compare what each rendering layer adds.
    // The three should read as a visual progression.
    // Supplied as crystal-blender.png, crystal-noParticles-med.png and
    // crystal-final.png (December 2026), each its own size and the Blender
    // render framed wider: cropped to one 5:4 frame with the crystal
    // registered across all three (its top, left edge and right edge), so the
    // layers compare in place.
    layers: [
      // VISUAL 08 — CRYSTAL GEOMETRY. Screenshot, 16:9.
      // A wireframe or unlit render of the actual portfolio crystal showing its
      // underlying geometry.
      {
        key: 'geometry',
        src: crystalGeometry,
        aspectRatio: '5 / 4',
        alt: 'The portfolio crystal’s bare geometry in Blender: flat grey faceted planes against a grey background, the top of the crystal and its angled facets.',
      },
      // VISUAL 09 — MATERIALS AND LIGHTING. Screenshot, 16:9.
      // The same composition with the crystal materials, reflections,
      // lighting, and environment enabled. Disable the finishing effects and
      // post-processing where practical.
      {
        key: 'materials',
        src: crystalMaterials,
        aspectRatio: '5 / 4',
        alt: 'The same view of the crystal with its glass material, reflections and lighting: deep blue facets lit violet at the top, a red and orange glow down its left face and a pale cyan light inside, against a dark navy sky.',
      },
      // VISUAL 10 — PARTICLES AND POST-PROCESSING. Screenshot, 16:9.
      // The same composition with the final particles, atmospheric effects,
      // lens treatments, color grading, and post-processing enabled.
      {
        key: 'finishing',
        src: crystalFinishing,
        aspectRatio: '5 / 4',
        alt: 'The same view finished, as it is on the site: the crystal in softer purples and blues, small specks of dust and starlight drifting around it, a lens glint on its top corner and a soft round flare on its face.',
      },
    ],
    outro: [
      'I spent the better part of the next year building the experience you’re in right now.',
      'In some ways, revisiting the work was as valuable as building the site itself. I went back through years of projects, digging up old sketches, prototypes, design documents and footage. I found myself thinking about the decisions we’d made, the problems we’d solved and all the things I’d approach differently today.',
      'It gave me a much greater appreciation for just how much of what I’d spent my career doing I could bring with me into game development.',
      'It also gave me a chance to get a little carried away with a giant floating crystal.',
    ],
    // VISUAL 11 (the finished portfolio in motion) is retired, December 2026:
    // the reader has come through the site to get here, so it has already
    // seen it. Its number is not reused.
  },

  // ---------------------------------------------------------------------------
  // 08 Now
  // ---------------------------------------------------------------------------
  now: {
    chapter: 'Now',
    title: 'Second Sentence',
    tools: 'Unreal Engine · Third-person action',
    intro: [
      'I started all of this because I wanted to be able to sit down with an idea and see where I could take it.',
      'Four years later, I’ve got a rather lengthy list of ideas, a much better understanding of what it takes to make a game and enough confidence to start working on the one I’m most excited about.',
      'It’s called *Second Sentence*.',
    ],
    // VISUAL 12 — SECOND SENTENCE PROTOTYPE. Gameplay video, 16:9, 8–12 seconds.
    // Early gameplay footage from the current Second Sentence prototype. Show
    // the character movement, camera behavior, sprinting, sliding, and
    // directional dash where available. The footage can be in a graybox
    // environment. It should honestly represent the current stage of
    // development. Choose footage that communicates responsiveness and the
    // beginnings of the movement system.
    // Supplied as second-sentence.mp4 (December 2026): 0:00.3 to 0:12.3 of
    // the devlog’s target-practice clip (something-to-shoot-at; its first
    // frame is a blurred camera turn), 1280×720, silent.
    media: {
      video: '/media/learning-to-make-games/second-sentence',
      aspectRatio: '16 / 9',
      alt: 'Second Sentence prototype: a grey Unreal mannequin runs, jumps and slides across a graybox level of grey tiles and bright green ramps and pillars, shooting at a white mannequin target and small red boxes, then climbs onto a raised platform.',
    },
    closing: [
      'I’m still very much learning. If I’m honest, I’ve never stopped. It’s what I love most about the work I do: learning something new, coming up with a system for learning it and taking on a mystery I haven’t solved yet.',
      'For the first time in my life, putting those skills toward making games feels so worthwhile and satisfying that interfaces and marketing on their own no longer excite me.',
      'I’ll be documenting the development of Second Sentence here, from the earliest prototypes through wherever this thing takes me.',
    ],
    cta: 'Follow Development',
  },
};

export default learningToMakeGamesContent;
