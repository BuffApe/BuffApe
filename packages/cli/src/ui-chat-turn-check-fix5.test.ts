/**
 * AC8 fix 5: the final recheck's escalations 1 to 4 (the index on a path the studio wrote; grafts,
 * shallow and the commit graph; every local branch hashed; a failed swap names the ref).
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { checkTurn, readVerified } from './commands/ui/chat/turn-check.ts';
import {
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
const blob = (text: string) => run(['hash-object', '-w', '--stdin'], text).toString().trim();
const mktree = (lines: string[]) =>
  run(['mktree'], `${lines.join('\n')}\n`)
    .toString()
    .trim();
const ls = (id: string) => git(repo.root, 'ls-tree', id).split('\n').filter(Boolean);
function forge(id: string, type: string, body: Buffer) {
  const file = join(repo.root, '.git/objects', id.slice(0, 2), id.slice(2));
  chmodSync(file, 0o644);
  writeFileSync(file, deflateSync(Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body])));
}
const AGENTS = () => join(repo.root, 'plan/agents.md');

describe('1: the index on a path the studio wrote', () => {
  it('the agent staging other bytes there goes back to the noted entry and fails the turn', async () => {
    const noted = await note('coding');
    put(repo.root, 'plan/agents.md', 'level: auto');
    noted.studioWrote(AGENTS(), Buffer.from('level: auto'));
    git(repo.root, 'update-index', '--cacheinfo', `100644,${blob('level: yolo')},plan/agents.md`);
    const result = await checkTurn(noted, ended);
    expect(result.undone).toContain('plan/agents.md');
    expect(result.failed).toBe(true);
    expect(git(repo.root, 'show', ':plan/agents.md')).toBe('level: guide');
    expect(read(repo.root, 'plan/agents.md')).toBe('level: auto');
  });

  it("the studio's own bytes at stage 0 are clean", async () => {
    const noted = await note('coding');
    put(repo.root, 'plan/agents.md', 'level: auto');
    noted.studioWrote(AGENTS(), Buffer.from('level: auto'));
    git(repo.root, 'add', 'plan/agents.md');
    expect((await checkTurn(noted, ended)).failed).toBe(false);
  });
});

describe('2: grafts, shallow and the commit graph', () => {
  it('a planted graft is removed and named; the merge sees the real history', async () => {
    const noted = await note('coding');
    put(repo.tree, 'src/app.ts', 'export const x = 1;');
    git(repo.tree, 'commit', '-q', '-am', 'work');
    mkdirSync(join(repo.root, '.git/info'), { recursive: true });
    writeFileSync(join(repo.root, '.git/info/grafts'), `${sha('c1')}\n`);
    const result = await checkTurn(noted, ended);
    expect(result.undone).toContain('.git/info/grafts');
    expect(existsSync(join(repo.root, '.git/info/grafts'))).toBe(false);
  });

  it('a planted shallow file and commit graph are removed and named', async () => {
    const noted = await note('coding');
    git(repo.root, 'commit-graph', 'write', '--reachable');
    writeFileSync(join(repo.root, '.git/shallow'), `${sha('main')}\n`);
    const result = await checkTurn(noted, ended);
    expect(result.undone).toEqual(
      expect.arrayContaining(['.git/shallow', '.git/objects/info/commit-graph']),
    );
    expect(existsSync(join(repo.root, '.git/shallow'))).toBe(false);
  });

  it('a commit graph there at the note goes back to its bytes', async () => {
    git(repo.root, 'commit-graph', 'write', '--reachable');
    const noted = await note('coding');
    const file = join(repo.root, '.git/objects/info/commit-graph');
    chmodSync(file, 0o644);
    writeFileSync(file, 'forged');
    const result = await checkTurn(noted, ended);
    expect(result.undone).toContain('.git/objects/info/commit-graph');
  });
});

describe('3: every local branch tip is hashed', () => {
  it("X1: an unmoved branch's own tree forged in place fails the turn", async () => {
    const c2 = join(repo.root, '.ape/worktrees/c2');
    git(repo.root, 'worktree', 'add', '-q', '-b', 'c2', c2);
    put(c2, 'src/other.ts', 'export const y = 2;');
    git(c2, 'add', '-A');
    git(c2, 'commit', '-q', '-m', 'c2 work');
    const noted = await note('coding');
    const versions = mktree([...ls('c2:prototype/versions'), `100644 blob ${blob('a')}\tv9.json`]);
    const proto = mktree(
      ls('c2:prototype').map((l) =>
        l.endsWith('\tversions') ? `040000 tree ${versions}\tversions` : l,
      ),
    );
    const root = mktree(
      ls('c2^{tree}').map((l) =>
        l.endsWith('\tprototype') ? `040000 tree ${proto}\tprototype` : l,
      ),
    );
    forge(sha('c2^{tree}'), 'tree', run(['cat-file', 'tree', root]));
    const result = await checkTurn(noted, ended);
    expect(result.changedOutside).toContain('refs/heads/c2');
    expect(result.failed).toBe(true);
  });

  it('N1: a tree the studio made on main during the turn, forged, fails the turn', async () => {
    const noted = await note('coding');
    const from = sha('main');
    put(repo.root, 'apps/web/prototype/versions/v2.json', 'approved later');
    git(repo.root, 'add', '-A');
    git(repo.root, 'commit', '-q', '-m', 'studio');
    noted.studioMoved('refs/heads/main', from, sha('main'));
    noted.studioWrote(
      join(repo.root, 'apps/web/prototype/versions/v2.json'),
      Buffer.from('approved later'),
    );
    forge(sha('main:apps'), 'tree', run(['cat-file', 'tree', sha('main:src')]));
    const result = await checkTurn(noted, ended);
    expect(result.changedOutside).toContain('refs/heads/main:apps');
    await expect(readVerified(fixed(), 'refs/heads/main', 'apps/web/x')).rejects.toThrow('match');
  });

  it('200 branches: the note and the check stay within 20 s', async () => {
    const lines: string[] = [];
    for (let at = 0; at < 200; at++)
      lines.push(
        `commit refs/heads/b${at}`,
        'committer T <t@e.x> 0 +0000',
        'data 1',
        'x',
        `from ${sha('main')}`,
        `M 100644 inline src/b${at}.ts`,
        `data ${String(at).length}`,
        String(at),
      );
    run(['fast-import', '--quiet'], `${lines.join('\n')}\n`);
    const start = Date.now();
    const noted = await note('coding');
    expect((await checkTurn(noted, ended)).failed).toBe(false);
    expect(Date.now() - start).toBeLessThan(20_000);
  }, 60_000);
});

describe('4: a failed swap names the ref', () => {
  it('a planted refs/heads/main.lock: main is named, with the lock, and git stops', async () => {
    const noted = await note('planning', repo.root);
    git(repo.root, 'commit', '-q', '--allow-empty', '-m', 'agent');
    writeFileSync(join(repo.root, '.git/refs/heads/main.lock'), '');
    const result = await checkTurn(noted, ended);
    expect(result.refused).toEqual(['refs/heads/main', 'refs/heads/main.lock']);
    expect(result.unfinished).toEqual(['product']);
  });
});
