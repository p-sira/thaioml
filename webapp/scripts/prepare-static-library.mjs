import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';

const standalone = '.next/standalone/.next';
const pathsFile = standalone + '/server/app-paths-manifest.json';
const prerenderFile = standalone + '/prerender-manifest.json';
const paths = JSON.parse(readFileSync(pathsFile, 'utf8'));
const prerender = JSON.parse(readFileSync(prerenderFile, 'utf8'));

// OpenNext discovers standalone entry files and inlines every traced Turbopack
// chunk. Exclude both consumers of compiled MDX after Next finishes rendering.
// Keep .next/server intact for the static packaging step and plain next start.
for (const route of ['/(docs)/[...slug]/page', '/search-index.json/route']) {
  if (!paths[route]) throw new Error('Missing Next.js entry for ' + route);
  unlinkSync(standalone + '/server/' + paths[route]);
  delete paths[route];
}
for (const [url, page] of Object.entries(prerender.routes)) {
  if (page.srcRoute === '/[...slug]' || url === '/search-index.json') delete prerender.routes[url];
}
delete prerender.dynamicRoutes['/[...slug]'];
writeFileSync(pathsFile, JSON.stringify(paths));
writeFileSync(prerenderFile, JSON.stringify(prerender));
