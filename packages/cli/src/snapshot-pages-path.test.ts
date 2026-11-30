import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const fixture = vi.hoisted(() => ({
  root: '',
  calls: [] as { scenes: string[]; options: unknown }[],
}));

vi.mock('./project.ts', () => ({
  findRoot: () => fixture.root,
  loadEnv: () => ({ APE_APP_URL: 'http://127.0.0.1:1' }),
  developmentOnly: () => {},
  loadProduct: async () => ({ locales: ['en'] }),
}));
vi.mock('./commands/design/state.ts', () => ({
  designState: async () => ({ hash: 'blue', tokens: {} }),
}));
vi.mock('./commands/design/sources.ts', () => ({
  loadTheme: async () => ({ key: 'fixture', color: {} }),
}));
vi.mock('@buffcore/tokens', async (original) => ({
  ...(await original<typeof import('@buffcore/tokens')>()),
  checkTheme: () => [],
}));
vi.mock('./commands/prototype/browser.ts', () => ({
  PageLoadError: class extends Error {},
  browserSession: () => ({
    get: async () => ({ version: () => '140.0.0.0' }),
    close: async () => {},
  }),
}));
// The runner is replaced by a recorder: what the command hands it is what is checked.
vi.mock('./commands/prototype/snapshot-runner.ts', async (original) => ({
  ...(await original<typeof import('./commands/prototype/snapshot-runner.ts')>()),
  snapAll: async (
    scenes: readonly { key: string }[],
    _run: unknown,
    _at: unknown,
    options: unknown,
  ) => {
    fixture.calls.push({ scenes: scenes.map((scene) => scene.key), options });
    return scenes.map(() => ({ screenshots: {}, cut: [], problems: [], hints: [] }));
  },
}));

beforeEach(() => {
  fixture.root = product().root;
  fixture.calls = [];
  put(
    fixture.root,
    'prototype/scenes.ts',
    `export default ${JSON.stringify({
      scenes: ['first', 'second'].map((key) => ({
        key,
        title: key,
        surface: 'app',
        frame: 'phone',
        props: {},
      })),
      flows: [],
    })};\n`,
  );
  put(fixture.root, 'design/theme.ts', 'export default {};');
  git(fixture.root, 'config', 'core.autocrlf', 'false');
  commit(fixture.root);
  vi.stubGlobal('fetch', async () => ({ status: 200 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  process.exitCode = undefined;
  clearProducts();
});

async function run(flags: Parameters<typeof snapshot>[0]) {
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await snapshot({ json: true, ...flags });
}

it.each([undefined, 1, 3, 4])(
  'hands --pages %s from the command to the runner for a snapshot',
  async (pages) => {
    await run(pages === undefined ? {} : { pages });
    expect(fixture.calls).toHaveLength(1);
    expect(fixture.calls[0]).toMatchObject({ scenes: ['first', 'second'], options: { pages } });
  },
);

it('hands --pages to the runner for a --scene snapshot', async () => {
  await run({ scene: 'first', pages: 3 });
  expect(fixture.calls[0]).toMatchObject({ scenes: ['first'], options: { pages: 3 } });
});

it.each([undefined, 3])(
  'hands --pages %s to the runner when screenshots are made again',
  async (pages) => {
    put(
      fixture.root,
      'prototype/snapshots/seed/report.json',
      JSON.stringify({
        createdAt: '2026-01-01T00:00:00.000Z',
        commit: 'seed',
        scenes: [{ key: 'first' }],
      }),
    );
    commit(fixture.root);
    await run({ remake: true, ...(pages === undefined ? {} : { pages }) });
    expect(fixture.calls[0]).toMatchObject({ scenes: ['first'], options: { pages } });
  },
);
