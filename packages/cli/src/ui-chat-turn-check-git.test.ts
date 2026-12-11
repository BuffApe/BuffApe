/** The after-turn check's git: its environment, its redirect files, index paths and conflicts. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { holdFiles } from './commands/ui/chat/permissions.ts';
import { checkTurn, noteTurn } from './commands/ui/chat/turn-check.ts';
import { closeGit, findGit, openGit, git as runGit } from './commands/ui/chat/turn-check-run.ts';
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
  START,
  TREE,
  useRepo,
  WINDOWS,
} from './ui-chat-turn-check.fixture.ts';

useRepo();
const coding = () => note('coding');
const caseless = WINDOWS || process.platform === 'darwin';
const marker = () => join(repo.outside, 'ran').split('\\').join('/');
/** A filter command that leaves a marker when it runs, and passes the bytes through. */
const filter = () => `echo ran > "${marker()}"; cat`;
/** Same size, new bytes: git must read the file again, through any clean filter. */
const touch = (base: string) => put(base, 'src/app.ts', 'EXPORT {};');
const PATH = process.env.PATH;
afterEach(() => {
  process.env.PATH = PATH;
  delete process.env.APE_SECRET;
});

describe("the after-turn check's git", () => {
  it("runs git with the agent's environment, never the studio's", async () => {
    process.env.APE_SECRET = 'studio';
    const env = { ...ENV, AGENT_ONLY: 'agent', GIT_DIR: join(repo.outside, 'nowhere') };
    const tool = await openGit({ exe: await findGit([repo.root]), env });
    try {
      const out = await runGit({ tool, cwd: repo.root }, ['-c', 'alias.e=!env', 'e']);
      const text = out.toString('utf8');
      expect(text).toContain('AGENT_ONLY=agent');
      expect(text).toContain('GIT_CONFIG_NOSYSTEM=1');
      expect(text).not.toContain('APE_SECRET');
      expect(text).not.toContain('nowhere');
    } finally {
      await closeGit(tool);
    }
  });

  it('never runs a git planted in a product folder, even first on PATH', async () => {
    const name = WINDOWS ? 'git.exe' : 'git';
    for (const base of [repo.root, repo.tree]) {
      put(base, name, `#!/bin/sh\necho ran > "${marker()}"\n`);
      chmodSync(join(base, name), 0o755);
    }
    process.env.PATH = [repo.tree, repo.root, PATH].join(delimiter);
    expect(await findGit([repo.root])).not.toContain(repo.root);
    const noted = await coding();
    put(repo.tree, 'src/app.ts', 'coded');
    expect(await checkTurn(noted, ended)).toEqual(CLEAN);
    expect(existsSync(marker())).toBe(false);
  });

  it('B: never looks inside a nested repository, so its filter never runs', async () => {
    const sub = join(repo.tree, 'src/sub');
    put(sub, 'a.txt', 'a');
    git(sub, 'init', '-q', '-b', 'main');
    git(sub, 'config', 'user.name', 'Test');
    git(sub, 'config', 'user.email', 'test@example.com');
    git(sub, 'add', '-A');
    git(sub, 'commit', '-q', '-m', 'sub');
    git(repo.tree, 'add', 'src/sub');
    const noted = await coding();
    git(sub, 'config', 'filter.x.clean', filter());
    put(sub, '.git/info/attributes', 'a.txt filter=x\n');
    put(sub, 'a.txt', 'A');
    expect(await checkTurn(noted, ended)).toEqual(CLEAN);
    expect(existsSync(marker())).toBe(false);
  });

  it("C: puts main's commondir back before any git call, so its filter never runs", async () => {
    const planted = join(repo.outside, 'planted.git');
    cpSync(join(repo.root, '.git'), planted, { recursive: true });
    git(planted, '--git-dir', planted, 'config', 'filter.x.clean', filter());
    put(planted, 'info/attributes', '* filter=x\n');
    const noted = await coding();
    put(repo.root, '.git/commondir', planted.split('\\').join('/'));
    touch(repo.root);
    const result = await checkTurn(noted, ended);
    expect(result.undone).toContain('.git/commondir');
    expect(existsSync(join(repo.root, '.git/commondir'))).toBe(false);
    expect(existsSync(marker())).toBe(false);
  });

  it("D: when one of main's git files cannot be put back, no git call runs and the turn fails", async () => {
    const hold = join(repo.root, `.git/${holdFiles[0]}`);
    const noted = await coding();
    put(repo.root, `.git/${holdFiles[0]}`, 'held');
    put(repo.tree, 'plan/agents.md', 'agent');
    git(repo.tree, 'rm', '-q', '--cached', 'plan/places.json');
    const deny = (on: boolean) =>
      WINDOWS
        ? execFileSync('icacls', [
            hold,
            on ? '/deny' : '/remove:d',
            ...(on ? ['*S-1-1-0:(D)'] : ['*S-1-1-0']),
          ])
        : chmodSync(join(repo.root, '.git'), on ? 0o555 : 0o755);
    deny(true);
    try {
      const result = await checkTurn(noted, ended);
      expect(result.unfinished.sort()).toEqual([TREE, 'product']);
      expect(result.changedOutside).toContain('plan/agents.md');
      expect(result.failed).toBe(true);
    } finally {
      deny(false);
    }
    expect(read(repo.tree, 'plan/agents.md')).toBe('agent'); // nothing written
    expect(git(repo.tree, 'ls-files', 'plan/places.json')).toBe(''); // no git call wrote
  });

  it('E: an index path leading outside refuses the place, and nothing is written there', async () => {
    put(repo.outside, 'prototype/versions/v1.json', 'victim');
    const noted = await coding();
    const fake = 'zz/zz/zz/zz/outside/prototype/versions/v1.json';
    const bad = '../../../../outside/prototype/versions/v1.json';
    const sha = git(repo.tree, 'rev-parse', ':src/app.ts').trim();
    git(repo.tree, 'update-index', '--add', '--cacheinfo', `100644,${sha},${fake}`);
    const index = resolve(repo.tree, git(repo.tree, 'rev-parse', '--git-path', 'index').trim());
    const bytes = readFileSync(index);
    Buffer.from(bad).copy(bytes, bytes.indexOf(fake));
    createHash('sha1')
      .update(bytes.subarray(0, -20))
      .digest()
      .copy(bytes, bytes.length - 20);
    writeFileSync(index, bytes);
    put(repo.tree, 'plan/agents.md', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result.refused).toContain(bad);
    expect(result.failed).toBe(true);
    expect(read(repo.outside, 'prototype/versions/v1.json')).toBe('victim');
    expect(read(repo.tree, 'plan/agents.md')).toBe('agent');
  });

  it('G: a new conflict fails the turn; a guarded one goes back to its start entry', async () => {
    const noted = await coding();
    const sha = git(repo.tree, 'rev-parse', ':src/app.ts').trim();
    const lines = ['3\tplan/agents.md', '2\tprototype/versions/v2.json', '1\tsrc/app.ts'];
    execFileSync('git', ['update-index', '-z', '--index-info'], {
      cwd: repo.tree,
      env: gitEnv(),
      input: lines.map((line) => `100644 ${sha} ${line}\0`).join(''),
    });
    const result = await checkTurn(noted, ended);
    expect(result.undone.sort()).toEqual(['plan/agents.md', 'prototype/versions/v2.json']);
    expect(result.changedOutside).toEqual(['src/app.ts']);
    expect(result.failed).toBe(true);
    expect(git(repo.tree, 'ls-files', '-u')).toBe(`100644 ${sha} 1\tsrc/app.ts\n`);
    expect(git(repo.tree, 'ls-files', '-s', 'plan', 'prototype').split('\n')).toEqual([
      expect.stringMatching(/ 0\tplan\/agents\.md$/),
      expect.stringMatching(/ 0\tplan\/notes\.md$/),
      expect.stringMatching(/ 0\tplan\/places\.json$/),
      expect.stringMatching(/ 0\tprototype\/versions\/v1\.json$/),
      '',
    ]);
  });

  it('puts files back as bytes: a planted filter never runs during a restore', async () => {
    git(repo.root, 'config', 'filter.x.smudge', filter());
    git(repo.root, 'config', 'filter.x.clean', 'cat');
    const noted = await coding();
    put(repo.tree, '.gitattributes', '* filter=x\n');
    rmSync(join(repo.tree, 'plan/agents.md'));
    put(repo.tree, 'prototype/versions/v1.json', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result.undone.sort()).toEqual(['plan/agents.md', 'prototype/versions/v1.json']);
    expect(read(repo.tree, 'plan/agents.md')).toBe(START['plan/agents.md']);
    expect(existsSync(marker())).toBe(false);
  });

  it("keeps the worktree's commondir and .git file as noted files", async () => {
    const commondir = join(repo.root, '.git/worktrees/c1/commondir');
    const dotGit = join(repo.tree, '.git');
    const start = [read(commondir, ''), read(dotGit, '')];
    const noted = await coding();
    rmSync(dotGit); // hidden on Windows, so not written in place
    writeFileSync(dotGit, `gitdir: ${repo.outside}\n`);
    writeFileSync(commondir, `${repo.outside}\n`);
    const result = await checkTurn(noted, ended);
    expect(result.undone).toEqual(
      expect.arrayContaining(['.git/worktrees/c1/commondir', `${TREE}/.git`]),
    );
    expect([read(commondir, ''), read(dotGit, '')]).toEqual(start);
  });

  it('settles no worktree while main looks unsafe', async () => {
    const noted = await coding();
    const copy = join(repo.outside, 'apps');
    renameSync(join(repo.root, 'apps'), copy);
    symlinkSync(copy, join(repo.root, 'apps'), LINK);
    put(repo.tree, 'plan/agents.md', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result).toMatchObject({ refused: ['apps'], unfinished: [TREE], failed: true });
    expect(result.changedOutside).toContain('plan/agents.md');
    expect(read(repo.tree, 'plan/agents.md')).toBe('agent');
  });

  it.runIf(caseless)('never deletes a path that is a noted one under another case', async () => {
    rmSync(join(repo.root, '.mcp.json')); // in the index, not on disk, at the start
    const noted = await note('planning', repo.root);
    put(repo.root, '.MCP.JSON', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result.refused).toEqual(['.MCP.JSON']);
    expect(read(repo.root, '.MCP.JSON')).toBe('agent');
  });

  it('C7: with no start commit, a branch made in main is taken away again', async () => {
    const fresh = join(repo.outside, 'fresh');
    mkdirSync(fresh);
    git(fresh, 'init', '-q', '-b', 'main');
    git(fresh, 'config', 'user.name', 'Test');
    git(fresh, 'config', 'user.email', 'test@example.com');
    const input = { root: fresh, folder: fresh, work: 'planning', env: ENV } as const;
    const noted = await noteTurn({ ...input, repo: fixed(fresh) });
    put(fresh, '.mcp.json', 'agent');
    git(fresh, 'add', '.mcp.json');
    git(fresh, 'commit', '-q', '-m', 'agent');
    git(fresh, 'rm', '-q', '--cached', '.mcp.json');
    rmSync(join(fresh, '.mcp.json'));
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['refs/heads/main'],
      failed: true,
    });
    expect(() => git(fresh, 'rev-parse', '--verify', '-q', 'refs/heads/main')).toThrow();
  });
});
