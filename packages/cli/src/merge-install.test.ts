import { execFile, execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { failedChecks, failureText } from './commands/change-merge-failure.ts';
import { INSTALL_LIMIT, installMerged } from './commands/merge-install.ts';
import { linkMainPackages } from './commands/merge-install-links.ts';
import { patchSafe } from './commands/merge-install-patches.ts';
import { installPlan } from './commands/merge-install-rules.ts';
import { NPMRC_KEYS } from './commands/merge-install-settings.ts';
import { emptyCheckout, removeLinks } from './commands/remove-links.ts';
import { INSTALL_ARGS } from './commands/ui/chat/install.ts';

const run = promisify(execFile);
const win = process.platform === 'win32';
const NL = '\n';
/** The folder as the fake pnpm echoes it: through cmd it arrives quoted. */
const dirWord = (dir: string) => (win ? `"${dir}"` : dir);
const sandboxes: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const mergeGit = async (cwd: string, args: string[]) =>
  (await run('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
const write = (root: string, name: string, text: string) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const lock = (deps: Record<string, string> = {}) =>
  [
    "lockfileVersion: '9.0'",
    '',
    'importers:',
    '',
    `  .:${Object.keys(deps).length ? '' : ' {}'}`,
    ...(Object.keys(deps).length ? ['    dependencies:'] : []),
    ...Object.entries(deps).flatMap(([name, spec]) => [
      `      '${name}':`,
      `        specifier: ${spec}`,
      `        version: ${spec}`,
    ]),
    '',
  ].join(NL);

/**
 * A repository whose main commit has `pnpm-lock.yaml` and a later commit (checked out) changes it
 * by `files`: the merged commit, with main's commit as `before`.
 */
function repo(files: Record<string, string>, base: Record<string, string> = {}) {
  const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-sp41-'));
  sandboxes.push(sandbox);
  const root = join(sandbox, 'repo');
  mkdirSync(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.autocrlf', 'false');
  const first = { '.gitignore': `node_modules/${NL}`, 'package.json': '{"name":"p"}', ...base };
  for (const [name, text] of Object.entries({ 'pnpm-lock.yaml': lock(), ...first }))
    write(root, name, text);
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'main');
  const before = git(root, 'rev-parse', 'HEAD');
  for (const [name, text] of Object.entries(files)) write(root, name, text);
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '--allow-empty', '-m', 'merged');
  return { sandbox, root, before };
}

/** A pnpm outside the product that writes its words and its workspace folder to `log`. */
function fakePnpm(sandbox: string, body: { win: string; sh: string } = { win: '', sh: '' }) {
  const bin = join(sandbox, 'bin');
  const log = join(sandbox, 'pnpm.log');
  mkdirSync(bin, { recursive: true });
  if (win)
    writeFileSync(
      join(bin, 'pnpm.cmd'),
      `@echo off\r\n>"%SP41_LOG%" echo %*\r\n>>"%SP41_LOG%" echo [%NPM_CONFIG_WORKSPACE_DIR%]\r\n${body.win}\r\n`,
    );
  else {
    writeFileSync(
      join(bin, 'pnpm'),
      `#!/bin/sh\necho "$*" > "$SP41_LOG"\necho "[$NPM_CONFIG_WORKSPACE_DIR]" >> "$SP41_LOG"\n${body.sh}\n`,
    );
    chmodSync(join(bin, 'pnpm'), 0o755);
  }
  const system = win ? join(process.env.SYSTEMROOT ?? 'C:\\Windows', 'System32') : '/usr/bin:/bin';
  const source = {
    PATH: [bin, system].join(delimiter),
    SYSTEMROOT: process.env.SYSTEMROOT,
    SP41_LOG: log,
  };
  return { log, source };
}

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) rmSync(sandbox, { recursive: true, force: true });
});

