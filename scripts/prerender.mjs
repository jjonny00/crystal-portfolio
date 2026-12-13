// scripts/prerender.mjs
//
// Runs after the client build (dist/) and the SSR build of
// src/seo/entry-server.jsx (dist-ssr/). Writes one HTML file per route, each
// with its own <head> (title, description, canonical, share card, structured
// data) and its readable body already in the markup, plus sitemap.xml,
// robots.txt, 404.html, and for the devlog its RSS feed and each published
// entry's share card.
//
// Files are flat (work/mesa.html, not work/mesa/index.html): Netlify's Pretty
// URLs serve those at /work/mesa with no redirect, which keeps every URL
// slashless and matching its canonical.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'dist');
const ssrDir = resolve(root, 'dist-ssr');

const fail = (message) => {
  console.error(`[prerender] ${message}`);
  process.exit(1);
};

// React warns once per component that uses useLayoutEffect, which every
// measuring component here does. Expected on a server render and harmless: the
// app does not hydrate this markup, it replaces it.
const consoleError = console.error;
console.error = (...args) => {
  if (typeof args[0] === 'string' && args[0].includes('useLayoutEffect does nothing on the server')) return;
  consoleError(...args);
};

const SEO_BLOCK = /<!--seo:start-->[\s\S]*?<!--seo:end-->/;
const BODY_SLOT = '<div id="prerender"><!--prerender-html--></div>';

const template = await readFile(resolve(distDir, 'index.html'), 'utf8');
if (!SEO_BLOCK.test(template)) fail('index.html is missing the <!--seo:start--> ... <!--seo:end--> block.');
if (!template.includes(BODY_SLOT)) fail(`index.html is missing ${BODY_SLOT}.`);

const manifest = JSON.parse(await readFile(resolve(distDir, '.vite/manifest.json'), 'utf8'));
const entry = await import(pathToFileURL(resolve(ssrDir, 'entry-server.js')).href);
const { SITE_URL } = entry;

// Every stylesheet and chunk a dynamically imported module pulls in, so a
// prerendered case study is styled on first paint and its code is already on
// the way when the app boots.
const collectChunkAssets = (key, seen = new Set(), assets = { css: new Set(), js: new Set() }) => {
  if (seen.has(key)) return assets;
  seen.add(key);
  const chunk = manifest[key];
  if (!chunk) return assets;
  if (chunk.file?.endsWith('.js')) assets.js.add(`/${chunk.file}`);
  (chunk.css || []).forEach((file) => assets.css.add(`/${file}`));
  (chunk.imports || []).forEach((importKey) => collectChunkAssets(importKey, seen, assets));
  return assets;
};

const findCaseStudyChunkKey = (caseStudySlug) =>
  Object.keys(manifest).find(
    (key) => key.startsWith(`src/caseStudies/${caseStudySlug}/`) && manifest[key].isDynamicEntry
  );

const entryAssets = collectChunkAssets('index.html');

// The app is split out of the entry (src/main.jsx) so the loader paints first.
// A case study is on screen before any of that, though, and its overlay and the
// app it mounts in are needed at once, so a case-study page links them directly.
// Found by chunk name: a chunk shared by more than one importer is keyed by its
// hashed file rather than its source path.
const findEntryDynamicChunkKey = (name) =>
  (manifest['index.html']?.dynamicImports || []).find((key) => manifest[key]?.name === name);
const shellChunkKey = (name) => {
  const key = findEntryDynamicChunkKey(name);
  if (!key) fail(`no "${name}" chunk among src/main.jsx's dynamic imports.`);
  return key;
};
const caseStudyShellAssets = ['App', 'CaseStudyOverlay'].reduce(
  (assets, name) => collectChunkAssets(shellChunkKey(name), new Set(), assets),
  { css: new Set(), js: new Set() }
);
// The app's code (the scene and everything it brings), which a browser that
// will boot Simple view instead (src/simple/viewMode.js) never runs.
const appJs = collectChunkAssets(shellChunkKey('App')).js;
const overlayJs = collectChunkAssets(shellChunkKey('CaseStudyOverlay')).js;

