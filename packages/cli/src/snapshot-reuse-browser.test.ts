import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { defineScenes } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { expect, it } from 'vitest';
import { takeSnapshot } from './commands/prototype/snapshot.ts';
import { requireReusedScenes } from './commands/prototype/snapshot-reuse.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

async function serve(listener: RequestListener) {
  const server = createServer(listener);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

it.skipIf(!chromiumInstalled)(
  'copies Chromium screenshots and redraws API scenes and scenes that load an untracked image',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'ape-reuse-browser-'));
    let calls = 0;
    const api = await serve((_req, res) => {
      calls++;
      res.setHeader('access-control-allow-origin', '*');
      res.end('{}');
    });
    const visits: string[] = [];
    const site = await serve((req, res) => {
      const url = new URL(req.url ?? '/', api.url);
      if (url.pathname === '/untracked.svg') {
        res.setHeader('content-type', 'image/svg+xml');
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
      }
      const key = url.searchParams.get('key') ?? '';
      const locale = url.searchParams.get('locale') ?? 'en';
      visits.push(key);
      res.setHeader('content-type', 'text/html; charset=utf-8');
      const background = key === 'static' ? '#aabbcc' : key === 'live' ? '#aaccbb' : '#ccaabb';
      res.end(
        [
          `<!doctype html><html lang="${locale}">`,
          `<body style="margin:0;background:${background}"><div id="root"><div>`,
          key === 'image' ? '<img src="/untracked.svg" alt="">' : '',
          '</div></div>',
          key === 'live' ? `<script>fetch(${JSON.stringify(`${api.url}/query`)})</script>` : '',
          '</body></html>',
        ].join(''),
      );
    });
    const git = (...args: string[]) => hostGitSync(root, args).trim();
    const put = async (path: string, text: string) => {
      const file = join(root, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
    };
    try {
      git('init', '-q');
      git('config', 'user.email', 'fixture@example.test');
      git('config', 'user.name', 'Fixture');
      await put('.gitignore', 'prototype/snapshots/**/*.png\n');
      await put('app/package.json', '{}');
      await put('app/src/prototype/views.ts', 'export const View = () => 1;');
      git('add', '.');
      git('commit', '-qm', 'source');
      const dir = join(root, 'prototype', 'snapshots');
      const snapshot = () =>
        takeSnapshot({
          root,
          dir,
          commit: git('rev-parse', '--short', 'HEAD'),
          dirty: () => false,
          urls: { app: site.url, admin: site.url, api: api.url },
          scenes: defineScenes({
            theme: { ...themes.neutral, key: 'fixture' },
            scenes: ['static', 'live', 'image'].map((key) => ({
              key,
              title: key,
              view: 'View',
              surface: 'app',
              props: { key },
            })),
          }),
          locales: ['en'],
        });
      const first = await snapshot();
      expect(first.problems).toEqual([]);
      expect(first.scenes.map((scene) => scene.apiCalls)).toEqual([false, true, false]);
      expect(first.scenes[0]?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(first.scenes[2]?.fingerprint).toBeUndefined();
      expect(calls).toBeGreaterThan(0);
      const firstCalls = calls;
      git('add', '.');
      git('commit', '-qm', 'save report');
      visits.length = 0;
      const next = await snapshot();
      expect(new Set(visits)).toEqual(new Set(['live', 'image']));
      expect(calls).toBeGreaterThan(firstCalls);
      expect(next.scenes[0]?.reusedFrom).toBe(first.commit);
      expect(next.scenes[1]?.reusedFrom).toBeUndefined();
      expect(next.scenes[2]?.reusedFrom).toBeUndefined();
      expect(await readFile(join(dir, next.commit, 'static.fixture.png'))).toEqual(
        await readFile(join(dir, first.commit, 'static.fixture.png')),
      );
      expect(next.problems).toEqual([]);
      requireReusedScenes(root, next, true);
    } finally {
      await Promise.all([site.close(), api.close(), rm(root, { recursive: true, force: true })]);
    }
  },
  120_000,
);
