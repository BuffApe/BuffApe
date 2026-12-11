/**
 * The objects noted along the guarded paths before the turn and hashed after it (the fix 3
 * recheck's MUST 2 and mutation M1), and `readVerified`, the studio's checked read of main.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  checkTurn,
  readVerified as readAsync,
  readVerifiedSync,
} from './commands/ui/chat/turn-check.ts';
import {
  CLEAN,
  ended,
  fixed,
  git,
  gitEnv,
  note,
  put,
  read,
  repo,
  useRepo,
} from './ui-chat-turn-check.fixture.ts';

useRepo();
const sha = (rev: string) => git(repo.root, 'rev-parse', rev).trim();
const run = (args: string[], input?: string) =>
  execFileSync('git', args, { cwd: repo.root, env: gitEnv(), input, windowsHide: true });
/** An object's bytes after its header. */
const raw = (type: string, id: string) => run(['cat-file', type, id]);
/** Rewrites a loose object in place: the same id, other bytes. */
function forge(id: string, type: string, body: Buffer) {
  const file = join(repo.root, '.git/objects', id.slice(0, 2), id.slice(2));
  chmodSync(file, 0o644);
  writeFileSync(file, deflateSync(Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body])));
}
/** The bytes of a tree like `id` without the entries named in `drop`. */
function without(id: string, ...drop: string[]): Buffer {
  const lines = git(repo.root, 'ls-tree', id)
    .split('\n')
    .filter((line) => line && !drop.includes(line.split('\t')[1] ?? ''));
  return raw(
    'tree',
    run(['mktree'], `${lines.join('\n')}\n`)
      .toString()
      .trim(),
  );
}
/** Main's commit pointing at another tree. */
const forgeCommit = () => {
  const commit = sha('main');
  const body = raw('commit', commit)
    .toString()
    .replace(/^tree \w+/, `tree ${sha('main:src')}`);
  forge(commit, 'commit', Buffer.from(body));
};
const gone = (rev: string) => expect(() => git(repo.root, 'show', rev)).toThrow();

describe("the after-turn check's noted objects", () => {
  it('MUST 2: main:prototype forged without versions fails the turn; no git call follows', async () => {
    const noted = await note('planning', repo.root);
    forge(sha('main:prototype'), 'tree', raw('tree', sha('main:src')));
    gone('main:prototype/versions/v1.json');
    put(repo.root, '.mcp.json', 'agent');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: [
        'refs/heads/main:apps/web/prototype',
        'refs/heads/main:prototype',
        '.mcp.json',
      ],
      unfinished: ['product'],
      failed: true,
    });
    expect(read(repo.root, '.mcp.json')).toBe('agent');
  });

  it('MUST 2: main:plan forged without the level files fails the turn', async () => {
    const noted = await note('planning', repo.root);
    forge(sha('main:plan'), 'tree', without(sha('main:plan'), 'agents.md', 'places.json'));
    gone('main:plan/agents.md');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['refs/heads/main:plan'],
      unfinished: ['product'],
      failed: true,
    });
  });

  it("M1: a forged tree on the turn's own branch is named there", async () => {
    const noted = await note('coding');
    forge(sha('c1:plan'), 'tree', without(sha('c1:plan'), 'agents.md', 'places.json'));
    const result = await checkTurn(noted, ended);
    expect(result.changedOutside).toEqual(['refs/heads/main:plan']); // c1 shares main's tree
    expect(result.unfinished.sort()).toEqual(['.ape/worktrees/c1', 'product']);
  });

  it("M1: main's commit forged to another tree fails the turn and names main", async () => {
    const noted = await note('planning', repo.root);
    forgeCommit();
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['refs/heads/main'],
      unfinished: ['product'],
      failed: true,
    });
  });
});

describe.each([
  ['readVerified', readAsync],
  [
    'readVerifiedSync',
    async (...args: Parameters<typeof readVerifiedSync>) => readVerifiedSync(...args),
  ],
])('%s', (_, readVerified) => {
  const MAIN = 'refs/heads/main';

  it('reads a file at a ref, and nothing where no file is', async () => {
    expect((await readVerified(fixed(), MAIN, 'plan/agents.md'))?.toString()).toBe('level: guide');
    expect(await readVerified(fixed(), MAIN, 'plan/none.md')).toBeUndefined();
    expect(await readVerified(fixed(), MAIN, 'src/app.ts/x')).toBeUndefined();
    await expect(readVerified(fixed(), MAIN, 'plan')).rejects.toThrow('not a file');
    await expect(readVerified(fixed(), MAIN, '../x')).rejects.toThrow('cannot read');
  });

  it('throws on a forged blob', async () => {
    forge(sha('main:plan/agents.md'), 'blob', Buffer.from('level: auto'));
    expect(git(repo.root, 'show', 'main:plan/agents.md')).toBe('level: auto');
    await expect(readVerified(fixed(), MAIN, 'plan/agents.md')).rejects.toThrow('match its id');
  });

  it('throws on a forged tree that drops the path, where git sees nothing', async () => {
    forge(sha('main:plan'), 'tree', without(sha('main:plan'), 'agents.md'));
    gone('main:plan/agents.md');
    await expect(readVerified(fixed(), MAIN, 'plan/agents.md')).rejects.toThrow('match its id');
  });

  it('throws on a forged commit', async () => {
    forgeCommit();
    await expect(readVerified(fixed(), MAIN, 'plan/agents.md')).rejects.toThrow('match its id');
  });
});
