/**
 * The environment and leading arguments every studio git call uses (safe-git.ts, the after-turn
 * check and `readVerified`), so the host's git never runs what an agent planted:
 * - no transport at all (`GIT_ALLOW_PROTOCOL=none`), so no promisor remote, upload-pack or ssh
 *   command runs; no lazy fetch (`GIT_NO_LAZY_FETCH`, and `--no-lazy-fetch` where git has it);
 * - no hooks (`core.hooksPath` where none can be), no fsmonitor, no pager, an editor that does
 *   nothing, no credential helper, no attributes file of the person's;
 * - no system config, and a global config and HOME of ape's own: the global file holds only the
 *   person's name, email, line-ending and safe.directory settings, and their own filters and Git
 *   LFS settings (`CARRIED`), from their system and global config only, never a repository's; in
 *   a scoped turn the carried safe.directory trusts nothing beyond the turn's own worktree;
 *   `diff`, `show` and `log` add `--no-ext-diff --no-textconv`, and commands that never read the
 *   working tree read no attributes from it (`GIT_ATTR_SOURCE`, the empty tree, on git
 *   2.40 and later).
 * - While an ACP turn runs on a repository, every call there first passes the hold (git-hold.ts).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkHeld } from './git-hold.ts';
import { scopedTurn, startOver, worktreeGitTrust } from './worktree-git-trust.ts';

export { checkHeld, GitBusy, holdGit, releaseGit } from './git-hold.ts';

/**
 * A path under which nothing can exist, for the hooks folder and the attributes file. On POSIX,
 * `/dev/null`. Git for Windows reads `/dev/null/pre-commit` as `\dev\null\pre-commit` on the
 * current drive, a folder any account may create, so there it is this Node's own executable: a
 * file, so `node.exe/…/pre-commit` never is.
 */
export const NOWHERE =
  process.platform === 'win32' ? `${process.execPath.replaceAll('\\', '/')}/no-hooks` : '/dev/null';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
/** The person's settings kept in ape's global config, from their system and global config only. */
const CARRIED =
  '^(user\\.(name|email)|core\\.(autocrlf|eol|symlinks|longpaths|fscache|preloadindex)|safe\\.directory|filter\\..+|lfs\\..+)$';
/** Commands that print diffs or content. */
const PRINTS = new Set(['diff', 'show', 'log']);
/** Commands that never read or write the working tree: no attributes are read from it. */
const TREE_ONLY = new Set([
  'cat-file',
  'diff-tree',
  'for-each-ref',
  'log',
  'ls-tree',
  'merge-base',
  'rev-list',
  'rev-parse',
  'show',
]);
/** Options before the subcommand that take the next word. */
const TAKES = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace']);

const withoutGit = (base: NodeJS.ProcessEnv) =>
  Object.fromEntries(
    Object.entries(base).filter(
      (pair): pair is [string, string] =>
        pair[1] !== undefined &&
        !/^(GIT_.*|HOME|XDG_CONFIG_HOME|PAGER|EDITOR|VISUAL)$/i.test(pair[0]),
    ),
  );

interface Own {
  home: string;
  global: string;
  key: string;
  count: number;
}
let own: Own | undefined;

/** A process that is gone: its folder stays behind when it was killed (a test worker, ^C). */
const gone = (pid: number) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
};
/** Ape's own folder for this process: an empty HOME, and the global config file. */
function ownFolder(): Own {
  if (!own) {
    for (const name of readdirSync(tmpdir())) {
      const pid = Number(/^ape-git-(\d+)-/.exec(name)?.[1]);
      if (pid && pid !== process.pid && gone(pid))
        try {
          rmSync(join(tmpdir(), name), { recursive: true, force: true });
        } catch {
          // still in use (a git the gone process started): a later process removes it
        }
    }
    const root = mkdtempSync(join(tmpdir(), `ape-git-${process.pid}-`));
    own = { home: join(root, 'home'), global: join(root, 'gitconfig'), key: '', count: 0 };
    mkdirSync(own.home);
    writeFileSync(own.global, '');
    process.once('exit', () => rmSync(root, { recursive: true, force: true }));
  }
  return own;
}
// Made at load, in the temp folder the process started with (a test may change it later).
ownFolder();

const quote = (value: string) =>
  `"${value
    .replace(/[\\"]/g, (c) => `\\${c}`)
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`;

