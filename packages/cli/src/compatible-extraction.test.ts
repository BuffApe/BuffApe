import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { checkCompatible, compatible, requireCompatible } from './commands/compatible.ts';
import { canonical } from './commands/compatible-data.ts';
import { candidate, honestManifest, writeFixture } from './test/compatible-fixture.ts';

const work = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '../.extraction-'));
let next = 0;
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = 0;
});
const fixture = (code = '', manifest = honestManifest) => candidate(work, next++, code, manifest);

describe('the parent owns the compatibility report', { timeout: 30_000 }, () => {
  it('discards a forged stdout report and a clean exit without data', async () => {
    const dir = fixture(
      `console.log(JSON.stringify({ ok: true, complete: true, checks: [] })); process.exit(0);`,
    );
    const child = spawnSync(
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
    expect(child.status).toBe(1);
    expect(child.stderr).toBe('');
    expect(JSON.parse(child.stdout)).toMatchObject({
      ok: false,
      extraction: { exit: 'failed', code: 0, signal: null, sha256: null },
    });
    expect(JSON.parse(child.stdout).checks).toContainEqual(
      expect.objectContaining({
        id: 'contract',
        ok: false,
        problems: [expect.stringContaining('extraction failed')],
      }),
    );
  }, 40_000);

  it.each([
    ['throws', "throw new Error('candidate failure');"],
    ['exits nonzero', 'process.exit(7);'],
    ['never sends', 'process.exit(0);'],
    [
      'sends twice',
      "import { writeSync } from 'node:fs'; writeSync(3, '{}\\n{}\\n'); process.exit(0);",
    ],
    [
      'sends malformed data',
      "import { writeSync } from 'node:fs'; writeSync(3, JSON.stringify({manifest: {key: 4}, catalogs: []})+'\\n'); process.exit(0);",
    ],
    [
      'sends malformed JSON',
      "import { writeSync } from 'node:fs'; writeSync(3, '{broken\\n'); process.exit(0);",
    ],
    [
      'exceeds the cap',
      "import { writeSync } from 'node:fs'; writeSync(3, 'x'.repeat(2*1024*1024)); process.exit(0);",
    ],
    ['exits nonzero after sending', 'process.exitCode = 7;'],
    [
      'sends twice after extraction',
      "import { writeSync } from 'node:fs'; setTimeout(() => writeSync(3, '{}\\n'), 20);",
    ],
  ])('refuses a candidate that %s', async (_name, code) => {
    const result = await compatible(fixture(code));
    expect(result).toMatchObject({
      ok: false,
      complete: false,
      extraction: { exit: 'failed', sha256: null },
    });
    expect(result.checks[0]).toMatchObject({
      id: 'contract',
      ok: false,
      problems: [expect.any(String)],
    });
  });

  it('kills a hanging candidate after the production time limit', async () => {
    // Intl's declarations spell the native format getter as a method.
    const prototype = Intl.NumberFormat.prototype as unknown as { format: unknown };
    vi.spyOn(prototype, 'format', 'get').mockReturnValue(() => 'formatted limit');
    const result = await compatible(
      fixture('setInterval(() => {}, 1000); await new Promise(() => {});'),
    );
    expect(result).toMatchObject({ ok: false, extraction: { exit: 'timeout', sha256: null } });
    expect(result.checks[0]?.problems.join(' ')).toContain('formatted limit seconds');
  }, 40_000);

  it('does not allow import-time global patches to hide failing doors or tests', async () => {
    const manifest = {
      ...honestManifest,
      routes: [
        {
          route: { method: 'GET', path: '/v1/boxes', name: 'list', description: 'bad', mcp: false },
        },
      ],
    };
    const dir = fixture(
      "String.prototype.trim = () => 'A sufficiently long fake description that hides missing text.';",
      manifest,
    );
    rmSync(join(dir, 'index.test.ts'));
    const result = await compatible(dir);
    expect(result.extraction?.exit).toBe('ok');
    expect(result.ok).toBe(false);
    expect(result.checks.find((c) => c.id === 'doors')?.problems).toEqual([
      'box.list: thin_description',
      'box.list: no_door',
    ]);
    expect(result.checks.find((c) => c.id === 'tests')?.ok).toBe(false);
    expect(' bad '.trim()).toBe('bad');
  });

  it('does not inherit secrets or Node startup options and uses the candidate directory', async () => {
    vi.stubEnv('BR53_FAKE_SECRET', 'fake-secret-do-not-inherit');
    vi.stubEnv('NODE_OPTIONS', '--this-must-not-be-inherited');
    const dir =
      fixture(`if (process.env.BR53_FAKE_SECRET || process.env.NODE_OPTIONS) throw new Error('secret leaked');
      if (Object.keys(process.env).some(k => !['PATH','SYSTEMROOT'].includes(k.toUpperCase()))) throw new Error('extra env');
      if (!process.cwd().endsWith('box')) throw new Error('wrong cwd');`);
    expect((await compatible(dir)).extraction?.exit).toBe('ok');
  });

  it('hashes the canonical data, stably across runs and property order, changing with declarations', async () => {
    const dir = fixture();
    const first = await compatible(dir);
    expect(first.ok).toBe(true);
    expect(first.extraction?.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect((await compatible(dir)).extraction?.sha256).toBe(first.extraction?.sha256);
    writeFixture(
      join(dir, 'index.ts'),
      `export default ${JSON.stringify(Object.fromEntries(Object.entries(honestManifest).reverse()))};`,
    );
    expect((await compatible(dir)).extraction?.sha256).toBe(first.extraction?.sha256);
    writeFixture(
      join(dir, 'index.ts'),
      `export default ${JSON.stringify({ ...honestManifest, description: 'Changed declared behavior.' })};`,
    );
    expect((await compatible(dir)).extraction?.sha256).not.toBe(first.extraction?.sha256);
    expect(canonical({ z: [{ b: 2, a: 1 }], a: 0 })).toBe('{"a":0,"z":[{"a":1,"b":2}]}');
  });

  it('does not import own or dependency catalogs in the parent', async () => {
    const dir = fixture();
    writeFixture(
      join(dir, 'package.json'),
      JSON.stringify({
        type: 'module',
        exports: './index.ts',
        dependencies: { 'copy-kit': '1' },
        scripts: { test: 'vitest run' },
      }),
    );
    writeFixture(
      join(dir, 'screen.en.ts'),
      "String.prototype.trim = () => 'patched';\nexport const en = {\n 'box.screen': 'Screen'\n};",
    );
    writeFixture(join(dir, 'screen.es.json'), '{"box.screen":"Pantalla"}');
    writeFixture(join(dir, 'use.ts'), "t('kit.copy');");
    const dep = join(dir, 'node_modules', 'copy-kit');
    writeFixture(
      join(dep, 'package.json'),
      '{"name":"copy-kit","type":"module","exports":"./src/en.ts"}',
    );
    writeFixture(
      join(dep, 'src', 'en.ts'),
      "String.prototype.trim = () => 'patched';\nexport const en = {\n 'kit.copy': 'Copy'\n};",
    );
    writeFixture(join(dep, 'src', 'es.json'), '{"kit.copy":"Copiar"}');
    const result = await compatible(dir);
    expect(result.extraction?.exit).toBe('ok');
    expect(result.checks.find((c) => c.id === 'strings')?.problems).toEqual([]);
    expect(' normal '.trim()).toBe('normal');
  });

  it('keeps unresolved live settings honest and refuses extraction failures in add preflight and text', async () => {
    const dir = fixture();
    writeFixture(
      join(dir, 'index.ts'),
      `export default { ...${JSON.stringify(honestManifest)}, settings: { shape: { count: {} }, safeParse() { throw new Error('Must not run'); } } };`,
    );
    expect((await compatible(dir)).checks[0]).toMatchObject({
      id: 'contract',
      ok: false,
      notYet: true,
    });
    const bad = fixture('process.exit(9);');
    await expect(requireCompatible(bad)).rejects.toThrow('contract:');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkCompatible(bad, {});
    expect(process.exitCode).toBe(1);
    expect(log).toHaveBeenCalledWith('contract: failed');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('extraction failed'));
  });
});
