import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { defineScenes, FRAME_SIZES, type Scene } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SnapshotReport } from './commands/prototype/report.ts';
import { snapshotContents } from './commands/prototype/review-snapshot.ts';
import type { Run } from './commands/prototype/scene.ts';
import { MISSES_FILE } from './commands/prototype/selector-misses.ts';
import type { SelectorInput } from './commands/prototype/selector-prompt.ts';
import { remakeScreenshots, takeSnapshot } from './commands/prototype/snapshot.ts';
import { requireReusedScenes } from './commands/prototype/snapshot-reuse.ts';
import { sharedShotsDir, shareShots } from './commands/prototype/snapshot-shared-shots.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { savedSnapshotResult } from './commands/ui/prototype-review.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
// Extra files counted as the snapshot's own code, as its message catalogs are.
const checkFiles = vi.hoisted(() => ({ extra: [] as string[] }));
vi.mock('./commands/prototype/snapshot-check-files.ts', async (original) => {
  const actual = await original<typeof import('./commands/prototype/snapshot-check-files.ts')>();
  return { sceneCheckFiles: () => [...actual.sceneCheckFiles(), ...checkFiles.extra] };
});
const render = vi.hoisted(() => ({
  keys: [] as string[],
  browser: '140',
  api: new Set<string>(),
  locked: '',
  /** The mode the fixture's contrast problem names (S3c's misses). */
  mode: undefined as string | undefined,
}));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    readFile: (...args: Parameters<typeof fs.readFile>) =>
      String(args[0]) === render.locked
        ? Promise.reject(Object.assign(new Error('Sharing violation'), { code: 'EBUSY' }))
        : fs.readFile(...args),
  };
});
vi.mock('./commands/prototype/browser.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/browser.ts')>()),
  browserSession: () => ({
    get: async () => ({ version: () => render.browser }),
    close: async () => {},
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => {},
  snapScene: async (_browser: unknown, { key }: Scene, run: Run) => {
    render.keys.push(key);
    const looks = ['fixture', 'fixture.dark'];
    const screenshots = Object.fromEntries(
      looks.map((look) => {
        const file = [key, look, 'png'].join('.');
        writeFileSync(join(run.out, file), Buffer.from([0x89, 0x50, ...Buffer.from(key)]));
        return [look, [run.commit, file].join('/')];
      }),
    );
    return {
      screenshots,
      cut: key === 'plain-0' ? ['fixture'] : [],
      problems:
        key === 'plain-0' && !run.photosOnly
          ? [
              {
                check: 'contrast',
                scene: key,
                theme: 'fixture',
                ...(render.mode ? { mode: render.mode } : {}),
                detail: 'Faint text',
              },
            ]
          : [],
      hints:
        key === 'plain-0' && !run.photosOnly
          ? [{ scene: key, theme: 'fixture', mode: 'light', locale: 'en', detail: 'Font hint' }]
          : [],
      apiCalls: render.api.has(key),
      untrackedRequests: false,
    };
  },
}));

let top: string;
let root: string;
let out: string;
const theme = { ...themes.neutral, key: 'fixture' };
const urls = { app: 'http://127.0.0.1:8082', admin: 'http://127.0.0.1:8081' };
const git = (...args: string[]) => hostGitSync(top, args).trim();
const put = (path: string, text: string | Buffer) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const commit = (message = 'fixture') => {
  git('add', '.');
  git('commit', '-qm', message);
  return git('rev-parse', '--short', 'HEAD');
};
const picked = (key: string, view: string, surface: 'app' | 'admin' = 'app', version = 1) =>
  ({ key, title: key, view, surface, props: { version } }) as const;
const defaults = [
  ...Array.from({ length: 15 }, (_, i) => picked(`plain-${i}`, 'Plain')),
  picked('skin', 'Skin', 'admin'),
  picked('locale', 'Locale'),
  picked('data', 'Data'),
  picked('image', 'Image'),
];
const options = (scenes = defaults, dir = out) => ({
  root,
  dir,
  urls,
  scenes: defineScenes({ scenes, theme }),
  locales: ['en', 'es'],
  commit: git('rev-parse', '--short', 'HEAD'),
  dirty: () => false,
});
async function snapshot(scenes = defaults, dir = out, design?: string) {
  render.keys.length = 0;
  const report = await takeSnapshot({ ...options(scenes, dir), ...(design ? { design } : {}) });
  return { report, drawn: [...render.keys].sort() };
}
const entry = (report: SnapshotReport, key: string) =>
  report.scenes.find((scene) => scene.key === key);
