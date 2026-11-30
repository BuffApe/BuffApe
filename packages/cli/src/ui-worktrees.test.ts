import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workFactsSchema } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mainCommit } from './commands/main-ref.ts';
import { hostGit } from './commands/safe-git.ts';
import { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { listWorktrees, workFacts, worktreeMerge } from './commands/ui/worktrees.ts';

const roots: string[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
const write = (root: string, name: string, text: string) => writeFileSync(join(root, name), text);
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'fixture');
};
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-br28e-'));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'config', 'commit.gpgsign', 'false');
  write(root, 'shared.txt', 'base\n');
  write(root, '.gitignore', '* worktree/\n');
  commit(root);
  return root;
}
function tree(root: string, branch = 'change/C-001-first') {
  const path = join(root, `${branch.split('/').at(-1)} worktree`);
  git(root, 'worktree', 'add', '--quiet', '-b', branch, path);
  return path;
}
function plan(root: string, id: string, shared: string) {
  mkdirSync(join(root, 'plan/changes'), { recursive: true });
  write(
    root,
    `plan/changes/${id}-first.md`,
    `---\nid: ${id}\ntitle: First\nmilestone: M1\ntype: feature\ntouches:\n  modules: [people]\n  screens: [${shared}]\n  tables: [people]\n  services: []\ndoneWhen: [pnpm verify]\n---\nA change.\n`,
  );
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(join(tmpdir(), 'buffcore-br28e-')))
      throw new Error('Unexpected test path');
    rmSync(root, { recursive: true, force: true });
  }
});