describe('a merged commit is installed only when its lockfile or workspace list changed', () => {
  it('installs nothing, and starts no pnpm, when the lockfile is main’s', async () => {
    const { sandbox, root, before } = repo({ 'feature.txt': 'x' });
    const { log, source } = fakePnpm(sandbox);
    const started = Date.now();
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result).toEqual({ ok: true, installed: false });
    expect(existsSync(log)).toBe(false);
    // One git diff, no install: well under a second on a loaded machine's budget.
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('installs nothing without a lockfile', async () => {
    const { sandbox, root, before } = repo({ 'feature.txt': 'x' });
    git(root, 'rm', '--quiet', 'pnpm-lock.yaml');
    git(root, 'commit', '--quiet', '-m', 'no lockfile');
    const { log, source } = fakePnpm(sandbox);
    expect(await installMerged(root, root, { git: mergeGit, before, root, source })).toEqual({
      ok: true,
      installed: false,
    });
    expect(existsSync(log)).toBe(false);
  });

  it('runs pnpm offline, frozen, without scripts or pnpmfile, and with no workspace above it', async () => {
    const { sandbox, root, before } = repo({
      'pnpm-lock.yaml': lock({ a: 'link:vendor/a' }),
      'vendor/a/package.json': '{}',
    });
    const { log, source } = fakePnpm(sandbox);
    // A workspace above the checkout (main's checkout, in a merge) must never become pnpm's.
    write(sandbox, 'pnpm-workspace.yaml', `packages: ['*']${NL}`);
    expect(await installMerged(root, root, { git: mergeGit, before, root, source })).toEqual({
      ok: true,
      installed: true,
    });
    const [args, workspace] = readFileSync(log, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim());
    // `--dir` pins pnpm's project to the checkout's folder (through cmd, quoted from a variable).
    expect(args).toBe([...INSTALL_ARGS, '--ignore-workspace', '--dir', dirWord(root)].join(' '));
    expect(INSTALL_ARGS).toEqual([
      'install',
      '--offline',
      '--frozen-lockfile',
      '--ignore-scripts',
      '--ignore-pnpmfile',
    ]);
    expect(workspace).toMatch(/^\[(%NPM_CONFIG_WORKSPACE_DIR%)?\]$/);
  });

  it('pins pnpm’s workspace to the folder that holds the changed workspace list', async () => {
    const { sandbox, root, before } = repo({
      'pnpm-workspace.yaml': `packages:${NL}  - apps/*${NL}`,
    });
    const { log, source } = fakePnpm(sandbox);
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, installed: true });
    const [args, workspace] = readFileSync(log, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim());
    expect(args).toBe([...INSTALL_ARGS, '--dir', dirWord(root)].join(' '));
    expect(workspace).toBe(`[${root}]`);
  });

  it('refuses a lockfile with no package.json beside it: pnpm would install main’s checkout', async () => {
    const { sandbox, root, before } = repo({ 'pnpm-lock.yaml': `${lock()}# changed${NL}` });
    // The merge's temporary checkout sits inside main's: a package.json above it is main's.
    const temp = join(root, '.git', 'ape-merge-x');
    git(root, 'worktree', 'add', '--quiet', '--detach', temp, 'HEAD');
    git(temp, 'rm', '--quiet', 'package.json');
    git(temp, 'commit', '--quiet', '-m', 'no package.json');
    write(root, 'node_modules/kept.txt', 'main’s');
    const { log, source } = fakePnpm(sandbox);
    expect(await installMerged(temp, root, { git: mergeGit, before, root, source })).toEqual({
      ok: false,
      failure: { kind: 'installRefused', name: 'manifest', tail: '' },
    });
    expect(existsSync(log)).toBe(false);
    expect(readdirSync(join(root, 'node_modules'))).toEqual(['kept.txt']);
    expect(
      failedChecks('after', { kind: 'installRefused', name: 'manifest', tail: '' }).detail,
    ).toContain('no package.json beside it');
  });

  it('refuses a package.json that is a link', (context) => {
    const { sandbox, root } = repo({});
    write(sandbox, 'elsewhere.json', '{"name":"p"}');
    rmSync(join(root, 'package.json'));
    try {
      symlinkSync(join(sandbox, 'elsewhere.json'), join(root, 'package.json'), 'file');
    } catch (error) {
      // A file link on Windows needs Developer Mode or an administrator.
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
      throw error;
    }
    expect(installPlan(root, root, {})).toEqual({ refused: 'manifest' });
  });
});