const saved = (report: SnapshotReport) => join(out, report.commit, 'report.json');
const screenshot = (report: SnapshotReport, key: string) =>
  join(out, entry(report, key)?.screenshots.fixture as string);
const saveReport = (report: SnapshotReport) => writeFileSync(saved(report), JSON.stringify(report));

function sceneRoute() {
  put(
    'app/node_modules/@buffcore/app-shell/package.json',
    '{"exports":{"./prototype":"./view.js"}}',
  );
  put(
    'app/node_modules/@buffcore/app-shell/view.js',
    'export const createScene = ({ views }) => (name) => views[name]();',
  );
  put(
    'app/src/prototype/scene.tsx',
    [
      "import { createScene } from '@buffcore/app-shell/prototype';",
      "import scenes from '../../../prototype/scenes.ts';",
      "import * as views from './views.ts';",
      'export const render = createScene({ scenes, views });',
    ].join('\n'),
  );
}

beforeEach(() => {
  top = mkdtempSync(join(tmpdir(), 'ape-ancestor-'));
  root = join(top, 'nested', 'site');
  out = join(root, 'prototype', 'snapshots');
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'user.name', 'Fixture');
  git('config', 'core.autocrlf', 'false');
  put('.gitignore', 'prototype/snapshots/**/*.png\n');
  put('prototype/scenes.ts', 'export default { scenes: [], flows: [] };');
  put('design/theme.ts', 'export const theme = { version: 1 };');
  put('app/package.json', '{}');
  put('admin/package.json', '{}');
  sceneRoute();
  put(
    'app/src/prototype/views.ts',
    [
      "export { Plain } from './plain.ts';",
      "export { Locale } from './locale.ts';",
      "export { Data } from './data.ts';",
      "export { Image } from './image.ts';",
    ].join('\n'),
  );
  put('admin/src/prototype/views.ts', "export { Skin } from './skin.ts';");
  put('admin/src/prototype/skin.ts', "import './style.css'; export const Skin = () => 1;");
  put('admin/src/prototype/style.css', 'div { color: black }');
  put('app/src/prototype/plain.ts', 'export const Plain = () => 1;');
  put(
    'app/src/prototype/locale.ts',
    "import { en } from './locale.en.ts'; export const Locale = () => en;",
  );
  put('app/src/prototype/locale.en.ts', "export const en = { title: 'Hello' };");
  put(
    'app/src/prototype/data.ts',
    "import value from './data.json'; export const Data = () => value;",
  );
  put('app/src/prototype/data.json', '{"title":"Hello"}');
  put(
    'app/src/prototype/image.ts',
    "import logo from './logo.png'; export const Image = () => logo;",
  );
  put('app/src/prototype/logo.png', Buffer.from([1, 2, 3]));
  render.api.clear();
  render.browser = '140';
});

afterEach(() => {
  checkFiles.extra.length = 0;
  render.locked = '';
  vi.restoreAllMocks();
  rmSync(top, { recursive: true, force: true });
});

