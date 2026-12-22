import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));

// The workflow scopes the cache to the application, build configuration and
// tenant. Only public outputs from a successfully deployed release enter it.
export function planRelease(cache, catalog, publications, terminology) {
  const previous = existsSync(cache + '/manifest.json') ? readJSON(cache + '/manifest.json').articles : {};
  const previews = {};
  const concepts = new Map();
  for (const { path, data } of catalog) {
    previews['/' + path.slice(0, -3)] = digest(JSON.stringify([data.title, data.abstract]));
  }
  for (const { id, article, label, references } of Object.values(terminology)) {
    for (const { url } of references) {
      if (!concepts.has(url)) concepts.set(url, {});
      concepts.get(url)[id] = digest(JSON.stringify([article, label]));
    }
  }
  const articles = {};
  const reuse = [];
  for (const { path } of catalog) {
    const url = '/' + path.slice(0, -3);
    const old = previous[url];
    const entry = {
      source: digest(readFileSync('content/docs/' + path)),
      publication: publications[path.slice('articles/'.length)] ?? null,
      concepts: concepts.get(url) ?? {},
    };
    articles[url] = entry;
    if (!old || old.source !== entry.source ||
        JSON.stringify(old.publication) !== JSON.stringify(entry.publication) ||
        JSON.stringify(old.concepts) !== JSON.stringify(entry.concepts) ||
        Object.entries(old.links).some(([link, hash]) => (previews[link] ?? null) !== hash) ||
        !existsSync(cache + url + '.jsonl')) continue;
    reuse.push(url);
    articles[url] = old;
  }
  // Regenerate one unchanged article as a byte-for-byte compatibility check.
  const probe = reuse.shift();
  return { articles, previews, reuse, probe };
}
