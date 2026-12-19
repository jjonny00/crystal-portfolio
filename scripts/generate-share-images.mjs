// scripts/generate-share-images.mjs
//
// Writes the site's share cards (public/og/*.jpg, 1200×630, what LinkedIn, Slack,
// iMessage and X show for a link) and the iOS touch icon (public/apple-touch-icon.png).
//
// The favicon itself is supplied artwork, public/favicon.ico (16 to 256px in one
// file), and is not generated; the touch icon is taken from its largest size.
// `--icons-only` writes the touch icon alone, without redrawing the cards.
//
// Run by hand when a project's art or title changes, and commit the output:
//   npm run build:share-images
// It is not part of `npm run build`, so the deploy does not depend on sharp
// being able to find fonts on the build machine.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = (...parts) => resolve(root, 'public', ...parts);

const WIDTH = 1200;
const HEIGHT = 630;
const INK = '#ffebe3';
const GROUND = '#050505';
const FONT = "'Acumin Pro', 'Acumin Variable Concept', 'Helvetica Neue', Arial, sans-serif";
const SERIF = "'IvyPresto Display', Georgia, 'Times New Roman', serif";

// Art per card: the case study hero where there is one, else the project preview.
const CARDS = [
  // Replaced Slipstream in the first slot (Nov 2026). public/og/slipstream.jpg
  // stays, unreferenced, for anything that cached it.
  { slug: 'secondsentence', title: 'SECOND SENTENCE', subtitle: 'Development Log', art: 'public/assets/projects/experimental-interactions.jpg', accent: '#873cff' },
  { slug: 'mesa', title: 'MESA', subtitle: 'How Turns Create Tension', art: 'src/caseStudies/mesa/assets/hero.webp', accent: '#EAFF00' },
  { slug: 'fundseeder', title: 'FUNDSEEDER', subtitle: 'Designing the Ladder', art: 'public/assets/projects/fundseeder.webp', accent: '#58E0B2' },
  { slug: 'flying-axes', title: 'FLYING AXES', subtitle: 'Making Room for Play', art: 'src/caseStudies/flying-axes/assets/hero.webp', accent: '#ce2632' },
  { slug: 'forest-giant', title: 'FOREST GIANT', subtitle: 'Building the Practice', art: 'public/assets/projects/preview-fg.webp', accent: '#eb5321' },
  { slug: 'ge-experience-centers', title: 'GE EXPERIENCE CENTERS', subtitle: 'A Space That Follows the Conversation', art: 'src/caseStudies/ge-experience-centers/assets/hero.webp', accent: '#008cff' },
];

const escapeXml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The wordmark the nav sets, as type.
const wordmark = (x, y, size) =>
  `<text x="${x}" y="${y}" font-family="${SERIF}" font-size="${size}" letter-spacing="-0.5" fill="${INK}">J.JONSHAW</text>`;

