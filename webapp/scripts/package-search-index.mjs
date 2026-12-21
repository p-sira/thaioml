import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const directory = '.open-next/assets/library-search';
const partSize = 16 * 1024 * 1024;
const index = await readFile('.next/server/app/search-index.json.body');
const compressed = await promisify(gzip)(index);
const revision = createHash('sha256').update(compressed).digest('hex').slice(0, 16);
const parts = [];

await mkdir(directory, { recursive: true });
for (let offset = 0; offset < compressed.length; offset += partSize) {
  const part = `${revision}-${parts.length}.bin`;
  await writeFile(path.join(directory, part), compressed.subarray(offset, offset + partSize));
  parts.push(part);
}
await writeFile(path.join(directory, 'index.json'), JSON.stringify(parts));
console.log(`Packaged library search into ${parts.length} static files (${compressed.length.toLocaleString('en-US')} compressed bytes).`);
