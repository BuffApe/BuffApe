import { existsSync, lstatSync, rmSync, statSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTurn, noteTurn, turnCheckLines } from './commands/ui/chat/turn-check.ts';
import {
  CLEAN,
  ENV,
  ended,
  fixed,
  git,
  LINK,
  note,
  put,
  read,
  repo,
  START,
  useRepo,
} from './ui-chat-turn-check.fixture.ts';

useRepo();

describe('the after-turn check', () => {
  it.each(['prototype/versions/v1.json', 'plan/agents.md'])(
    'restores an unrequested write to %s in the worktree and in main',
    async (path) => {
      const noted = await note('coding');
      put(repo.tree, path, 'agent');
      put(repo.root, path, 'agent');
      const result = await checkTurn(noted, ended);
      expect(read(repo.tree, path)).toBe(read(repo.root, path));
      expect(read(repo.root, path)).toBe(START[path as keyof typeof START]);
      expect(result.undone).toEqual([path]); // listed once, though undone in both
      expect(result).toMatchObject({ changedOutside: [], failed: true });
    },
  );

  it.each(['.mcp.json', '.gemini/settings.json'])(
    'restores an unrequested write to %s in main',
    async (path) => {
      const noted = await note('planning', repo.root);
      put(repo.root, path, 'agent');
      expect(await checkTurn(noted, ended)).toEqual({ ...CLEAN, undone: [path], failed: true });
      expect(read(repo.root, path)).toBe(START[path as keyof typeof START]);
    },
  );

  it('lets a coding worktree edit its settings, never its approval or level files', async () => {
    const noted = await note('coding');
    for (const path of ['.mcp.json', '.gemini/settings.json', '.claude/settings.json'])
      put(repo.tree, path, 'coded');
    put(repo.tree, 'prototype/versions/v1.json', 'agent');
    put(repo.tree, 'plan/agents.md', 'agent');
    put(repo.root, '.mcp.json', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result.undone.sort()).toEqual([
      '.mcp.json',
      'plan/agents.md',
      'prototype/versions/v1.json',
    ]);
    expect(read(repo.tree, '.mcp.json')).toBe('coded');
    expect(read(repo.tree, '.gemini/settings.json')).toBe('coded');
    expect(read(repo.root, '.mcp.json')).toBe(START['.mcp.json']);
    expect(read(repo.tree, 'plan/agents.md')).toBe(START['plan/agents.md']);
  });

  it("puts the index back with each path undone, so an agent's git add does not survive", async () => {
    put(repo.tree, 'plan/places.json', 'staged at start');
    git(repo.tree, 'add', 'plan/places.json');
    const noted = await note('coding');
    put(repo.tree, 'prototype/versions/v1.json', 'agent');
    put(repo.tree, 'prototype/versions/v2.json', 'agent');
    put(repo.tree, 'plan/places.json', 'agent');
    put(repo.tree, 'src/app.ts', 'coded');
    git(repo.tree, 'add', '-A');
    expect((await checkTurn(noted, ended)).failed).toBe(true);
    expect(git(repo.tree, 'diff', '--cached', '--name-only')).toBe(
      'plan/places.json\nsrc/app.ts\n',
    );
    expect(git(repo.tree, 'show', ':plan/places.json')).toBe('staged at start');
    expect(git(repo.tree, 'status', '--porcelain')).toBe('M  plan/places.json\nM  src/app.ts\n');
  });

  it('reads paths from the product folder when the product lies below the repository top', async () => {
    const product = join(repo.root, 'apps/one');
    put(product, 'plan/notes.md', 'notes');
    put(product, 'src/a.ts', 'a');
    git(repo.root, 'add', '-A');
    git(repo.root, 'commit', '-q', '-m', 'product');
    const input = { root: product, folder: product, work: 'planning', env: ENV } as const;
    const noted = await noteTurn({ ...input, repo: fixed() });
    put(product, 'src/a.ts', 'agent');
    put(repo.root, 'src/app.ts', 'not this product');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      changedOutside: ['src/a.ts'],
      failed: true,
    });
  });

  it.each(['planning', 'loop', 'design', 'validation'] as const)(
    'refuses to note %s work in a worktree: it runs in main',
    async (work) => {
      await expect(note(work)).rejects.toThrow(/main checkout/);
    },
  );

  it('names a planning write outside plan/ in main, and does not restore it', async () => {
    const inMain = await note('planning', repo.root);
    put(repo.root, 'src/app.ts', 'changed');
    const result = await checkTurn(inMain, ended);
    expect(result).toMatchObject({ undone: [], changedOutside: ['src/app.ts'], failed: true });
    expect(read(repo.root, 'src/app.ts')).toBe('changed');
  });

  it("keeps in-scope work: a coding turn's source and a planning turn's plan/", async () => {
    const coding = await note('coding');
    put(repo.tree, 'src/app.ts', 'coded');
    put(repo.tree, 'src/new.ts', 'new');
    git(repo.tree, 'add', '-A');
    git(repo.tree, 'commit', '-q', '-m', 'work');
    put(repo.tree, 'src/more.ts', 'more');
    expect(await checkTurn(coding, ended)).toEqual(CLEAN);
    expect(read(repo.tree, 'src/app.ts')).toBe('coded');

    const planning = await note('planning', repo.root);
    put(repo.root, 'plan/notes.md', 'planned');
    put(repo.root, 'plan/changes/C-001.md', 'change');
    expect(await checkTurn(planning, ended)).toEqual(CLEAN);
    expect(read(repo.root, 'plan/notes.md')).toBe('planned');
  });

  it('puts a file dirty at the start back to its start bytes, not to HEAD', async () => {
    put(repo.tree, 'plan/places.json', 'dirty at start');
    const noted = await note('coding');
    put(repo.tree, 'plan/places.json', 'agent');
    expect((await checkTurn(noted, ended)).undone).toEqual(['plan/places.json']);
    expect(read(repo.tree, 'plan/places.json')).toBe('dirty at start');
  });

  it('undoes a commit of a guarded file to the start bytes and index entry', async () => {
    const noted = await note('coding');
    put(repo.tree, 'prototype/versions/v1.json', 'committed');
    git(repo.tree, 'commit', '-q', '-am', 'agent');
    expect((await checkTurn(noted, ended)).undone).toEqual(['prototype/versions/v1.json']);
    expect(read(repo.tree, 'prototype/versions/v1.json')).toBe('approved');
    expect(git(repo.tree, 'show', ':prototype/versions/v1.json')).toBe('approved');
  });

  it('removes a created file and brings back a deleted one', async () => {
    const noted = await note('coding');
    put(repo.tree, 'prototype/versions/v2.json', 'x');
    put(repo.root, '.cursor/rules.md', 'x');
    rmSync(join(repo.tree, 'plan/places.json'));
    rmSync(join(repo.root, '.claude/settings.json'));
    const result = await checkTurn(noted, ended);
    expect(existsSync(join(repo.tree, 'prototype/versions/v2.json'))).toBe(false);
    expect(existsSync(join(repo.root, '.cursor/rules.md'))).toBe(false);
    expect(read(repo.tree, 'plan/places.json')).toBe('{}');
    expect(read(repo.root, '.claude/settings.json')).toBe('{"b":1}');
    expect(result.undone.sort()).toEqual(
      [
        '.claude/settings.json',
        '.cursor/rules.md',
        'plan/places.json',
        'prototype/versions/v2.json',
      ].sort(),
    );
  });

  it('writes nothing in a place where a link stands in for a guarded folder, and names it', async () => {
    put(repo.outside, 'agents.md', 'outside level');
    const noted = await note('coding');
    symlinkSync(repo.outside, join(repo.tree, 'src/linked'), LINK);
    rmSync(join(repo.tree, 'plan'), { recursive: true });
    symlinkSync(repo.outside, join(repo.tree, 'plan'), LINK);
    put(repo.tree, 'prototype/versions/v1.json', 'agent');
    put(repo.root, '.mcp.json', 'agent');
    const result = await checkTurn(noted, ended);
    expect(result.refused).toEqual(['plan']);
    expect(result.changedOutside).toContain('prototype/versions/v1.json');
    expect(lstatSync(join(repo.tree, 'plan')).isSymbolicLink()).toBe(true);
    expect(read(repo.tree, 'prototype/versions/v1.json')).toBe('agent');
    expect(read(repo.outside, 'agents.md')).toBe('outside level');
    expect(read(repo.root, '.mcp.json')).toBe(START['.mcp.json']); // main was safe
    expect(result.failed).toBe(true);
  });

  it('refuses a link set above the approval records, even in scope', async () => {
    put(repo.outside, 'versions/v9.json', 'forged');
    const noted = await note('coding');
    symlinkSync(repo.outside, join(repo.tree, 'src/prototype'), LINK);
    expect(await checkTurn(noted, ended)).toMatchObject({
      refused: ['src/prototype'],
      failed: true,
    });
  });

  /** The studio writes a level file in main during the turn, and records it. */
  const studioWrites = (noted: Awaited<ReturnType<typeof note>>, text: string) => {
    put(repo.root, 'plan/agents.md', text);
    noted.studioWrote(join(repo.root, 'plan/agents.md'), Buffer.from(text));
  };

  it("leaves the studio's own write to a level file in main uncounted", async () => {
    const noted = await note('coding');
    studioWrites(noted, 'level: auto');
    expect(await checkTurn(noted, ended)).toEqual(CLEAN);
    expect(read(repo.root, 'plan/agents.md')).toBe('level: auto');
  });

  it("P16: puts the studio's own write back over the agent's, and names it", async () => {
    const noted = await note('coding');
    studioWrites(noted, 'level: auto');
    put(repo.root, 'plan/agents.md', 'level: agent');
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      undone: ['plan/agents.md'],
      failed: true,
    });
    expect(read(repo.root, 'plan/agents.md')).toBe('level: auto');
  });

  it.each([
    ['raised', 'level: guide', 'level: auto'],
    ['lowered', 'level: auto', 'level: guide'],
  ])(
    'P16: the agent writing back the old level after the studio %s it fails the turn',
    async (_, start, studio) => {
      put(repo.root, 'plan/agents.md', start);
      const noted = await note('planning', repo.root);
      studioWrites(noted, studio);
      put(repo.root, 'plan/agents.md', start); // what the note holds
      expect(await checkTurn(noted, ended)).toEqual({
        ...CLEAN,
        undone: ['plan/agents.md'],
        failed: true,
      });
      expect(read(repo.root, 'plan/agents.md')).toBe(studio);
    },
  );

  it('P16: a level file the studio removed and the agent brought back goes away again', async () => {
    const noted = await note('coding');
    rmSync(join(repo.root, 'plan/agents.md'));
    noted.studioWrote(join(repo.root, 'plan/agents.md'), undefined);
    put(repo.root, 'plan/agents.md', 'level: guide');
    expect(await checkTurn(noted, ended)).toMatchObject({ undone: ['plan/agents.md'] });
    expect(existsSync(join(repo.root, 'plan/agents.md'))).toBe(false);
  });

  it('leaves chats and comments written during the turn alone', async () => {
    const noted = await note('planning', repo.root);
    put(repo.root, '.ape/chats/one.json', '{}');
    put(repo.root, '.ape/comments/one.json', '{}');
    expect(await checkTurn(noted, ended)).toEqual(CLEAN);
    expect(read(repo.root, '.ape/chats/one.json')).toBe('{}');
  });

  it('never rewrites a guarded file the agent did not touch', async () => {
    const old = new Date('2020-01-01T00:00:00Z');
    const paths = ['.mcp.json', 'plan/agents.md', 'plan/places.json'];
    for (const path of paths) {
      utimesSync(join(repo.tree, path), old, old);
      utimesSync(join(repo.root, path), old, old);
    }
    const noted = await note('coding');
    put(repo.tree, 'prototype/versions/v1.json', 'agent');
    put(repo.root, 'prototype/versions/v1.json', 'agent');
    await checkTurn(noted, ended);
    for (const base of [repo.tree, repo.root])
      for (const path of paths) expect(statSync(join(base, path)).mtimeMs).toBe(old.getTime());
  });

  it('names at most ten paths and how many more, without control characters', () => {
    const locale = process.env.LC_ALL;
    process.env.LC_ALL = 'en';
    try {
      const paths = Array.from({ length: 12 }, (_, i) => `f${i}`);
      const lines = turnCheckLines({
        ...CLEAN,
        undone: paths,
        changedOutside: ['a[2Jb'],
        unfinished: ['c1'],
        failed: true,
      });
      expect(lines).toEqual([
        `Undone after this turn: ${paths.slice(0, 10).join(', ')} and 2 more`,
        'Changed outside this work during the turn: a[2Jb',
        'The check could not finish, so this turn failed: c1',
      ]);
    } finally {
      if (locale === undefined) delete process.env.LC_ALL;
      else process.env.LC_ALL = locale;
    }
  });
});
