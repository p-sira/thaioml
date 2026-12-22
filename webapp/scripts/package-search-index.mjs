import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { digest, readJSON } from './library-release.mjs';
import { bucket, searchTerms } from '../src/lib/library-search-index.ts';

const directory = '.open-next/assets/library-search';
mkdirSync(directory + '/files', { recursive: true });
const cache = process.env.THAIOML_LIBRARY_CACHE;
if (cache) mkdirSync(cache + '/search', { recursive: true });

function asset(data) {
  const bytes = JSON.stringify(data);
  const name = 'files/' + digest(bytes).slice(0, 24) + '.json';
  writeFileSync(directory + '/' + name, bytes);
  return name;
}

function indexDocument({ title, aliases, structuredData }) {
  const scores = new Map();
  function index(content, weight) {
    for (const word of searchTerms(content)) {
      scores.set(word, (scores.get(word) ?? 0) + weight);
    }
  }
  index([title, ...aliases].join(' '), 16);
  const blocks = [];
  for (const { id, content } of structuredData.headings) {
    index(content, 4);
    blocks.push([id, content]);
  }
  for (const { heading, content } of structuredData.contents) {
    index(content, 1);
    blocks.push([heading ?? '', content]);
  }
  return { blocks, scores: [...scores] };
}

const titles = [];
const terms = Array.from({ length: 128 }, () => Object.create(null));
const passages = Array.from({ length: 256 }, () => Object.create(null));
const current = new Set();
let reused = 0;
for (const document of readJSON('.next/server/app/search-index.json.body')) {
  const { url, title, aliases } = document;
  const id = digest(url).slice(0, 12);
  const shard = passages[bucket(id, passages.length)];
  if (shard[id]) throw new Error('Duplicate search ID for ' + url);
  titles.push({ id, url, title, aliases });

  const name = digest(JSON.stringify(document)) + '.json';
  current.add(name);
  const file = cache && cache + '/search/' + name;
  const cached = file && existsSync(file);
  const data = cached ? readJSON(file) : indexDocument(document);
  if (cached) reused++;
  else if (file) writeFileSync(file, JSON.stringify(data));
  shard[id] = data.blocks;
  for (const [word, score] of data.scores) {
    const shard = terms[bucket(word, terms.length)];
    (shard[word] ??= []).push([id, score]);
  }
}
if (!titles.length) throw new Error('Empty library search index');
if (cache) {
  for (const name of readdirSync(cache + '/search')) {
    if (/^[a-f0-9]{64}\.json$/.test(name) && !current.has(name)) unlinkSync(cache + '/search/' + name);
  }
}
const manifest = { titles: asset(titles), terms: terms.map(asset), passages: passages.map(asset) };
writeFileSync(directory + '/index.json', JSON.stringify(manifest));
console.log(`Indexed ${titles.length} documents (${reused} reused) into ${terms.length} term and ${passages.length} passage shards.`);
