/** The after-turn check's refs, matched exactly, and the objects behind them (the redesign recheck). */
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { checkTurn } from './commands/ui/chat/turn-check.ts';
import { CLEAN, ended, git, note, put, read, repo, useRepo } from './ui-chat-turn-check.fixture.ts';

useRepo();
const coding = () => note('coding');
const planning = () => note('planning', repo.root);
const sha = (cwd: string, rev: string) => git(cwd, 'rev-parse', rev).trim();
const sameTree = (parent: string) =>
  git(repo.root, 'commit-tree', `${parent}^{tree}`, '-p', parent, '-m', 'moved').trim();
/** Windows and macOS: one file per case-folded name. */
const CASELESS = (() => {
  const temp = mkdtempSync(join(tmpdir(), 'turn-check-case-'));
  try {
    writeFileSync(join(temp, 'a'), '');
    return existsSync(join(temp, 'A'));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
})();
/** Adds refs to packed-refs only, as an agent can: on Windows and macOS no loose file is touched. */
const pack = (...lines: string[]) =>
  writeFileSync(join(repo.root, '.git/packed-refs'), lines.map((line) => `${line}\n`).join(''));

describe("the after-turn check's ref names", () => {
  it.each([
    ['P1', 'Main', planning],
    ['P1b', 'MAIN', coding],
  ])('%s: refs/heads/%s is named as a case variant, and main stays', async (_, name, start) => {
    const main = sha(repo.root, 'main');
    const noted = await start();
    pack(`${main} refs/heads/${name}`);
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      refused: [`refs/heads/${name}`],
      failed: true,
    });
    expect(
      git(repo.root, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/main'),
    ).toBe(`refs/heads/main ${main}\n`);
    expect(git(repo.root, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main\n');
  });

  it('a replace ref spelled like a noted one in another case is never deleted, and stops git', async () => {
    const head = sha(repo.root, 'HEAD');
    const moved = sameTree(head);
    git(repo.root, 'replace', head, moved);
    const noted = await planning();
    pack(`${moved} refs/replace/${head.toUpperCase()}`);
    put(repo.root, '.mcp.json', 'agent');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['.mcp.json'],
      refused: [`refs/replace/${head.toUpperCase()}`],
      unfinished: ['product'],
      failed: true,
    });
    expect(git(repo.root, 'rev-parse', `refs/replace/${head}`).trim()).toBe(moved);
    expect(read(repo.root, '.mcp.json')).toBe('agent'); // no git call, no write after
  });

  it.each(['REPLACE', 'Replace'])(
    'M3: refs/%s/<id> is named as a replace ref in another case',
    async (spelled) => {
      const head = sha(repo.root, 'HEAD');
      const noted = await planning();
      pack(`${sameTree(head)} refs/${spelled}/${head}`);
      expect(await checkTurn(noted, ended)).toEqual({
        ...CLEAN,
        refused: [`refs/${spelled}/${head}`],
        failed: true,
      });
    },
  );

  it.runIf(CASELESS)(
    'a loose Main shadowing a packed main is caught by the exact re-read; git stops',
    async () => {
      const main = sha(repo.root, 'main');
      const noted = await planning();
      pack(`${main} refs/heads/main`);
      rmSync(join(repo.root, '.git/refs/heads/main'));
      writeFileSync(join(repo.root, '.git/refs/heads/Main'), `${sameTree(main)}\n`);
      put(repo.root, '.mcp.json', 'agent');
      expect(await checkTurn(noted, ended)).toEqual({
        ...CLEAN,
        changedOutside: ['.mcp.json'],
        refused: ['refs/heads/Main', 'refs/heads/main'],
        unfinished: ['product'],
        failed: true,
      });
      expect(read(repo.root, '.mcp.json')).toBe('agent'); // no git call, no write after
    },
  );

  it('P4: main made a symbolic ref goes back as a real ref at its noted commit', async () => {
    const main = sha(repo.root, 'main');
    const noted = await coding();
    git(repo.root, 'symbolic-ref', 'refs/heads/main', 'refs/heads/c1');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['refs/heads/main'],
      failed: true,
    });
    expect(() => git(repo.root, 'symbolic-ref', '-q', 'refs/heads/main')).toThrow();
    expect(sha(repo.root, 'main')).toBe(main);
  });

  it('P11: main goes back first, whatever another ref holds', async () => {
    const main = sha(repo.root, 'main');
    git(repo.root, 'update-ref', 'refs/a', main); // sorts before refs/heads/main
    const noted = await planning();
    git(repo.root, 'update-ref', 'refs/a', sha(repo.root, 'main:src/app.ts'));
    git(repo.root, 'update-ref', 'refs/heads/main', sameTree(main));
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['refs/heads/main'],
      unfinished: ['product'],
      failed: true,
    });
    expect(sha(repo.root, 'main')).toBe(main);
  });

  it('P13: a tag and another branch moved to a settings change fail a coding turn', async () => {
    const noted = await coding();
    put(repo.tree, '.mcp.json', 'agent');
    git(repo.tree, 'commit', '-q', '-am', 'settings'); // the turn's own branch may
    git(repo.tree, 'tag', 't');
    git(repo.tree, 'branch', 'other');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['refs/heads/other:.mcp.json', 'refs/tags/t:.mcp.json'],
      failed: true,
    });
  });

  it("P15: the worktree's own refs are read and compared", async () => {
    const noted = await coding();
    put(repo.tree, '.mcp.json', 'agent');
    git(repo.tree, 'commit', '-q', '-am', 'settings');
    git(repo.tree, 'update-ref', 'refs/bisect/bad', 'HEAD');
    git(repo.tree, 'update-ref', 'refs/worktree/kept', 'HEAD');
    git(repo.tree, 'reset', '-q', '--hard', 'HEAD~1');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: [
        'worktrees/c1/refs/bisect/bad:.mcp.json',
        'worktrees/c1/refs/worktree/kept:.mcp.json',
      ],
      failed: true,
    });
  });
});

describe("the after-turn check's objects", () => {
  it('P18: a guarded object rewritten with the same id fails the turn, and no git call follows', async () => {
    const noted = await planning();
    const blob = sha(repo.root, 'main:prototype/versions/v1.json');
    const file = join(repo.root, '.git/objects', blob.slice(0, 2), blob.slice(2));
    chmodSync(file, 0o644);
    writeFileSync(file, deflateSync('blob 6\0forged'));
    expect(git(repo.root, 'show', 'main:prototype/versions/v1.json')).toBe('forged');
    put(repo.root, '.mcp.json', 'agent');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: [
        'refs/heads/main:apps/web/prototype/versions/v1.json',
        'refs/heads/main:prototype/versions/v1.json',
        '.mcp.json',
      ],
      unfinished: ['product'],
      failed: true,
    });
    expect(read(repo.root, '.mcp.json')).toBe('agent');
  });

  it("P18: checks the turn's own branch with its own guard", async () => {
    const noted = await coding();
    put(repo.tree, 'plan/notes.md', 'mine');
    git(repo.tree, 'commit', '-q', '-am', 'work');
    const blob = sha(repo.tree, 'HEAD:plan/agents.md');
    const file = join(repo.root, '.git/objects', blob.slice(0, 2), blob.slice(2));
    chmodSync(file, 0o644);
    writeFileSync(file, deflateSync('blob 5\0level'));
    const result = await checkTurn(noted, ended);
    // Shared with main, the object is named where it was met first: the default branch.
    expect(result.changedOutside).toContain('refs/heads/main:plan/agents.md');
    expect(result.unfinished.sort()).toEqual(['.ape/worktrees/c1', 'product']);
  });
});