const projectOverlay = ({ title, subtitle, accent }) => {
  const titleSize = title.length > 14 ? 64 : 84;
  return Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
  <defs>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.25" stop-color="${GROUND}" stop-opacity="0"/>
      <stop offset="1" stop-color="${GROUND}" stop-opacity="0.92"/>
    </linearGradient>
    <!-- Behind the wordmark, which otherwise vanishes on a bright frame. -->
    <linearGradient id="cap" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${GROUND}" stop-opacity="0.7"/>
      <stop offset="1" stop-color="${GROUND}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#shade)"/>
  <rect width="${WIDTH}" height="170" fill="url(#cap)"/>
  <rect x="64" y="${HEIGHT - 196}" width="56" height="6" fill="${accent}"/>
  <text x="64" y="${HEIGHT - 110}" font-family="${FONT}" font-weight="600" font-size="${titleSize}" fill="${INK}">${escapeXml(title)}</text>
  <text x="64" y="${HEIGHT - 60}" font-family="${FONT}" font-size="34" fill="${INK}" fill-opacity="0.85">${escapeXml(subtitle)}</text>
  ${wordmark(WIDTH - 64 - 250, 76, 40)}
</svg>`);
};

const projectCard = async (card) => {
  const art = await sharp(resolve(root, card.art))
    .resize(WIDTH, HEIGHT, { fit: 'cover', position: 'attention' })
    .toBuffer();
  return sharp(art)
    .composite([{ input: projectOverlay(card) }])
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
};

// Home: the name and role on the ground, with three projects alongside.
const homeCard = async () => {
  const tile = { width: 360, height: 630 };
  const tiles = await Promise.all(
    ['mesa', 'flying-axes', 'ge-experience-centers'].map(async (slug, index) => ({
      input: await sharp(resolve(root, CARDS.find((card) => card.slug === slug).art))
        .resize(tile.width, tile.height, { fit: 'cover', position: 'attention' })
        .modulate({ brightness: 0.8 })
        .toBuffer(),
      left: WIDTH - tile.width * (3 - index),
      top: 0,
    }))
  );
  // Tiles overlap the text column a little; fade them into the ground.
  const overlay = Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
  <defs>
    <linearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0.1" stop-color="${GROUND}" stop-opacity="1"/>
      <stop offset="0.62" stop-color="${GROUND}" stop-opacity="0.35"/>
      <stop offset="1" stop-color="${GROUND}" stop-opacity="0.1"/>
    </linearGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#fade)"/>
  ${wordmark(64, 112, 64)}
  <text x="64" y="300" font-family="${FONT}" font-weight="600" font-size="62" fill="${INK}">SYSTEMS</text>
  <text x="64" y="370" font-family="${FONT}" font-weight="600" font-size="62" fill="${INK}">BENEATH THE SURFACE</text>
  <text x="64" y="520" font-family="${FONT}" font-size="30" fill="${INK}" fill-opacity="0.85">Principal Product Designer</text>
  <text x="64" y="562" font-family="${FONT}" font-size="30" fill="${INK}" fill-opacity="0.85">Systems and Interaction</text>
</svg>`);
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: GROUND } })
    .composite([...tiles, { input: overlay }])
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
};

const ICONS_ONLY = process.argv.includes('--icons-only');

// The touch icon from the supplied favicon's largest size. An .ico is a header,
// a directory of entries and their images; the large ones are PNGs.
const largestIconPng = (ico) => {
  const count = ico.readUInt16LE(4);
  let best = null;
  for (let i = 0; i < count; i++) {
    const entry = 6 + 16 * i;
    const size = ico[entry] || 256;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const image = ico.subarray(offset, offset + length);
    const isPng = image.subarray(0, 4).toString('hex') === '89504e47';
    if (isPng && (!best || size > best.size)) best = { size, image };
  }
  if (!best) throw new Error('public/favicon.ico has no PNG image to make the touch icon from.');
  return best.image;
};

// iOS masks its own corners and shows black through transparency, so the
// favicon's rounded corners are filled with its own ground (the navy gradient,
// top to foot) before it is squared off.
const TOUCH_SIZE = 180;
const touchIcon = async () => {
  const ico = await readFile(out('favicon.ico'));
  const ground = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${TOUCH_SIZE}" height="${TOUCH_SIZE}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#09051b"/><stop offset="1" stop-color="#0c1c36"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
</svg>`);
  const art = await sharp(largestIconPng(ico)).resize(TOUCH_SIZE, TOUCH_SIZE).png().toBuffer();
  return sharp(ground).composite([{ input: art }]).png().toBuffer();
};

if (!ICONS_ONLY) {
  await mkdir(out('og'), { recursive: true });
  for (const card of CARDS) {
    await writeFile(out('og', `${card.slug}.jpg`), await projectCard(card));
  }
  await writeFile(out('og', 'home.jpg'), await homeCard());
}

await writeFile(out('apple-touch-icon.png'), await touchIcon());

// Vite's starter icon, no longer referenced anywhere.
const legacyIcon = out('vite.svg');
try {
  await readFile(legacyIcon);
  console.log('[share-images] public/vite.svg is unused now and can be deleted.');
} catch {
  // Already gone.
}

console.log(
  ICONS_ONLY
    ? '[share-images] wrote the touch icon to public/.'
    : `[share-images] wrote ${CARDS.length + 1} share cards and the touch icon to public/.`
);
