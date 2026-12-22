import { packPage } from '../src/lib/library-page.ts';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { digest, readJSON } from './library-release.mjs';
import { articlePreviewPath } from '../src/lib/article-preview.ts';

const cache = process.env.THAIOML_LIBRARY_CACHE;
const plan = cache ? readJSON('.source/release-plan.json') : null;
const { routes } = readJSON('.next/prerender-manifest.json');
const pages = Object.keys(routes).filter(url => routes[url].srcRoute === '/[...slug]');
const library = '.open-next/assets/cdn-cgi/library';
const directory = 'content/docs/articles';
const articles = existsSync(directory) ? readdirSync(directory).filter(file => file.endsWith('.md')) : [];
const expected = new Set(articles.map(file => '/articles/' + file.slice(0, -3)));
const docs = pages.filter(url => !url.startsWith('/articles/'));
if (!docs.includes('/about')) throw new Error('Missing documentation shell');

// Next embeds release-specific chunk URLs and deployment IDs in HTML and
// Flight. Store these once per Worker version so unchanged assets stay immutable.
const shell = readFileSync('.next/server/app/about.html', 'utf8');
const deployment = shell.match(/<html\b[^>]*\bdata-dpl-id="([^"]+)"/)?.[1];
const chunks = /\/_next\/static\/chunks\/[\w.~-]+\?dpl=[\w-]+/g;
const resources = [deployment, ...new Set(shell.match(chunks))];
if (!deployment || resources.length < 2) throw new Error('Missing Next.js deployment resources');
const pattern = new RegExp('(' + chunks.source + '|' + deployment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'g');

function template(text) {
  return text.split(pattern).map((value, index) => {
    if (index % 2 === 0) return value;
    const slot = resources.indexOf(value);
    if (slot < 0) throw new Error('Unexpected documentation chunk: ' + value);
    return slot;
  });
}

function render(url) {
  const base = '.next/server/app' + url;
  const { segmentPaths } = readJSON(base + '.meta');
  const html = readFileSync(base + '.html', 'utf8');
  // Flight may include arbitrary binary bytes. Latin-1 maps each byte to
  // one code unit reversibly, including bytes that are invalid UTF-8.
  const flight = readFileSync(base + '.rsc', 'latin1');
  const segments = Object.fromEntries(segmentPaths.map(key => [
    key, template(readFileSync(base + '.segments' + key + '.segment.rsc', 'latin1')),
  ]));
  if (!html || !flight || !segments['/_tree']) throw new Error('Incomplete static page ' + url);
  const entry = plan?.articles[url];
  if (entry) {
    entry.links = {};
    for (const [, href] of html.matchAll(/<a\s[^>]*?\bhref="([^"]+)"/g)) {
      const link = articlePreviewPath(href, url);
      if (link) entry.links[link] = plan.previews[link] ?? null;
    }
  }
  return packPage({ html: template(html), flight: template(flight), ...segments });
}

const reused = new Set(plan?.reuse);
for (const url of [...pages, ...reused]) {
  if (url.startsWith('/articles/') && !expected.delete(url)) throw new Error('Unexpected page ' + url);
  const output = library + url + '.jsonl';
  const entry = plan?.articles[url];
  const data = reused.has(url) ? readFileSync(cache + url + '.jsonl') : render(url);
  const hash = digest(data);
  if (entry) {
    if ((reused.has(url) || url === plan.probe) && entry.output !== hash) {
      throw new Error('Incompatible cached page: ' + url);
    }
    entry.output = hash;
  }
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, data);
}
if (expected.size) throw new Error('Missing prerender for ' + expected.values().next().value);
writeFileSync('.open-next/library-pages.json', JSON.stringify({ docs, resources }));
if (cache) {
  mkdirSync(cache + '/articles', { recursive: true });
  for (const file of readdirSync(cache + '/articles')) {
    if (/^[A-Za-z0-9][A-Za-z0-9_-]*\.jsonl$/.test(file) && !existsSync(library + '/articles/' + file)) {
      unlinkSync(cache + '/articles/' + file);
    }
  }
  for (const url of pages) {
    if (url.startsWith('/articles/')) copyFileSync(library + url + '.jsonl', cache + url + '.jsonl');
  }
  writeFileSync(cache + '/manifest.json', JSON.stringify({ deployment, articles: plan.articles }));
}
console.log(`Packaged ${articles.length} articles (${reused.size} reused) and ${docs.length} documentation pages.`);
