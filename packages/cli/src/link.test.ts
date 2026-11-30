import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { link } from './commands/link.ts';

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawnSync: vi.fn(() => ({ status: 0 })),
}));
const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-link-'));
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  if (!sandbox.startsWith(`${resolve(tmpdir())}${sep}`))
    throw new Error('outside temporary directory');
  await rm(sandbox, { recursive: true, force: true });
});

async function fixture() {
  const base = await mkdtemp(join(sandbox, 'product-'));
  const product = join(base, 'product');
  const core = join(base, 'BuffCore');
  await mkdir(product);
  await mkdir(join(core, 'packages/server'), { recursive: true });
  await writeFile(join(core, 'packages/server/package.json'), '{"name":"@buffcore/server"}');
  await writeFile(join(product, 'package.json'), '{"name":"product"}');
  await writeFile(join(product, 'pnpm-workspace.yaml'), 'packages: []\n');
  vi.spyOn(process, 'cwd').mockReturnValue(product);
  vi.stubEnv('APE_BUFFCORE_PATH', core);
  return { product, log: vi.spyOn(console, 'log').mockImplementation(() => {}) };
}

it.each([
  [
    'en_US.UTF-8',
    'Use a separate BuffCore checkout or worktree, never the one being edited: linked product commands can change its packages.',
  ],
  [
    'es_ES.UTF-8',
    'Usa un checkout o un worktree separado de BuffCore, nunca el que estás editando: los comandos del producto enlazado pueden cambiar sus paquetes.',
  ],
])('recommends a separate checkout after a successful link in %s', async (locale, sentence) => {
  const { product, log } = await fixture();
  vi.stubEnv('LC_ALL', locale);
  await link();
  expect(spawnSync).toHaveBeenCalledExactlyOnceWith('pnpm install', {
    cwd: product,
    stdio: 'inherit',
    shell: true,
  });
  expect(log.mock.calls.at(-1)).toEqual([sentence]);
  expect(log.mock.calls.filter(([line]) => line === sentence)).toHaveLength(1);
  expect(JSON.parse(await readFile(join(product, 'package.json'), 'utf8')).pnpm.overrides).toEqual({
    '@buffcore/server': 'link:../BuffCore/packages/server',
  });
});

it('does not print the recommendation after a failed link install', async () => {
  const { log } = await fixture();
  vi.mocked(spawnSync).mockReturnValueOnce({ status: 1 } as ReturnType<typeof spawnSync>);
  await expect(link()).rejects.toThrow('pnpm install failed');
  expect(log).not.toHaveBeenCalled();
});
