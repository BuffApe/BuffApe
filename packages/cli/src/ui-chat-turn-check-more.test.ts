/** The after-turn check failing closed, HEAD, ignore rules, the cap, speed, and the process tie. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { holdFiles } from './commands/ui/chat/permissions.ts';
import { checkTurn } from './commands/ui/chat/turn-check.ts';
import { ended, git, note, put, read, repo, TREE, useRepo } from './ui-chat-turn-check.fixture.ts';

useRepo();
const coding = () => note('coding');

describe('the after-turn check, failing closed and the rest', () => {
  it('P12b: names what it undid and what it left when a stale index lock stops it', async () => {
    const noted = await coding();
    put(repo.root, '.mcp.json', 'agent');
    put(repo.tree, 'plan/agents.md', 'agent');
    git(repo.tree, 'rm', '-q', '--cached', 'plan/places.json');
    put(repo.root, '.git/worktrees/c1/index.lock', '');
    const result = await checkTurn(noted, ended);
    expect(result).toMatchObject({ unfinished: [TREE], failed: true });
    expect(result.undone).toEqual(['.mcp.json']);
    expect(result.changedOutside).toContain('plan/agents.md');
    expect(read(repo.tree, 'plan/agents.md')).toBe('agent'); // nothing more written
  });

  it("P10: puts the worktree's HEAD back on its branch and leaves the tips", async () => {
    const noted = await coding();
    git(repo.tree, 'switch', '-q', '-c', 'other');
    put(repo.tree, 'src/app.ts', 'other');
    git(repo.tree, 'commit', '-q', '-am', 'other');
    const result = await checkTurn(noted, ended);
    expect(result.undone).toContain('HEAD');
    expect(git(repo.tree, 'symbolic-ref', 'HEAD')).toBe('refs/heads/c1\n');
    expect(git(repo.root, 'log', '-1', '--format=%s', 'other')).toBe('other\n');
  });

  it('puts back a file dirty at the start that the agent reset to HEAD', async () => {
    put(repo.tree, 'plan/places.json', 'dirty');
    const noted = await coding();
    git(repo.tree, 'checkout', '--', 'plan/places.json');
    expect((await checkTurn(noted, ended)).undone).toEqual(['plan/places.json']);
    expect(read(repo.tree, 'plan/places.json')).toBe('dirty');
  });

  it("puts back the hold files in git's folder", async () => {
    const noted = await coding();
    put(repo.root, `.git/${holdFiles[0]}`, 'held');
    expect((await checkTurn(noted, ended)).undone).toEqual([`.git/${holdFiles[0]}`]);
    expect(existsSync(join(repo.root, `.git/${holdFiles[0]}`))).toBe(false);
  });

  it('gives main no scope while the turn runs in a worktree', async () => {
    const noted = await coding();
    put(repo.root, 'src/app.ts', 'agent');
    expect(await checkTurn(noted, ended)).toMatchObject({ changedOutside: ['src/app.ts'] });
  });

  it('never deletes a gitlink folder or a nested repository; it names them', async () => {
    const noted = await note('planning', repo.root);
    const sha = git(repo.root, 'rev-parse', 'HEAD').trim();
    put(repo.root, 'src/sub/file.txt', 'x');
    git(repo.root, 'update-index', '--add', '--cacheinfo', `160000,${sha},src/sub`);
    put(repo.root, 'src/nested/file.txt', 'x');
    git(join(repo.root, 'src/nested'), 'init', '-q');
    const result = await checkTurn(noted, ended);
    expect(result.changedOutside.sort()).toEqual(['src/nested/', 'src/sub']);
    expect(existsSync(join(repo.root, 'src/sub/file.txt'))).toBe(true);
    expect(existsSync(join(repo.root, 'src/nested/file.txt'))).toBe(true);
  });

  it('waits for the turn to end before it reads anything', async () => {
    const noted = await coding();
    const late = new Promise<void>((done) =>
      setTimeout(() => {
        put(repo.tree, 'plan/agents.md', 'late');
        done();
      }, 50),
    );
    expect((await checkTurn(noted, late)).undone).toEqual(['plan/agents.md']);
  });

  it('settles 300 changed paths quickly, under load too', { timeout: 120_000 }, async () => {
    /** One check of `count` changed guarded paths, and how long it took. */
    const timed = async (count: number) => {
      const noted = await coding();
      for (let i = 0; i < count; i++)
        put(repo.tree, `prototype/versions/n${count}/f${i}.json`, `${i}`);
      git(repo.tree, 'add', '-A');
      const started = performance.now();
      const result = await checkTurn(noted, ended);
      const took = performance.now() - started;
      expect(result.undone).toHaveLength(count);
      expect(git(repo.tree, 'status', '--porcelain')).toBe('');
      return took;
    };
    // The cap follows the load: the slower of two 30-path checks, one before and one after. Git's
    // own runs dominate, so ten times the paths took 1 to 4 times as long, loaded or not; a walk
    // per path (quadratic) took 10 to 20 times as long.
    const before = await timed(30);
    const many = await timed(300);
    const few = Math.max(before, await timed(30));
    console.info(
      `turn check: 30 changed paths in ${Math.round(few)} ms, 300 in ${Math.round(many)}`,
    );
    expect(many).toBeLessThan(6 * few);
  });
});