describe('a patch pnpm applies', () => {
  const patch = (file: string) =>
    `diff --git a/${file} b/${file}${NL}new file mode 100644${NL}--- /dev/null${NL}+++ b/${file}${NL}@@ -0,0 +1 @@${NL}+x${NL}`;
  const patched = (patches: Record<string, string>) =>
    JSON.stringify({ name: 'p', pnpm: { patchedDependencies: patches } });
  const base = {
    'package.json': patched({ 'a@1.0.0': 'patches/a.patch' }),
    'patches/a.patch': patch('NOTE.txt'),
  };

  it('installs with a patch exactly as main has it', async () => {
    const { sandbox, root, before } = repo({ 'pnpm-lock.yaml': `${lock()}# changed${NL}` }, base);
    const { log, source } = fakePnpm(sandbox);
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result, JSON.stringify(result)).toEqual({ ok: true, installed: true });
    expect(existsSync(log)).toBe(true);
  });

  it.each([
    [
      'a patch the branch rewrote to write outside',
      { 'patches/a.patch': patch('../../../../VICTIM.txt') },
    ],
    ['a patch the branch changed, safely', { 'patches/a.patch': patch('OTHER.txt') }],
    [
      'a patch main does not have',
      {
        'pnpm-lock.yaml': `${lock()}patchedDependencies:${NL}  a@1.0.0:${NL}    hash: x${NL}    path: patches/b.patch${NL}`,
        'patches/b.patch': patch('NOTE.txt'),
      },
    ],
    [
      'a workspace package’s own patch',
      {
        'pnpm-lock.yaml': `${lock()}  w: {}${NL}`,
        'w/package.json': patched({ 'b@1.0.0': 'w.patch' }),
        'w/w.patch': patch('NOTE.txt'),
      },
    ],
    [
      'a lockfile’s patch path outside',
      {
        'pnpm-lock.yaml': `${lock()}patchedDependencies:${NL}  a@1.0.0:${NL}    hash: x${NL}    path: ../a.patch${NL}`,
      },
    ],
  ])('refuses %s, in a fixed sentence', async (_name, files) => {
    const { sandbox, root, before } = repo(
      { 'pnpm-lock.yaml': `${lock()}# changed${NL}`, ...files },
      base,
    );
    const { log, source } = fakePnpm(sandbox);
    expect(await installMerged(root, root, { git: mergeGit, before, root, source })).toEqual({
      ok: false,
      failure: { kind: 'installRefused', name: 'patch', tail: '' },
    });
    expect(existsSync(log)).toBe(false);
    expect(
      failedChecks('after', { kind: 'installRefused', name: 'patch', tail: '' }).detail,
    ).toContain('Only patches exactly as main has them are installed');
  });

  it('refuses a missing patch, and a patch path that leaves the checkout', () => {
    const { root } = repo({}, base);
    write(root, 'pnpm-lock.yaml', lock());
    rmSync(join(root, 'patches', 'a.patch'));
    expect(installPlan(root, root, { manifest: base['package.json'] })).toEqual({
      refused: 'patch',
    });
    const outside = patched({ 'a@1.0.0': '../a.patch' });
    write(root, 'package.json', outside);
    expect(installPlan(root, root, { manifest: outside })).toEqual({ refused: 'patch' });
  });

  it('refuses a patch file that is a link', (context) => {
    const { sandbox, root } = repo({}, base);
    write(sandbox, 'elsewhere.patch', patch('NOTE.txt'));
    rmSync(join(root, 'patches', 'a.patch'));
    try {
      symlinkSync(join(sandbox, 'elsewhere.patch'), join(root, 'patches', 'a.patch'), 'file');
    } catch (error) {
      // A file link on Windows needs Developer Mode or an administrator.
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
      throw error;
    }
    write(root, 'pnpm-lock.yaml', lock());
    expect(installPlan(root, root, { manifest: base['package.json'] })).toEqual({
      refused: 'patch',
    });
  });

  it.each([
    ['+++ b/../../x', false],
    ['--- a/../x', false],
    ['diff --git a/x b/../x', false],
    ['rename to ../x', false],
    ['copy from /etc/x', false],
    ['+++ b/C:/x', false],
    ['+++ "b/\\056\\056/x"', false],
    ['+++ b/~/x', false],
    ['+++ b/.../x', false],
    // pnpm skips six characters after `+++ `, whatever they are.
    ['+++ xx/etc/passwd', false],
    ['+++ xxC:/x', false],
    ['+++ b/..\r', false],
    ['diff --git x y', false],
    ['--- /dev/null', true],
    ['+++ b/lib/index.js', true],
    ['+ a context line with ../ is content, not a path', true],
  ])('reads the header %s as safe: %s', (line, safe) => {
    expect(patchSafe(`${line}${NL}`)).toBe(safe);
  });

  it('refuses a patch whose bytes differ from main’s even when Git’s line endings make them hash alike', async () => {
    const crlf = patch('NOTE.txt').replaceAll(NL, '\r\n');
    const { sandbox, root, before } = repo(
      {
        'pnpm-lock.yaml': `${lock()}# changed${NL}`,
        '.gitattributes': `*.patch text eol=crlf${NL}`,
        'patches/a.patch': crlf,
      },
      base,
    );
    // Git stores main's bytes; the file pnpm would read has other ones.
    expect(git(root, 'diff', '--quiet', before, 'HEAD', '--', 'patches/a.patch')).toBe('');
    expect(readFileSync(join(root, 'patches', 'a.patch'), 'utf8')).toBe(crlf);
    const { log, source } = fakePnpm(sandbox);
    expect(await installMerged(root, root, { git: mergeGit, before, root, source })).toEqual({
      ok: false,
      failure: { kind: 'installRefused', name: 'patch', tail: '' },
    });
    expect(existsSync(log)).toBe(false);
  });
});

