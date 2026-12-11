/**
 * The mid-turn hold (git-safety.ts). While an ACP turn runs on a repository, the agent can change
 * git's settings before the after-turn check puts them back, and a studio git call in that window
 * could run a planted filter or driver. So before every studio git call in a held repository, its
 * settings files (the config, its includes, `config.worktree`, `info/attributes`, each worktree's
 * `config.worktree`) are compared with their last good copy, and every `.git` between the call's
 * folder and the top must lead back to the repository. Anything else makes the call `GitBusy`
 * until the check puts them back. A check that could not put them back keeps the repository held
 * until they match again; nothing is refused forever.
 */
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** Thrown instead of running git while an agent's turn has git's settings changed. */
export class GitBusy extends Error {
  readonly repo: string;
  constructor(repo: string) {
    super(`git is held for ${repo}: an agent's turn changed git's settings`);
    this.repo = repo;
  }
}

interface Held {
  top: string;
  gitDir: string;
  /** Git's settings files by absolute path: the last good bytes (undefined: no file). */
  files: Map<string, Buffer | undefined>;
  turns: number;
  stopped: boolean;
}
const held = new Map<string, Held>();

const bytes = (path: string) => {
  try {
    return readFileSync(path);
  } catch {
    return undefined;
  }
};
const changed = (entry: Held) =>
  [...entry.files].some(([path, good]) => {
    const now = bytes(path);
    return !(now === good || (now && good && now.equals(good)));
  });
const inside = (path: string, folder: string) => {
  const rel = relative(folder, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};
/** Every worktree git folder's `config.worktree`; one not noted counts as missing. */
const treeConfigs = (gitDir: string) => {
  try {
    return readdirSync(join(gitDir, 'worktrees')).map((id) =>
      join(gitDir, 'worktrees', id, 'config.worktree'),
    );
  } catch {
    return [];
  }
};

/**
 * Starts holding `repo` (real paths) for a turn: `files` (absolute paths) hold git's settings now,
 * their last good copy. Throws `GitBusy` when another turn there, or a check that could not put
 * them back, left them changed: then the turn must not start.
 */
export function holdGit(repo: { top: string; gitDir: string }, files: string[]): void {
  const entry = held.get(repo.gitDir) ?? { ...repo, files: new Map(), turns: 0, stopped: false };
  if ((entry.turns || entry.stopped) && changed(entry)) throw new GitBusy(repo.top);
  entry.stopped = false;
  if (!entry.turns) entry.files.clear();
  for (const file of [...files, ...treeConfigs(repo.gitDir)])
    if (!entry.files.has(file)) entry.files.set(file, bytes(file));
  entry.turns++;
  held.set(repo.gitDir, entry);
}

/** Ends a turn's hold; `restored` says the check put git's settings back. */
export function releaseGit(gitDir: string, restored: boolean): void {
  const entry = held.get(gitDir);
  if (!entry) return;
  entry.turns = Math.max(0, entry.turns - 1);
  entry.stopped ||= !restored || changed(entry);
  if (!entry.turns && !entry.stopped) held.delete(gitDir);
}

/** The repository a `.git` at `dir` leads to: its folder, or a worktree's link's common folder. */
function leadsTo(dir: string): string | undefined {
  const link = join(dir, '.git');
  const found = lstatSync(link, { throwIfNoEntry: false });
  if (!found) return undefined;
  if (found.isDirectory()) return realpathSync.native(link);
  const line = /^gitdir: (.+)$/m.exec(bytes(link)?.toString('utf8') ?? '');
  if (!line || !found.isFile()) return '';
  const own = realpathSync.native(resolve(dir, (line[1] as string).trim()));
  const common = bytes(join(own, 'commondir'))?.toString('utf8').trim();
  // A separate git folder, or a worktree's own folder in the repository's `worktrees`.
  return common && dirname(own).endsWith('worktrees')
    ? realpathSync.native(resolve(own, common))
    : own;
}

/** Throws `GitBusy` when a studio git call in `cwd` must wait for an after-turn check. */
export function checkHeld(cwd: string): void {
  if (!held.size) return;
  let real: string;
  try {
    real = realpathSync.native(cwd);
  } catch {
    return; // git itself fails in a folder that is not there
  }
  for (const entry of held.values()) {
    if (!inside(real, entry.top) && !inside(real, entry.gitDir)) continue;
    let bad: boolean;
    try {
      for (const file of treeConfigs(entry.gitDir))
        if (!entry.files.has(file)) entry.files.set(file, undefined);
      bad = changed(entry);
      for (let dir = real; !bad && inside(dir, entry.top); dir = dirname(dir)) {
        const to = leadsTo(dir);
        bad = to !== undefined && to !== entry.gitDir;
        if (dir === entry.top) break;
      }
    } catch {
      bad = true;
    }
    if (bad) throw new GitBusy(entry.top);
    if (entry.stopped && !entry.turns) held.delete(entry.gitDir);
  }
}