it('redraws both surfaces for CSS and only the owning view for a catalog, JSON file or image', async () => {
  commit();
  const first = (await snapshot()).report;
  expect(first.scenes.every((scene) => scene.fingerprint && scene.screenshotHashes)).toBe(true);
  commit('save the ancestor snapshot');
  let previous = first;
  for (const [path, bytes, scene] of [
    ['admin/src/prototype/style.css', 'div { color: white }', 'skin'],
    ['app/src/prototype/locale.en.ts', "export const en = { title: 'Welcome' };", 'locale'],
    ['app/src/prototype/data.json', '{"title":"Welcome"}', 'data'],
    ['app/src/prototype/logo.png', Buffer.from([4, 2, 3]), 'image'],
  ] as const) {
    put(path, bytes);
    commit();
    const next = await snapshot();
    const redrawn = scene === 'skin' ? defaults : defaults.filter((item) => item.key === scene);
    expect(next.drawn).toEqual(redrawn.map((item) => item.key).sort());
    expect(next.report.scenes.filter((row) => row.reusedFrom)).toHaveLength(
      defaults.length - redrawn.length,
    );
    expect(entry(next.report, scene)?.fingerprint).not.toBe(entry(previous, scene)?.fingerprint);
    if (scene !== 'skin') {
      expect(entry(next.report, 'plain-0')?.reusedFrom).toBe(previous.commit);
      expect(readFileSync(screenshot(next.report, 'plain-0'))).toEqual(
        readFileSync(screenshot(previous, 'plain-0')),
      );
    }
    expect(next.report.problems).toEqual(first.problems);
    expect(next.report.hints).toEqual(first.hints);
    expect(entry(next.report, 'plain-0')?.cut).toEqual(['fixture']);
    requireReusedScenes(root, next.report, true);
    commit('save draft');
    previous = next.report;
  }
});

it('draws three of many scenes, including with the isolated post-merge output directory', async () => {
  commit();
  const first = await snapshot();
  expect(first.drawn).toHaveLength(defaults.length);
  commit('save');
  put('prototype/scenes.ts', 'export default { scenes: [], flows: [] }; // new scene inputs');
  commit();
  const changed = defaults.map((scene, i) => (i < 3 ? { ...scene, props: { version: 2 } } : scene));
  const afterMerge = await snapshot(changed, join(top, '.git', 'ape-validation', 'snapshots'));
  expect(afterMerge.drawn).toEqual(['plain-0', 'plain-1', 'plain-2']);
  expect(afterMerge.report.scenes.filter((scene) => scene.reusedFrom)).toHaveLength(
    defaults.length - 3,
  );
});

it('redraws every scene for a shared part: an initializer, a re-export, design/, the store, the shell, the scene page', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  put('app/src/prototype/locale.ts', "globalThis.language = 'en'; export const Locale = () => 1;");
  put('design/notes.md', 'Original design');
  put('prototype/store.ts', 'export const store = { version: 1 };');
  commit();
  await snapshot(scenes);
  commit('save');
  // The control: an edit to one view's own leaf redraws only its scene; the console's is reused.
  put('app/src/prototype/plain.ts', 'export const Plain = () => 2;');
  commit();
  expect((await snapshot(scenes)).drawn).toEqual(['plain']);
  commit('save');
  const shell = 'app/node_modules/@buffcore/app-shell/view.js';
  const page = 'app/src/prototype/scene.tsx';
  for (const [file, code] of [
    ['app/src/prototype/locale.ts', "globalThis.language = 'es'; export const Locale = () => 1;"],
    ['app/src/prototype/plain.ts', "export { title as Plain } from './label.ts';"],
    ['design/notes.md', 'Edited design'],
    ['prototype/store.ts', 'export const store = { version: 2 };'],
    [
      shell,
      `${readFileSync(join(root, shell), 'utf8')}
// a shell change`,
    ],
    [
      page,
      `${readFileSync(join(root, page), 'utf8')}
// a scene page change`,
    ],
  ] as const) {
    put('app/src/prototype/label.ts', 'export const title = () => 1;');
    put(file, code);
    commit();
    expect((await snapshot(scenes)).drawn).toEqual(['plain', 'skin']);
    commit('save');
  }
});

it('never reuses a scene whose props hold a function across commits', async () => {
  const press = {
    key: 'press',
    title: 'press',
    view: 'Plain',
    surface: 'app',
    props: { version: 1, onPress: () => {} },
  } as const;
  const scenes = [picked('plain', 'Plain'), press];
  commit();
  await snapshot(scenes);
  commit('save');
  put('notes.txt', 'an unrelated edit');
  commit();
  const next = await snapshot(scenes);
  // A function's text can stay the same while its helpers change: it is drawn again.
  expect(next.drawn).toEqual(['press']);
  expect(entry(next.report, 'press')?.fingerprint).toBeUndefined();
  expect(entry(next.report, 'plain')?.reusedFrom).toBeDefined();
});