/** The person's own `CARRIED` settings, from the system and global config, as a config file. */
function carriedText(folder: Own): string {
  const env: Record<string, string> = {
    ...withoutGit(process.env),
    GIT_CEILING_DIRECTORIES: dirname(folder.home),
  };
  for (const key of ['HOME', 'XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM'])
    if (process.env[key]) env[key] = process.env[key] as string;
  const run = spawnSync('git', ['config', '--show-scope', '-z', '--get-regexp', CARRIED], {
    cwd: folder.home,
    env,
    windowsHide: true,
    encoding: 'utf8',
  });
  const items = (run.stdout ?? '').split('\0');
  const lines: string[] = [];
  for (let at = 0; at + 1 < items.length; at += 2) {
    if (!['system', 'global'].includes(items[at] as string)) continue;
    const [key = '', ...value] = (items[at + 1] as string).split('\n');
    const [first, last] = [key.indexOf('.'), key.lastIndexOf('.')];
    // `filter.lfs.clean`: a section, a subsection kept as written, and a name.
    const sub = key.slice(first + 1, last).replace(/[\\"]/g, (c) => `\\${c}`);
    const section = first === last ? key.slice(0, first) : `${key.slice(0, first)} "${sub}"`;
    lines.push(`[${section}]\n\t${key.slice(last + 1)} = ${quote(value.join('\n'))}`);
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/** Ape's global config file, rewritten (as a new file) when the person's may have changed. */
function globalConfig(): string {
  const folder = ownFolder();
  const home = process.env.HOME || homedir();
  const files = [
    process.env.GIT_CONFIG_GLOBAL ?? join(home, '.gitconfig'),
    join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'git', 'config'),
  ];
  const key = [home, process.env.GIT_CONFIG_SYSTEM, ...files]
    .concat(files.map((file) => String(statSync(file, { throwIfNoEntry: false })?.mtimeMs)))
    .join('|');
  if (key !== folder.key) {
    folder.global = join(dirname(folder.home), `gitconfig-${++folder.count}`);
    writeFileSync(folder.global, carriedText(folder));
    folder.key = key;
  }
  return folder.global;
}

const features = new Map<string, { lazy: boolean; attrSource: boolean }>();

/** What this git supports: `--no-lazy-fetch`, and `GIT_ATTR_SOURCE` (2.40 and later). */
export function gitFeatures(exe = 'git') {
  let found = features.get(exe);
  if (!found) {
    const run = (args: string[]) =>
      spawnSync(exe, args, {
        cwd: ownFolder().home,
        env: withoutGit(process.env),
        windowsHide: true,
        encoding: 'utf8',
      });
    const [, major = 0, minor = 0] = (/(\d+)\.(\d+)/.exec(run(['version']).stdout ?? '') ?? []).map(
      Number,
    );
    const lazy = run(['--no-lazy-fetch', 'version']).status === 0;
    found = { lazy, attrSource: major > 2 || (major === 2 && minor >= 40) };
    features.set(exe, found);
  }
  return found;
}

/** Where the subcommand is in `args` (after git's own options), or -1. */
function commandAt(args: readonly string[]): number {
  for (let at = 0; at < args.length; at++) {
    const word = args[at] as string;
    if (TAKES.has(word)) at++;
    else if (!word.startsWith('-')) return at;
  }
  return -1;
}

/** The arguments every studio git call starts with, then `args`; `hooks` keeps the Save's hooks. */
export function safeGitArgs(
  args: readonly string[],
  { hooks = false, exe = 'git' }: { hooks?: boolean; exe?: string } = {},
): string[] {
  const at = commandAt(args);
  const prints = at >= 0 && PRINTS.has(args[at] as string);
  return [
    '--no-pager',
    ...(gitFeatures(exe).lazy ? ['--no-lazy-fetch'] : []),
    ...(hooks ? [] : ['-c', `core.hooksPath=${NOWHERE}`]),
    ...['-c', 'core.fsmonitor=false', '-c', 'credential.helper='],
    ...['-c', `core.attributesFile=${NOWHERE}`, '-c', 'core.pager=cat', '-c', 'core.editor=:'],
    ...(prints ? [...args.slice(0, at + 1), '--no-ext-diff', '--no-textconv'] : []),
    ...(prints ? args.slice(at + 1) : args),
  ];
}

/** The settings no caller overrides. */
const FIXED = {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_ALLOW_PROTOCOL: 'none',
  GIT_NO_LAZY_FETCH: '1',
  GIT_PAGER: 'cat',
  PAGER: 'cat',
  GIT_EDITOR: ':',
  GIT_SEQUENCE_EDITOR: ':',
  GIT_TERMINAL_PROMPT: '0',
  NoDefaultCurrentDirectoryInExePath: '1',
};

/**
 * `base` without its `GIT_*`, HOME, pager and editor, then `extra` (ape's own `GIT_*`, such as an
 * index file or an author), then the fixed settings; with `args`, no attributes from the tree for
 * a command that never reads it. When `base` is a scoped turn's, the carried safe.directory
 * trusts nothing (`startOver`): only the exact worktree trust in `extra` trusts anything.
 */
export function safeGitEnv(
  base: NodeJS.ProcessEnv,
  extra: Record<string, string | undefined> = {},
  args?: readonly string[],
  exe = 'git',
): Record<string, string> {
  const env: Record<string, string> = withoutGit(base);
  for (const [key, value] of Object.entries(extra)) if (value !== undefined) env[key] = value;
  if (scopedTurn(base)) startOver(env);
  const home = ownFolder().home;
  Object.assign(env, FIXED, {
    HOME: home,
    XDG_CONFIG_HOME: home,
    GIT_CONFIG_GLOBAL: globalConfig(),
  });
  const at = args ? commandAt(args) : -1;
  if (at >= 0 && TREE_ONLY.has(args?.[at] as string) && gitFeatures(exe).attrSource)
    env.GIT_ATTR_SOURCE = EMPTY_TREE;
  return env;
}

/**
 * One studio git call in `cwd`: the program, its arguments and options to spawn it with, with a
 * scoped turn's exact worktree trust as safe-git.ts gives it. Throws
 * `GitBusy` while an agent's turn has the repository's git settings changed (git-hold.ts).
 */
export function safeGit(
  cwd: string,
  args: readonly string[],
  extra: Record<string, string | undefined> = {},
) {
  checkHeld(cwd);
  return {
    file: 'git',
    args: safeGitArgs(args),
    options: {
      cwd,
      env: safeGitEnv(process.env, { ...worktreeGitTrust(cwd), ...extra }, args),
      windowsHide: true,
    },
  };
}
