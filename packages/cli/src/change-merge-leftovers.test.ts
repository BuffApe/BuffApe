import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, type MergeTools, mergeOne } from './commands/change-merge.ts';
import { dirty, leftovers } from './commands/change-merge-clean.ts';
import { type CurrentMemo, currentMerge } from './commands/change-merge-current.ts';

const roots: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
const write = (root: string, name: string, text: string) => {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
};
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'fixture');
};
const OLD = 'prototype/snapshots/abcdef012345';

/** A temporary folder, removed after the test. */
const scratch = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'buffcore-sp16-')));
  roots.push(dir);
  return dir;
};

/**
 * A product at `sub` (empty: the repository's top) with a change worktree beside main; the
 * repository is made in `top` (an empty folder the caller removes), or in a scratch folder.
 */
function fixture(sub = '', top = scratch()) {
  git(top, 'init', '--quiet', '-b', 'main');
  for (const [key, value] of [
    ['user.name', 'Fixture'],
    ['user.email', 'fixture@example.test'],
    ['core.autocrlf', 'false'],
    ['commit.gpgsign', 'false'],
  ] as const)
    git(top, 'config', key, value);
  const root = join(top, sub);
  write(root, 'buffcore.config.ts', 'export default {};\n');
  write(root, 'shared.txt', 'base\n');
  write(root, `${OLD}/tracked.json`, '{}\n');
  commit(top);
  const path = join(scratch(), 'change-tree');
  git(top, 'worktree', 'add', '--quiet', '-b', 'change/C-001-first', path);
  write(join(path, sub), 'feature.txt', 'change\n');
  commit(path);
  const tools: MergeTools = { git: defaultMergeTools.git, check: vi.fn(async () => true) };
  return { top, root, path, tools, old: git(top, 'rev-parse', 'main') };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("the merge sets aside the studio's own earlier snapshot folders", {
  timeout: 30_000,
}, () => {
  it.each([
    ['main', ''],
    ['the change checkout', ''],
    ['main in a product subfolder', 'app'],
  ])('does not stop for untracked old snapshot folders in %s', async (where, sub) => {
    const f = fixture(sub);
    const tree = where === 'the change checkout' ? f.path : f.top;
    write(join(tree, sub), 'prototype/snapshots/0123456/report.json', '{}\n');
    write(join(tree, sub), `${OLD}/new/data.json`, '{}\n');
    const result = await mergeOne(f.root, 'C-001', f.tools);
    expect(result).toMatchObject({ ok: true });
    expect(git(f.top, 'rev-parse', 'main')).not.toBe(f.old);
    expect(git(tree, 'status', '--porcelain', '--untracked-files=all')).toContain(
      'prototype/snapshots/0123456/report.json',
    );
  });

  it('merges a clean tree as before', async () => {
    const f = fixture();
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ ok: true });
    expect(git(f.top, 'status', '--porcelain')).toBe('');
  });

  it('stops for a personal untracked file beside the snapshot folders', async () => {
    const f = fixture();
    write(f.top, 'prototype/snapshots/0123456/report.json', '{}\n');
    write(f.top, 'notes.txt', 'mine\n');
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({
      ok: false,
      reason: 'dirty',
      detail: 'The checkout has uncommitted work. Commit or set it aside first.',
    });
    expect(git(f.top, 'rev-parse', 'main')).toBe(f.old);
    expect(f.tools.check).not.toHaveBeenCalled();
  });

  it('stops for a tracked change inside a snapshot folder', async () => {
    const f = fixture();
    write(f.top, `${OLD}/tracked.json`, '{"edited":true}\n');
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ reason: 'dirty' });
    expect(git(f.top, 'rev-parse', 'main')).toBe(f.old);
  });

  it.each([
    ['a name that is not a commit', 'prototype/snapshots/notes/a.json'],
    ['a snapshot-looking folder elsewhere', 'docs/prototype/snapshots/abcdef012345/a.json'],
    ['a file in place of the folder', 'prototype/snapshots/abcdef0123'],
    ['another folder beside the snapshots', 'prototype/abcdef012345/a.json'],
  ])('stops for %s', async (_what, file) => {
    const f = fixture();
    write(f.top, file, 'x\n');
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ reason: 'dirty' });
    expect(git(f.top, 'rev-parse', 'main')).toBe(f.old);
  });

  it('stops for snapshot folders outside the product root', async () => {
    const f = fixture('app');
    write(f.top, 'prototype/snapshots/abcdef0123/a.json', 'x\n');
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ reason: 'dirty' });
  });

  /** Make a link at `at` to the folder `to`; false when this machine cannot. */
  function link(kind: 'symlink' | 'junction' | 'volume', at: string, to: string) {
    try {
      mkdirSync(dirname(at), { recursive: true });
      if (kind === 'symlink') symlinkSync(to, at, 'dir');
      else if (kind === 'junction') symlinkSync(to, at, 'junction');
      else {
        if (process.platform !== 'win32') return false;
        // A junction whose target is a volume path: `lstat` calls it an ordinary folder.
        const volume = execFileSync('mountvol', [to.slice(0, 3), '/L'], {
          encoding: 'utf8',
        }).trim();
        execFileSync('cmd', ['/c', 'mklink', '/J', at, `${volume}${to.slice(3)}`], {
          stdio: 'pipe',
        });
      }
      return true;
    } catch {
      return false;
    }
  }
  // Which case guards which platform: a symlink inside a real folder is what Linux and macOS can
  // make; the junctions are Windows only (Git for Windows lists the files beneath them).
  for (const [what, kind, where] of [
    ['a symlink inside a snapshot folder', 'symlink', `${OLD}/sub`],
    ['a junction in place of a snapshot folder', 'junction', 'prototype/snapshots/fedcba98765'],
    ['a junction inside a snapshot folder', 'junction', `${OLD}/sub`],
    [
      'a volume-path junction in place of a snapshot folder',
      'volume',
      'prototype/snapshots/fedcba98765',
    ],
    ['a volume-path junction inside a snapshot folder', 'volume', `${OLD}/sub`],
  ] as const) {
    it(`stops for ${what}, and writes nothing through it`, async (ctx) => {
      const f = fixture();
      const outside = realpathSync(mkdtempSync(join(tmpdir(), 'buffcore-sp16-')));
      roots.push(outside);
      write(outside, 'keep.txt', 'mine\n');
      if (!link(kind, join(f.top, where), outside)) return ctx.skip();
      // The change commits a file at the same path, which a merge would write through the link.
      write(f.path, `${where}/new.json`, '{}\n');
      commit(f.path);
      expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ reason: 'dirty' });
      expect(git(f.top, 'rev-parse', 'main')).toBe(f.old);
      expect(existsSync(join(outside, 'new.json'))).toBe(false);
    });
  }

  it('stops for a junction to an outside twin that differs only in case, and writes nothing through it', async (ctx) => {
    // A case-sensitive Windows folder holds the checkout `repo` and an outside twin `Repo`.
    if (process.platform !== 'win32') return ctx.skip();
    const holder = scratch();
    try {
      execFileSync('fsutil', ['file', 'setCaseSensitiveInfo', holder, 'enable'], { stdio: 'pipe' });
      mkdirSync(join(holder, 'repo'));
      mkdirSync(join(holder, 'Repo'));
    } catch {
      return ctx.skip();
    }
    const f = fixture('', join(holder, 'repo'));
    const twin = join(holder, 'Repo', OLD, 'x');
    write(twin, 'other.json', 'mine\n');
    if (!link('junction', join(f.top, OLD, 'x'), twin)) return ctx.skip();
    expect(git(f.top, 'status', '--porcelain', '--untracked-files=all')).toBe(
      `?? ${OLD}/x/other.json`,
    );
    write(f.path, `${OLD}/x/new.json`, '{}\n');
    commit(f.path);
    expect(await mergeOne(f.root, 'C-001', f.tools)).toMatchObject({ reason: 'dirty' });
    expect(git(f.top, 'rev-parse', 'main')).toBe(f.old);
    expect(existsSync(join(twin, 'new.json'))).toBe(false);
  });

  it('still sets aside the snapshot folders read through a junction to the checkout or another spelling of it', async (ctx) => {
    const f = fixture();
    write(f.top, `${OLD}/new/data.json`, '{}\n');
    const run = defaultMergeTools.git;
    expect(await dirty(f.top, run, '')).toBe(false);
    expect(await dirty(f.top, run)).toBe(true);
    // Windows folders answer to any case: the same checkout spelled in capitals.
    if (process.platform === 'win32') expect(await dirty(f.top.toUpperCase(), run, '')).toBe(false);
    const via = join(scratch(), 'via');
    if (!link('junction', via, f.top)) return ctx.skip();
    expect(await dirty(via, run, '')).toBe(false);
    expect(await dirty(via, run)).toBe(true);
  });
});