it('redraws every scene when the snapshot code or the words of its catalogs change', async () => {
  const { sceneCheckFiles } = await vi.importActual<
    typeof import('./commands/prototype/snapshot-check-files.ts')
  >('./commands/prototype/snapshot-check-files.ts');
  const names = sceneCheckFiles().map((file) => basename(file));
  for (const name of ['messages', 'messages.en', 'snapshot-inputs', 'snapshot-scene-inputs'])
    expect(names).toContain(`${name}.ts`);
  const words = join(mkdtempSync(join(tmpdir(), 'ape-catalog-')), 'messages.ts');
  writeFileSync(words, "export const es = { 'prototype.x': 'Uno' };");
  checkFiles.extra.push(words);
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  commit();
  await snapshot(scenes);
  commit('save');
  expect((await snapshot(scenes)).drawn).toEqual([]);
  writeFileSync(words, "export const es = { 'prototype.x': 'Dos' };");
  expect((await snapshot(scenes)).drawn).toEqual(['plain', 'skin']);
  rmSync(dirname(words), { recursive: true, force: true });
});

it('binds the initialization of routes discovered by Expo', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  put(
    'app/src/app/other.tsx',
    'import "../runtime.ts"; export default function Other() { return null; }',
  );
  put('app/src/runtime.ts', 'globalThis.shared = 1;');
  commit();
  await snapshot(scenes);
  commit('save');
  expect((await snapshot(scenes)).drawn).toEqual([]);
  put('app/src/runtime.ts', 'globalThis.shared = 2;');
  expect((await snapshot(scenes)).drawn).toEqual(['plain', 'skin']);
});

it('redraws both surfaces if a stock resolver sees an alternate platform file or an unknown loader', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  put(
    'app/src/prototype/plain.ts',
    "import { text } from './label'; export const Plain = () => text;",
  );
  put('app/src/prototype/label.ts', 'export const text = 1;');
  commit();
  await snapshot(scenes);
  commit('save');
  const alternate = 'app/src/prototype/label.web.ts';
  put(alternate, 'export const text = 1;');
  expect((await snapshot(scenes)).drawn).toEqual(['plain', 'skin']);
  rmSync(join(root, alternate));
  put('app/metro.config.cjs', 'module.exports = { resolver: {} };');
  expect((await snapshot(scenes)).drawn).toEqual(['plain', 'skin']);
});

it('refuses to publish when a resolution candidate appears during capture', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  put(
    'app/src/prototype/plain.ts',
    "import { text } from './label'; export const Plain = () => text;",
  );
  put('app/src/prototype/label.ts', 'export const text = 1;');
  commit();
  const original = (await snapshot(scenes)).report;
  await expect(
    takeSnapshot({
      ...options(scenes),
      prepare: async () => put('app/src/prototype/label.web.ts', 'export const text = 1;'),
    }),
  ).rejects.toThrow('The checkout changed during the run');
  expect(JSON.parse(readFileSync(saved(original), 'utf8'))).toEqual(original);
});

it('refuses publication when server verification changes an input', async () => {
  const scenes = [picked('plain', 'Plain')];
  commit();
  const original = (await snapshot(scenes)).report;
  await expect(
    takeSnapshot({
      ...options(scenes),
      beforeReport: async () => put('app/src/prototype/plain.ts', 'export const Plain = () => 2;'),
    }),
  ).rejects.toThrow('The checkout changed during the run');
  expect(JSON.parse(readFileSync(saved(original), 'utf8'))).toEqual(original);
});

it('publishes a fresh draw when an unused public file stays locked', async () => {
  const scenes = [picked('skin', 'Skin', 'admin')];
  const file = 'admin/public/nested/unused.txt';
  put(file, 'locked');
  commit();
  await snapshot(scenes);
  commit('save');
  render.locked = join(root, file);
  const { drawn, report } = await snapshot(scenes);
  expect(drawn).toEqual(['skin']);
  expect(report.scenes[0]?.fingerprint).toBeUndefined();
  await expect(
    takeSnapshot({
      ...options(scenes),
      beforeReport: async () => put(file, 'changed while locked'),
    }),
  ).rejects.toThrow('The checkout changed during the run');
  expect(JSON.parse(readFileSync(saved(report), 'utf8'))).toEqual(report);
});

