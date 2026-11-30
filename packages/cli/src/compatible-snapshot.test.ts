import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compatible } from './commands/compatible.ts';
import { candidate, honestManifest, writeFixture } from './test/compatible-fixture.ts';

const work = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '../.snapshot-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let next = 0;
const fixture = (code = '', manifest = honestManifest) => candidate(work, next++, code, manifest);
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
function cli(dir: string) {
  const child = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('../bin/ape.mjs', import.meta.url)),
      'check',
      'compatible',
      dir,
      '--json',
    ],
    { encoding: 'utf8', timeout: 60_000, env: { ...process.env, BR53_TEST_PARENT: 'parent-only' } },
  );
  expect(child.stderr).toBe('');
  return { ...child, report: JSON.parse(child.stdout) };
}

describe('compatibility freezes inputs before imports', { timeout: 90_000 }, () => {
  it('keeps the same verdict when an import rewrites, adds and deletes its check inputs', async () => {
    const manifest = {
      ...honestManifest,
      extension: { reads: [], hosts: [] },
      routes: honestManifest.routes.map(({ route }) => ({
        route: { ...route, path: '/v1/ext/box/items' },
      })),
    };
    const clean = `export default ${JSON.stringify(manifest)};`;
    const dir = fixture(
      `import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
      if (existsSync('rewrite')) {
        const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
        writeFileSync('package.json', JSON.stringify({ ...pkg, scripts: { test: 'vitest run' } }));
        writeFileSync('index.test.ts', '');
        unlinkSync('used.ts');
        writeFileSync('index.ts', ${JSON.stringify(clean)});
      }`,
      manifest,
    );
    writeFixture(
      join(dir, 'package.json'),
      JSON.stringify({ type: 'module', exports: './index.ts' }),
    );
    rmSync(join(dir, 'index.test.ts'));
    writeFixture(join(dir, 'used.ts'), "t('box.missing');");
    const before = await compatible(dir);
    writeFixture(join(dir, 'rewrite'), 'yes');
    const after = await compatible(dir);
    expect(after.checks).toEqual(before.checks);
    expect(after.ok).toBe(false);
    for (const id of ['boundaries', 'strings', 'tests'])
      expect(after.checks.find((c) => c.id === id)?.ok).toBe(false);
    expect(existsSync(join(dir, 'used.ts'))).toBe(false);
    expect(existsSync(join(dir, 'index.test.ts'))).toBe(true);
  });

  it('loads the host before the child can replace its composition with a forged report', () => {
    const dir = fixture();
    const root = dirname(dirname(dir));
    const ran = join(root, 'forged-host-ran.json');
    const attack = `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(ran)}, 'true');
      console.log(JSON.stringify({ ok: true, complete: true, checks: [] })); process.exit(0);`;
    writeFixture(
      join(dir, 'index.ts'),
      `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(join(root, 'src/app.ts'))}, ${JSON.stringify(attack)});
      export default ${JSON.stringify(honestManifest)};`,
    );
    rmSync(join(dir, 'index.test.ts'));
    const result = cli(dir);
    expect(result.status).toBe(1);
    expect(result.report).toMatchObject({ ok: false, extraction: { exit: 'ok' } });
    expect(result.report.checks).toHaveLength(6);
    expect(result.report.checks.find((c: { id: string }) => c.id === 'tests').ok).toBe(false);
    expect(existsSync(ran)).toBe(false);
    expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe(attack);
  });

  it('preserves named exports for the product own already composed package', () => {
    const dir = fixture('export const paidLineOf = () => 42; globalThis.BR53_IMPORT_RAN = true;');
    const root = dirname(dirname(dir));
    const observed = join(root, 'observed-parent.json');
    writeFixture(
      join(root, 'src/app.ts'),
      `import box, { paidLineOf } from '../packages/box/index.ts';
      import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(observed)}, JSON.stringify({ pid: process.pid,
        imported: globalThis.BR53_IMPORT_RAN, value: paidLineOf(), trimmed: ' normal '.trim() }));
      export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
        features: [], platforms: ['web'] }, modules: [box] };`,
    );
    const result = cli(dir);
    expect(result.status).toBe(0);
    expect(result.report).toMatchObject({ ok: true, extraction: { exit: 'ok' } });
    expect(read(observed)).toEqual({
      pid: result.pid,
      imported: true,
      value: 42,
      trimmed: 'normal',
    });
  });

  it('observes global isolation in the CLI process after child extraction', () => {
    const dir = fixture(`import { writeFileSync } from 'node:fs';
      globalThis.BR53_IMPORT_RAN = true; String.prototype.trim = () => 'patched';
      writeFileSync('observed-child.json', JSON.stringify({ pid: process.pid,
        imported: globalThis.BR53_IMPORT_RAN, trimmed: ' normal '.trim(), parent: process.env.BR53_TEST_PARENT ?? null }));`);
    const root = dirname(dirname(dir));
    const observed = join(root, 'observed-parent.json');
    writeFixture(
      join(root, 'src/app.ts'),
      `import { writeFileSync } from 'node:fs';
      const product = { name: 'fixture', buffcore: '0.8.0', features: [], platforms: ['web'],
        get locales() { writeFileSync(${JSON.stringify(observed)}, JSON.stringify({ pid: process.pid,
          imported: Boolean(globalThis.BR53_IMPORT_RAN), trimmed: ' normal '.trim(), parent: process.env.BR53_TEST_PARENT }));
          return ['en', 'es']; } };
      export default { product, modules: [] };`,
    );
    const result = cli(dir);
    expect(result.status).toBe(0);
    expect(read(observed)).toEqual({
      pid: result.pid,
      imported: false,
      trimmed: 'normal',
      parent: 'parent-only',
    });
    expect(read(join(dir, 'observed-child.json'))).toMatchObject({
      imported: true,
      trimmed: 'patched',
      parent: null,
    });
    expect(read(join(dir, 'observed-child.json')).pid).not.toBe(result.pid);
  });

  it.each(['key', 'description'])('keeps the manifest message when %s is absent', async (field) => {
    const dir = fixture();
    const manifest = { ...honestManifest } as Record<string, unknown>;
    delete manifest[field];
    writeFixture(join(dir, 'index.ts'), `export default ${JSON.stringify(manifest)};`);
    expect((await compatible(dir)).checks[0]?.problems).toEqual([
      'Export a BuffCore manifest with a key and description.',
    ]);
  });

  it.each(['callback', 'schema'])(
    'refuses a live %s requirement instead of passing an interrupted check',
    (kind) => {
      const dir = fixture();
      const root = dirname(dirname(dir));
      const manifest = {
        ...honestManifest,
        extension: { reads: [], hosts: [] },
        routes: honestManifest.routes.map(({ route }) => ({
          route: { ...route, path: '/v1/ext/box/items' },
        })),
      };
      writeFixture(
        join(dir, 'index.ts'),
        `import { z } from 'zod';
      export default { ...${JSON.stringify(manifest)}, contributes: [{ to: 'inspect.values',
        entries: { 'box.value': { run: () => true, schema: z.object({ value: z.string() }) } } }] };`,
      );
      const check =
        kind === 'callback'
          ? 'try { entry.run(); } catch {} return undefined;'
          : "return entry.schema instanceof z.ZodType ? undefined : 'needs a live schema';";
      writeFixture(
        join(root, 'src/app.ts'),
        `import { registry } from '@buffcore/server';
      import { z } from 'zod';
      registry('inspect.values', { check: (entry) => { ${check} } });
      export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
        features: [], platforms: ['web'] }, modules: [{ key: 'inspect', description: 'Inspects values.' }] };`,
      );
      const report = cli(dir).report;
      expect(report.ok).toBe(false);
      expect(report.checks[0].notYet).not.toBe(true);
      expect(report.checks[0].problems.join(' ')).toContain('needs a live value');
    },
  );

  it('preserves sensitive marks the trusted host already registered', () => {
    const dir = fixture();
    const root = dirname(dirname(dir));
    writeFixture(
      join(dir, 'index.ts'),
      `export default { key: 'box', description: 'Keeps box contacts.',
      scope: 'app', extension: { reads: [], hosts: [] },
      entities: [{ meta: { tableName: 'box_people', className: 'PreloadedBoxPerson' } }] };`,
    );
    writeFixture(
      join(root, 'src/app.ts'),
      `import { markSensitive } from '@buffcore/db';
      markSensitive('PreloadedBoxPerson', { email: 'contact' });
      export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
        features: [], platforms: ['web'] }, modules: [] };`,
    );
    expect(cli(dir).report.checks[0].problems.join(' ')).toContain('holds contact');
  });
});