describe('which packages a merge installs', () => {
  const entries = (key: string, resolution: string) =>
    `packages:${NL}${NL}  ${key}:${NL}    resolution: ${resolution}${NL}${NL}snapshots:${NL}${NL}  ${key}: {}${NL}`;
  const integrity = (letter: string) => `{integrity: sha512-${letter.repeat(86)}==}`;
  const added = (key: string, resolution: string) =>
    `${lock({ 'sp41-pkg': key.slice('sp41-pkg@'.length) })}${entries(key, resolution)}`;

  it('installs a registry package exactly as main’s lockfile has it', async () => {
    const { sandbox, root, before } = repo(
      { 'pnpm-lock.yaml': added('sp41-pkg@1.0.0', integrity('B')) },
      { 'pnpm-lock.yaml': `${lock()}${entries('sp41-pkg@1.0.0', integrity('B'))}` },
    );
    const { log, source } = fakePnpm(sandbox);
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result, JSON.stringify(result)).toEqual({ ok: true, installed: true });
    expect(existsSync(log)).toBe(true);
  });

  it.each([
    ['a registry package main’s lockfile does not have', 'sp41-pkg@1.0.0', integrity('B'), ''],
    ['the same package at another integrity', 'sp41-pkg@1.0.0', integrity('C'), integrity('B')],
    [
      'a git package',
      'sp41-pkg@https://codeload.github.com/example/x/tar.gz/0123abc',
      '{tarball: https://codeload.github.com/example/x/tar.gz/0123abc}',
      '',
    ],
  ])('refuses %s, naming it', async (_name, key, resolution, mains) => {
    const { sandbox, root, before } = repo(
      { 'pnpm-lock.yaml': added(key, resolution) },
      mains ? { 'pnpm-lock.yaml': `${lock()}${entries(key, mains)}` } : {},
    );
    const { log, source } = fakePnpm(sandbox);
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'installRefused', name: 'package', tail: 'sp41-pkg' },
    });
    expect(existsSync(log)).toBe(false);
    if (result.ok) throw new Error('installed');
    expect(failureText(failedChecks('after', result.failure).detail, result.failure)).toContain(
      `a new registry package, a tarball, a git or URL package`,
    );
  });

  /** A workspace whose root depends on `pkgs/a`, with `pkg` as its package.json. */
  const workspace = (pkg?: Record<string, unknown>) => {
    const { sandbox, root, before } = repo({
      'pnpm-workspace.yaml': `packages:${NL}  - pkgs/*${NL}`,
      'pnpm-lock.yaml': `${lock({ a: 'link:pkgs/a' })}  pkgs/a: {}${NL}`,
      'pkgs/a/cli.js': `console.log('a');${NL}`,
      ...(pkg ? { 'pkgs/a/package.json': JSON.stringify(pkg) } : {}),
    });
    return { sandbox, root, before };
  };

  it('installs a workspace package with a plain, clean package.json', async () => {
    const { sandbox, root, before } = workspace({ name: 'a', version: '1.0.0', bin: 'cli.js' });
    const { log, source } = fakePnpm(sandbox);
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result, JSON.stringify(result)).toEqual({ ok: true, installed: true });
    expect(existsSync(log)).toBe(true);
  });

  it.each([
    ['a bin name with ../', { name: 'a', bin: { '../../../VICTIM_BIN': 'cli.js' } }],
    ['a scoped bin name that climbs', { name: 'a', bin: { '@x/../../VICTIM_BIN': 'cli.js' } }],
    ['a bin string whose package name climbs', { name: '@x/../../VICTIM_BIN', bin: 'cli.js' }],
    ['a bin folder', { name: 'a', directories: { bin: 'bin' } }],
    ['a bin file outside its package', { name: 'a', bin: { a: '../../cli.js' } }],
  ])('refuses a workspace package with %s', (_name, pkg) => {
    const { root } = workspace(pkg);
    expect(installPlan(root, root, {})).toEqual({ refused: 'package', package: 'a' });
  });

  it.each([
    ['tgz', 'evil'],
    ['yaml', 'a'],
  ])(
    'refuses a %s package whose commands climb, before pnpm runs (real pnpm)',
    async (mode, name) => {
      const { sandbox, root, before } = repo({});
      const temp = join(root, '.git', 'ape-merge-x');
      git(root, 'worktree', 'add', '--quiet', '--detach', temp, 'HEAD');
      const bin = { '@x/../../../../VICTIM_BIN': 'cli.js' };
      const deps = mode === 'tgz' ? { evil: 'file:vendor/evil.tgz' } : { a: 'workspace:*' };
      write(temp, 'package.json', JSON.stringify({ name: 'p', private: true, dependencies: deps }));
      if (mode === 'tgz') {
        write(
          sandbox,
          'src/package/package.json',
          JSON.stringify({ name: 'evil', version: '1.0.0', bin }),
        );
        write(sandbox, 'src/package/cli.js', `console.log('x');${NL}`);
        // Relative paths: GNU tar reads `C:` as a remote host.
        execFileSync('tar', ['-czf', 'evil.tgz', 'package'], { cwd: join(sandbox, 'src') });
        mkdirSync(join(temp, 'vendor'));
        copyFileSync(join(sandbox, 'src', 'evil.tgz'), join(temp, 'vendor', 'evil.tgz'));
      } else {
        write(temp, 'pnpm-workspace.yaml', `packages:${NL}  - pkgs/*${NL}`);
        write(
          temp,
          'pkgs/a/package.yaml',
          `name: a${NL}version: 1.0.0${NL}bin:${NL}  '@x/../../../../VICTIM_BIN': cli.js${NL}`,
        );
        write(temp, 'pkgs/a/cli.js', `console.log('x');${NL}`);
      }
      execFileSync('pnpm', ['install', '--offline', '--lockfile-only', '--ignore-scripts'], {
        cwd: temp,
        stdio: 'ignore',
        shell: true,
      });
      git(temp, 'add', '-A');
      git(temp, 'commit', '--quiet', '-m', 'branch');
      const result = await installMerged(temp, root, { git: mergeGit, before, root });
      expect(result).toEqual({
        ok: false,
        failure: { kind: 'installRefused', name: 'package', tail: name },
      });
      expect(existsSync(join(temp, 'node_modules'))).toBe(false);
      for (const folder of [sandbox, root, join(root, '.git'), temp])
        expect(readdirSync(folder).filter((entry) => /VICTIM/i.test(entry))).toEqual([]);
    },
    90_000,
  );
});