it.each(['jsnext:main', 'jsnext'])(
  'binds the Vite entry selected by %s ahead of main',
  async (field) => {
    const scenes = [picked('skin', 'Skin', 'admin')];
    const pkg = 'admin/node_modules/fixture-tone';
    put(`${pkg}/package.json`, JSON.stringify({ main: './main.js', [field]: './vite.js' }));
    put(`${pkg}/main.js`, 'export default "blue";');
    put(`${pkg}/vite.js`, 'export default "red";');
    put(
      'admin/src/prototype/skin.ts',
      'import tone from "fixture-tone"; export const Skin = () => tone;',
    );
    commit();
    await snapshot(scenes);
    commit('save');
    expect((await snapshot(scenes)).drawn).toEqual([]);
    put(`${pkg}/vite.js`, 'export default "green";');
    expect((await snapshot(scenes)).drawn).toEqual(['skin']);
  },
);

it.each([
  { 'react-native': './native.js', module: './web.js', main: './native.js' },
  { exports: { 'react-native': './native.js', browser: './web.js', default: './native.js' } },
])('binds the Metro web entry in %j', async (manifest) => {
  const scenes = [picked('plain', 'Plain')];
  const pkg = 'app/node_modules/fixture-tone';
  put(join(pkg, 'package.json'), JSON.stringify(manifest));
  put(join(pkg, 'native.js'), 'export default "blue";');
  put(join(pkg, 'web.js'), 'export default "red";');
  put(
    'app/src/prototype/plain.ts',
    'import tone from "fixture-tone"; export const Plain = () => tone;',
  );
  commit();
  await snapshot(scenes);
  commit('save');
  expect((await snapshot(scenes)).drawn).toEqual([]);
  put(join(pkg, 'web.js'), 'export default "green";');
  expect((await snapshot(scenes)).drawn).toEqual(['plain']);
});

it('redraws when Expo overrides the stock web resolver fields', async () => {
  const scenes = [picked('plain', 'Plain')];
  commit();
  await snapshot(scenes);
  commit('save');
  render.keys.length = 0;
  await takeSnapshot({
    ...options(scenes),
    environment: { EXPO_METRO_NO_MAIN_FIELD_OVERRIDE: '1' },
  });
  expect(render.keys).toEqual(['plain']);
});

it('redraws pre-upgrade surface fingerprints and replaces them with the current comparison', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  commit();
  const first = (await snapshot(scenes)).report;
  const selected = await takeSnapshot({ ...options(scenes), scene: ['plain', 'skin'] });
  first.scenes = selected.scenes;
  saveReport(first);
  commit('save older report');
  const refreshed = await snapshot(scenes);
  expect(refreshed.drawn).toEqual(['plain', 'skin']);
  commit('save upgraded report');
  expect((await snapshot(scenes)).drawn).toEqual([]);
});

it('keeps the catalog’s executable imports while hashing each scene’s plain data separately', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  put('prototype/scenes.ts', "import './shared.css'; export default { scenes: [], flows: [] };");
  put('prototype/shared.css', 'div { color: red }');
  commit();
  await snapshot(scenes);
  commit('save');
  put('prototype/shared.css', 'div { color: blue }');
  commit();
  expect((await snapshot(scenes)).drawn).toEqual(['plain', 'skin']);
});

it('redraws changed or missing screenshot evidence and disregards the working report', async () => {
  const scenes = defaults.slice(0, 4);
  commit();
  const first = (await snapshot(scenes)).report;
  delete entry(first, 'plain-2')?.screenshotHashes;
  saveReport(first);
  commit('save');
  const original = readFileSync(screenshot(first, 'plain-0'));
  const edited = Buffer.from(original);
  edited[0] = 0;
  writeFileSync(screenshot(first, 'plain-0'), edited);
  rmSync(screenshot(first, 'plain-1'));
  writeFileSync(saved(first), 'an uncommitted report is never the source');
  const next = await snapshot(scenes);
  expect(next.drawn).toEqual(['plain-0', 'plain-1', 'plain-2']);
  expect(entry(next.report, 'plain-3')?.reusedFrom).toBe(first.commit);
  expect(readFileSync(screenshot(next.report, 'plain-0'))).toEqual(original);
});

