import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { t } from './commands/change-merge.en.ts';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { uncommitted } from './commands/prototype/report.ts';
import { hostGit, hostGitArgs, hostGitEnv, NOWHERE } from './commands/safe-git.ts';
import { authorityGit } from './commands/ui/authority-git.ts';
import { catchUpOne } from './commands/ui/catch-up.ts';

describe('safe-git.ts', () => {
  it('turns off hooks, fsmonitor, signing and the rest before the command', () => {
    const args = hostGitArgs(['status']);
    expect(args).toContain('--no-optional-locks');
    expect(args.at(-1)).toBe('status');
    for (const setting of [
      `core.hooksPath=${NOWHERE}`,
      'core.fsmonitor=false',
      'core.untrackedCache=false',
      'diff.relative=false',
      'protocol.ext.allow=never',
      'commit.gpgSign=false',
      'tag.gpgSign=false',
      `core.attributesFile=${NOWHERE}`,
    ])
      expect(args[args.indexOf(setting) - 1], setting).toBe('-c');
    // The Save, in the product's own folder, is the one caller that keeps them.
    expect(hostGitArgs(['hook', 'run', 'pre-commit'], true).join(' ')).not.toMatch(/hooksPath/);
  });

  it('drops every GIT_* setting it inherited and adds only its own', () => {
    const saved = { ...process.env };
    Object.assign(process.env, {
      GIT_DIR: '/elsewhere',
      GIT_WORK_TREE: '/elsewhere',
      GIT_INDEX_FILE: '/elsewhere/index',
      GIT_CONFIG_GLOBAL: '/elsewhere/config',
      GIT_EXEC_PATH: '/elsewhere/bin',
      GIT_SSH_COMMAND: 'evil',
      GIT_ASKPASS: 'evil',
      git_config_parameters: "'core.hooksPath'='x'",
    });
    try {
      const env = hostGitEnv({ GIT_AUTHOR_NAME: 'Ana' });
      expect(
        Object.keys(env)
          .filter((key) => /^GIT_/i.test(key))
          .sort(),
      ).toEqual([
        ...['GIT_ALLOW_PROTOCOL', 'GIT_AUTHOR_NAME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'],
        ...['GIT_EDITOR', 'GIT_NO_LAZY_FETCH', 'GIT_NO_REPLACE_OBJECTS', 'GIT_PAGER'],
        ...['GIT_SEQUENCE_EDITOR', 'GIT_TERMINAL_PROMPT'],
      ]);
      // git-safety.ts's own global config, never the one inherited.
      expect(env.GIT_CONFIG_GLOBAL).not.toBe('/elsewhere/config');
      expect(env.PATH ?? env.Path).toBeTruthy();
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    }
  });
});

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function put(root: string, file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
function hook(root: string, file: string, body: string) {
  put(root, file, `#!/bin/sh\n${body}\n`);
  chmodSync(join(root, file), 0o755);
}
function commit(root: string) {
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '--no-verify', '-m', 'fixture');
  return git(root, 'rev-parse', 'HEAD');
}
/** A product whose checkouts run `.githooks` (as ape create sets), and a change that adds hooks. */
function fixture(hooks: (tree: string) => void) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-sp29-')));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', '.githooks');
  put(root, '.gitignore', '* worktree/\n.ape/\n');
  put(root, 'buffcore.config.ts', "export default { agents: { protected: ['/ops/'] } };\n");
  put(root, 'shared.txt', 'base\n');
  commit(root);
  const tree = join(root, 'first worktree');
  git(root, 'worktree', 'add', '--quiet', '-b', 'change/C-001-first', tree);
  hooks(tree);
  put(tree, 'feature.txt', 'feature\n');
  const tip = commit(tree);
  return { root, tree, tip, old: git(root, 'rev-parse', 'main') };
}

