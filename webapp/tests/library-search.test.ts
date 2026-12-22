/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { searchLibrary } from '@/lib/library-search-client';

it('keeps ambiguous aliases and concept IDs in the compact catalog and loads only relevant full-text shards', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'library-search-'));
  const request = jest.spyOn(global, 'fetch').mockImplementation(async path =>
    new Response(readFileSync(join(cwd, '.open-next/assets', String(path)))));
  try {
    mkdirSync(join(cwd, '.next/server/app'), { recursive: true });
    writeFileSync(join(cwd, '.next/server/app/search-index.json.body'), JSON.stringify(
      ['alpha', 'beta'].map((title, index) => ({
        title, aliases: ['ABC', String(100 + index)], url: '/articles/' + title,
        structuredData: {
          headings: [{ id: 'details', content: 'Details' }],
          contents: [{ heading: 'details', content: index ? 'Other text' : 'Unique finding' }],
        },
      })),
    ));
    execFileSync(process.execPath, [resolve('scripts/package-search-index.mjs')], { cwd });
    const aliases = await searchLibrary('abc');
    expect(aliases.results.filter(result => result.type === 'page').map(result => result.url))
      .toEqual(['/articles/alpha', '/articles/beta']);
    expect((await searchLibrary('101')).results[0].url).toBe('/articles/beta');
    expect(request).toHaveBeenCalledTimes(2);
    const body = await searchLibrary('unique finding');
    expect(body.results[1]).toMatchObject({ url: '/articles/alpha#details', content: '<mark>Unique</mark> finding' });
    expect(request.mock.calls.length).toBeLessThanOrEqual(5);
    expect((await searchLibrary('constructor')).results).toEqual([]);
    expect((await searchLibrary('unique other')).results).toEqual([]);
  } finally {
    request.mockRestore();
    rmSync(cwd, { recursive: true });
  }
});

it('cancels stale shard reads and evicts older shards by byte size without losing hot titles', async () => {
  await jest.isolateModulesAsync(async () => {
    const { searchLibrary } = await import('@/lib/library-search-client');
    const controller = new AbortController();
    const request = jest.spyOn(global, 'fetch').mockImplementation(async (path, init) => {
      if (path === '/library-search/index.json') return Response.json({ titles: 'titles', terms: ['even', 'odd'] });
      if (path === '/library-search/titles') return Response.json([]);
      if (init?.signal === controller.signal) {
        controller.abort();
        init.signal.throwIfAborted();
      }
      return new Response('{}'.padEnd(1100000));
    });
    try {
      await expect(searchLibrary('a', false, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
      for (const word of ['a', 'a', 'b', 'a']) await searchLibrary(word);
      expect(request.mock.calls.map(([path]) => String(path).split('/').pop()))
        .toEqual(['index.json', 'titles', 'odd', 'odd', 'even', 'odd']);
    } finally {
      request.mockRestore();
    }
  });
});