// The app's own chunks are preloaded only where the scene can run: not without
// WebGL 2, not once the reader has chosen Simple view or the scene has failed
// this session, and not for a device set to reduce motion unless its reader has
// chosen the 3D version (the keys and the rule viewMode.js keeps). The WebGL 2 test is the boot's own
// (supportsWebGL2), run here instead, early, and left in window.__webgl2Probe for
// the boot to reuse, so the page still creates one probe context, not two. A
// check for the API alone is not enough: a browser with its GPU blocklisted, or
// 3D turned off, still has the API and cannot make a context.
const conditionalModulepreload = (hrefs) => {
  if (!hrefs.length) return [];
  const list = JSON.stringify(hrefs);
  return [
    `<script>(function(){var ok=false;try{var g=document.createElement('canvas').getContext('webgl2');ok=!!g;if(g){var x=g.getExtension('WEBGL_lose_context');if(x)x.loseContext()}}catch(e){}window.__webgl2Probe=ok;try{var q=location.search,v=localStorage.getItem('crystalView');if(!ok||/[?&]view=simple(&|$)/.test(q)||v==='simple'||sessionStorage.getItem('crystalSceneFailed')==='1'||(v!=='scene'&&!/[?&]view=(3d|scene)(&|$)/.test(q)&&window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches))return}catch(e){}${list}.forEach(function(h){var l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.href=h;document.head.appendChild(l)})})()</script>`,
  ];
};

// A page's modulepreloads: what it will run whichever version boots as links,
// the app's own chunks behind the check above.
const modulepreloadLinks = (js, keep = new Set()) => {
  const hrefs = [...js].filter((href) => !entryAssets.js.has(href));
  const always = hrefs.filter((href) => !appJs.has(href) || keep.has(href));
  const sceneOnly = hrefs.filter((href) => appJs.has(href) && !keep.has(href));
  return [
    ...always.map((href) => `<link rel="modulepreload" crossorigin href="${href}" />`),
    ...conditionalModulepreload(sceneOnly),
  ];
};

const buildPage = async (route) => {
  const meta = entry.getRouteMeta(route);
  const { html, visible, caseStudySlug, shell = false, modules = [] } = await entry.renderRoute(route);

  let head = entry.renderHeadTagsHtml(meta);
  // A page on screen before the app (the art wall): the app's own stylesheets.
  if (shell && !caseStudySlug) {
    const links = [
      ...[...caseStudyShellAssets.css].filter((href) => !entryAssets.css.has(href)).map((href) => `<link rel="stylesheet" crossorigin href="${href}" />`),
      ...modulepreloadLinks(caseStudyShellAssets.js, overlayJs),
    ];
    head += `\n    ${links.join('\n    ')}`;
  }
  if (caseStudySlug) {
    const chunkKey = findCaseStudyChunkKey(caseStudySlug);
    if (!chunkKey) fail(`no chunk in the manifest for case study "${caseStudySlug}".`);
    const { css, js } = collectChunkAssets(chunkKey, new Set(), {
      css: new Set(caseStudyShellAssets.css),
      js: new Set(caseStudyShellAssets.js),
    });
    // A devlog entry's body is a chunk of its own.
    modules.forEach((moduleKey) => {
      if (!manifest[moduleKey]) fail(`no chunk in the manifest for "${moduleKey}".`);
      collectChunkAssets(moduleKey, new Set(), { css, js });
    });
    // What the case study itself pulls in is needed by either version.
    const caseStudyJs = collectChunkAssets(chunkKey).js;
    modules.forEach((moduleKey) => collectChunkAssets(moduleKey, new Set(), { css: new Set(), js: caseStudyJs }));
    const links = [
      ...[...css].filter((href) => !entryAssets.css.has(href)).map((href) => `<link rel="stylesheet" crossorigin href="${href}" />`),
      ...modulepreloadLinks(js, new Set([...overlayJs, ...caseStudyJs])),
    ];
    head += `\n    ${links.join('\n    ')}`;
  }

  const bodyClass = route
    ? visible
      ? ''
      : ' class="prerender--hidden prerender--page"'
    : ' class="prerender--page"';

  let page = template
    .replace(SEO_BLOCK, head)
    .replace(BODY_SLOT, `<div id="prerender"${bodyClass}>${html}</div>`);

  // The 404 is a plain page: no app to boot on an address it has no route for.
  if (!route) {
    page = page
      .replace(/\s*<script type="module"[^>]*><\/script>/g, '')
      .replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
      .replace('<body>', '<body style="overflow:auto">');
  }

  return page;
};

