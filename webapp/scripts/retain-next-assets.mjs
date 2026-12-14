import { constants, copyFileSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const maxBuilds = 20;
const maxAge = 7 * 24 * 60 * 60 * 1000;
const generated = ".next/static";
const assets = ".open-next/assets/_next/static";
const [history] = process.argv.slice(2);
const deploymentId = process.env.NEXT_DEPLOYMENT_ID;

if (!history || !deploymentId || !/^[a-zA-Z0-9_-]+$/.test(deploymentId)) {
  throw new Error("Pass a history directory and set NEXT_DEPLOYMENT_ID.");
}

function files(directory) {
  return globSync(["chunks/**/*", "media/**/*"], { cwd: directory, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      if (!entry.isFile()) {
        throw new Error(`Expected a regular Next.js asset: ${join(entry.parentPath, entry.name)}`);
      }
      return relative(directory, join(entry.parentPath, entry.name));
    });
}

function copyAsset(source, target) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target, constants.COPYFILE_EXCL);
}

const now = Date.now();
mkdirSync(history, { recursive: true });
const snapshots = readdirSync(history, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^\d{13}-[a-zA-Z0-9_-]+$/.test(entry.name))
  .map((entry) => entry.name)
  .sort()
  .reverse();
const retained = snapshots.filter((name) => Number(name.slice(0, 13)) >= now - maxAge)
  .slice(0, maxBuilds - 1);

// Read the Next.js output so the snapshot never includes files restored into OpenNext.
const currentFiles = files(generated);
if (!currentFiles.some((path) => path.startsWith("chunks/"))) {
  throw new Error("Build Next.js and OpenNext before retaining assets.");
}
const merged = new Map(currentFiles.map((path) => [path, join(assets, path)]));
const additional = new Map();
for (const name of retained) {
  const snapshot = join(history, name);
  for (const path of files(snapshot)) {
    const source = join(snapshot, path);
    const previous = merged.get(path);
    if (previous) {
      if (!readFileSync(previous).equals(readFileSync(source))) {
        throw new Error(`Conflicting bytes for /_next/static/${path} in ${name}`);
      }
      continue;
    }
    merged.set(path, source);
    additional.set(path, source);
  }
}

const current = join(history, `${now}-${deploymentId}`);
for (const path of currentFiles) {
  copyAsset(join(generated, path), join(current, path));
}
for (const [path, source] of additional) {
  copyAsset(source, join(assets, path));
}
for (const name of snapshots.filter((name) => !retained.includes(name))) {
  rmSync(join(history, name), { recursive: true });
}
console.log(`Retained ${retained.length} previous builds and added ${additional.size} unique Next.js assets.`);
