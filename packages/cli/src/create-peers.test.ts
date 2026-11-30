import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create, writeNpmrc } from './commands/create.ts';

const dirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('ape create: peers are supplied by the product', () => {
  it.each([{}, { example: true }, { extension: true }, { standalone: true }])(
    'disables peer auto-installation from a checkout with %j',
    async (options) => {
      const dir = await mkdtemp(join(tmpdir(), 'ape-create-peers-'));
      dirs.push(dir);
      vi.spyOn(process, 'cwd').mockReturnValue(dir);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      await create('demo', { here: true, ...options });
      expect(await readFile(join(dir, '.npmrc'), 'utf8')).toBe('auto-install-peers=false\n');
    },
    20_000,
  );

  it.each([
    ['@buffcore:registry=https://npm.example.com/buffcore/\n', undefined],
    [null, '@buffcore:registry=https://npm.example.com/buffcore/\nsave-exact=true'],
    [null, '@buffcore:registry=https://npm.example.com/buffcore/\nauto-install-peers = true\n'],
  ])(
    'keeps registry and other settings while disabling peers (%s, %s)',
    async (registry, existing) => {
      const dir = await mkdtemp(join(tmpdir(), 'ape-create-peers-'));
      dirs.push(dir);
      const file = join(dir, '.npmrc');
      if (existing !== undefined) await writeFile(file, existing);
      expect(await writeNpmrc(dir, registry)).toBe(true);
      const content = await readFile(file, 'utf8');
      expect(content).toContain('@buffcore:registry=https://npm.example.com/buffcore/\n');
      expect(content).toMatch(/^auto-install-peers=false$/m);
      expect(content).not.toContain('auto-install-peers = true');
      if (existing?.includes('save-exact=true')) expect(content).toContain('save-exact=true\n');
      expect(await writeNpmrc(dir, 'https://other.example.com/')).toBe(false);
      expect(await readFile(file, 'utf8')).toBe(content);
    },
  );
});
