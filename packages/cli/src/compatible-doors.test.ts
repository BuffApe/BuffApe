import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { checkCompatible, compatibilityProblems, compatible } from './commands/compatible.ts';
import { candidate, honestManifest, writeFixture } from './test/compatible-fixture.ts';

const work = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '../.doors-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});
let next = 0;
type Route = Partial<(typeof honestManifest.routes)[number]['route']> & { closedBecause?: string };

function fixture(routes: Route[] = [], code = '') {
  return candidate(work, next++, code, {
    ...honestManifest,
    routes: routes.map((changes, i) => ({
      route: {
        ...honestManifest.routes[0]!.route,
        name: `route_${i}`,
        path: `/v1/boxes/${i}`,
        ...changes,
      },
    })),
  });
}

function cli(dir: string) {
  return spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('../bin/ape.mjs', import.meta.url)),
      'check',
      'compatible',
      dir,
      '--json',
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
}

function composedFixture() {
  const dir = fixture([{ name: 'list', description: '', mcp: false }]);
  const root = dirname(dirname(dir));
  cpSync(dir, join(root, 'src', 'box'), { recursive: true });
  cpSync(dir, join(root, 'src', 'crate'), { recursive: true });
  writeFixture(
    join(root, 'src', 'box', 'index.ts'),
    `const defineModule = (m) => m; export default defineModule({ key: 'box', ...${JSON.stringify({
      ...honestManifest,
      routes: [
        {
          route: { ...honestManifest.routes[0]!.route, name: 'list', description: '', mcp: false },
        },
      ],
    })} });`,
  );
  writeFixture(
    join(root, 'src', 'crate', 'package.json'),
    '{"name":"@acme/crate","type":"module","exports":{".":"./index.ts"},"scripts":{"test":"vitest run"}}',
  );
  writeFixture(
    join(root, 'src', 'crate', 'index.ts'),
    `const defineModule = (m) => m; export default defineModule({ key: 'crate', ...${JSON.stringify(
      {
        ...honestManifest,
        key: 'crate',
        catalog: { en: { 'crate.ready': 'Ready' }, es: { 'crate.ready': 'Listo' } },
        routes: [
          {
            route: {
              ...honestManifest.routes[0]!.route,
              name: 'open',
              description: 'Short',
              closedBecause: 'Internal only.',
            },
          },
        ],
      },
    )} });`,
  );
  writeFixture(
    join(root, 'src/app.ts'),
    `import box from './box/index.ts';
    import crate from './crate/index.ts';
    export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
      features: [], platforms: ['web'] }, modules: [box, crate] };`,
  );
  return root;
}