describe("a change's own hooks never run in ape's git", { timeout: 60_000 }, () => {
  it('hostGit runs no hook a checkout names, where plain git would', async () => {
    const f = fixture((tree) => hook(tree, '.githooks/pre-commit', 'echo ran > hook-ran\nexit 1'));
    put(f.tree, 'more.txt', 'more\n');
    git(f.tree, 'add', '-A');
    await hostGit(f.tree, ['commit', '--quiet', '-m', 'more']);
    expect(existsSync(join(f.tree, 'hook-ran'))).toBe(false);
    expect(() => git(f.tree, 'commit', '--quiet', '--allow-empty', '-m', 'plain')).toThrow();
    expect(existsSync(join(f.tree, 'hook-ran'))).toBe(true);
  });

  it("catch-up: the branch's post-merge hook that moves main never runs; main stays", async () => {
    const f = fixture((tree) =>
      hook(tree, '.githooks/post-merge', 'git update-ref refs/heads/main HEAD\nexit 0'),
    );
    put(f.root, 'shared.txt', 'main moved on\n');
    const old = commit(f.root);
    const result = await catchUpOne(f.root, 'C-001');
    expect(result.ok).toBe(true);
    expect(git(f.root, 'rev-parse', 'main')).toBe(old);
    expect(git(f.tree, 'rev-parse', 'HEAD^2')).toBe(old);
  });

  it("merge: the branch's merge hooks that move main never run; main moves only by its swap", async () => {
    const f = fixture((tree) => {
      hook(tree, '.githooks/pre-merge-commit', 'git update-ref refs/heads/main MERGE_HEAD\nexit 0');
      hook(tree, '.githooks/post-merge', 'git update-ref refs/heads/main HEAD^2\nexit 0');
    });
    const result = await mergeOne(f.root, 'C-001', {
      ...defaultMergeTools,
      check: async () => true,
    });
    expect(result).toMatchObject({ ok: true });
    expect(git(f.root, 'rev-parse', 'main^1')).toBe(f.old);
    expect(git(f.root, 'rev-parse', 'main^2')).toBe(f.tip);
  });

  it('the hooks folder is a full path no account can fill: a drive-relative one is not', async () => {
    const value = hostGitArgs([])
      .find((arg) => arg.startsWith('core.hooksPath='))
      ?.slice(15);
    expect(value).toBe(NOWHERE);
    if (process.platform !== 'win32') {
      expect(NOWHERE).toBe('/dev/null');
      expect(statSync('/dev/null').isDirectory()).toBe(false);
      return;
    }
    // Git for Windows reads a path with no drive letter on the current drive.
    expect(NOWHERE).toBe(`${process.execPath.replaceAll('\\', '/')}/no-hooks`);
    expect(NOWHERE).toMatch(/^[A-Za-z]:\//);
    expect(statSync(process.execPath).isFile()).toBe(true);
    const f = fixture(() => {});
    const planted = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-sp29-planted-')));
    roots.push(planted);
    hook(planted, 'pre-commit', 'exit 1');
    // Git finds a hook planted at the same path with no drive letter (`/dev/null` is one such).
    const driveRelative = planted.slice(2).replaceAll('\\', '/');
    const commit = ['commit', '-q', '--allow-empty', '-m', 'x'];
    expect(() => git(f.tree, '-c', `core.hooksPath=${driveRelative}`, ...commit)).toThrow(
      /pre-commit/,
    );
    // ape's value names this Node's own file: nothing is found under it, and the commit is made.
    await hostGit(f.tree, commit);
    expect(git(f.tree, 'log', '-1', '--format=%s')).toBe('x');
  });

  it("the snapshot report's status of a product folder runs none of its hooks", () => {
    const f = fixture((tree) => hook(tree, '.githooks/post-index-change', 'echo ran > hook-ran'));
    rmSync(join(f.tree, 'hook-ran'), { force: true });
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(f.tree, 'feature.txt'), later, later);
    expect(uncommitted(f.tree)).toEqual([]);
    expect(existsSync(join(f.tree, 'hook-ran'))).toBe(false);
    git(f.tree, 'status', '--porcelain');
    expect(existsSync(join(f.tree, 'hook-ran'))).toBe(true);
  });

  it("the authority reads of a change's checkout (its status) run none of its hooks", () => {
    const f = fixture((tree) => hook(tree, '.githooks/post-index-change', 'echo ran > hook-ran'));
    // The fixture's own commit (plain git) ran it once already.
    rmSync(join(f.tree, 'hook-ran'), { force: true });
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(f.tree, 'feature.txt'), later, later);
    expect(authorityGit(f.tree, ['status', '--porcelain'])).toBe('');
    expect(existsSync(join(f.tree, 'hook-ran'))).toBe(false);
    git(f.tree, 'status', '--porcelain');
    expect(existsSync(join(f.tree, 'hook-ran'))).toBe(true);
  });

  it('a signing program the repository names never runs in ape’s git', async () => {
    const f = fixture(() => {});
    git(f.root, 'config', 'commit.gpgsign', 'true');
    git(f.root, 'config', 'gpg.program', join(f.root, 'sign.sh').replaceAll('\\', '/'));
    hook(f.root, 'sign.sh', 'echo ran > "$(dirname "$0")/signed"\nexit 1');
    await hostGit(f.tree, ['commit', '--quiet', '--allow-empty', '-m', 'unsigned']);
    expect(existsSync(join(f.root, 'signed'))).toBe(false);
    expect(() => git(f.tree, 'commit', '--quiet', '--allow-empty', '-m', 'signed')).toThrow();
  });

  it('a check that moves main fails the merge as main moved, never as uncommitted work', async () => {
    const f = fixture(() => {});
    put(f.root, 'shared.txt', 'elsewhere\n');
    git(f.root, 'add', '-A');
    const tree = execFileSync('git', ['write-tree'], { cwd: f.root, encoding: 'utf8' }).trim();
    git(f.root, 'reset', '--quiet', '--hard');
    const other = git(f.root, 'commit-tree', '-p', f.old, '-m', 'other', tree);
    let checks = 0;
    const check = async () => {
      if (++checks === 2) git(f.root, 'update-ref', 'refs/heads/main', other);
      return true;
    };
    const result = await mergeOne(f.root, 'C-001', { ...defaultMergeTools, check });
    expect(result).toMatchObject({ ok: false, reason: 'busy', detail: t('change.merge.moved') });
    expect(git(f.root, 'rev-parse', 'main')).toBe(other);
  });
});