describe('what refuses before pnpm runs', () => {
  const outsideLock = (path: string) => ({
    'package.json': JSON.stringify({ name: 'p', dependencies: { x: `link:${path}` } }),
    'pnpm-lock.yaml': lock({ x: `link:${path}` }),
  });
  it.each([
    ['a link out of the checkout to a sibling', outsideLock('../../../x'), 'link'],
    ['a link to the checkout above it', outsideLock('../..'), 'link'],
    ['a link by an absolute path', outsideLock('/tmp/x'), 'link'],
    ['a link by a drive', outsideLock('C:/x'), 'link'],
    ['a link home', outsideLock('~/x'), 'link'],
    ['a link spelled with a percent escape', outsideLock('%2e%2e/x'), 'link'],
    ['a file: package outside', { 'pnpm-lock.yaml': lock({ x: 'file:../x' }) }, 'link'],
    ['a portal: path outside', { 'pnpm-lock.yaml': lock({ x: 'portal:../x' }) }, 'link'],
    [
      'a link only package.json names',
      {
        'package.json': '{"name":"p","dependencies":{"x":"link:../../x"}}',
        'pnpm-lock.yaml': lock({ y: 'link:vendor' }),
        'vendor/package.json': '{}',
      },
      'link',
    ],
    [
      'an importer outside',
      { 'pnpm-lock.yaml': `lockfileVersion: '9.0'${NL}importers:${NL}  ../outside: {}${NL}` },
      'link',
    ],
    [
      'a directory resolution outside',
      {
        'pnpm-lock.yaml': `${lock()}packages:${NL}  x@file:x:${NL}    resolution: {directory: ../../x, type: directory}${NL}`,
      },
      'link',
    ],
    [
      'a workspace pattern outside',
      { 'pnpm-workspace.yaml': `packages:${NL}  - ../x/*${NL}` },
      'link',
    ],
    [
      'an anchor in the lockfile',
      { 'pnpm-lock.yaml': `lockfileVersion: '9.0'${NL}x: &a {}${NL}importers: *a${NL}` },
      'setting',
    ],
    ['a modules-dir in .npmrc', { '.npmrc': `modules-dir=../../x${NL}` }, 'setting'],
    [
      'a store-dir in .npmrc',
      { '.npmrc': `auto-install-peers=true${NL}store-dir=/tmp/store${NL}` },
      'setting',
    ],
    ['a key spelled in capitals', { '.npmrc': `STORE-DIR=/tmp/store${NL}` }, 'setting'],
    [
      'a key hidden after a lone carriage return',
      { '.npmrc': 'auto-install-peers=true\rvirtual-store-dir=../x\n' },
      'setting',
    ],
    ['a registry', { '.npmrc': `registry=https://registry.example.invalid/${NL}` }, 'setting'],
    [
      'a pnpm setting in the workspace list',
      { 'pnpm-workspace.yaml': `packages: []${NL}storeDir: ../x${NL}` },
      'setting',
    ],
    [
      'a pnpm field main does not have',
      { 'package.json': '{"name":"p","pnpm":{"overrides":{"x":"1.0.0"}}}' },
      'setting',
    ],
    [
      'a patch the root package.json names that main’s does not',
      { 'package.json': '{"name":"p","pnpm":{"patchedDependencies":{"a@1.0.0":"a.patch"}}}' },
      'setting',
    ],
    [
      'a packageManager main does not have',
      { 'package.json': '{"name":"p","packageManager":"pnpm@1.0.0"}' },
      'setting',
    ],
    [
      'devEngines main does not have',
      { 'package.json': '{"name":"p","devEngines":{"runtime":{"name":"node","version":"1"}}}' },
      'setting',
    ],
  ])('%s', async (_name, files, refused) => {
    const { sandbox, root, before } = repo({
      'pnpm-lock.yaml': `${lock()}# changed${NL}`,
      ...files,
    });
    const { log, source } = fakePnpm(sandbox);
    const result = await installMerged(root, root, { git: mergeGit, before, root, source });
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'installRefused', name: refused, tail: '' },
    });
    expect(existsSync(log)).toBe(false);
  });

  it('allows the listed .npmrc keys and links that stay inside', () => {
    const { root } = repo({});
    write(root, 'vendor/a/package.json', '{}');
    write(
      root,
      '.npmrc',
      `# comment${NL}auto-install-peers=true${NL}public-hoist-pattern[]=*types*${NL}node-linker=hoisted${NL}`,
    );
    // A `file:` folder inside is read as a package, like a link.
    const folder = `packages:${NL}  b@file:vendor/a:${NL}    resolution: {directory: vendor/a, type: directory}${NL}`;
    write(root, 'pnpm-lock.yaml', `${lock({ a: 'link:vendor/a', b: 'file:vendor/a' })}${folder}`);
    expect(installPlan(root, root, {})).toEqual({ relinks: [], patches: [] });
    expect(NPMRC_KEYS.has('store-dir')).toBe(false);
  });

  it('passes this repository’s own lockfile, workspace and packages', () => {
    const top = resolve('../..');
    const manifest = readFileSync(join(top, 'package.json'), 'utf8');
    const lock = readFileSync(join(top, 'pnpm-lock.yaml'), 'utf8');
    expect(installPlan(top, top, { dir: top, lock, manifest })).toEqual({
      relinks: [],
      patches: [],
    });
  });

  it.each([
    ['a dependency name that climbs', { x: { '../../evil': '1.0.0' } }, { refused: 'link' }],
    [
      'a scoped bin name that climbs',
      { bin: { '@a/../../../evil': 'x.js' } },
      { refused: 'package', package: 'a' },
    ],
  ])('refuses %s in a package inside the checkout', (_name, fields, refused) => {
    const { root } = repo({});
    const pkg = 'x' in fields ? { name: 'p', dependencies: fields.x } : { name: 'a', ...fields };
    write(root, 'vendor/a/package.json', JSON.stringify(pkg));
    write(root, 'package.json', JSON.stringify('x' in fields ? pkg : { name: 'p' }));
    write(root, 'pnpm-lock.yaml', lock({ a: 'link:vendor/a' }));
    expect(installPlan(root, root, {})).toEqual(refused);
  });

  it('refuses a lockfile entry whose name climbs', () => {
    const { root } = repo({});
    write(root, 'pnpm-lock.yaml', `${lock()}snapshots:${NL}  ../../../evil@1.0.0: {}${NL}`);
    expect(installPlan(root, root, {})).toEqual({ refused: 'link' });
  });

  it('refuses a commit that tracks a node_modules path, such as a link pnpm would write through', async () => {
    const { sandbox, root, before } = repo({ 'pnpm-lock.yaml': `${lock()}# changed${NL}` });
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
      cwd: root,
      input: '../../victim',
      encoding: 'utf8',
    }).trim();
    git(root, 'update-index', '--add', '--cacheinfo', `120000,${blob},node_modules`);
    git(root, 'commit', '--quiet', '-m', 'a tracked link');
    const { log, source } = fakePnpm(sandbox);
    expect(await installMerged(root, root, { git: mergeGit, before, root, source })).toEqual({
      ok: false,
      failure: { kind: 'installRefused', name: 'link', tail: '' },
    });
    expect(existsSync(log)).toBe(false);
  });

  it('refuses a link inside by its words that a link on the way takes outside', () => {
    const { sandbox, root } = repo({});
    mkdirSync(join(sandbox, 'victim'));
    symlinkSync(join(sandbox, 'victim'), join(root, 'vendor'), 'junction');
    write(root, 'pnpm-lock.yaml', lock({ a: 'link:vendor' }));
    expect(installPlan(root, root, {})).toEqual({ refused: 'link' });
  });

  it('keeps a link main’s lockfile has too, pointed from main’s folder', () => {
    const { sandbox, root } = repo({});
    const temp = join(root, '.git', 'ape-merge-x');
    mkdirSync(temp, { recursive: true });
    const linked = lock({ '@buffcore/core': 'link:../BuffCore/packages/core' });
    write(temp, 'package.json', '{"name":"p"}');
    write(temp, 'pnpm-lock.yaml', linked);
    expect(installPlan(temp, temp, { dir: root, lock: linked })).toEqual({
      relinks: [
        {
          at: join(temp, '.', 'node_modules', '@buffcore/core'),
          target: join(sandbox, 'BuffCore', 'packages', 'core'),
        },
      ],
      patches: [],
    });
    // A link the branch adds outside is refused, even beside main's.
    write(
      temp,
      'pnpm-lock.yaml',
      lock({ '@buffcore/core': 'link:../BuffCore/packages/core', x: 'link:../../x' }),
    );
    expect(installPlan(temp, temp, { dir: root, lock: linked })).toEqual({ refused: 'link' });
  });
});