const routes = entry.getPrerenderRoutes();
const written = [];

for (const route of routes) {
  const outFile = resolve(distDir, route.file);
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, await buildPage(route));
  written.push(route.file);
}

await writeFile(resolve(distDir, '404.html'), await buildPage(null));
written.push('404.html');

const today = new Date().toISOString().slice(0, 10);
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...routes
    .filter((route) => route.indexable)
    .map((route) => `  <url><loc>${SITE_URL}${route.path}</loc><lastmod>${route.lastmod || today}</lastmod></url>`),
  '</urlset>',
  '',
].join('\n');
await writeFile(resolve(distDir, 'sitemap.xml'), sitemap);
written.push('sitemap.xml');

// --- the devlog: its feed and its entries' share cards ---------------------
//
// Only what this build publishes (src/devlog/entries.js): drafts and scheduled
// entries are not in the list, so they are in neither.

const xml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const rfc822 = (isoDate) => new Date(`${isoDate}T00:00:00Z`).toUTCString();

// Each entry's cover, cropped to the 1200×630 every network expects. Written
// first so the feed can give each its size.
const shareImageBytes = new Map();
if (entry.devlogEntries.some((item) => entry.devlogShareImagePath(item))) {
  const { default: sharp } = await import('sharp');
  for (const item of entry.devlogEntries) {
    const target = entry.devlogShareImagePath(item);
    if (!target) continue;
    const outFile = resolve(distDir, `.${target}`);
    await mkdir(dirname(outFile), { recursive: true });
    const { size } = await sharp(resolve(root, 'public', `.${item.cover.src}`))
      .resize(1200, 630, { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toFile(outFile);
    shareImageBytes.set(target, size);
    written.push(target.slice(1));
  }
}

for (const project of entry.projects.filter((item) => item.devlog)) {
  const projectUrl = `${SITE_URL}/work/${project.slug}`;
  const feedPath = entry.devlogFeedPath(project.slug);
  // A DEVLOG_DRAFTS build (a preview) renders drafts, but never syndicates them.
  const feedEntries = entry.devlogEntries.filter((item) => !item.draft && !item.scheduled);
  const items = feedEntries.map((item) => {
    const url = `${projectUrl}/devlog/${item.slug}`;
    const image = entry.devlogShareImagePath(item);
    return [
      '    <item>',
      `      <title>${xml(item.title)}</title>`,
      `      <link>${url}</link>`,
      `      <guid isPermaLink="true">${url}</guid>`,
      `      <pubDate>${rfc822(item.date)}</pubDate>`,
      `      <category>${xml(item.category)}</category>`,
      `      <description>${xml(item.summary)}</description>`,
      image
        ? `      <enclosure url="${SITE_URL}${image}" type="image/jpeg" length="${shareImageBytes.get(image) || 0}" />`
        : null,
      '    </item>',
    ]
      .filter(Boolean)
      .join('\n');
  });
  const latest = feedEntries[0];
  const feed = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${xml(`${project.label} Devlog`)}</title>`,
    `    <link>${projectUrl}</link>`,
    `    <atom:link href="${SITE_URL}${feedPath}" rel="self" type="application/rss+xml" />`,
    `    <description>${xml(project.seo?.description || project.description)}</description>`,
    '    <language>en</language>',
    `    <copyright>${xml(entry.SITE_NAME)}</copyright>`,
    latest ? `    <lastBuildDate>${rfc822(latest.updated || latest.date)}</lastBuildDate>` : null,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ]
    .filter(Boolean)
    .join('\n');
  const feedFile = resolve(distDir, `.${feedPath}`);
  await mkdir(dirname(feedFile), { recursive: true });
  await writeFile(feedFile, feed);
  written.push(feedPath.slice(1));
}

const robots = [
  'User-agent: *',
  'Allow: /',
  '',
  `Sitemap: ${SITE_URL}/sitemap.xml`,
  '',
].join('\n');
await writeFile(resolve(distDir, 'robots.txt'), robots);
written.push('robots.txt');

// The SSR bundle is a build tool; nothing in it is served.
await rm(ssrDir, { recursive: true, force: true });

console.log(`[prerender] wrote ${written.length} files:\n  ${written.join('\n  ')}`);
