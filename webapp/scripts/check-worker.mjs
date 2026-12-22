import { execFileSync } from 'node:child_process';
import { readdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MiB = 1024 * 1024;
function files(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name));
}

// Count retained chunks too. Use the entire asset tree as a conservative bound.
const assets = files('.open-next/assets');
let largest = 0;
for (const file of assets) {
  const size = statSync(file).size;
  if (size > 25 * MiB) throw new Error('Static asset exceeds 25 MiB: ' + file);
  largest = Math.max(largest, size);
}
console.log(`${assets.length} assets, largest ${(largest / MiB).toFixed(2)} MiB.`);
if (assets.length > 20_000) throw new Error('Cloudflare Free allows 20,000 static assets.');

const output = mkdtempSync(join(tmpdir(), 'thaioml-worker-'));
try {
  execFileSync('wrangler', ['deploy', '--dry-run', '--outdir', output], { stdio: 'inherit' });
  const bytes = files(output).filter(path => !path.endsWith('.map'))
    .reduce((total, file) => total + statSync(file).size, 0);
  if (!bytes || bytes > 48 * MiB) throw new Error(`Worker output (${bytes} bytes) outside the 48 MiB budget.`);
} finally {
  rmSync(output, { recursive: true, force: true });
}
