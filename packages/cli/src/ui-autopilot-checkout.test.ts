import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, type MergeGit } from './commands/change-merge.ts';
import { lockText } from './commands/change-merge-lock.ts';
import { recoverTemporary } from './commands/change-merge-temporary.ts';
import * as processIdentity from './commands/ui/chat/process-facts.ts';
import { localIdentity } from './commands/ui/host.ts';
import { automaticMerge, clearProducts, git } from './test/autopilot-fixture.ts';
import { mergeFixture } from './test/merge-authority-fixture.ts';

const person = { identity: localIdentity(), hosted: false };
const allow = () => true;
const worktrees = (root: string) => git(root, 'worktree', 'list', '--porcelain');
const publishing = (args: string[]) => args[0] === 'update-ref';
const removing = (args: string[]) => args[0] === 'worktree' && args[1] === 'remove';
vi.setConfig({ testTimeout: 120_000 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

it.each([
  ['en', 'ape could not remove its temporary checkout'],
  ['es', 'ape no pudo eliminar su copia temporal'],
] as const)(
  'holds Autopilot when temporary checkout removal fails (%s)',
  async (locale, detail) => {
    vi.stubEnv('LC_ALL', locale);
    const f = mergeFixture();
    const run = vi.fn<MergeGit>(async (cwd, args, limit, input) => {
      if (removing(args)) throw new Error('fixture removal failure');
      return defaultMergeTools.git(cwd, args, limit, input);
    });
    const result = await automaticMerge(f.root, 'C-001', person, allow, { ...f.tools, git: run });
    expect(f.check).toHaveBeenCalledTimes(2);
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
    expect(result).toMatchObject({
      ok: false,
      reason: 'held',
      detail: expect.stringContaining(detail),
    });
    expect(run.mock.calls.some(([, args]) => publishing(args))).toBe(false);
  },
);

describe.each([
  [
    'main',
    "Main moved while this merge was checked (ape did not move it). Check main's latest commits before merging again.",
  ],
  ['change/C-001-notes', 'The change branch moved during the merge checks. Try again.'],
] as const)('when %s moves', (branch, detail) => {
  it.each([
    'after the final recheck',
    'during checkout removal',
    'just before the ref transaction',
  ])('refuses publication when it moves %s', async (when) => {
    vi.stubEnv('LC_ALL', 'en');
    const f = mergeFixture();
    const ref = `refs/heads/${branch}`;
    const old = git(f.root, 'rev-parse', ref);
    // Give the other writer a new commit with the same tree, so dirtiness cannot hold the merge.
    const other = git(f.root, 'commit-tree', `${old}^{tree}`, '-p', old, '-m', 'another writer');
    let moved = false;
    let checkout: string | undefined;
    let headReads = 0;
    const moveRef = () => {
      if (moved) return;
      git(f.root, 'update-ref', ref, other, old);
      moved = true;
    };
    const check: typeof f.tools.check = (cwd, ...args) => {
      if (cwd.includes('ape-merge-')) checkout = cwd;
      return f.check(cwd, ...args);
    };
    const run: MergeGit = async (cwd, args, limit, input) => {
      if (when === 'during checkout removal' && removing(args)) moveRef();
      if (when === 'just before the ref transaction' && publishing(args)) moveRef();
      const out = await defaultMergeTools.git(cwd, args, limit, input);
      // The first HEAD read after the checks compares with the checked commit. The second is
      // the final reread before removal, after Autopilot has judged whether it can publish.
      if (
        when === 'after the final recheck' &&
        cwd === checkout &&
        args[0] === 'rev-parse' &&
        args[1] === 'HEAD' &&
        ++headReads === 2
      )
        moveRef();
      return out;
    };

    const result = await automaticMerge(f.root, 'C-001', person, allow, { check, git: run });

    expect(moved).toBe(true);
    expect(result).toMatchObject({ ok: false, reason: 'busy', detail });
    expect(git(f.root, 'rev-parse', 'main')).toBe(branch === 'main' ? other : f.base);
    expect(git(f.tree, 'rev-parse', 'HEAD')).toBe(branch === 'main' ? f.head : other);
    expect(git(f.root, 'status', '--porcelain')).toBe('');
  });
});

it.each([
  ['Stop', 'en', 'The automatic merge stopped before publishing.'],
  ['a level downgrade', 'es', 'La integración automática se detuvo antes de publicarse.'],
] as const)('holds publication after %s during checkout removal', async (event, locale, detail) => {
  vi.stubEnv('LC_ALL', locale);
  const f = mergeFixture();
  const stop = new AbortController();
  const agents = join(f.root, 'plan', 'agents.md');
  const run = vi.fn<MergeGit>(async (cwd, args, limit, input) => {
    if (removing(args)) {
      if (event === 'Stop') stop.abort();
      else
        writeFileSync(agents, readFileSync(agents, 'utf8').replace('level: auto', 'level: guide'));
    }
    return defaultMergeTools.git(cwd, args, limit, input);
  });

  const result = await automaticMerge(
    f.root,
    'C-001',
    person,
    allow,
    { ...f.tools, git: run },
    undefined,
    stop.signal,
  );

  expect(result).toMatchObject({ ok: false, reason: 'held', detail });
  expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
  expect(run.mock.calls.some(([, args]) => publishing(args))).toBe(false);
  expect(worktrees(f.root)).not.toContain('ape-merge-');
});

it.each([true, false])(
  'keeps the checked commit after checkout removal (interrupted: %s)',
  async (interrupted) => {
    const f = mergeFixture();
    let checked = '';
    let atPublication: { checkout: string; main: string; object: string } | undefined;
    const check = vi.fn(async (cwd: string) => {
      if (cwd.includes('ape-merge-')) {
        checked = git(cwd, 'rev-parse', 'HEAD');
        const lock = readFileSync(join(f.root, '.git', 'ape-merge.lock'), 'utf8');
        expect(lock.split('\n')[2]).toBe(basename(cwd));
      }
      return true;
    });
    const run = vi.fn<MergeGit>(async (cwd, args, limit, input) => {
      if (publishing(args)) {
        atPublication = {
          checkout: worktrees(f.root),
          main: git(f.root, 'rev-parse', 'main'),
          object: git(f.root, 'cat-file', '-t', checked),
        };
        // Capture the state before throwing so later cleanup cannot satisfy the assertion.
        if (interrupted) throw new Error('fixture interrupted before ref update');
      }
      return defaultMergeTools.git(cwd, args, limit, input);
    });
    const result = await automaticMerge(f.root, 'C-001', person, allow, { check, git: run });
    expect(atPublication).toMatchObject({ main: f.base, object: 'commit' });
    expect(atPublication?.checkout).not.toContain('ape-merge-');
    expect(
      run.mock.calls.some(([, args]) => ['gc', 'maintenance', 'prune'].includes(args[0] ?? '')),
    ).toBe(false);
    expect(result.ok).toBe(!interrupted);
    if (interrupted)
      expect(result).toMatchObject({ detail: 'Git held the merge. Check main before retrying.' });
    expect(git(f.root, 'rev-parse', 'main')).toBe(interrupted ? f.base : checked);
  },
);

it.each(['branch checkout', 'locked checkout'])('recovery leaves a %s intact', async (kind) => {
  const f = mergeFixture();
  const common = join(f.root, '.git');
  const name = 'ape-merge-Ab1234';
  const path = join(common, name);
  const mode = kind === 'branch checkout' ? ['-b', 'recovery-test'] : ['--detach'];
  git(f.root, 'worktree', 'add', ...mode, path, f.base);
  if (kind === 'locked checkout') git(f.root, 'worktree', 'lock', '--reason', 'in use', path);
  const file = join(path, 'keep.txt');
  writeFileSync(file, 'keep this work');

  expect(await recoverTemporary(f.root, common, name, defaultMergeTools.git)).toBe(false);
  // Git itself may refuse a locked checkout, but recovery must leave its files intact too.
  expect(existsSync(file)).toBe(true);
  expect(readFileSync(file, 'utf8')).toBe('keep this work');
  expect(worktrees(f.root)).toContain(name);
});

it.each([
  ['en', 'Could not read the temporary merge checkout’s HEAD. Try again.'],
  [
    'es',
    'No se pudo leer el HEAD del árbol de trabajo temporal de integración. Vuelve a intentarlo.',
  ],
] as const)(
  'reports an unreadable checked HEAD without claiming it moved (%s)',
  async (locale, detail) => {
    vi.stubEnv('LC_ALL', locale);
    const f = mergeFixture();
    let checkout: string | undefined;
    let read = false;
    const check = async (cwd: string) => {
      if (cwd.includes('ape-merge-')) checkout = cwd;
      return true;
    };
    const run = vi.fn<MergeGit>(async (cwd, args, limit, input) => {
      if (publishing(args)) throw new Error('fixture publication failure');
      if (cwd === checkout && args.join(' ') === 'rev-parse HEAD') {
        if (read) throw new Error('fixture Git read failure');
        read = true;
      }
      return defaultMergeTools.git(cwd, args, limit, input);
    });
    const result = await automaticMerge(f.root, 'C-001', person, allow, { check, git: run });
    expect(result).toMatchObject({ ok: false, reason: 'busy', detail });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
    expect(run.mock.calls.some(([, args]) => publishing(args))).toBe(false);
  },
);

it.each([true, false])(
  'recovers a previous merge checkout and lock only when its owner is gone (gone: %s)',
  async (gone) => {
    const f = mergeFixture();
    const common = join(f.root, '.git');
    const name = `ape-merge-${randomBytes(3).toString('hex')}`;
    const stale = join(common, name);
    const lock = join(common, 'ape-merge.lock');
    const unrelated = join(common, 'ape-merge-other0');
    git(f.root, 'worktree', 'add', '--detach', stale, f.base);
    git(f.root, 'worktree', 'add', '--detach', unrelated, f.base);
    const [change, owner] = lockText('C-001').trimEnd().split('\n');
    const pid = gone ? 2_147_483_647 : process.pid;
    const record = `${change}\n${JSON.stringify({ ...JSON.parse(owner ?? ''), pid })}\n${name}\n`;
    writeFileSync(lock, record);
    if (gone) vi.spyOn(processIdentity, 'processFacts').mockResolvedValue(null);
    const result = await automaticMerge(f.root, 'C-001', person, allow, f.tools);
    expect(worktrees(f.root).includes(name)).toBe(!gone);
    expect(existsSync(stale)).toBe(!gone);
    expect(existsSync(lock)).toBe(!gone);
    expect(existsSync(unrelated)).toBe(true);
    expect(result.ok).toBe(gone);
    if (!gone) {
      expect(readFileSync(lock, 'utf8')).toBe(record);
      expect(f.check).not.toHaveBeenCalled();
      expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
    }
  },
);
