/** The after-turn check's fixed repository and its refs (the second recheck's cases C1 to C14). */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTurn, noteTurn } from './commands/ui/chat/turn-check.ts';
import {
  CLEAN,
  ENV,
  ended,
  fixed,
  git,
  gitEnv,
  LINK,
  note,
  put,
  read,
  repo,
  TREE,
  useRepo,
} from './ui-chat-turn-check.fixture.ts';

useRepo();
const coding = () => note('coding');
const planning = () => note('planning', repo.root);
const sha = (cwd: string, rev: string) => git(cwd, 'rev-parse', rev).trim();
/** A commit with `parent`'s tree: a move that changes no file. */
const sameTree = (parent: string) =>
  git(repo.root, 'commit-tree', `${parent}^{tree}`, '-p', parent, '-m', 'moved').trim();
/** Every file below `folder`, with its bytes and time. */
const snapshot = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((path) => {
    const found = statSync(join(folder, path));
    return [path, found.mtimeMs, found.isFile() ? readFileSync(join(folder, path), 'hex') : ''];
  });

describe("the after-turn check's fixed repository", () => {
  it('C10: a .git planted between the product and the top refuses the check and the next note', async () => {
    const product = join(repo.root, 'mono/apps/p');
    put(product, 'plan/agents.md', 'level: guide');
    git(repo.root, 'add', '-A');
    git(repo.root, 'commit', '-q', '-m', 'mono');
    const input = { root: product, folder: product, work: 'planning', env: ENV } as const;
    const noted = await noteTurn({ ...input, repo: fixed() });
    const victim = join(repo.outside, 'victim');
    git(join(repo.root, 'mono/apps'), 'init', '-q', '--separate-git-dir', victim);
    put(product, 'plan/agents.md', 'agent');
    const before = snapshot(victim);
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      refused: ['mono/apps/.git'],
      failed: true,
    });
    expect(read(product, 'plan/agents.md')).toBe('agent'); // nothing written
    await expect(noteTurn({ ...input, repo: fixed() })).rejects.toThrow(/mono\/apps\/\.git/);
    expect(snapshot(victim)).toEqual(before);
  });

  it('refuses everything when the git folder is no longer the one noted', async () => {
    const noted = await planning();
    renameSync(join(repo.root, '.git'), join(repo.outside, 'moved.git'));
    cpSync(join(repo.outside, 'moved.git'), join(repo.root, '.git'), { recursive: true });
    put(repo.root, '.mcp.json', 'agent');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      refused: [fixed().gitDir],
      failed: true,
    });
    expect(read(repo.root, '.mcp.json')).toBe('agent');
  });

  it('C6: an index path made of dots names the place', async () => {
    const noted = await coding();
    const blob = sha(repo.tree, ':src/app.ts');
    git(repo.tree, 'update-index', '--add', '--cacheinfo', `100644,${blob},zz`);
    const index = resolve(repo.tree, git(repo.tree, 'rev-parse', '--git-path', 'index').trim());
    const bytes = readFileSync(index);
    Buffer.from('./').copy(bytes, bytes.indexOf('zz\0'));
    createHash('sha1')
      .update(bytes.subarray(0, -20))
      .digest()
      .copy(bytes, bytes.length - 20);
    writeFileSync(index, bytes);
    expect((await checkTurn(noted, ended)).refused).toEqual([TREE]);
  });

  it("C8: reads no ignore file from the agent's HOME or XDG folder", async () => {
    const home = join(repo.outside, 'home');
    put(home, '.config/git/ignore', 'src/\n');
    put(home, 'git/ignore', 'src/\n');
    const env = { ...ENV, HOME: home, XDG_CONFIG_HOME: home };
    const noted = await note('planning', repo.root, { env });
    put(repo.root, 'src/new.ts', 'new');
    expect((await checkTurn(noted, ended)).changedOutside).toEqual(['src/new.ts']);
  });
});

