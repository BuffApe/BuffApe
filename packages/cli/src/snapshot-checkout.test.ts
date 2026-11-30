import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrototypeProblem } from '@buffcore/contracts/prototype';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from './commands/prototype/messages.ts';
import { pinSnapshotCheckout } from './commands/prototype/snapshot-checkout.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { failedSnapshotResult } from './commands/ui/snapshot-problems.ts';
import { diagnosticsView } from './commands/ui/snapshot-view.ts';

const fixture = vi.hoisted(() => ({
  root: '',
  rendered: [] as string[],
  draw: (_key: string): PrototypeProblem[] | undefined => undefined,
  relaunch: () => {},
}));
vi.mock('./project.ts', () => ({
  findRoot: () => fixture.root,
  loadEnv: () => ({ APE_ENV: 'development' }),
  developmentOnly: () => {},
  loadProduct: async () => ({ locales: ['en'] }),
}));
vi.mock('./commands/prototype/browser.ts', () => ({
  PageLoadError: class extends Error {},
  browserSession: () => ({
    get: async () => ({ version: () => 'fixture' }),
    close: async () => {},
    relaunch: async () => fixture.relaunch(),
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async () => true,
  snapScene: async (_browser: unknown, scene: { key: string }) => {
    fixture.rendered.push(scene.key);
    return { screenshots: {}, problems: fixture.draw(scene.key) ?? [] };
  },
}));
vi.mock('./commands/prototype/snapshot-runner.ts', async (original) => {
  const runner = await original<typeof import('./commands/prototype/snapshot-runner.ts')>();
  return {
    ...runner,
    snapAll: (
      scenes: Parameters<typeof runner.snapAll>[0],
      run: Parameters<typeof runner.snapAll>[1],
    ) => runner.snapAll(scenes, run, 1),
  };
});

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: fixture.root,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim();
const put = (path: string, text: string) => writeFileSync(join(fixture.root, path), text);
const source = 'screens/settings.ts';
let commit: string;

beforeEach(() => {
  fixture.root = mkdtempSync(join(tmpdir(), 'ape-snapshot-checkout-'));
  fixture.rendered = [];
  fixture.draw = () => undefined;
  fixture.relaunch = () => {};
  vi.stubEnv('LC_ALL', 'en');
  vi.stubGlobal('fetch', async () => ({ status: 200 }));
  mkdirSync(join(fixture.root, 'prototype/snapshots'), { recursive: true });
  mkdirSync(join(fixture.root, 'screens'));
  put('buffcore.config.ts', 'export default {};');
  put(source, 'export const label = 1;\n');
  const scenes = ['home', 'settings'].map((key) => ({
    key,
    title: key,
    surface: 'app',
    frame: 'phone',
    view: 'V',
    props: {},
  }));
  put('prototype/scenes.ts', `export default ${JSON.stringify({ scenes, flows: [] })};\n`);
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  commit = git('rev-parse', '--short', 'HEAD');
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  await rm(fixture.root, { recursive: true, force: true });
});

async function run(flags: Parameters<typeof snapshot>[0]) {
  const out: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((line) => out.push(String(line)));
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  try {
    await snapshot(flags);
    return { code: Number(process.exitCode ?? 0), text: out.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
    stdout.mockRestore();
  }
}

const reportPath = () => join('prototype/snapshots', commit, 'report.json');
function keptProblem(detail = 'prototype/data/settings.ts:12  Could not load sample data') {
  mkdirSync(join(fixture.root, reportPath(), '..'), { recursive: true });
  put(
    reportPath(),
    JSON.stringify({
      commit,
      scenes: [{ key: 'settings', screenshots: {} }],
      problems: [
        {
          check: 'render',
          scene: 'settings',
          detail,
        },
      ],
    }),
  );
}

it.each([
  ['drawing', 4],
  ['relaunch', 12],
] as const)(
  'stops before the next batch when HEAD moves during %s, with core.abbrev=%i',
  async (when, abbreviation) => {
    git('config', 'core.abbrev', String(abbreviation));
    const before = git('rev-parse', '--short', 'HEAD');
    let next = '';
    const move = () => {
      git('commit', '--allow-empty', '-qm', 'main moved');
      next = git('rev-parse', '--short', 'HEAD');
    };
    if (when === 'relaunch') fixture.relaunch = move;
    else
      fixture.draw = (key) => {
        if (key === 'home') move();
        return undefined;
      };
    const result = await run({});
    expect(result).toEqual({
      code: 2,
      text: `The checkout changed during the run (it was at ${before}, now ${next}); start the snapshot again.`,
    });
    expect(fixture.rendered).toEqual(['home']);
    expect(readdirSync(join(fixture.root, 'prototype/snapshots'))).toEqual([]);
  },
);

it('stops before writing the report if HEAD moves during the last batch', async () => {
  git('config', 'core.abbrev', '12');
  commit = git('rev-parse', '--short', 'HEAD');
  let next = '';
  fixture.draw = (key) => {
    if (key === 'settings') {
      git('commit', '--allow-empty', '-qm', 'main moved');
      next = git('rev-parse', '--short', 'HEAD');
    }
    return undefined;
  };
  vi.stubEnv('LC_ALL', 'es');
  const result = await run({ json: true });
  const sentence = `El árbol de trabajo cambió durante la captura (estaba en ${commit}, ahora está en ${next}); vuelve a tomar la captura.`;
  expect(result.code).toBe(2);
  expect(JSON.parse(result.text)).toMatchObject({ ok: false, error: sentence, problems: [] });
  expect(diagnosticsView(failedSnapshotResult(fixture.root, result.text)).output).toBe(sentence);
  expect(fixture.rendered).toEqual(['home', 'settings']);
  expect(existsSync(join(fixture.root, reportPath()))).toBe(false);
});

it('names both commits if HEAD moves before validation resolves its directory', async () => {
  vi.stubEnv('APE_SNAPSHOT_VALIDATION_COMMIT', git('rev-parse', 'HEAD'));
  let next = '';
  vi.stubGlobal('fetch', async () => {
    git('commit', '--allow-empty', '-qm', 'main moved during startup');
    next = git('rev-parse', '--short', 'HEAD');
    return { status: 200 };
  });
  expect(await run({})).toEqual({
    code: 2,
    text: `The checkout changed during the run (it was at ${commit}, now ${next}); start the snapshot again.`,
  });
  expect(fixture.rendered).toEqual([]);
  expect(existsSync(join(fixture.root, reportPath()))).toBe(false);
});

it('stops when switching branches at the same commit', async () => {
  fixture.relaunch = () => {
    git('switch', '-qc', 'another');
  };
  expect(await run({})).toEqual({
    code: 2,
    text: `The checkout changed during the run (it was at ${commit}, now ${commit}); start the snapshot again.`,
  });
  expect(fixture.rendered).toEqual(['home']);
  expect(readdirSync(join(fixture.root, 'prototype/snapshots'))).toEqual([]);
});

it.each([
  ['a snapshot output file', 'prototype/snapshots/preview.png', 'fixture'],
  ['a CRLF rewrite', source, 'export const label = 1;\r\n'],
])('continues at the same HEAD through %s', async (_name, path, contents) => {
  fixture.draw = (key) => {
    if (key === 'home') put(path, contents);
    return undefined;
  };
  expect((await run({})).code).toBe(0);
  expect(fixture.rendered).toEqual(['home', 'settings']);
  expect(existsSync(join(fixture.root, reportPath()))).toBe(true);
});

it('publishes an unchanged full run and still passes --scene on its own', async () => {
  const one = await run({ scene: 'home', json: true });
  expect(one.code).toBe(0);
  expect(JSON.parse(one.text)).toMatchObject({ ok: true, commit, scene: 'home', problems: [] });
  const full = await run({ json: true });
  expect(full.code).toBe(0);
  expect(JSON.parse(full.text)).toMatchObject({ ok: true, commit, scene: null, problems: [] });
  expect(fixture.rendered).toEqual(['home', 'home', 'settings']);
  expect(existsSync(join(fixture.root, reportPath()))).toBe(true);
});

it.each([
  ['en', 'Scene "settings" has a problem in prototype/data/settings.ts.'],
  ['es', 'La escena "settings" tiene un problema en prototype/data/settings.ts.'],
])('names the kept scene and its file in CLI and Studio in %s', async (locale, output) => {
  vi.stubEnv('LC_ALL', locale);
  keptProblem();
  const json = await run({ scene: 'home', json: true });
  const problems = [
    { path: 'prototype/data/settings.ts', line: 12, message: 'Could not load sample data' },
  ];
  expect(json.code).toBe(1);
  expect(JSON.parse(json.text)).toMatchObject({
    output,
    problems,
    partialReason: t('prototype.partialDirty'),
  });
  expect(diagnosticsView(failedSnapshotResult(fixture.root, json.text))).toEqual({
    output,
    problems,
    problemCount: 1,
  });
  expect(await run({ scene: 'home' })).toEqual({
    code: 1,
    text: `${output}\nprototype/data/settings.ts:12  Could not load sample data\n${t('prototype.partialNoFailure')}`,
  });
  expect(fixture.rendered).toEqual(['home', 'home']);
});

it('points at the kept scene declaration when the original location cannot be shown', async () => {
  keptProblem('node_modules/fixture/data.ts:12  Could not load sample data');
  const result = await run({ scene: 'home', json: true });
  expect(result.code).toBe(1);
  const output = 'Scene "settings" has a problem in prototype/scenes.ts.';
  expect(JSON.parse(result.text)).toMatchObject({
    output,
    problems: [
      {
        path: 'prototype/scenes.ts',
        line: 1,
        message: 'This finding has details that are not shown here.',
      },
    ],
  });
  expect(diagnosticsView(failedSnapshotResult(fixture.root, result.text)).output).toBe(output);
});

it('names a kept scene even when a selected scene also fails', async () => {
  keptProblem('node_modules/fixture/data.ts:12  Could not load sample data');
  fixture.draw = () => [
    {
      check: 'render',
      scene: 'home',
      theme: 'neutral',
      detail: 'prototype/data/home.ts:2  Could not load home data',
    },
  ];
  const result = await run({ scene: 'home', json: true });
  expect(result.code).toBe(1);
  const output = 'Scene "settings" has a problem in prototype/scenes.ts.';
  const problems = [
    {
      path: 'prototype/scenes.ts',
      line: 1,
      message: 'This finding has details that are not shown here.',
    },
    { path: 'prototype/data/home.ts', line: 2, message: 'Could not load home data' },
  ];
  expect(JSON.parse(result.text)).toMatchObject({ output, problems });
  expect(diagnosticsView(failedSnapshotResult(fixture.root, result.text))).toEqual({
    output,
    problems,
    problemCount: 2,
  });
});

it('pins nothing in a folder that is not a Git checkout, so its run goes on', () => {
  const plain = mkdtempSync(join(tmpdir(), 'ape-snapshot-plain-'));
  try {
    const pin = pinSnapshotCheckout(plain);
    expect(pin.head).toBe('');
    expect(() => pin.check()).not.toThrow();
  } finally {
    rmSync(plain, { recursive: true, force: true });
  }
});
