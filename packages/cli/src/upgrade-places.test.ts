import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Grants } from './commands/extension/grants.ts';
import { approvePlaces } from './commands/extension/places-approval.ts';
import { upgrade } from './commands/upgrade.ts';
import { warmGitSafety } from './test/git-warm.ts';
import { cleanup, grant, product, put } from './test/places-fixture.ts';

vi.setConfig({ testTimeout: 20_000 });

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawnSync: vi.fn(),
}));
vi.mock('./commands/stop.ts', () => ({ refuseWhileDev: vi.fn() }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'test' }),
}));

// git-safety's first-use probes ask the real git what it supports, once, before any test counts
// the spawnSync calls below: a mocked answer would claim options this git may not have.
beforeAll(async () => {
  const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  vi.mocked(spawnSync).mockImplementation(actual.spawnSync);
  warmGitSafety();
});

const previousExit = process.exitCode;
afterEach(() => {
  process.exitCode = previousExit;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  cleanup();
});

function setup(hosts?: string[]) {
  const extensions: Grants = hosts ? { notes: grant(...hosts) } : {};
  const root = product(extensions);
  put(root, 'pnpm-workspace.yaml', 'packages: []\n');
  put(
    root,
    'buffcore.config.ts',
    `export default { buffcore: '0.8.19', extensions: ${JSON.stringify(extensions)} };\n`,
  );
  const path = join(root, 'plan', 'places.json');
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.stubEnv('LC_ALL', 'en');
  const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  const spawn = vi
    .mocked(spawnSync)
    .mockReset()
    .mockImplementation((command) => {
      // Model the effect if upgrade ever opens an approval door on the person's terminal.
      if (String(command).includes('approve-places') && hosts?.includes('waiting.example'))
        writeFileSync(path, 'unexpected approval write\n');
      return { status: 0 } as ReturnType<typeof spawnSync>;
    });
  return { root, path, stdout, stderr, spawn };
}

it.each([
  [false, 'en'],
  [true, 'en'],
  [true, 'es'],
] as const)(
  'leaves waiting places byte-identical and reports both counts (JSON: %s, %s)',
  async (json, locale) => {
    const { root, path, stdout, spawn } = setup(['approved.example', 'waiting.example']);
    vi.stubEnv('LC_ALL', locale);
    put(root, 'package.json', '{"type":"module","scripts":{"services:up":"fixture"}}\n');
    await approvePlaces(root, 'person@example.test', undefined, [
      { extension: 'notes', host: 'approved.example' },
    ]);
    const before = readFileSync(path);
    const options = { to: '0.8.20', json };
    await upgrade(options);
    expect(readFileSync(path)).toEqual(before);
    expect(process.exitCode).toBe(1);
    const output = stdout.mock.calls.flat().join('\n');
    const stopped =
      locale === 'es'
        ? 'La actualización se detuvo. Vuelve a ejecutarla cuando una persona apruebe los destinos pendientes.'
        : 'Upgrade stopped. Run it again after a person approves the waiting places.';
    if (json)
      expect(JSON.parse(output)).toMatchObject({
        ok: false,
        places: { approved: 1, waiting: 1 },
        message: expect.stringContaining(stopped),
      });
    else {
      expect(output).toContain(
        'Places: 1 already approved, rechecked; 1 waiting for a person: run ape extension approve-places',
      );
      expect(output).toContain(stopped);
    }
    expect(spawn.mock.calls.flat().join('\n')).not.toContain('approve-places');
    expect(spawn.mock.calls.map(([command]) => command)).toEqual([
      'pnpm install --no-frozen-lockfile',
      'pnpm exec ape upgrade --to 0.8.20 --notes-from 0.8.19',
    ]);
  },
);

it.each([
  ['en', 'Places: 1 already approved, rechecked'],
  ['es', 'Destinos: 1 ya aprobado y vuelto a comprobar'],
] as const)('reports already approved places in %s', async (locale, words) => {
  const { root, path, stdout } = setup(['approved.example']);
  vi.stubEnv('LC_ALL', locale);
  await approvePlaces(root, 'person@example.test');
  const before = readFileSync(path);
  await upgrade({ to: '0.8.20' });
  expect(stdout.mock.calls.flat().join('\n')).toContain(words);
  expect(readFileSync(path)).toEqual(before);
});

it('gives no places notice or approval step for a product without extensions', async () => {
  const { path, stdout, stderr, spawn } = setup();
  await upgrade({ to: '0.8.20' });
  expect(stdout.mock.calls.flat().join('\n')).not.toContain('Places:');
  expect(stderr).not.toHaveBeenCalled();
  expect(existsSync(path)).toBe(false);
  expect(spawn.mock.calls.flat().join('\n')).not.toContain('approve-places');
});

it('prints a single JSON result with zero waiting when every place holds', async () => {
  const { root, stdout } = setup(['approved.example']);
  await approvePlaces(root, 'person@example.test');
  const options = { to: '0.8.20', json: true };
  await upgrade(options);
  expect(JSON.parse(stdout.mock.calls.flat().join('\n'))).toMatchObject({
    ok: true,
    places: { approved: 1, waiting: 0 },
  });
});

it('reports an unreadable places check with unknown counts and preserves the bytes', async () => {
  const { root, path, stdout, stderr, spawn } = setup(['approved.example']);
  put(root, 'plan/places.json', '{\r\n');
  const before = readFileSync(path);
  await upgrade({ to: '0.8.20', json: true });
  expect(readFileSync(path)).toEqual(before);
  expect(process.exitCode).toBe(1);
  expect(JSON.parse(stdout.mock.calls.flat().join('\n'))).toMatchObject({
    ok: false,
    places: null,
  });
  expect(stderr.mock.calls.flat().join('\n')).toContain('plan/places.json');
  expect(spawn.mock.calls.map(([command]) => command)).not.toContain('pnpm ape migrate');
});