describe('an install that does not finish', () => {
  const changed = () =>
    repo({ 'pnpm-lock.yaml': lock({ a: 'link:vendor/a' }), 'vendor/a/package.json': '{}' });
  it('stops at its limit with a closed kind and sentence', async () => {
    const { sandbox, root, before } = changed();
    const { source } = fakePnpm(sandbox, { win: 'ping -n 30 127.0.0.1 >nul', sh: 'sleep 30' });
    const result = await installMerged(root, root, {
      git: mergeGit,
      before,
      root,
      source,
      limit: 300,
    });
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'installTimeout', seconds: 0, tail: '' },
    });
    expect(INSTALL_LIMIT).toBe(600_000);
    const refusal = failedChecks('after', { kind: 'installTimeout', seconds: 600, tail: '' });
    expect(refusal.detail).toContain('took longer than 600 s');
  }, 20_000);

  it('ends pnpm’s tree when the merge is stopped', async () => {
    const { sandbox, root, before } = changed();
    const { source } = fakePnpm(sandbox, { win: 'ping -n 30 127.0.0.1 >nul', sh: 'sleep 30' });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 300);
    const result = await installMerged(root, root, {
      git: mergeGit,
      before,
      root,
      source,
      signal: stop.signal,
    });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'install' } });
  }, 20_000);

  it('refuses a package this computer’s store does not have, in a fixed sentence (real pnpm)', async () => {
    const integrity = `sha512-${'A'.repeat(86)}==`;
    // Main's lockfile names the package (so a merge may install it); only the importer is new.
    const entries = `packages:${NL}${NL}  sp41-absent@1.0.0:${NL}    resolution: {integrity: ${integrity}}${NL}${NL}snapshots:${NL}${NL}  sp41-absent@1.0.0: {}${NL}`;
    const { root, before } = repo(
      {
        'package.json': '{"name":"p","dependencies":{"sp41-absent":"1.0.0"}}',
        'pnpm-lock.yaml': `${lock({ 'sp41-absent': '1.0.0' })}${entries}`,
      },
      { 'pnpm-lock.yaml': `${lock()}${entries}` },
    );
    const result = await installMerged(root, root, { git: mergeGit, before, root });
    expect(result).toMatchObject({ ok: false, failure: { kind: 'install' } });
    if (result.ok) throw new Error('installed');
    expect(result.failure.tail.length).toBeLessThanOrEqual(4096);
    const refusal = failedChecks('after', result.failure);
    expect(refusal.detail).toBe(
      "The checks did not run on the merged commit. Main has not moved. Its packages could not be installed from this computer's store (pnpm offline, with the lockfile frozen and no scripts). A person can merge it at a terminal with git, then run pnpm install.",
    );
    expect(existsSync(join(root, 'node_modules', 'sp41-absent'))).toBe(false);
  }, 90_000);
});

