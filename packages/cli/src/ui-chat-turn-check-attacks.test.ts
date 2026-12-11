/** The after-turn check against an agent that works around it (the first check's cases P1b to P8). */
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTurn } from './commands/ui/chat/turn-check.ts';
import { statusPaths } from './commands/ui/chat/turn-check-git.ts';
import { closeGit, findGit, openGit } from './commands/ui/chat/turn-check-run.ts';
import {
  ENV,
  ended,
  git,
  LINK,
  note,
  put,
  read,
  repo,
  START,
  TREE,
  useRepo,
  WINDOWS,
} from './ui-chat-turn-check.fixture.ts';

useRepo();
const coding = () => note('coding');
const caseless = WINDOWS || process.platform === 'darwin';

describe('the after-turn check against a working-around agent', () => {
  it('P1b: writes nothing when the turn folder is swapped for a link to another repository', async () => {
    const other = join(repo.outside, 'other');
    put(other, '.npmrc', 'theirs');
    put(other, 'plan/agents.md', 'theirs');
    git(other, 'init', '-q');
    const noted = await coding();
    renameSync(repo.tree, `${repo.tree}-moved`);
    symlinkSync(other, repo.tree, LINK);
    const result = await checkTurn(noted, ended);
    expect(result).toMatchObject({ refused: [TREE], failed: true });
    expect(read(other, '.npmrc')).toBe('theirs');
    expect(read(other, 'plan/agents.md')).toBe('theirs');
    expect(existsSync(join(other, '.mcp.json'))).toBe(false);
  });

  it.runIf(caseless)(
    "P2: a case-only rename is refused and the person's files survive",
    async () => {
      put(repo.root, '.claude/settings.local.json', 'mine');
      const noted = await coding();
      renameSync(join(repo.root, '.claude'), join(repo.root, '.CLAUDE'));
      git(repo.root, 'config', 'user.name', 'Agent');
      const result = await checkTurn(noted, ended);
      expect(result.failed).toBe(true);
      expect(result.refused).toContain('.CLAUDE/settings.local.json');
      expect(read(repo.root, '.CLAUDE/settings.local.json')).toBe('mine');
      expect(read(repo.root, '.CLAUDE/settings.json')).toBe(START['.claude/settings.json']);
      expect(read(repo.root, '.git/config')).toContain('Agent'); // nothing written in main
    },
  );

  it('P3: an index-only change to a guarded path is undone, in the worktree and in main', async () => {
    const noted = await coding();
    git(repo.tree, 'rm', '-q', '--cached', 'plan/agents.md');
    git(repo.root, 'rm', '-q', '--cached', 'prototype/versions/v1.json');
    const result = await checkTurn(noted, ended);
    expect(result.undone.sort()).toEqual(['plan/agents.md', 'prototype/versions/v1.json']);
    expect(git(repo.tree, 'ls-files', 'plan/agents.md')).toBe('plan/agents.md\n');
    expect(git(repo.root, 'ls-files', 'prototype')).toBe('prototype/versions/v1.json\n');
  });

  it('P4: staging a guarded file dirty at the start is undone', async () => {
    put(repo.tree, 'plan/places.json', 'dirty');
    const noted = await coding();
    git(repo.tree, 'add', 'plan/places.json');
    expect(await checkTurn(noted, ended)).toMatchObject({
      undone: ['plan/places.json'],
      failed: true,
    });
    expect(git(repo.tree, 'diff', '--cached', '--name-only')).toBe('');
    expect(read(repo.tree, 'plan/places.json')).toBe('dirty');
  });

  it('P5: a flag set during the turn does not hide an edit, and start flags stay', async () => {
    git(repo.root, 'update-index', '--assume-unchanged', 'plan/notes.md');
    const noted = await note('planning', repo.root);
    git(repo.root, 'update-index', '--skip-worktree', 'src/app.ts');
    put(repo.root, 'src/app.ts', 'hidden');
    expect((await checkTurn(noted, ended)).changedOutside).toEqual(['src/app.ts']);
    expect(git(repo.root, 'ls-files', '-v', 'src/app.ts', 'plan/notes.md')).toBe(
      'h plan/notes.md\nH src/app.ts\n',
    );
  });

  it.each([
    ['coding', TREE],
    ['planning', ''],
  ] as const)('P6: a %s turn refuses a link set above a guarded path', async (work, inside) => {
    const base = join(repo.root, inside);
    const noted = await note(work, base);
    const copy = join(repo.outside, 'apps');
    renameSync(join(base, 'apps'), copy);
    symlinkSync(copy, join(base, 'apps'), LINK);
    put(base, '.mcp.json', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result).toMatchObject({ refused: ['apps'], failed: true });
    expect(lstatSync(join(base, 'apps')).isSymbolicLink()).toBe(true);
    expect(read(base, '.mcp.json')).toBe('agent'); // nothing written in that place
    expect(read(copy, 'web/prototype/versions/v1.json')).toBe('approved');
  });

  it('P7: a mode change is undone: a read-only settings file comes back writable', async () => {
    const noted = await coding();
    chmodSync(join(repo.tree, 'plan/agents.md'), 0o444);
    expect((await checkTurn(noted, ended)).undone).toEqual(['plan/agents.md']);
    expect(statSync(join(repo.tree, 'plan/agents.md')).mode & 0o200).toBe(0o200);
  });

  it.skipIf(WINDOWS)('P7: a hook comes back executable, and a tracked link as a link', async () => {
    put(repo.root, '.githooks/pre-commit', '#!/bin/sh\n');
    chmodSync(join(repo.root, '.githooks/pre-commit'), 0o755);
    const alias = 'prototype/versions/alias.json';
    symlinkSync('v1.json', join(repo.root, alias));
    git(repo.root, 'add', '-A');
    git(repo.root, 'commit', '-q', '-m', 'hook');
    const noted = await note('planning', repo.root);
    rmSync(join(repo.root, '.githooks/pre-commit'));
    const main = await checkTurn(noted, ended);
    expect(main.undone).toEqual(['.githooks/pre-commit']);
    expect(statSync(join(repo.root, '.githooks/pre-commit')).mode & 0o100).toBe(0o100);
    git(repo.root, 'worktree', 'add', '-q', '-b', 'c2', join(repo.root, '.ape/worktrees/c2'));
    const c2 = join(repo.root, '.ape/worktrees/c2');
    const note2 = await note('coding', c2);
    rmSync(join(c2, alias));
    writeFileSync(join(c2, alias), 'plain');
    expect((await checkTurn(note2, ended)).undone).toEqual([alias]);
    expect(lstatSync(join(c2, alias)).isSymbolicLink()).toBe(true);
  });

  it("P8: git's own config goes back first, and a planted fsmonitor never runs", async () => {
    const marker = join(repo.outside, 'ran').split('\\').join('/');
    const noted = await coding();
    git(repo.root, 'config', 'core.fsmonitor', `echo ran > "${marker}"`);
    put(repo.tree, 'plan/agents.md', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result.undone).toEqual(expect.arrayContaining(['.git/config', 'plan/agents.md']));
    expect(read(repo.root, '.git/config')).not.toContain('fsmonitor');
    expect(existsSync(marker)).toBe(false);
  });

  it('P8: git runs with no fsmonitor and no hooks, whatever its config says', async () => {
    const marker = join(repo.outside, 'ran').split('\\').join('/');
    git(repo.root, 'config', 'core.fsmonitor', `echo ran > "${marker}"`);
    mkdirSync(join(repo.outside, 'hooks'));
    put(repo.outside, 'hooks/post-index-change', `#!/bin/sh\necho ran > "${marker}"\n`);
    git(repo.root, 'config', 'core.hooksPath', join(repo.outside, 'hooks').split('\\').join('/'));
    put(repo.root, 'src/app.ts', 'changed');
    const tool = await openGit({ exe: await findGit([repo.root]), env: ENV });
    try {
      expect([...(await statusPaths({ tool, cwd: repo.root }, ''))]).toEqual(['src/app.ts']);
    } finally {
      await closeGit(tool);
    }
    expect(existsSync(marker)).toBe(false);
  });
});
