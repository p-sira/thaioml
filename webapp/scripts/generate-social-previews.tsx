import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { buildPublishedArticleCatalog } from '../src/lib/published-article-catalog';
import { articleCardText, articleSocialImagePath } from '../src/lib/social-metadata';

const width = 1200;
const height = 630;
const directory = path.resolve('public/social-preview');

function shorten(text: string, max: number) {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const prefix = chars.slice(0, max - 1).join('');
  const space = prefix.lastIndexOf(' ');
  return `${space > max * 0.75 ? prefix.slice(0, space) : prefix}…`;
}

async function renderCard(data: { title: string; abstract?: string }, logo: string) {
  const text = articleCardText(data);
  const title = shorten(text.title, 180);
  const fontSize = title.length <= 45 ? 76 : title.length <= 85 ? 61 : title.length <= 125 ? 49 : 40;
  const abstract = shorten(text.abstract, 195);
  const response = new ImageResponse(
    <div style={{ display: 'flex', flexDirection: 'column', width, height, background: '#f8fafc', color: '#0f172a', padding: '42px 72px 36px', borderTop: '14px solid #0f172a' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
        {/* Static embedded logo; the renderer does not fetch external images. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} width={78} height={78} alt="" />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 27, fontWeight: 700 }}>ThaiOML</div>
          <div style={{ fontSize: 20, color: '#475569' }}>Open Medical Library of Thailand</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', padding: '22px 0', overflow: 'hidden' }}>
        <div style={{ fontSize: 20, letterSpacing: 3, color: '#64748b', marginBottom: 12 }}>MEDICAL ARTICLE</div>
        <div style={{ fontSize, fontWeight: 700, lineHeight: 1.12, overflow: 'hidden', maxHeight: 235, overflowWrap: 'break-word' }}>{title}</div>
        {abstract && <div style={{ fontSize: 29, lineHeight: 1.32, color: '#475569', marginTop: 22, maxHeight: 117, overflow: 'hidden' }}>{abstract}</div>}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '2px solid #cbd5e1', paddingTop: 18, fontSize: 23, color: '#475569' }}>
        <span>Open-access medical education</span><span>thaioml.org</span>
      </div>
    </div>,
    { width, height },
  );
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  const catalog = buildPublishedArticleCatalog(path.resolve('content/docs/articles'));
  const logo = `data:image/svg+xml;base64,${(await readFile('public/logo.svg')).toString('base64')}`;
  await mkdir(directory, { recursive: true });
  const expected = new Set<string>();
  let generated = 0;
  for (const { path: articlePath, data } of catalog) {
    if (!data.title) continue;
    const card = { title: data.title, abstract: data.abstract };
    const url = articleSocialImagePath(`/${articlePath.replace(/\.md$/, '')}`, card);
    if (!url) throw new Error(`Invalid published article path: ${articlePath}`);
    const filename = path.basename(url);
    expected.add(filename);
    const destination = path.join(directory, filename);
    try {
      await readFile(destination);
      continue;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const temporary = `${destination}.tmp`;
    try {
      await writeFile(temporary, await renderCard(card, logo));
      await rename(temporary, destination);
    } finally {
      await rm(temporary, { force: true });
    }
    generated++;
  }
  // Remove obsolete generated images, without touching other public assets.
  for (const filename of await readdir(directory)) {
    if (/^[A-Za-z0-9][A-Za-z0-9_-]*-[a-f0-9]{16}\.png$/.test(filename) && !expected.has(filename)) {
      await rm(path.join(directory, filename));
    }
  }
  console.log(`Article social previews: ${expected.size} available, ${generated} generated.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