describe('removing a checkout never follows a link', () => {
  it('removes each link and junction itself; what they point at survives', async () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-sp41-'));
    sandboxes.push(sandbox);
    write(sandbox, 'victim/keep.txt', 'precious');
    const top = join(sandbox, 'checkout');
    write(top, 'node_modules/.pnpm/a@1/node_modules/a/index.js', 'x');
    symlinkSync(join(sandbox, 'victim'), join(top, 'node_modules', 'evil'), 'junction');
    symlinkSync(
      join(top, 'node_modules/.pnpm/a@1/node_modules/a'),
      join(top, 'node_modules', 'a'),
      'junction',
    );
    symlinkSync(join(sandbox, 'gone'), join(top, 'node_modules', 'dangling'), 'junction');
    expect(readlinkSync(join(top, 'node_modules', 'evil'))).toContain('victim');
    await removeLinks(top);
    for (const name of ['evil', 'a', 'dangling'])
      expect(existsSync(join(top, 'node_modules', name))).toBe(false);
    expect(readFileSync(join(sandbox, 'victim', 'keep.txt'), 'utf8')).toBe('precious');
    expect(existsSync(join(top, 'node_modules/.pnpm/a@1/node_modules/a/index.js'))).toBe(true);
    // Then the checkout is plain folders and files: deleting it reaches nothing outside.
    rmSync(top, { recursive: true });
    expect(realpathSync.native(join(sandbox, 'victim', 'keep.txt'))).toBeTruthy();
  });

  it('empties a disposable checkout but its .git file, long paths included, through no link', async () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-sp41-'));
    sandboxes.push(sandbox);
    write(sandbox, 'victim/keep.txt', 'precious');
    const top = join(sandbox, 'checkout');
    write(top, '.git', 'gitdir: elsewhere');
    // Past Windows' 260 characters, as a package folder's paths are.
    const deep = join(
      'node_modules',
      '.pnpm',
      ...Array.from({ length: 12 }, (_, i) => `folder-${i}-${'x'.repeat(20)}`),
    );
    write(top, join(deep, 'index.js'), 'x');
    symlinkSync(join(sandbox, 'victim'), join(top, deep, 'evil'), 'junction');
    symlinkSync(join(sandbox, 'gone'), join(top, 'dangling'), 'junction');
    expect(join(top, deep).length).toBeGreaterThan(260);
    await emptyCheckout(top);
    expect(readdirSync(top)).toEqual(['.git']);
    expect(readFileSync(join(sandbox, 'victim', 'keep.txt'), 'utf8')).toBe('precious');
  });
});