describe('leftovers', () => {
  const lines = (...paths: string[]) => paths.map((path) => `?? ${path}`).join('\n');
  const top = (count = 2) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'buffcore-sp16-')));
    roots.push(dir);
    for (let i = 0; i < count; i++) write(dir, `${OLD}/${i}.json`, '{}\n');
    return dir;
  };
  it('sets nothing aside without a product root, and keeps anything else', () => {
    const dir = top();
    const status = lines(`${OLD}/0.json`);
    expect(leftovers(status, undefined, () => dir)).toBe(status);
    expect(leftovers(status, '', () => dir)).toBe('');
    expect(leftovers(` M ${OLD}/0.json\nA  ${OLD}/1.json`, '', () => dir)).toContain('1.json');
    expect(leftovers(lines('"prototype/snapshots/abcdef0/a b\\"c"'), '', () => dir)).not.toBe('');
  });
  it('reads a full SHA-256 commit name as a commit, and nothing longer', () => {
    const dir = top(0);
    const name = (hex: number) => `prototype/snapshots/${'a'.repeat(hex)}/a.json`;
    write(dir, name(64), '{}\n');
    write(dir, name(65), '{}\n');
    expect(leftovers(lines(name(64), name(65)), '', () => dir)).toBe(`?? ${name(65)}`);
  });
  it('keeps renames, conflicts and files that are missing or not plain files', () => {
    const dir = top();
    for (const line of [
      `R  ${OLD}/0.json -> ${OLD}/1.json`,
      `UU ${OLD}/0.json`,
      `?? ${OLD}/gone.json`,
      `?? ${OLD}`,
    ])
      expect(leftovers(line, '', () => dir)).toBe(line);
  });
  it('keeps a file whose real path differs from its place in the checkout, or cannot be read', () => {
    const dir = top();
    const real = (path: string) => realpathSync.native(path);
    const file = () => true;
    const status = lines(`${OLD}/0.json`, `${OLD}/1.json`);
    // The probe stands in for a volume-path junction: a real path elsewhere for one file.
    const probe = {
      file,
      real: (path: string) =>
        path.endsWith('1.json') ? join(tmpdir(), 'elsewhere.json') : real(path),
    };
    expect(leftovers(status, '', () => dir, probe)).toBe(`?? ${OLD}/1.json`);
    expect(
      leftovers(status, '', () => dir, {
        file,
        real: () => {
          throw new Error('x');
        },
      }),
    ).toBe(status);
    expect(
      leftovers(status, '', () => {
        throw new Error('git');
      }),
    ).toBe(status);
  });
  it('reads the checkout once for any number of files, and stays fast', () => {
    const dir = top(2000);
    const status = lines(...Array.from({ length: 2000 }, (_, i) => `${OLD}/${i}.json`));
    let reads = 0;
    const started = Date.now();
    expect(
      leftovers(status, '', () => {
        reads++;
        return dir;
      }),
    ).toBe('');
    expect(reads).toBe(1);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("a delegated merge's final check", { timeout: 60_000 }, () => {
  /** The final check of the fixture's merge, with main's checkout as Git lists it. */
  function final(f: ReturnType<typeof fixture>, memo: CurrentMemo) {
    const tip = git(f.path, 'rev-parse', 'HEAD');
    const candidate = join(scratch(), 'candidate');
    git(f.top, 'worktree', 'add', '--quiet', '--detach', candidate, tip);
    const main = git(f.top, 'worktree', 'list', '--porcelain').split('\n')[0]?.slice(9);
    const source = { path: f.path, branch: 'change/C-001-first' };
    return () =>
      currentMerge(f.root, source, candidate, { old: f.old, tip, main }, tip, undefined, memo);
  }

  it('reads the links once for a status it has already read, and again when the status changes', () => {
    const f = fixture();
    write(f.top, `${OLD}/0.json`, '{}\n');
    const real = vi.spyOn(realpathSync, 'native');
    const current = final(f, new Map());
    expect(current()).toBe(true);
    const reads = real.mock.calls.length;
    expect(reads).toBeGreaterThan(0);
    expect(current()).toBe(true);
    expect(real.mock.calls.length).toBe(reads);
    write(f.top, `${OLD}/1.json`, '{}\n');
    expect(current()).toBe(true);
    expect(real.mock.calls.length).toBeGreaterThan(reads);
    write(f.top, 'notes.txt', 'mine\n');
    expect(current()).toBe(false);
  });

  it('reads a status past 1 MiB, as the merge does', () => {
    const f = fixture();
    const folder = join(f.top, OLD);
    // Long names keep the file count low; each status line is about 190 bytes.
    for (let i = 0; i < 6000; i++)
      writeFileSync(join(folder, `${String(i).padStart(5, '0')}${'x'.repeat(140)}.json`), '');
    expect(git(f.top, 'status', '--porcelain', '--untracked-files=all').length).toBeGreaterThan(
      1024 * 1024,
    );
    expect(final(f, new Map())()).toBe(true);
  });
});
