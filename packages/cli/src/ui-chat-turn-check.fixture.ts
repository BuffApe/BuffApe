/** The after-turn check's test repository: a product with a change worktree, in a temp folder. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { type NoteInput, noteTurn } from './commands/ui/chat/turn-check.ts';

export const repo = { root: '', tree: '', outside: '', home: '' };
export const WINDOWS = process.platform === 'win32';
export const LINK = WINDOWS ? 'junction' : 'dir';
export const ended = Promise.resolve();

/** The fixture's own git: no `GIT_*` from the runner, and an empty HOME (no personal git files). */
export const gitEnv = (): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
  HOME: repo.home,
  XDG_CONFIG_HOME: repo.home,
});
export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe', windowsHide: true, env: gitEnv() }).toString();
export const put = (base: string, path: string, text: string) => {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), text);
};
export const read = (base: string, path: string) => readFileSync(join(base, path), 'utf8');
export const CLEAN = { undone: [], changedOutside: [], refused: [], unfinished: [], failed: false };
export const START = {
  '.gitignore': '.ape/worktrees/\n',
  'prototype/versions/v1.json': 'approved',
  'apps/web/prototype/versions/v1.json': 'approved',
  'plan/agents.md': 'level: guide',
  'plan/places.json': '{}',
  'plan/notes.md': 'notes',
  '.mcp.json': '{"servers":{}}',
  '.gemini/settings.json': '{"a":1}',
  '.claude/settings.json': '{"b":1}',
  'src/app.ts': 'export {};',
};

export const TREE = '.ape/worktrees/c1';

/** The agent's allowed environment the tests give the check. */
export const ENV: Record<string, string> = Object.fromEntries(
  ['PATH', 'SYSTEMROOT', 'HOME', 'USERPROFILE', 'TEMP', 'TMP']
    .map((key) => [key, process.env[key]])
    .filter((pair): pair is [string, string] => pair[1] !== undefined),
);

/** The repository as the studio fixes it at start: its top and common git folder. */
export const fixed = (top = repo.root) => ({ top, gitDir: join(top, '.git') });

/** Notes a turn in `folder` (the worktree by default). */
export const note = (work: NoteInput['work'], folder = repo.tree, more?: Partial<NoteInput>) =>
  noteTurn({ root: repo.root, folder, work, env: ENV, repo: fixed(), ...more });

export function useRepo() {
  // Real git in temp folders: each test spawns dozens of git calls, slow on a loaded Windows box.
  vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });
  beforeEach(() => {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'turn-check-')));
    repo.root = join(temp, 'product');
    repo.outside = join(temp, 'outside');
    repo.home = join(temp, 'home');
    for (const folder of [repo.root, repo.outside, repo.home]) mkdirSync(folder);
    git(repo.root, 'init', '-q', '-b', 'main');
    git(repo.root, 'config', 'core.autocrlf', 'false');
    git(repo.root, 'config', 'user.name', 'Test');
    git(repo.root, 'config', 'user.email', 'test@example.com');
    git(repo.root, 'config', 'commit.gpgsign', 'false');
    for (const [path, text] of Object.entries(START)) put(repo.root, path, text);
    git(repo.root, 'add', '-A');
    git(repo.root, 'commit', '-q', '-m', 'start');
    repo.tree = join(repo.root, TREE);
    git(repo.root, 'worktree', 'add', '-q', '-b', 'c1', repo.tree);
  });
  afterEach(() => rmSync(dirname(repo.root), { recursive: true, force: true }));
}
