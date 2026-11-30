import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';
import { createTranslator } from './commands/create-steps.ts';
import { filesUnder } from './commands/inventory-files.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const dirs: string[] = [];
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-standalone-'));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  // These generated projects have no node_modules or pnpm links.
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function made(options = {}) {
  const dir = folder();
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await create('demo', { here: true, ...options });
  return dir;
}

describe('ape create --standalone', () => {
  it('implies --extension and writes a shell with only BuffCore and the same extension', async () => {
    const dir = await made({ standalone: true });
    expect(read(dir, 'packages/demo/src/server.ts')).toContain("key: 'demo'");
    expect(read(dir, 'apps/admin/src/main.tsx')).toContain("home: 'demo'");
    expect(read(dir, 'buffcore.config.ts')).toContain("name: 'demo'");
    expect(read(dir, 'buffcore.config.ts')).toContain("package: 'demo-extension'");
    expect(read(dir, 'apps/api/src/app.ts')).toContain(
      'modules: [...buffcoreModules(product, {}), ...extensions]',
    );
    expect(read(dir, 'apps/api/src/app.ts')).not.toContain('own modules');
    expect(filesUnder(join(dir, 'apps/api/src')).some((file) => file.startsWith('modules/'))).toBe(
      false,
    );
    expect(read(dir, 'apps/app/src/app/index.tsx')).toBe(
      read(join(repo, 'packages/cli/templates/product'), 'apps/app/src/app/index.tsx'),
    );
    expect(read(dir, 'README.md')).toContain(
      'After its screen is approved and wired, point apps/app/src/app/index.tsx',
    );
    const regular = await made({ extension: true });
    for (const file of filesUnder(join(dir, 'packages/demo')))
      expect(read(dir, `packages/demo/${file}`), file).toBe(read(regular, `packages/demo/${file}`));
    expect(read(regular, 'apps/admin/src/main.tsx')).not.toContain('home:');
    expect(read(regular, 'README.md')).not.toContain('point apps/app/src/app/index.tsx');
  });

  it.each([false, true])(
    'refuses --example before writing, explicit --extension=%s',
    async (extension) => {
      const dir = await made({ standalone: true, example: true, extension, json: true });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0]))).toMatchObject({
        created: null,
        error: expect.stringContaining('only BuffCore and the extension'),
      });
      expect(filesUnder(dir)).toEqual([]);
    },
  );

  it('uses the extension key and existing-product refusals before writing', async () => {
    const dir = folder();
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    await expect(create('two-words', { standalone: true, here: true })).rejects.toThrow(
      'extension key',
    );
    expect(filesUnder(dir)).toEqual([]);
    writeFileSync(join(dir, 'buffcore.config.ts'), '// existing product\n');
    await expect(create('demo', { standalone: true, here: true })).rejects.toThrow(
      'new buffcore.config.ts',
    );
    expect(filesUnder(dir)).toEqual(['buffcore.config.ts']);
  });

  it('exposes the flag through the CLI and JSON, with translated help and refusals', () => {
    const dir = folder();
    const bin = join(repo, 'packages/cli/bin/ape.mjs');
    const run = (args: string[]) =>
      spawnSync(process.execPath, [bin, 'create', ...args], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 30_000,
      });
    const help = run(['--help']);
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain('--standalone');
    const refused = run(['demo', '--standalone', '--example', '--json']);
    expect(refused.status).toBe(1);
    expect(JSON.parse(refused.stdout).error).toContain('only BuffCore and the extension');
    expect(existsSync(join(dir, 'demo'))).toBe(false);
    const result = run(['demo', '--standalone', '--json']);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).extension).toEqual({
      key: 'demo',
      package: 'demo-extension',
      path: 'packages/demo',
    });
    for (const key of [
      'create.standaloneFlag',
      'create.standaloneExample',
      'create.standaloneHome',
    ]) {
      expect(createTranslator.t('es', key)).toContain('extensión');
      expect(createTranslator.t('es', key)).not.toBe(createTranslator.t('en', key));
    }
  }, 30_000);
});
