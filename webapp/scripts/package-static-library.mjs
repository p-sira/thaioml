import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const { routes } = JSON.parse(readFileSync('.next/prerender-manifest.json', 'utf8'));
const pages = new Set(Object.keys(routes).filter(url => routes[url].srcRoute === '/[...slug]'));
const directory = 'content/docs/articles';
const articles = existsSync(directory) ? readdirSync(directory).filter(file => file.endsWith('.md')) : [];
for (const file of articles) {
  if (!pages.has('/articles/' + file.slice(0, -3))) throw new Error('Missing prerender for ' + file);
}
if (!pages.size) throw new Error('No documentation pages were prerendered');

// Keep each document and its binary Flight responses together so segments
// do not consume separate files from the Workers Static Assets quota.
for (const url of pages) {
  const base = '.next/server/app' + url;
  const { segmentPaths } = JSON.parse(readFileSync(base + '.meta', 'utf8'));
  const html = readFileSync(base + '.html', 'utf8');
  const flight = readFileSync(base + '.rsc', 'base64');
  const segments = Object.fromEntries(segmentPaths.map(key => [
    key, readFileSync(base + '.segments' + key + '.segment.rsc', 'base64'),
  ]));
  if (!html || !flight || !segments['/_tree']) throw new Error('Incomplete static page ' + url);
  const output = '.open-next/assets/cdn-cgi/library' + url + '.json';
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify({ html, flight, segments }));
}
writeFileSync('.open-next/library-pages.json', JSON.stringify([...pages].filter(url => !url.startsWith('/articles/'))));
console.log(`Packaged ${pages.size} documentation pages including ${articles.length} articles.`);
