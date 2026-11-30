import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SnapshotReport } from './commands/prototype/report.ts';
import { sha256 } from './commands/prototype/snapshot-hashes.ts';
import {
  plainDirectory,
  pruneShots,
  sharedShotsDir,
  shareShots,
  shotSources,
} from './commands/prototype/snapshot-shared-shots.ts';
import { boundShots, copyShots, shotName } from './commands/prototype/snapshot-shots.ts';
import { type WorktreeFixture, worktreeFixture } from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const run = promisify(execFile);

let fixture: WorktreeFixture;
let folder: string;
const commit = 'abc1234';
const png = (key: string) => Buffer.from([0x89, 0x50, ...Buffer.from(key)]);

/** A saved snapshot of two scenes in the linked worktree: report.json and its screenshots. */
function snapshotFolder(overrides: Partial<SnapshotReport> = {}, at = fixture.linked) {
  const out = join(at, 'prototype', 'snapshots', commit);
  mkdirSync(out, { recursive: true });
  const scenes = ['one', 'two'].map((key) => {
    const name = shotName(key, 'fixture');
    writeFileSync(join(out, name), png(key));
    return {
      key,
      title: key,
      surface: 'admin' as const,
      frame: 'desktop' as const,
      screenshots: { fixture: `${commit}/${name}` },
      screenshotHashes: { fixture: sha256(png(key)) },
      apiCalls: false,
    };
  });
  const report: SnapshotReport = {
    commit,
    createdAt: '2026-11-22T00:00:00.000Z',
    dirty: false,
    themes: ['fixture'],
    locales: ['en'],
    scenes,
    problems: [],
    ...overrides,
  };
  writeFileSync(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  return { out, report };
}
const reportHash = (out: string) => sha256(readFileSync(join(out, 'report.json')));

beforeEach(() => {
  fixture = worktreeFixture();
  folder = sharedShotsDir(fixture.linked);
});
afterEach(() => fixture.remove());

describe('sharing a finished snapshot', () => {
  it('links every shot into a folder named by the exact bytes of the report', async () => {
    const { out, report } = snapshotFolder();
    await shareShots(fixture.linked, out, report);
    const shared = join(folder, reportHash(out));
    expect(readdirSync(shared).sort()).toEqual(['one.fixture.png', 'two.fixture.png']);
    expect(readFileSync(join(shared, 'one.fixture.png'))).toEqual(png('one'));
    expect(statSync(join(shared, 'one.fixture.png')).nlink).toBeGreaterThan(1);
    expect(readdirSync(folder).filter((name) => name.startsWith('.tmp-'))).toEqual([]);
  });

  it.each([
    ['unsaved work', { dirty: true }],
    ['no word on unsaved work', { dirty: undefined }],
    ['a partial run', { scene: 'one' }],
    ['a problem', { problems: [{ check: 'contrast' as const, scene: 'one', detail: 'Faint' }] }],
  ])('links nothing for %s', async (_name, overrides) => {
    const { out, report } = snapshotFolder(overrides as Partial<SnapshotReport>);
    await shareShots(fixture.linked, out, report);
    expect(existsSync(folder) ? readdirSync(folder) : []).toEqual([]);
  });

  it('links nothing when a scene has no hash bound to its shot', async () => {
    const { out, report } = snapshotFolder();
    delete report.scenes[1]?.screenshotHashes;
    await shareShots(fixture.linked, out, report);
    expect(existsSync(folder) ? readdirSync(folder) : []).toEqual([]);
  });

  it('keeps a whole folder that is already there, and replaces one with a wrong shot', async () => {
    const { out, report } = snapshotFolder();
    await shareShots(fixture.linked, out, report);
    const shared = join(folder, reportHash(out));
    const marker = join(shared, 'marker.txt');
    writeFileSync(marker, 'a whole folder stays as it is');
    await shareShots(fixture.linked, out, report);
    expect(existsSync(marker)).toBe(true);
    rmSync(join(shared, 'one.fixture.png'));
    writeFileSync(join(shared, 'one.fixture.png'), 'wrong bytes');
    await shareShots(fixture.linked, out, report);
    expect(readFileSync(join(shared, 'one.fixture.png'))).toEqual(png('one'));
    expect(existsSync(marker)).toBe(false);
  });

  it('is whole after two real processes publish the same report at once', async () => {
    const { out } = snapshotFolder();
    const script = join(import.meta.dirname, 'test', 'share-shots-child.ts');
    await Promise.all(
      [1, 2].map(() => run(process.execPath, [script, fixture.linked, out], { timeout: 100_000 })),
    );
    const shared = join(folder, reportHash(out));
    expect(readdirSync(folder)).toEqual([reportHash(out)]);
    expect(readdirSync(shared).sort()).toEqual(['one.fixture.png', 'two.fixture.png']);
    expect(readFileSync(join(shared, 'two.fixture.png'))).toEqual(png('two'));
  });
});

describe('pruning', () => {
  it('keeps the newest folders and removes the 21st oldest at the next start', async () => {
    mkdirSync(folder, { recursive: true });
    const now = Date.now() / 1000;
    for (let i = 0; i < 21; i++) {
      const dir = join(folder, `${String(i).padStart(64, '0')}`);
      mkdirSync(dir);
      utimesSync(dir, now - 1000 + i, now - 1000 + i);
    }
    await pruneShots(fixture.linked);
    const left = readdirSync(folder);
    expect(left).toHaveLength(20);
    expect(left).not.toContain('0'.repeat(64));
    expect(left).toContain(`${String(20).padStart(64, '0')}`);
  });

  it('does nothing without a folder', async () => {
    await pruneShots(fixture.linked);
    expect(existsSync(folder)).toBe(false);
  });

  const outsideWithOld = () => {
    const outside = join(fixture.main, '..', 'outside');
    const now = Date.now() / 1000;
    for (let i = 0; i < 3; i++) {
      const dir = join(outside, 'shots', `${i}`.padStart(64, '0'));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'keep.txt'), 'x');
      utimesSync(dir, now - 1000 + i, now - 1000 + i);
    }
    return outside;
  };

  it('removes nothing outside the Git folder when its shots folder is reached through a link', async () => {
    const outside = outsideWithOld();
    // `<common>/ape-validation` is a junction to a folder that holds old shot folders.
    symlinkSync(outside, join(folder, '..'), 'junction');
    await pruneShots(fixture.linked, 1);
    expect(readdirSync(join(outside, 'shots'))).toHaveLength(3);
    // The shots folder itself, too.
    rmSync(join(folder, '..'), { recursive: true, force: true });
    mkdirSync(join(folder, '..'), { recursive: true });
    symlinkSync(join(outside, 'shots'), folder, 'junction');
    await pruneShots(fixture.linked, 1);
    expect(readdirSync(join(outside, 'shots'))).toHaveLength(3);
  });

  it('does not follow a link among the shot folders, and still prunes the plain ones', async () => {
    const outside = outsideWithOld();
    mkdirSync(folder, { recursive: true });
    const now = Date.now() / 1000;
    const link = join(folder, '9'.repeat(64));
    symlinkSync(join(outside, 'shots', '0'.repeat(64)), link, 'junction');
    utimesSync(link, now - 5000, now - 5000);
    for (let i = 0; i < 2; i++) {
      const dir = join(folder, `${i}`.padStart(64, 'a'));
      mkdirSync(dir);
      utimesSync(dir, now - 100 + i, now - 100 + i);
    }
    await pruneShots(fixture.linked, 1);
    expect(readdirSync(join(outside, 'shots', '0'.repeat(64)))).toEqual(['keep.txt']);
    expect(readdirSync(folder)).toContain('9'.repeat(64));
    expect(readdirSync(folder)).toContain(`${1}`.padStart(64, 'a'));
    expect(readdirSync(folder)).not.toContain(`${0}`.padStart(64, 'a'));
  });
});