describe('the links that give a merged checkout main’s installed packages', () => {
  /** Main with `apps/api/node_modules/@scope/modules` (a link to its sibling), and a checkout `top`. */
  function pair(importers = ['.', 'apps/api', 'packages/modules']) {
    const sandbox = mkdtempSync(join(tmpdir(), 'buffcore-sp41-'));
    sandboxes.push(sandbox);
    const main = join(sandbox, 'main');
    const top = join(sandbox, 'main', '.git', 'ape-merge-x');
    const lockfile = ['lockfileVersion: 9.0', 'importers:']
      .concat(importers.map((base) => `  ${base}: {}`))
      .join(NL);
    for (const root of [main, top]) {
      write(root, 'pnpm-lock.yaml', lockfile);
      write(root, 'packages/modules/src/i.js', 'x');
      write(root, 'apps/api/src/app.mjs', 'x');
    }
    write(main, 'node_modules/.pnpm/zod@1/node_modules/zod/index.js', 'z');
    symlinkSync(
      join(main, 'node_modules/.pnpm/zod@1/node_modules/zod'),
      join(main, 'node_modules/zod'),
      'junction',
    );
    mkdirSync(join(main, 'apps/api/node_modules/@scope'), { recursive: true });
    symlinkSync(
      join(main, 'packages/modules'),
      join(main, 'apps/api/node_modules/@scope/modules'),
      'junction',
    );
    mkdirSync(join(main, 'outside'));
    write(sandbox, 'outside/keep.txt', 'precious');
    return { sandbox, main, top };
  }
  const link = (top: string, main: string) => linkMainPackages(top, main, top, main);
  const files = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .map((name) => name.replaceAll(String.fromCharCode(92), '/'))
      // The checkout under test lives in main's `.git`.
      .filter((name) => !name.startsWith('.git'));

  it('links each project’s packages: a link to main’s sibling points at the checkout’s own copy', async () => {
    const { main, top } = pair();
    await link(top, main);
    expect(realpathSync.native(join(top, 'apps/api/node_modules/@scope/modules'))).toBe(
      realpathSync.native(join(top, 'packages/modules')),
    );
    expect(realpathSync.native(join(top, 'node_modules/zod'))).toBe(
      realpathSync.native(join(main, 'node_modules/.pnpm/zod@1/node_modules/zod')),
    );
    const before = files(main).sort();
    // Removal as themselves: main is untouched.
    await emptyCheckout(top);
    expect(files(main).sort()).toEqual(before);
  });

  it.each([
    ['apps', 'outside'],
    ['apps/api', 'main/packages/modules/src'],
  ])('refuses all links, and creates nothing anywhere, when %s is a link to %s', async (at, to) => {
    const { sandbox, main, top } = pair();
    rmSync(join(top, at), { recursive: true });
    symlinkSync(join(sandbox, to), join(top, at), 'junction');
    const outside = [
      files(join(sandbox, 'outside')),
      files(join(main, 'packages')),
      files(join(main, 'apps')),
    ];
    await link(top, main);
    expect(existsSync(join(top, 'node_modules'))).toBe(false);
    expect(files(join(sandbox, 'outside'))).toEqual(outside[0]);
    expect(files(join(main, 'packages'))).toEqual(outside[1]);
    expect(files(join(main, 'apps'))).toEqual(outside[2]);
    expect(existsSync(join(sandbox, to, 'node_modules'))).toBe(false);
    expect(existsSync(join(sandbox, to, 'api', 'node_modules'))).toBe(false);
    // The real removal takes the link as itself: what it pointed at stays, and nothing was made there.
    await emptyCheckout(top);
    expect(files(join(sandbox, 'outside'))).toEqual(outside[0]);
    expect(files(join(main, 'packages'))).toEqual(outside[1]);
  });

  it('leaves a project’s own node_modules, a folder or a link, as it is', async () => {
    const { sandbox, main, top } = pair();
    mkdirSync(join(top, 'apps/api/node_modules'));
    symlinkSync(join(sandbox, 'outside'), join(top, 'node_modules'), 'junction');
    await link(top, main);
    expect(files(join(top, 'apps/api/node_modules'))).toEqual([]);
    expect(files(join(sandbox, 'outside'))).toEqual(['keep.txt']);
    expect(existsSync(join(top, 'packages/modules/node_modules'))).toBe(false);
    await emptyCheckout(top);
    expect(files(join(sandbox, 'outside'))).toEqual(['keep.txt']);
  });

  it('refuses a project path with `..` (it would leave the checkout), and makes nothing', async () => {
    for (const base of ['../x']) {
      const { sandbox, main, top } = pair(['.', base]);
      mkdirSync(join(main, base, 'node_modules/p'), { recursive: true });
      mkdirSync(join(top, base), { recursive: true });
      const gitFolder = files(join(main, '.git'));
      await link(top, main);
      expect(existsSync(join(top, 'node_modules')), base).toBe(false);
      expect(existsSync(join(top, base, 'node_modules')), base).toBe(false);
      expect(files(join(main, '.git'))).toEqual(gitFolder);
      expect(files(join(sandbox, 'outside'))).toEqual(['keep.txt']);
    }
  });

  it('sees a link at the product’s own folder in a repository checkout, above the lockfile', async () => {
    const { sandbox, main, top } = pair();
    const product = join(top, 'prod');
    symlinkSync(join(sandbox, 'outside'), product, 'junction');
    write(
      sandbox,
      'outside/pnpm-lock.yaml',
      `lockfileVersion: 9.0${NL}importers:${NL}  .: {}${NL}`,
    );
    write(main, 'prod/pnpm-lock.yaml', `lockfileVersion: 9.0${NL}importers:${NL}  .: {}${NL}`);
    write(main, 'prod/node_modules/.pnpm/a/index.js', 'a');
    await linkMainPackages(top, main, product, join(main, 'prod'));
    expect(files(join(sandbox, 'outside')).sort()).toEqual(['keep.txt', 'pnpm-lock.yaml']);
    expect(existsSync(join(top, 'node_modules'))).toBe(false);
    await emptyCheckout(top);
    expect(files(join(sandbox, 'outside')).sort()).toEqual(['keep.txt', 'pnpm-lock.yaml']);
  });
});
