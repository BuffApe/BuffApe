import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pathsHeld } from './commands/process-paths.ts';
import type { Install } from './commands/ui/chat/install.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { ensureWorktree } from './commands/ui/chat/worktree.ts';
import { workFacts } from './commands/ui/worktrees.ts';
import { keptAfterSweep, studioHeld, sweepStudio, treeFacts } from './commands/worktree-sweep.ts';
import { branchTree, clearRepos, commit, git, repo, write } from './test/worktree-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
const none = async () => new Set<string>();

const studio = (root: string, change: string, merged: boolean) =>
  branchTree(root, `change/${change}-work`, join(root, '.ape', 'worktrees', change), merged);

afterEach(clearRepos);

describe("the studio's sweep", () => {
  it('removes a merged, clean, unused worktree and keeps the rest with why', async () => {
    const root = repo();
    const gone = studio(root, 'C-001', true);
    const dirty = studio(root, 'C-002', true);
    write(dirty, 'notes.txt', 'unsaved\n');
    const open = studio(root, 'C-003', false);
    const busy = studio(root, 'C-004', true);
    const other = branchTree(root, 'w1/build', join(root, 'outside-tree'), true);
    const after = await sweepStudio(root, async (_, paths) => {
      return new Set(paths.filter((path) => path.endsWith('C-004')));
    });
    const state = Object.fromEntries(after.map((fact) => [fact.change, fact.state]));
    expect(state).toEqual({
      'C-001': 'removed',
      'C-002': 'dirty',
      'C-003': 'unmerged',
      'C-004': 'inUse',
    });
    expect(existsSync(gone)).toBe(false);
    for (const path of [dirty, open, busy, other]) expect(existsSync(path)).toBe(true);
    // Branches stay, the merged one too.
    expect(git(root, 'branch', '--list', 'change/C-001-work')).toContain('change/C-001-work');
    const busyFact = after.find((fact) => fact.change === 'C-004');
    expect(keptAfterSweep(root, busyFact?.path ?? '')).toBe('inUse');
    const work = await workFacts(root);
    expect(work?.worktrees.find((tree) => tree.change === 'C-004')).toMatchObject({
      merge: 'merged',
      kept: 'inUse',
    });
    expect(work?.worktrees.find((tree) => tree.change === 'C-002')?.kept).toBeUndefined();
    expect(work?.others).toEqual([
      { path: expect.stringMatching(/outside-tree$/), branch: 'w1/build' },
    ]);
  });

  it('keeps every worktree when it cannot tell what is in use', async () => {
    const root = repo();
    const path = studio(root, 'C-001', true);
    const after = await sweepStudio(root, async () => {
      throw new Error('no process table');
    });
    expect(after.map((fact) => fact.state)).toEqual(['inUse']);
    expect(existsSync(path)).toBe(true);
  });

  it('keeps a new branch still at main and a worktree of a running studio turn', async () => {
    const root = repo();
    git(
      root,
      'worktree',
      'add',
      '--quiet',
      '-b',
      'change/C-005-new',
      join(root, '.ape/worktrees/C-005'),
    );
    const running = studio(root, 'C-006', true);
    const store = new ChatStore(root);
    const chat = store.create({ page: 'work', work: 'coding', change: 'C-006' }, 'claude');
    store.save({ ...chat, state: 'running' });
    const facts = await treeFacts(root, { holders: studioHeld });
    const state = Object.fromEntries(facts.map((fact) => [fact.change, fact.state]));
    expect(state['C-005']).toBe('unmerged');
    expect(state['C-006']).toBe('inUse');
    expect(existsSync(running)).toBe(true);
  });

  it('removes packages through Node without following a junction out of the worktree', async () => {
    const root = repo();
    const path = studio(root, 'C-007', true);
    const outside = join(root, 'outside-store');
    mkdirSync(join(outside, 'kept'), { recursive: true });
    write(outside, 'kept/file.txt', 'stays\n');
    // A long path inside the packages folder, and a junction (or link) to a folder outside.
    let deep = join(path, 'node_modules', '.pnpm');
    while (deep.length < 300) deep = join(deep, 'a-long-package-folder-name');
    mkdirSync(deep, { recursive: true });
    writeFileSync(join(deep, 'index.js'), '1');
    symlinkSync(
      outside,
      join(path, 'node_modules', 'linked'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const after = await sweepStudio(root, none);
    expect(after.map((fact) => fact.state)).toEqual(['removed']);
    expect(existsSync(path)).toBe(false);
    expect(readdirSync(join(outside, 'kept'))).toEqual(['file.txt']);
  });
});

describe('which processes hold a path', () => {
  const places = [
    { pid: 10, command: 'node codex exec -C "C:\\Repo\\.ape\\worktrees\\C-001" go' },
    { pid: 11, command: 'bash', cwd: '/repo/.ape/worktrees/C-002/src' },
    { pid: 12, command: 'node /repo/.ape/worktrees/C-0034/x.js' },
    { pid: 13, command: 'node /repo/.ape/worktrees/C-005' },
  ];
  it('matches a command line (any case and slash on Windows) or a working folder inside', () => {
    expect(pathsHeld(['c:/repo/.ape/worktrees/C-001'], places, 1, true)).toEqual(
      new Set(['c:/repo/.ape/worktrees/C-001']),
    );
    expect(pathsHeld(['/repo/.ape/worktrees/C-002'], places, 1, false).size).toBe(1);
  });
  it('never matches a longer sibling name or this process itself', () => {
    expect(pathsHeld(['/repo/.ape/worktrees/C-003'], places, 1, false).size).toBe(0);
    expect(pathsHeld(['/repo/.ape/worktrees/C-005'], places, 13, false).size).toBe(0);
    expect(pathsHeld(['/Repo/.ape/worktrees/C-002'], places, 1, false).size).toBe(0);
  });
});

describe('packages after a catch-up', () => {
  it('reinstalls a worktree whose lockfile changed since its last install', async () => {
    const root = repo();
    mkdirSync(join(root, 'plan', 'changes'), { recursive: true });
    write(root, 'plan/changes/C-010-packages.md', '# Packages\n');
    write(root, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
    commit(root);
    const calls: string[] = [];
    const install: Install = async (cwd) => {
      calls.push(cwd);
      mkdirSync(join(cwd, 'node_modules'), { recursive: true });
      writeFileSync(join(cwd, 'node_modules', '.modules.yaml'), 'layoutVersion: 5\n');
    };
    const tree = await ensureWorktree(root, 'C-010', install);
    await ensureWorktree(root, 'C-010', install);
    expect(calls).toHaveLength(1);
    // Main's lockfile arrives in the worktree (what a catch-up's merge does).
    write(root, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\nimporters: {}\n");
    commit(root);
    git(tree, 'merge', '--quiet', '--no-edit', 'main');
    await ensureWorktree(root, 'C-010', install);
    await ensureWorktree(root, 'C-010', install);
    expect(calls).toHaveLength(2);
  });
});