describe("the after-turn check's refs", () => {
  it('C1: a commit on main undone in the files is undone on the branch too', async () => {
    const start = sha(repo.root, 'main');
    const noted = await planning();
    put(repo.root, '.mcp.json', 'agent');
    git(repo.root, 'commit', '-q', '-am', 'agent');
    git(repo.root, 'checkout', 'HEAD~1', '--', '.mcp.json');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['refs/heads/main'],
      failed: true,
    });
    expect(sha(repo.root, 'main')).toBe(start);
  });

  it("C1b: main's branch moved from a worktree goes back", async () => {
    const start = sha(repo.root, 'main');
    const noted = await coding();
    put(repo.tree, 'prototype/versions/v2.json', 'forged');
    git(repo.tree, 'add', '-A');
    git(repo.tree, 'commit', '-q', '-m', 'forged');
    git(repo.tree, 'update-ref', 'refs/heads/main', 'HEAD');
    git(repo.tree, 'reset', '-q', '--hard', 'HEAD~1');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['refs/heads/main'],
      failed: true,
    });
    expect(sha(repo.root, 'main')).toBe(start);
  });

  it("C2: a guarded path in the turn's own branch is named, and the branch left", async () => {
    const noted = await coding();
    put(repo.tree, 'prototype/versions/v2.json', 'forged');
    git(repo.tree, 'add', '-A');
    git(repo.tree, 'commit', '-q', '-m', 'forged');
    const forged = sha(repo.tree, 'HEAD');
    git(repo.tree, 'rm', '-q', '--cached', 'prototype/versions/v2.json');
    rmSync(join(repo.tree, 'prototype/versions/v2.json'));
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['refs/heads/c1:prototype/versions/v2.json'],
      failed: true,
    });
    expect(sha(repo.root, 'c1')).toBe(forged);
  });

  it("keeps a normal commit on the turn's own branch, and a branch it made", async () => {
    const noted = await coding();
    put(repo.tree, 'src/app.ts', 'coded');
    git(repo.tree, 'commit', '-q', '-am', 'work');
    git(repo.tree, 'branch', 'spare');
    expect(await checkTurn(noted, ended)).toEqual(CLEAN);
  });

  it('C3: a replace ref goes away again', async () => {
    const head = sha(repo.root, 'HEAD');
    const noted = await planning();
    git(repo.root, 'replace', head, sameTree(head));
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: [`refs/replace/${head}`],
      failed: true,
    });
    expect(git(repo.root, 'for-each-ref', 'refs/replace')).toBe('');
  });

  it('C3: a replace ref never hides a guarded change in another ref', async () => {
    const noted = await coding();
    put(repo.tree, 'prototype/versions/v2.json', 'forged');
    git(repo.tree, 'add', '-A');
    git(repo.tree, 'commit', '-q', '-m', 'forged');
    const forged = sha(repo.tree, 'HEAD');
    git(repo.tree, 'replace', forged, sameTree(sha(repo.root, 'main')));
    const result = await checkTurn(noted, ended);
    expect(result.changedOutside).toContain('refs/heads/c1:prototype/versions/v2.json');
    expect(result.undone).toContain(`refs/replace/${forged}`);
  });

  it("writes no ref through a link planted in git's refs folder", async () => {
    const noted = await planning();
    const start = sha(repo.root, 'main');
    git(repo.root, 'update-ref', 'refs/heads/main', sameTree(start));
    const moved = join(repo.outside, 'heads');
    renameSync(join(repo.root, '.git/refs/heads'), moved);
    symlinkSync(moved, join(repo.root, '.git/refs/heads'), LINK);
    const before = snapshot(moved);
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      refused: ['.git/refs'],
      failed: true,
    });
    expect(snapshot(moved)).toEqual(before);
  });

  it("C14: main's HEAD switched to another branch goes back", async () => {
    const noted = await planning();
    git(repo.root, 'switch', '-q', '-c', 'other');
    expect(await checkTurn(noted, ended)).toEqual({ ...CLEAN, undone: ['HEAD'], failed: true });
    expect(git(repo.root, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main\n');
  });

  it('leaves a move the studio recorded as its own', async () => {
    const start = sha(repo.root, 'main');
    const noted = await coding();
    const merged = sameTree(start);
    git(repo.root, 'update-ref', 'refs/heads/main', merged, start);
    noted.studioMoved('refs/heads/main', start, merged);
    expect(await checkTurn(noted, ended)).toEqual(CLEAN);
    expect(sha(repo.root, 'main')).toBe(merged);
  });

  it("fails a studio move followed by the agent's, and puts nothing back", async () => {
    const start = sha(repo.root, 'main');
    const noted = await coding();
    const merged = sameTree(start);
    git(repo.root, 'update-ref', 'refs/heads/main', merged, start);
    noted.studioMoved('refs/heads/main', start, merged);
    const agent = sameTree(merged);
    git(repo.tree, 'update-ref', 'refs/heads/main', agent);
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['refs/heads/main'],
      failed: true,
    });
    expect(sha(repo.root, 'main')).toBe(agent);
  });

  it('C5: a changed stage of a guarded path in conflict at the start goes back', async () => {
    const [one, two, three] = ['plan/notes.md', 'plan/places.json', 'src/app.ts'].map((path) =>
      sha(repo.tree, `:${path}`),
    );
    const info = (...lines: string[]) =>
      execFileSync('git', ['update-index', '-z', '--index-info'], {
        cwd: repo.tree,
        env: gitEnv(),
        input: lines.map((line) => `${line}\tplan/agents.md\0`).join(''),
      });
    info(`0 ${'0'.repeat(40)} 0`, `100644 ${one} 1`, `100644 ${two} 2`, `100644 ${three} 3`);
    const start = git(repo.tree, 'ls-files', '-s', 'plan/agents.md');
    const noted = await coding();
    info(`100644 ${one} 2`);
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['plan/agents.md'],
      failed: true,
    });
    expect(git(repo.tree, 'ls-files', '-s', 'plan/agents.md')).toBe(start);
  });
});
