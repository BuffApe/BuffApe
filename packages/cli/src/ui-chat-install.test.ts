import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  INSTALL_ARGS,
  reasonOf,
  storeInstall,
  WorktreeInstallError,
} from './commands/ui/chat/install.ts';

const win = process.platform === 'win32';
const system = win ? join(process.env.SYSTEMROOT ?? 'C:\\Windows', 'System32') : '/usr/bin:/bin';
let sandbox: string;
let root: string;
let tree: string;

beforeAll(async () => {
  sandbox = await mkdtemp(join(tmpdir(), 'ape-install-'));
  root = join(sandbox, 'product');
  tree = join(root, '.ape', 'worktrees', 'C-001');
  await mkdir(tree, { recursive: true });
  await writeFile(join(root, '.env'), 'PRODUCT_SECRET=from-the-product\n');
});
afterAll(() => rm(sandbox, { recursive: true, force: true }));

/** A pnpm in `dir`: `body.win` as a .cmd on Windows, `body.sh` as a shell script elsewhere. */
async function pnpm(dir: string, body: { win: string; sh: string }): Promise<string> {
  await mkdir(dir, { recursive: true });
  if (win) await writeFile(join(dir, 'pnpm.cmd'), `@echo off\r\n${body.win}\r\n`);
  else {
    await writeFile(join(dir, 'pnpm'), `#!/bin/sh\n${body.sh}\n`);
    await chmod(join(dir, 'pnpm'), 0o755);
  }
  return dir;
}

const source = (...path: string[]): NodeJS.ProcessEnv => ({
  PATH: [...path, system].join(delimiter),
  SYSTEMROOT: process.env.SYSTEMROOT,
  PRODUCT_SECRET: 'from-the-product',
  APE_TOKEN: 'studio-token',
  NODE_OPTIONS: '--require ./planted.cjs',
});
const writes = (word: string) => ({
  win: `>got.txt echo ${word} %*\r\n>>got.txt echo [%PRODUCT_SECRET%][%APE_TOKEN%][%NODE_OPTIONS%][%COREPACK_ENABLE_NETWORK%]`,
  sh: `echo "${word} $*" > got.txt\necho "[$PRODUCT_SECRET][$APE_TOKEN][$NODE_OPTIONS][$COREPACK_ENABLE_NETWORK]" >> got.txt`,
});
const slow = { win: 'ping -n 30 127.0.0.1 >nul', sh: 'sleep 30' };
// A tree left running holds its pipes for the full 30 s, so ending sooner is what these tests
// need, with no clock reading: a leftover grandchild fails them at this test timeout.
const ENDS_BEFORE_SLOW = 20_000;

describe('a worktree install from the store', () => {
  it('runs pnpm from outside the product with fixed words and a turn’s environment', async () => {
    const outside = await pnpm(join(sandbox, 'bin'), writes('outside'));
    // A pnpm planted in the product, on PATH or in the worktree itself, never runs.
    await pnpm(root, writes('planted'));
    await pnpm(tree, writes('planted'));
    await storeInstall(root, source(root, outside))(tree);
    const [args, env] = (await readFile(join(tree, 'got.txt'), 'utf8'))
      .split(/\r?\n/)
      .map((line) => line.trim());
    expect(args).toBe(`outside ${INSTALL_ARGS.join(' ')}`);
    expect(INSTALL_ARGS).toEqual([
      'install',
      '--offline',
      '--frozen-lockfile',
      '--ignore-scripts',
      '--ignore-pnpmfile',
    ]);
    expect(env).toBe('[][][][0]');
  });

  it('fails with pnpm’s own error line, without a URL’s credentials', async () => {
    const bin = await pnpm(join(sandbox, 'failing'), {
      win: 'echo  ERR_PNPM_NO_OFFLINE_TARBALL  A package is missing https://ci:pw@registry.example.invalid/x.tgz 1>&2\r\nexit /b 1',
      sh: 'echo " ERR_PNPM_NO_OFFLINE_TARBALL  A package is missing https://ci:pw@registry.example.invalid/x.tgz" >&2\nexit 1',
    });
    const failed = storeInstall(root, source(bin))(tree);
    await expect(failed).rejects.toBeInstanceOf(WorktreeInstallError);
    await expect(failed).rejects.toMatchObject({
      key: 'chat.install',
      reason:
        'ERR_PNPM_NO_OFFLINE_TARBALL  A package is missing https://registry.example.invalid/x.tgz',
    });
  });

  it(
    'ends the whole tree when it takes too long',
    async () => {
      const bin = await pnpm(join(sandbox, 'slow'), slow);
      await expect(storeInstall(root, source(bin), 300)(tree)).rejects.toMatchObject({
        key: 'chat.installSlow',
      });
      // The pipes close only once the grandchild that holds them is gone too.
    },
    ENDS_BEFORE_SLOW,
  );

  it(
    'ends the whole tree when the turn is stopped',
    async () => {
      const bin = await pnpm(join(sandbox, 'stopped'), slow);
      const stop = new AbortController();
      const running = storeInstall(root, source(bin))(tree, stop.signal);
      setTimeout(() => stop.abort(), 300);
      await expect(running).rejects.toBeInstanceOf(WorktreeInstallError);
    },
    ENDS_BEFORE_SLOW,
  );

  it('says plainly when this computer has no pnpm outside the product', async () => {
    await mkdir(join(sandbox, 'empty'), { recursive: true });
    await expect(storeInstall(root, source(join(sandbox, 'empty')))(tree)).rejects.toMatchObject({
      key: 'chat.installPnpm',
    });
  });
});

describe('why an install failed', () => {
  it('is one clean line: no colors, control or bidi characters, or a URL’s credentials', () => {
    expect(
      reasonOf(
        'Progress: resolved 1\n \u001b[31mERR_PNPM_NO_OFFLINE_TARBALL\u001b[0m\u202e  missing https://ci:secret@registry.example.invalid/x.tgz\nmore',
      ),
    ).toBe('ERR_PNPM_NO_OFFLINE_TARBALL  missing https://registry.example.invalid/x.tgz');
    expect(reasonOf('only a last line.\n\n')).toBe('only a last line');
    expect(reasonOf(`ERROR ${'x'.repeat(400)}`)).toHaveLength(300);
  });
});