it('redraws an API scene and an old entry without the API flag', async () => {
  const scenes = defaults.slice(0, 3);
  render.api.add('plain-0');
  commit();
  const first = (await snapshot(scenes)).report;
  expect(first.scenes.every((scene) => scene.fingerprint)).toBe(true);
  delete entry(first, 'plain-1')?.apiCalls;
  saveReport(first);
  commit('save');
  expect((await snapshot(scenes)).drawn).toEqual(['plain-0', 'plain-1']);
});

it.each([
  ['computed import', 'export const Dynamic = (name: string) => import(name);'],
  ['indirect loader', 'export const Dynamic = () => (() => {}).constructor("return 1");'],
  ['deferred import', 'export const Dynamic = () => import("./plain.ts");'],
  ['bundler glob', 'export const Dynamic = () => import.meta.glob("./*.ts");'],
  ['missing import', 'export { Dynamic } from "./missing.ts";'],
])('redraws both surfaces with an unmodelled %s', async (_kind, code) => {
  const scenes = [
    picked('plain', 'Plain'),
    picked('dynamic', 'Dynamic'),
    picked('skin', 'Skin', 'admin'),
  ];
  put(
    'app/src/prototype/views.ts',
    ["export { Plain } from './plain.ts';", "export { Dynamic } from './dynamic.ts';"].join('\n'),
  );
  put('app/src/prototype/dynamic.ts', code);
  commit();
  await snapshot(scenes);
  commit('save');
  expect((await snapshot(scenes)).drawn).toEqual(['dynamic', 'plain', 'skin']);
});

it('redraws for browser, viewport, lockfile, theme and design changes and when remaking', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  commit();
  const first = (await snapshot(scenes, out, 'base')).report;
  expect(first.scenes.every((scene) => !scene.reusedFrom)).toBe(true);
  commit('save');
  render.browser = '141';
  expect((await snapshot(scenes, out, 'base')).drawn).toEqual(['plain', 'skin']);
  render.browser = '140';
  const width = FRAME_SIZES.phone.width;
  try {
    FRAME_SIZES.phone.width += 1;
    // A frame's size is its own scenes' input: the console scene is reused.
    expect((await snapshot(scenes, out, 'base')).drawn).toEqual(['plain']);
  } finally {
    FRAME_SIZES.phone.width = width;
  }
  expect((await snapshot(scenes, out, 'next')).drawn).toEqual(['plain', 'skin']);
  put('pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  expect((await snapshot(scenes, out, 'base')).drawn).toEqual(['plain', 'skin']);
  rmSync(join(root, 'pnpm-lock.yaml'));
  put('design/theme.ts', 'export const theme = { version: 2 };');
  // Resolved theme values alone are insufficient: the source is a shared input.
  expect((await snapshot(scenes, out, 'base')).drawn).toEqual(['plain', 'skin']);
  render.keys.length = 0;
  await remakeScreenshots({ ...options(scenes), report: first });
  expect(render.keys.sort()).toEqual(['plain', 'skin']);
  expect(JSON.parse(readFileSync(saved(first), 'utf8'))).toEqual(first);
});

it('refuses mismatched proof, an unrelated source, or edits to copied bytes at approval', async () => {
  const scenes = defaults.slice(0, 2);
  const source = commit();
  const first = (await snapshot(scenes)).report;
  const base = commit('save');
  const changed = scenes.map((scene, i) => (i ? { ...scene, props: { version: 2 } } : scene));
  const mixed = (await snapshot(changed)).report;
  expect(mixed.problems).toEqual(first.problems);
  expect(entry(mixed, 'plain-0')?.reusedFrom).toBe(source);
  requireReusedScenes(root, mixed, true);
  expect(() => requireReusedScenes(root, { ...mixed, hints: [] }, true)).toThrow();
  expect(() =>
    requireReusedScenes(root, { ...mixed, reuseReport: git('rev-parse', source) }, true),
  ).toThrow();
  const shot = screenshot(mixed, 'plain-0');
  writeFileSync(shot, 'changed');
  expect(() => requireReusedScenes(root, mixed, true)).toThrow();
  git('checkout', '--detach', source);
  put('another-file', 'a sibling, not an ancestor');
  const sibling = commit();
  const forged = {
    ...mixed,
    commit: sibling,
    reuseReport: git('rev-parse', base),
    scenes: mixed.scenes.map((scene) => ({
      ...scene,
      screenshots: Object.fromEntries(
        Object.entries(scene.screenshots).map(([look, path]) => [
          look,
          sibling + path.slice(mixed.commit.length),
        ]),
      ),
    })),
  };
  expect(() => requireReusedScenes(root, forged, false)).toThrow();
});