describe('compatible structured AI doors', { timeout: 40_000 }, () => {
  it('retains two exact keys with no_door and the recorded human output', async () => {
    const dir = fixture([
      { name: 'list', mcp: false },
      { name: 'add', mcp: false },
    ]);
    const result = await compatible(dir);
    expect(result.checks.find((c) => c.id === 'doors')).toEqual({
      id: 'doors',
      ok: false,
      problems: ['box.list: no_door', 'box.add: no_door'],
      doorProblems: [
        { key: 'box.list', problem: 'no_door' },
        { key: 'box.add', problem: 'no_door' },
      ],
    });
    expect(compatibilityProblems(result)).toEqual([
      'doors: box.list: no_door',
      'doors: box.add: no_door',
    ]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkCompatible(dir, {});
    expect(log.mock.calls.map(([line]) => line).join('\n')).toBe(
      'contract: passed\ndoors: failed\nboundaries: passed\ndata: not yet\nstrings: passed\ntests: passed',
    );
    expect(error.mock.calls.map(([line]) => line).join('\n')).toBe(
      'doors: box.list: no_door\ndoors: box.add: no_door',
    );
    expect(process.exitCode).toBe(1);
  });

  it('keeps all four existing codes and multiple findings in collector order', async () => {
    const result = await compatible(
      fixture([
        { name: 'missing', description: '', mcp: false },
        { name: 'thin', description: 'Short' },
        { name: 'both', closedBecause: 'Internal only.' },
      ]),
    );
    expect(result.checks.find((c) => c.id === 'doors')?.doorProblems).toEqual([
      { key: 'box.missing', problem: 'no_description' },
      { key: 'box.missing', problem: 'no_door' },
      { key: 'box.thin', problem: 'thin_description' },
      { key: 'box.both', problem: 'both' },
    ]);
  });

  it('keeps candidate punctuation exact while the contract rejects its name', async () => {
    const result = await compatible(fixture([{ name: 'list: no_door', mcp: false }]));
    expect(result.checks.find((c) => c.id === 'doors')?.doorProblems).toEqual([
      { key: 'box.list: no_door', problem: 'no_door' },
    ]);
    expect(result.checks.find((c) => c.id === 'contract')).toMatchObject({ ok: false });
    expect(result.ok).toBe(false);
    expect(compatibilityProblems(result)).toContain('doors: box.list: no_door: no_door');
  });

  it('prints structured candidate JSON with the unchanged failing exit code', () => {
    const child = cli(fixture([{ name: 'list', mcp: false }]));
    expect(child.status).toBe(1);
    expect(child.stderr).toBe('');
    expect(JSON.parse(child.stdout).checks.find((c: { id: string }) => c.id === 'doors')).toEqual({
      id: 'doors',
      ok: false,
      problems: ['box.list: no_door'],
      doorProblems: [{ key: 'box.list', problem: 'no_door' }],
    });
  });

  it('concatenates composed findings without adding another key prefix', async () => {
    const root = composedFixture();
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await checkCompatible(undefined, { json: true }, root);
    const result = JSON.parse(String(output.mock.calls[0]?.[0]));
    expect(result, JSON.stringify(result)).toHaveProperty('checks');
    expect(result, JSON.stringify(result)).toMatchObject({ extraction: { exit: 'ok' } });
    expect(result.checks.find((c: { id: string }) => c.id === 'doors')).toEqual({
      id: 'doors',
      ok: false,
      problems: [
        'box: box.list: no_description',
        'box: box.list: no_door',
        'crate: crate.open: thin_description',
        'crate: crate.open: both',
      ],
      doorProblems: [
        { key: 'box.list', problem: 'no_description' },
        { key: 'box.list', problem: 'no_door' },
        { key: 'crate.open', problem: 'thin_description' },
        { key: 'crate.open', problem: 'both' },
      ],
    });
    expect(process.exitCode).toBe(1);
  });

  it.each([{ routes: [] }, { routes: [{ name: 'list' }] }])(
    'includes an empty array when doors pass (%j)',
    async ({ routes }) => {
      const result = await compatible(fixture(routes));
      expect(result).toMatchObject({ ok: true, complete: false });
      expect(result.checks.find((c) => c.id === 'doors')).toEqual({
        id: 'doors',
        ok: true,
        problems: [],
        doorProblems: [],
      });
      for (const check of result.checks.filter((c) => c.id !== 'doors'))
        expect(check).not.toHaveProperty('doorProblems');
      const child = cli(fixture(routes));
      expect(child.status).toBe(0);
      expect(
        JSON.parse(child.stdout).checks.find((c: { id: string }) => c.id === 'doors')?.doorProblems,
      ).toEqual([]);
    },
  );

  it('omits structured doors when extraction fails and checks are not yet run', async () => {
    const result = await compatible(fixture([], 'process.exit(7);'));
    expect(result).toMatchObject({ ok: false, complete: false, extraction: { exit: 'failed' } });
    expect(result.checks.find((c) => c.id === 'doors')).toEqual({
      id: 'doors',
      ok: false,
      problems: [],
      notYet: true,
    });
    for (const check of result.checks) expect(check).not.toHaveProperty('doorProblems');
  });

  it.each([false, true])(
    'omits aggregate structured doors when extraction fails (all: %s)',
    async (all) => {
      vi.stubEnv('D14_HOST', 'true');
      const root = composedFixture();
      for (const key of all ? ['box', 'crate'] : ['crate']) {
        const file = join(root, 'src', key, 'index.ts');
        writeFixture(
          file,
          `if (!process.env.D14_HOST && ${all ? 'true' : "process.cwd().endsWith('crate')"}) process.exit(7);\n${readFileSync(file, 'utf8')}`,
        );
      }
      const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
      await checkCompatible(undefined, { json: true }, root);
      const result = JSON.parse(String(output.mock.calls[0]?.[0]));
      expect(result, JSON.stringify(result)).toHaveProperty('checks');
      expect(result).toMatchObject({ ok: false, complete: false, extraction: { exit: 'failed' } });
      const doors = result.checks.find((c: { id: string }) => c.id === 'doors');
      expect(doors).toMatchObject({ ok: false, notYet: true });
      expect(doors).not.toHaveProperty('doorProblems');
      expect(doors.problems).toEqual(
        all ? [] : ['box: box.list: no_description', 'box: box.list: no_door'],
      );
      expect(process.exitCode).toBe(1);
    },
  );
});