describe('where the shots of an ancestor are read from', () => {
  const hash = 'a'.repeat(64);

  it('is this checkout, then main, then the shared folder named by the ancestor report', () => {
    mkdirSync(join(fixture.main, 'prototype', 'snapshots', commit), { recursive: true });
    mkdirSync(join(fixture.linked, 'prototype', 'snapshots', commit), { recursive: true });
    mkdirSync(join(folder, hash), { recursive: true });
    expect(shotSources(fixture.linked, commit, hash)).toEqual([
      join(fixture.linked, 'prototype', 'snapshots', commit),
      join(fixture.main, 'prototype', 'snapshots', commit),
      join(folder, hash),
    ]);
  });

  it('reads from main and the shared folder when the worktree has none of its own', () => {
    mkdirSync(join(fixture.main, 'prototype', 'snapshots', commit), { recursive: true });
    mkdirSync(join(folder, hash), { recursive: true });
    const sources = shotSources(fixture.linked, commit, hash);
    expect(sources).toContain(join(fixture.main, 'prototype', 'snapshots', commit));
    expect(sources).toContain(join(folder, hash));
  });

  it('never reads a shared folder named by anything but a full hash', () => {
    mkdirSync(join(folder, 'not-a-hash'), { recursive: true });
    mkdirSync(join(fixture.linked, 'prototype', 'snapshots', commit), { recursive: true });
    expect(shotSources(fixture.linked, commit, 'not-a-hash')).not.toContain(
      join(folder, 'not-a-hash'),
    );
    expect(shotSources(fixture.linked, commit, '../x')).toHaveLength(1);
  });

  it('refuses a link or junction at each level, so the scene is drawn again', () => {
    const outside = join(fixture.main, '..', 'outside');
    mkdirSync(join(outside, hash), { recursive: true });
    // The shared folder itself, and its parent, are links.
    mkdirSync(folder, { recursive: true });
    symlinkSync(join(outside, hash), join(folder, hash), 'junction');
    expect(shotSources(fixture.linked, commit, hash).some((s) => s.endsWith(hash))).toBe(false);
    rmSync(join(folder, hash), { recursive: true, force: true });
    rmSync(join(folder, '..'), { recursive: true, force: true });
    mkdirSync(join(outside, 'shots', hash), { recursive: true });
    symlinkSync(outside, join(folder, '..'), 'junction');
    expect(shotSources(fixture.linked, commit, hash).some((s) => s.endsWith(hash))).toBe(false);
    // Main's snapshots folder and the worktree's own folder.
    mkdirSync(join(fixture.main, 'prototype'), { recursive: true });
    symlinkSync(outside, join(fixture.main, 'prototype', 'snapshots'), 'junction');
    mkdirSync(join(outside, commit), { recursive: true });
    mkdirSync(join(fixture.linked, 'prototype'), { recursive: true });
    symlinkSync(outside, join(fixture.linked, 'prototype', 'snapshots'), 'junction');
    expect(shotSources(fixture.linked, commit, hash)).toEqual([]);
  });

  it('has plainDirectory refuse a link anywhere between the floor and the folder', () => {
    const real = join(fixture.main, 'a', 'b');
    mkdirSync(real, { recursive: true });
    expect(plainDirectory(real, fixture.main)).toBe(true);
    renameSync(join(fixture.main, 'a'), join(fixture.main, 'moved'));
    symlinkSync(join(fixture.main, 'moved'), join(fixture.main, 'a'), 'junction');
    expect(plainDirectory(join(fixture.main, 'a', 'b'), fixture.main)).toBe(false);
    expect(plainDirectory(join(fixture.main, 'missing'), fixture.main)).toBe(false);
  });
});

describe('what may become evidence', () => {
  it('never uses a shot in the shared folder that the committed report does not hash', async () => {
    const { out, report } = snapshotFolder();
    const scene = report.scenes[0] as SnapshotReport['scenes'][number];
    const entries = boundShots(commit, scene) as NonNullable<ReturnType<typeof boundShots>>;
    const planted = join(folder, 'b'.repeat(64));
    mkdirSync(planted, { recursive: true });
    writeFileSync(join(planted, 'one.fixture.png'), 'planted, not the committed bytes');
    const to = join(fixture.linked, 'target');
    mkdirSync(to);
    expect(await copyShots(planted, to, entries)).toBe(false);
    expect(readdirSync(to)).toEqual([]);
    // The same name with the committed bytes is copied.
    expect(await copyShots(out, to, entries)).toBe(true);
  });
});