it('reads the reused scene labels from the recorded report after the studio restarts', async () => {
  const scenes = defaults.slice(1, 3);
  commit();
  const first = (await snapshot(scenes)).report;
  commit('save the first report');
  const mixed = (await snapshot(scenes)).report;
  const data = Buffer.from('{"records":[],"relationships":[]}');
  writeFileSync(join(out, mixed.commit, 'data.json'), data);
  commit('save the mixed report');
  const expected = {
    scenes: 2,
    reused: scenes.map(({ key }) => ({ scene: key, commit: first.commit })),
  };
  expect(savedSnapshotResult(root, git('rev-parse', 'HEAD'), 'C-001')).toEqual(expected);
  const { fingerprints } = snapshotContents(readFileSync(saved(mixed)), data);
  put(
    'prototype/versions/C-001.json',
    JSON.stringify({
      change: 'C-001',
      versions: [
        {
          ...fingerprints,
          version: 1,
          commit: git('rev-parse', mixed.commit),
          why: 'Review this version',
          at: new Date().toISOString(),
        },
      ],
    }),
  );
  commit('save the version record');
  expect(savedSnapshotResult(root, git('rev-parse', 'HEAD'), 'C-001')).toEqual(expected);
});

it('reuses every scene when only the ports of the servers differ (the fingerprint has none)', async () => {
  const scenes = defaults.slice(0, 3);
  commit();
  await snapshot(scenes);
  commit('save');
  const before = { ...urls };
  try {
    urls.app = 'http://127.0.0.1:51234';
    urls.admin = 'http://127.0.0.1:51235';
    const next = await snapshot(scenes);
    expect(next.drawn).toEqual([]);
    expect(next.report.scenes.every((scene) => scene.reusedFrom)).toBe(true);
  } finally {
    Object.assign(urls, before);
  }
});

it('redraws when a public variable that can change the look changes, and ignores a private one', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  const withEnvironment = async (environment: NodeJS.ProcessEnv) => {
    render.keys.length = 0;
    const report = await takeSnapshot({ ...options(scenes), environment });
    return { report, drawn: [...render.keys].sort() };
  };
  commit();
  await withEnvironment({ VITE_THEME: 'a', EXPO_PUBLIC_THEME: 'a', SECRET: 'one' });
  commit('save');
  expect(
    (await withEnvironment({ VITE_THEME: 'a', EXPO_PUBLIC_THEME: 'a', SECRET: 'two' })).drawn,
  ).toEqual([]);
  commit('save again');
  expect((await withEnvironment({ VITE_THEME: 'b', EXPO_PUBLIC_THEME: 'a' })).drawn).toEqual([
    'plain',
    'skin',
  ]);
});

it('does not count the root .env as a file: its public values are read from the environment', async () => {
  const scenes = [picked('plain', 'Plain'), picked('skin', 'Skin', 'admin')];
  put('.env', 'VITE_LOOK=one\n');
  commit();
  await snapshot(scenes);
  commit('save');
  put('.env', 'VITE_LOOK=two\n');
  commit();
  expect((await snapshot(scenes)).drawn).toEqual([]);
});

it('refuses a reused scene whose report names a path outside the snapshot folder', async () => {
  const scenes = defaults.slice(0, 2);
  commit();
  const first = (await snapshot(scenes)).report;
  commit('save');
  const mixed = (await snapshot(scenes)).report;
  for (const path of ['../x.png', '/tmp/x.png', `${first.commit}/../../x.png`]) {
    const forged = {
      ...mixed,
      scenes: mixed.scenes.map((scene) => ({
        ...scene,
        screenshots: { ...scene.screenshots, fixture: path },
      })),
    };
    expect(() => requireReusedScenes(root, forged, true)).toThrow();
  }
});