describe('worktree facts', () => {
  it('lists only change branches, with ahead/behind, raw spaced paths and dirty file counts', async () => {
    const root = fixture();
    const path = tree(root);
    tree(root, 'other/experiment');
    write(path, 'feature.txt', 'change\n');
    commit(path);
    write(root, 'main.txt', 'main\n');
    commit(root);
    write(path, 'shared.txt', 'dirty\n');
    write(path, 'untracked.txt', 'new\n');
    const main = await mainCommit(root, hostGit);
    const head = (await hostGit(path, ['rev-parse', 'HEAD'])).trim();
    const facts = await listWorktrees(root);
    expect(facts).toEqual([
      {
        change: 'C-001',
        branch: 'change/C-001-first',
        path: realpathSync.native(path).replaceAll('\\', '/'),
        ahead: 1,
        behind: 1,
        merge: 'clean',
        dirty: 2,
        revision: `${main}:${head}`,
      },
    ]);
    expect(await listWorktrees(path)).toEqual(facts);
    workFactsSchema.parse({ worktrees: facts, clashes: [], merging: null });
  });

  it('finds a conflict without changing either HEAD or index, including staged work', async () => {
    const root = fixture();
    const path = tree(root);
    write(path, 'shared.txt', 'change\n');
    commit(path);
    write(root, 'shared.txt', 'main\n');
    commit(root);
    write(path, 'staged.txt', 'keep staged\n');
    git(path, 'add', 'staged.txt');
    const before = [root, path].map((cwd) => ({
      head: git(cwd, 'rev-parse', 'HEAD'),
      index: readFileSync(
        git(cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'index').trim(),
      ),
      status: git(cwd, 'status', '--porcelain=v1'),
    }));
    expect((await listWorktrees(root))[0]).toMatchObject({
      ahead: 1,
      behind: 1,
      merge: 'conflict',
      dirty: 1,
    });
    expect(
      [root, path].map((cwd) => ({
        head: git(cwd, 'rev-parse', 'HEAD'),
        index: readFileSync(
          git(cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'index').trim(),
        ),
        status: git(cwd, 'status', '--porcelain=v1'),
      })),
    ).toEqual(before);
  });

  it.each(['2.37.9.windows.1', '1.99.0'])(
    'reports unknown with Git %s and never calls its unsupported merge-tree',
    async (version) => {
      const root = fixture();
      const path = tree(root);
      write(path, 'feature.txt', 'change\n');
      commit(path);
      const commands: string[][] = [];
      const oldGit = async (args: string[], cwd = root) => {
        commands.push(args);
        return args[0] === '--version' ? `git version ${version}` : git(cwd, ...args);
      };
      expect((await listWorktrees(root, oldGit))[0]?.merge).toBe('unknown');
      expect(commands.some((args) => args[0] === 'merge-tree')).toBe(false);
    },
  );

  it('pins the local main commit for both counts and merge preview when a tag is also named main', async () => {
    const root = fixture();
    const path = tree(root);
    write(path, 'shared.txt', 'change\n');
    commit(path);
    write(root, 'shared.txt', 'main\n');
    commit(root);
    const main = await mainCommit(root, hostGit);
    const head = (await hostGit(path, ['rev-parse', 'HEAD'])).trim();
    git(root, 'tag', 'main', 'change/C-001-first');

    const calls: string[][] = [];
    const tapped = async (args: string[], cwd = root) => {
      calls.push(args);
      return hostGit(cwd, args);
    };
    expect((await listWorktrees(root, tapped))[0]).toMatchObject({
      ahead: 1,
      behind: 1,
      merge: 'conflict',
    });
    expect(calls).toContainEqual(['rev-list', '--left-right', '--count', `${main}...${head}`]);
    expect(calls).toContainEqual(['merge-tree', '--write-tree', main, head]);
  });

  it('recognizes change commits merged into main with no fast-forward', async () => {
    const root = fixture();
    const path = tree(root);
    write(root, 'approval.txt', 'saved approval\n');
    commit(root);
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, behind: 1, merge: 'clean' });
    write(path, 'feature.txt', 'change\n');
    commit(path);
    git(root, 'merge', '--no-ff', '-m', 'merge change', 'change/C-001-first');
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, behind: 2, merge: 'merged' });
  });

  it('keeps a later branch ref out of the mergeability fact for the earlier worktree head', async () => {
    const root = fixture();
    const path = tree(root);
    const branch = 'change/C-001-first';
    const source = (await hostGit(path, ['rev-parse', 'HEAD'])).trim();
    write(path, 'feature.txt', 'feature\n');
    commit(path);
    const integrated = (await hostGit(path, ['rev-parse', 'HEAD'])).trim();
    git(root, 'merge', '--no-ff', '-m', 'merge change', branch);
    git(path, 'reset', '--hard', source);
    const main = await mainCommit(root, hostGit);
    const changesDuringRead = async (args: string[], cwd = root) => {
      if (args[0] === 'for-each-ref') git(path, 'reset', '--hard', integrated);
      return hostGit(cwd, args);
    };
    expect((await listWorktrees(root, changesDuringRead))[0]?.merge).toBe('clean');
    expect(worktreeMerge(root, branch, main, source)).toBe('clean');
    expect((await listWorktrees(root))[0]?.merge).toBe('merged');
  });

  it('keeps a fresh branch in flight when main advances without any change commits', async () => {
    const root = fixture();
    tree(root);
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, behind: 0, merge: 'clean' });
    write(root, 'approval.txt', 'saved approval\n');
    commit(root);
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, behind: 1, merge: 'clean' });
  });

  it('keeps a hand fast-forward in flight even after main advances again', async () => {
    const root = fixture();
    const path = tree(root);
    write(path, 'feature.txt', 'change\n');
    commit(path);
    git(root, 'merge', '--ff-only', 'change/C-001-first');
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, behind: 0, merge: 'clean' });
    write(root, 'next.txt', 'next work\n');
    commit(root);
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, behind: 1, merge: 'clean' });
  });

  it.each(['for-each-ref', 'rev-list'])(
    'keeps failed %s merge history probes unknown',
    async (command) => {
      const root = fixture();
      const path = tree(root);
      write(path, 'feature.txt', 'change\n');
      commit(path);
      git(root, 'merge', '--no-ff', '-m', 'merge change', 'change/C-001-first');
      const unavailable = async (args: string[], cwd = root) => {
        if (args[0] === command && !args.includes('--count')) throw new Error('Git failed');
        return git(cwd, ...args);
      };
      expect((await listWorktrees(root, unavailable))[0]).toMatchObject({
        ahead: 0,
        behind: 1,
        merge: 'unknown',
      });
    },
  );

  it('keeps uncommitted work in flight after a no-fast-forward merge', async () => {
    const root = fixture();
    const path = tree(root);
    write(path, 'feature.txt', 'change\n');
    commit(path);
    git(root, 'merge', '--no-ff', '-m', 'merge change', 'change/C-001-first');
    write(path, 'feature.txt', 'more work\n');
    expect((await listWorktrees(root))[0]).toMatchObject({ ahead: 0, dirty: 1, merge: 'clean' });
  });

  it('reads a clean merged worktree again after two minutes, so new uncommitted work in it shows', async () => {
    const root = fixture();
    const path = tree(root);
    write(path, 'feature.txt', 'change\n');
    commit(path);
    git(root, 'merge', '--no-ff', '-m', 'merge change', 'change/C-001-first');
    expect((await listWorktrees(root))[0]).toMatchObject({ merge: 'merged', dirty: 0 });
    write(path, 'feature.txt', 'more work\n');
    // Inside the window the settled fact is served without a status.
    expect((await listWorktrees(root))[0]).toMatchObject({ merge: 'merged', dirty: 0 });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 121_000);
      expect((await listWorktrees(root))[0]).toMatchObject({ merge: 'clean', dirty: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps other worktrees readable when a prunable folder has been deleted', async () => {
    const root = fixture();
    const missing = tree(root);
    const live = tree(root, 'change/C-002-first');
    write(live, 'feature.txt', 'change\n');
    commit(live);
    expect(missing).toBe(join(root, 'C-001-first worktree'));
    rmSync(missing, { recursive: true, force: true });
    const facts = await listWorktrees(root);
    expect(facts.find((item) => item.change === 'C-001')).toMatchObject({
      dirty: 0,
      merge: 'unknown',
    });
    expect(facts.find((item) => item.change === 'C-002')).toMatchObject({
      ahead: 1,
      dirty: 0,
      merge: 'clean',
    });
    expect((await workFacts(root))?.worktrees).toEqual(facts);
  }, 15_000);

  it.each(['fresh', 'contained'])(
    'keeps a dirty %s branch in flight and in clash warnings',
    async (kind) => {
      const root = fixture();
      plan(root, 'C-001', 'members');
      plan(root, 'C-002', 'members');
      commit(root);
      const a = tree(root);
      const b = tree(root, 'change/C-002-first');
      write(b, 'other.txt', 'other change\n');
      commit(b);
      if (kind === 'contained') {
        write(a, 'feature.txt', 'already in main\n');
        commit(a);
        git(root, 'merge', '--ff-only', 'change/C-001-first');
      }
      write(a, 'shared.txt', 'uncommitted work\n');
      const facts = await workFacts(root);
      expect(facts?.worktrees.find((item) => item.change === 'C-001')).toMatchObject({
        ahead: 0,
        dirty: 1,
        merge: 'clean',
      });
      expect(facts?.clashes).toEqual([
        expect.objectContaining({ a: 'C-001', b: 'C-002', shared: ['members', 'people'] }),
      ]);
    },
    15_000,
  );

  it('publishes fresh worktree facts on every studio poll', async () => {
    const root = fixture();
    const path = tree(root);
    const poll = studioState(
      root,
      {
        product: 'Fixture',
        stack: new Stack(root, { app: '', admin: '', api: '' }),
        runner: new Runner(root),
        plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
      },
      async () => [],
    );
    expect((await poll()).work?.worktrees[0]).toMatchObject({ change: 'C-001', dirty: 0 });
    write(path, 'new.txt', 'uncommitted\n');
    expect((await poll()).work?.worktrees[0]?.dirty).toBe(1);
  });

  it('counts a staged rename once and includes untracked files inside directories', async () => {
    const root = fixture();
    const path = tree(root);
    git(path, 'mv', 'shared.txt', 'renamed.txt');
    mkdirSync(join(path, 'new'));
    write(path, 'new/a.txt', 'a');
    write(path, 'new/b.txt', 'b');
    expect((await listWorktrees(root))[0]?.dirty).toBe(3);
  });

  it('keeps failed merge probes unknown and preserves counts when main is unavailable', async () => {
    const root = fixture();
    const path = tree(root);
    write(path, 'feature.txt', 'change\n');
    commit(path);
    const unavailable = async (args: string[], cwd = root) => {
      if (args[0] === 'merge-tree') throw Object.assign(new Error('failed'), { code: 128 });
      return git(cwd, ...args);
    };
    expect((await listWorktrees(root, unavailable))[0]).toMatchObject({
      ahead: 1,
      merge: 'unknown',
    });
    git(root, 'branch', '-m', 'trunk');
    expect((await listWorktrees(root))[0]?.merge).toBe('unknown');
  });

  it('names both active changes and their shared entities, reading each worktree plan', async () => {
    const root = fixture();
    const a = tree(root);
    plan(a, 'C-001', 'members');
    commit(a);
    const b = tree(root, 'change/C-002-first');
    plan(b, 'C-002', 'members');
    commit(b);
    const facts = await workFacts(root);
    expect(facts?.clashes).toEqual([
      {
        a: 'C-001',
        b: 'C-002',
        shared: ['members', 'people'],
        entities: [
          { kind: 'screen', name: 'members' },
          { kind: 'table', name: 'people' },
        ],
      },
    ]);
    expect(facts?.merging).toBeNull();
    git(root, 'merge', '--no-ff', '-m', 'merge change', 'change/C-001-first');
    expect((await workFacts(root))?.clashes).toEqual([]);
  }, 15_000);

  it('leaves unavailable facts absent rather than pretending Git is healthy', async () => {
    const root = mkdtempSync(join(tmpdir(), 'buffcore-br28e-'));
    roots.push(root);
    expect(await workFacts(root)).toBeUndefined();
  });
});
