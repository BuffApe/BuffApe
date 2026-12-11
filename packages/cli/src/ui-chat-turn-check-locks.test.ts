/**
 * The after-turn check never lets git lock or write through a link in a git folder (the redesign
 * recheck's A, B and C), nor append to a file with another name (the fix 3 recheck's MUST 1). File
 * links need Developer Mode on Windows (EPERM without it), so those cases skip there; junctions at
 * the same files and folders, and hard links, run everywhere.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTurn } from './commands/ui/chat/turn-check.ts';
import {
  CLEAN,
  ended,
  git,
  gitEnv,
  LINK,
  note,
  repo,
  useRepo,
} from './ui-chat-turn-check.fixture.ts';

useRepo();

const FILE_LINKS = (() => {
  const temp = mkdtempSync(join(tmpdir(), 'turn-check-link-'));
  try {
    writeFileSync(join(temp, 'a'), '');
    symlinkSync(join(temp, 'a'), join(temp, 'b'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
})();

const sha = (rev: string) => git(repo.root, 'rev-parse', rev).trim();
/** Every file below `folder`, with its bytes and time. */
const snapshot = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((path) => {
    const found = statSync(join(folder, path));
    return [path, found.mtimeMs, found.isFile() ? readFileSync(join(folder, path), 'hex') : ''];
  });

/**
 * The check would write each of these: a new replace ref to delete, or an index entry back. A
 * worktree's git files looking wrong stop every git call, so main is left unfinished in C.
 */
const PLACES = {
  A: { file: '.git/packed-refs', work: 'planning', unfinished: [] },
  B: { file: '.git/index', work: 'planning', unfinished: [] },
  C: { file: '.git/worktrees/c1/index', work: 'coding', unfinished: ['product'] },
} as const;

/** Notes the turn, then plants the link, with what the check would write through it. */
async function plant(name: keyof typeof PLACES, kind: 'file' | 'junction') {
  const { file, work } = PLACES[name];
  const folder = work === 'coding' ? repo.tree : repo.root;
  const noted = await note(work, folder);
  const at = join(repo.root, file);
  const victim = join(repo.outside, 'victim');
  if (name === 'A') {
    // A new replace ref for the check to delete: packed in the victim, or loose by a junction.
    const head = sha('HEAD');
    const moved = git(repo.root, 'commit-tree', `${head}^{tree}`, '-m', 'x').trim();
    writeFileSync(
      victim,
      `${moved} refs/replace/${head}
`,
    );
    if (kind === 'junction') git(repo.root, 'replace', head, moved);
  } else {
    // An outside index that would get a guarded entry back.
    copyFileSync(at, victim);
    const env = { ...gitEnv(), GIT_INDEX_FILE: victim };
    execFileSync('git', ['rm', '-q', '--cached', 'plan/agents.md'], { cwd: folder, env });
    rmSync(at);
  }
  if (kind === 'file') symlinkSync(victim, at, 'file');
  else {
    mkdirSync(join(repo.outside, 'folder'));
    symlinkSync(join(repo.outside, 'folder'), at, LINK);
  }
  return {
    noted,
    expected: { ...CLEAN, refused: [file], unfinished: [...PLACES[name].unfinished], failed: true },
  };
}

describe("the after-turn check and links in git's folders", () => {
  describe.skipIf(!FILE_LINKS)('a file link', () => {
    it.each(['A', 'B', 'C'] as const)('%s: refuses it and writes nothing outside', async (name) => {
      const { noted, expected } = await plant(name, 'file');
      const before = snapshot(repo.outside);
      expect(await checkTurn(noted, ended)).toEqual(expected);
      expect(snapshot(repo.outside)).toEqual(before);
    });
  });

  it.each(['A', 'B', 'C'] as const)(
    '%s: a junction at the file refuses it and writes nothing outside',
    async (name) => {
      const { noted, expected } = await plant(name, 'junction');
      const before = snapshot(repo.outside);
      expect(await checkTurn(noted, ended)).toEqual(expected);
      expect(snapshot(repo.outside)).toEqual(before);
    },
  );

  it("a junction at the worktree's git folder refuses the worktree and writes nothing there", async () => {
    const noted = await note('coding');
    git(repo.tree, 'rm', '-q', '--cached', 'plan/agents.md');
    const copy = join(repo.outside, 'c1');
    cpSync(join(repo.root, '.git/worktrees/c1'), copy, { recursive: true });
    rmSync(join(repo.root, '.git/worktrees/c1'), { recursive: true });
    symlinkSync(copy, join(repo.root, '.git/worktrees/c1'), LINK);
    const before = snapshot(repo.outside);
    const result = await checkTurn(noted, ended);
    expect(result.refused).toContain('.git/worktrees/c1/index');
    expect(result.refused.every((path) => path.startsWith('.git/worktrees/c1/'))).toBe(true);
    expect(result).toMatchObject({ undone: [], failed: true });
    expect(snapshot(repo.outside)).toEqual(before);
  });
});

describe("the after-turn check and hard links in git's folders", () => {
  /** Gives `file` in main's git folder a second name outside, with the bytes it holds. */
  const harden = (file: string) => {
    const at = join(repo.root, '.git', file);
    const victim = join(repo.outside, 'victim');
    if (existsSync(at)) copyFileSync(at, victim);
    else writeFileSync(victim, 'outside');
    rmSync(at, { force: true });
    mkdirSync(dirname(at), { recursive: true });
    linkSync(victim, at);
  };
  const moved = () => git(repo.root, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'x').trim();

  it.each([
    ['logs/refs/heads/main', '.git/logs'],
    ['logs/HEAD', '.git/logs'],
    ['refs/heads/main', '.git/refs'],
  ])(
    'a hard link at .git/%s refuses main: no git call runs, nothing outside changes',
    async (file, name) => {
      const noted = await note('planning', repo.root);
      const agent = moved();
      git(repo.root, 'update-ref', 'refs/heads/main', agent); // for the check to put back
      harden(file);
      const before = snapshot(repo.outside);
      expect(await checkTurn(noted, ended)).toEqual({ ...CLEAN, refused: [name], failed: true });
      expect(snapshot(repo.outside)).toEqual(before);
      expect(sha('refs/heads/main')).toBe(agent);
    },
  );

  it("a hard link at a deleted replace ref's log refuses main, and the ref is not made", async () => {
    const head = sha('HEAD');
    git(repo.root, 'replace', head, moved());
    const noted = await note('planning', repo.root);
    git(repo.root, 'update-ref', '-d', `refs/replace/${head}`);
    harden(`logs/refs/replace/${head}`);
    const before = snapshot(repo.outside);
    expect(await checkTurn(noted, ended)).toEqual({
      ...CLEAN,
      refused: ['.git/logs'],
      failed: true,
    });
    expect(snapshot(repo.outside)).toEqual(before);
    expect(git(repo.root, 'for-each-ref', 'refs/replace')).toBe('');
  });
});