it('reuses an ancestor scene from the shared shots folder when its own folder is gone, and redraws a wrong shot', async () => {
  const scenes = defaults.slice(1, 4);
  commit();
  const first = (await snapshot(scenes)).report;
  commit('save the branch report');
  await shareShots(root, join(out, first.commit), first);
  // The worktree that took the first snapshot is gone: its screenshots with it.
  rmSync(join(out, first.commit), { recursive: true, force: true });
  const next = await snapshot(scenes);
  expect(next.drawn).toEqual([]);
  expect(next.report.scenes.every((scene) => scene.reusedFrom === first.commit)).toBe(true);
  expect(readFileSync(screenshot(next.report, 'plain-1'))).toEqual(
    Buffer.from([0x89, 0x50, ...Buffer.from('plain-1')]),
  );
});

it('redraws only the scene whose shared shot has other bytes than the committed report', async () => {
  const scenes = defaults.slice(1, 4);
  commit();
  const first = (await snapshot(scenes)).report;
  commit('save the branch report');
  await shareShots(root, join(out, first.commit), first);
  rmSync(join(out, first.commit), { recursive: true, force: true });
  const base = sharedShotsDir(root);
  const folder = join(base, readdirSync(base)[0] as string);
  writeFileSync(join(folder, 'plain-2.fixture.png'), 'changed');
  const next = await snapshot(scenes);
  expect(next.drawn).toEqual(['plain-2']);
  expect(entry(next.report, 'plain-1')?.reusedFrom).toBe(first.commit);
});

// The selector (S3c), with a fake in place of the agent turns.
const selecting = (picks: { scene: string; reason: string }[], seen: SelectorInput[] = []) =>
  vi.fn(async (_: string, input: SelectorInput) => {
    seen.push(input);
    return {
      turns: [],
      picks: picks.map((pick) => ({ ...pick, turn: 1 as const })),
      dropped: [],
      floor: [...input.floor],
    };
  });

it('draws a scene the selector picked again instead of copying it', async () => {
  const scenes = [picked('plain-0', 'Plain'), picked('plain-1', 'Plain')];
  commit();
  await snapshot(scenes);
  commit('save');
  put('notes.txt', 'an unrelated edit');
  commit();
  render.keys.length = 0;
  const selector = selecting([{ scene: 'plain-1', reason: 'Its list grew.' }]);
  const report = await takeSnapshot({ ...options(scenes), selector });
  expect(report.matrix).toBe('floor');
  expect(render.keys).toEqual(['plain-1']);
  expect(entry(report, 'plain-0')?.reusedFrom).toBeDefined();
  expect(report.selector?.picks).toEqual([{ scene: 'plain-1', reason: 'Its list grew.', turn: 1 }]);
});

it('writes a full run’s misses and gives them to the next selector run', async () => {
  const scenes = [picked('plain-0', 'Plain'), picked('plain-1', 'Plain')];
  commit();
  await snapshot(scenes);
  commit('save');
  put('notes.txt', 'an unrelated edit');
  commit();
  await takeSnapshot({ ...options(scenes), selector: selecting([]) });
  commit('floor');
  // plain-0 changes, so the full run draws it and finds the problem in its contrast look.
  const changed = [picked('plain-0', 'Plain', 'app', 2), scenes[1] as (typeof scenes)[number]];
  render.mode = 'contrast';
  try {
    await takeSnapshot({ ...options(changed), full: true, selector: selecting([]) });
  } finally {
    render.mode = undefined;
  }
  const misses = JSON.parse(readFileSync(join(out, MISSES_FILE), 'utf8')).misses;
  expect(misses).toEqual([
    expect.objectContaining({
      scene: 'plain-0',
      check: 'contrast',
      theme: 'fixture',
      mode: 'contrast',
    }),
  ]);
  commit('full');
  const seen: SelectorInput[] = [];
  await takeSnapshot({ ...options(changed), selector: selecting([], seen) });
  expect(seen[0]?.misses).toEqual(misses);
});
