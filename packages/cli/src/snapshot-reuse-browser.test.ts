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

const documentCode = (script = '', then = '') => `<!doctype html><html><body style="margin:0">
<div id="root"><div></div></div><script>
const params = new URLSearchParams(location.search);
document.documentElement.lang = params.get('locale');
${script}</script>${then}</body></html>`;

it.skipIf(!chromiumInstalled)(
  'copies Chromium screenshots and redraws API scenes and scenes with an untracked asset, script or frame',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'ape-reuse-browser-'));
    let calls = 0;
    const api = await serve((_req, res) => {
      calls++;
      res.setHeader('access-control-allow-origin', '*');
      res.end('{}');
    });
    const visits: string[] = [];
    const html = documentCode(`
      const key = params.get('key');
      document.body.style.background = ({static:'#aabbcc',live:'#aaccbb',image:'#ccaabb',frame:'#bbcacc',document:'#dccaba'})[key] ?? '#ccddee';
      if (key === 'image') document.getElementById('root').innerHTML = '<img src="/untracked.svg" alt="">';
      if (key === 'frame') document.getElementById('root').innerHTML = '<iframe src="/frame" title=""></iframe>';
      if (key === 'script') { const script = document.createElement('script'); script.src = '/runtime/nested/tone.js'; document.body.append(script); }
      if (key === 'live') fetch(${JSON.stringify(`${api.url}/query`)});
    `);
    const site = await serve((req, res) => {
      const url = new URL(req.url ?? '/', api.url);
      if (url.pathname === '/untracked.svg') {
        res.setHeader('content-type', 'image/svg+xml');
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
      }
      if (url.pathname === '/frame') return res.end('<!doctype html>');
      if (url.pathname === '/runtime/nested/tone.js') {
        res.setHeader('content-type', 'text/javascript');
        return res.end('document.body.style.background = "#333";');
      }
      const key = url.searchParams.get('key') ?? '';
      visits.push(key);
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(
        key === 'document'
          ? html.replace('margin:0', 'margin:0;border-top:4px solid #339988')
          : html,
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
      await put('app/index.html', html);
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
            scenes: ['static', 'live', 'image', 'frame', 'script', 'document'].map((key) => ({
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
      expect(first.scenes.map((scene) => scene.apiCalls)).toEqual([
        false,
        true,
        false,
        false,
        false,
        false,
      ]);
      expect(first.scenes[0]?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(first.scenes[2]?.fingerprint).toBeUndefined();
      expect(first.scenes[5]?.fingerprint).toBeUndefined();
      expect(calls).toBeGreaterThan(0);
      const firstCalls = calls;
      git('add', '.');
      git('commit', '-qm', 'save report');
      visits.length = 0;
      const next = await snapshot();
      expect(new Set(visits)).toEqual(new Set(['live', 'image', 'frame', 'script', 'document']));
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

it.skipIf(!chromiumInstalled)(
  'redraws when a nested public script is edited, removed or created',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'ape-public-reuse-'));
    const dir = join(root, 'prototype/snapshots');
    const file = join(root, 'admin/public/runtime/tone.js');
    const git = (...args: string[]) => hostGitSync(root, args).trim();
    const save = () => {
      git('add', '.');
      git('commit', '-qm', 'fixture');
    };
    const tone = (color: string) => `document.body.style.background = "${color}";`;
    const html = documentCode('', '<script src="/runtime/tone.js"></script>');
    const site = await serve(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === '/runtime/tone.js') {
        res.setHeader('content-type', 'text/javascript');
        res.end(await readFile(file).catch(() => tone('#abcabc')));
        return;
      }
      res.setHeader('content-type', 'text/html');
      res.end(html);
    });
    const draw = () =>
      takeSnapshot({
        root,
        dir,
        urls: { admin: site.url, app: site.url },
        locales: ['en'],
        pages: 1,
        commit: git('rev-parse', '--short', 'HEAD'),
        dirty: () => false,
        scenes: defineScenes({
          theme: { ...themes.neutral, key: 'fixture' },
          scenes: [{ key: 'tone', title: 'Tone', surface: 'admin', view: 'Tone', props: {} }],
        }),
      });
    try {
      git('init', '-q');
      git('config', 'user.email', 'fixture@example.test');
      git('config', 'user.name', 'Fixture');
      await writeFile(join(root, '.gitignore'), 'prototype/snapshots/**/*.png\n');
      await mkdir(join(root, 'admin/src/prototype'), { recursive: true });
      await writeFile(join(root, 'admin/package.json'), '{}');
      await writeFile(join(root, 'admin/index.html'), html);
      await writeFile(join(root, 'admin/src/prototype/views.ts'), 'export const Tone = () => 1;');
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, tone('#ababbc'));
      save();
      const first = await draw();
      expect(first.problems).toEqual([]);
      save();
      const same = await draw();
      expect(same.scenes[0]?.reusedFrom).toBe(first.commit);
      let previous = same.scenes[0]?.screenshotHashes?.fixture;
      for (const color of ['#bccdaa', undefined, '#ccdbaa']) {
        if (color) await writeFile(file, tone(color));
        else await rm(file);
        save();
        const report = await draw();
        const scene = report.scenes[0];
        expect(report.problems).toEqual([]);
        expect(scene?.reusedFrom).toBeUndefined();
        const hash = scene?.screenshotHashes?.fixture;
        expect(hash).toMatch(/^[a-f0-9]{64}$/);
        expect(hash).not.toBe(previous);
        previous = hash;
        save();
      }
    } finally {
      await site.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  120_000,
);
