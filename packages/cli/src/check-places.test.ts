import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addCheckCommand } from './commands/check.ts';
import { checkBoundaries } from './commands/check-boundaries.ts';
import { checkPlaces, placesProblems } from './commands/check-places.ts';
import { checkCompatible } from './commands/compatible.ts';
import { approvePlaces } from './commands/extension/places-approval.ts';
import { LINT_CHECKS } from './commands/lint.ts';
import { cleanup, config, grant, product, put } from './test/places-fixture.ts';

const previousExit = process.exitCode;
beforeEach(() => {
  process.exitCode = 0;
  vi.stubEnv('LC_ALL', 'en');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = previousExit;
});
function composition(root: string) {
  put(
    root,
    'node_modules/@buffcore/modules/package.json',
    JSON.stringify({ name: '@buffcore/modules', type: 'module', exports: { '.': './index.js' } }),
  );
  put(
    root,
    'node_modules/@buffcore/modules/index.js',
    'const defineModule = (m) => m; export default defineModule({ key: "core", description: "Core dependency" });',
  );
  put(
    root,
    'src/app.ts',
    `import core from '../node_modules/@buffcore/modules/index.js';
    export default { product: { name: 'fixture', buffcore: '0.8.11', features: [], locales: ['en', 'es'] }, modules: [core] };`,
  );
}

describe('ape check places and the existing product checks', () => {
  it('has no work for a product without places', async () => {
    const root = product({ a: grant() });
    expect(await placesProblems(root)).toEqual([]);
    await checkPlaces(root);
    expect(process.exitCode).toBe(0);
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });
  it('fails with each pair and the fixing command, then passes once approved', async () => {
    const root = product({ a: grant('x.example'), b: grant('x.example') });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkPlaces(root);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls.flat().join('\n')).toMatch(
      /a sends.*x.example.*ape extension approve-places/,
    );
    expect(error.mock.calls.flat().join('\n')).toMatch(
      /b sends.*x.example.*ape extension approve-places/,
    );
    await approvePlaces(root, 'person@example.test');
    process.exitCode = 0;
    error.mockClear();
    await checkPlaces(root);
    expect(process.exitCode).toBe(0);
    expect(error).not.toHaveBeenCalled();
  });
  it('fails closed on corrupt records and removed extensions no longer need approval', async () => {
    const root = product();
    put(root, 'plan/places.json', '{');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkPlaces(root);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls.flat().join('\n')).toContain('plan/places.json');
    put(root, 'plan/places.json', '{"approvals":[]}');
    config(root, {});
    expect(await placesProblems(root)).toEqual([]);
  });
  it('registers alongside boundaries, and existing product lint/deploy checks refuse missing places', async () => {
    const cli = new Command();
    addCheckCommand(cli);
    expect(cli.commands.find((c) => c.name() === 'check')?.commands.map((c) => c.name())).toEqual(
      expect.arrayContaining(['places', 'boundaries']),
    );
    const root = product();
    composition(root);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkBoundaries(root);
    expect(process.exitCode).toBe(1);
    await approvePlaces(root, 'person@example.test');
    process.exitCode = 0;
    await checkBoundaries(root);
    expect(process.exitCode).toBe(0);
    const template = readFileSync(
      new URL('../templates/product/package.json', import.meta.url),
      'utf8',
    );
    expect(JSON.parse(template).scripts.lint).toContain('ape lint');
    expect(LINT_CHECKS.map((check) => check.name)).toContain('ape check boundaries');
    expect(JSON.parse(template).scripts.verify).toContain('pnpm lint');
    expect(JSON.parse(template).scripts.check).toContain('pnpm lint');
    expect(
      readFileSync(
        new URL('../templates/product/.github/workflows/ci.yml', import.meta.url),
        'utf8',
      ),
    ).toContain('pnpm check');
    expect(
      readFileSync(new URL('./commands/server/deploy-chain.ts', import.meta.url), 'utf8'),
    ).toContain("'pnpm lint'");
  });
  it('runs places in product compatibility even when all composed packages are skipped dependencies', async () => {
    const root = product();
    composition(root);
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await checkCompatible(undefined, { json: true }, root);
    expect(process.exitCode).toBe(1);
    let result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(result.checks).toContainEqual({
      id: 'places',
      ok: false,
      problems: [expect.stringContaining('ape extension approve-places')],
    });
    await approvePlaces(root, 'person@example.test');
    await checkCompatible(undefined, { json: true }, root);
    expect(process.exitCode).toBe(0);
    result = JSON.parse(String(output.mock.calls.at(-1)?.[0]));
    expect(result.checks).toContainEqual({ id: 'places', ok: true, problems: [] });
  });
});
