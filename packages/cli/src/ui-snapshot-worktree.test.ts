// The studio's door for a change's snapshot in its own worktree (docs/plans/snapshot-worktree.md,
// rows 2, 35, 36, 39): a direct POST starts it on its own runner id with no stack of main's, and
// Save commits, on the change's branch, only the three files of the run it watched.
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkReviewProof, snapshotContents } from './commands/prototype/review-snapshot.ts';
import { slotLock, takeRunLocks } from './commands/prototype/snapshot-slots.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { rememberLinkedSnapshot } from './commands/ui/save-linked-snapshot.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import {
  captureSnapshotCommand,
  printCommandFailure,
} from './commands/ui/snapshot-diagnostics-command.ts';
import { takeSnapshotLock } from './commands/ui/snapshot-lock.ts';
import type { Stack } from './commands/ui/stack.ts';
import { linkedFixture, publishRun, type RunOptions } from './test/linked-snapshot-fixture.ts';
import { clearManualSnapshots } from './test/manual-snapshot-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterEach(async () => {
  vi.unstubAllEnvs();
  await clearManualSnapshots();
});

const noStack = {
  info: () => ({ answers: { app: false, admin: false, api: false } }),
} as unknown as Stack;
const again = 'the snapshot files in this checkout are no longer the ones its last snapshot took';
type Linked = Awaited<ReturnType<typeof linkedFixture>>;

async function passed(options: RunOptions = {}) {
  const f = await linkedFixture(options, { stack: noStack });
  expect((await f.start()).body.status).toBe('running');
  const done = await f.finish();
  expect(done.status).toBe('passed');
  return { f, done };
}
interface Reply {
  ok?: boolean;
  detail?: string;
  files?: string[];
  other?: string[];
  preview?: string[];
  fingerprint?: string;
}
const asked = (body: unknown) => ({ body: async () => body }) as unknown as UiRequest;
/** The studio's save route, as its Save button reaches it. */
const save = async (f: Linked, body: object = {}) =>
  (await saveRoute(f.root).handle(asked({ step: 'prototype', change: 'C-001', ...body })))
    .body as Reply;
/** The studio's three calls: the file list, its review, then the confirmation. */
async function saveAll(f: Linked) {
  const preview = await save(f);
  const reviewed = await save(f, { files: preview.preview });
  return save(f, { files: preview.preview, fingerprint: reviewed.fingerprint });
}
const folderOf = (f: Linked) => `prototype/snapshots/${f.inTree('rev-parse', '--short', 'HEAD')}`;

describe('row 2: a direct POST for a change in its own checkout', () => {
  it('starts it with no stack of main running, on its own runner id, in its own checkout', async () => {
    const { f, done } = await passed();
    expect(f.run.started).toHaveLength(1);
    expect(f.run.started[0]?.cwd).toBe(f.tree);
    expect(done.recordable).toBe(false);
    expect(done.linked).toBe(true);
    expect(f.runner.all()['snapshot:C-001']?.state).toBe('passed');
    // Main's runner id is never used by it.
    expect(f.runner.all().snapshot).toBeUndefined();
    // A change on main still needs main's servers.
    expect((await f.start('C-002')).body.status).toBe('serversNeeded');
    expect(f.run.started).toHaveLength(1);
  });

  it('refuses a second start of the same change while it runs, and never blocks main or another', async () => {
    const f = await linkedFixture({ hang: true });
    expect((await f.start()).body.status).toBe('running');
    const second = await f.start();
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('snapshot:C-001 is running already.');
    expect(f.run.started).toHaveLength(1);
    // Main's own snapshot runs beside it, and neither one stops the other.
    expect((await f.start('C-002')).body.status).toBe('running');
    expect(f.run.started.map((run) => run.cwd)).toEqual([f.tree, f.root]);
    const stopped = await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-001' });
    expect(stopped.body.status).toBe('stopped');
    expect(f.killed).toEqual([f.run.children[0]]);
    expect((await f.read('C-002')).status).toBe('running');
    await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-002' });
  });

  it('refuses a second change on main while one on main runs, as they share main’s runner', async () => {
    const f = await linkedFixture({ hang: true });
    expect((await f.start('C-002')).body.status).toBe('running');
    const second = await f.call('/api/prototype/snapshot', {
      action: 'start',
      change: 'C-002',
      source: (await f.read('C-002')).source,
    });
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('snapshot is running already.');
    await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-002' });
  });

  it('says one sentence when the repository has no free slot, from the CLI’s own refusal', async () => {
    let at = '';
    const f = await linkedFixture({
      instead: async (cwd, child) => {
        at = cwd;
        const holders = [];
        for (const slot of [1, 2]) holders.push(await takeSnapshotLock(slotLock(cwd, slot)));
        // The CLI's own steps: its lock call refuses, and its failure goes out as the child's JSON.
        const captured = await captureSnapshotCommand(
          async () => {
            await takeRunLocks(cwd);
            return {} as never;
          },
          () => cwd,
        );
        if (captured.kind === 'passed') throw new Error('The refusal did not happen');
        const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
          child.stdout.emit('data', Buffer.from(String(chunk)));
          return true;
        });
        try {
          printCommandFailure(captured, true);
        } finally {
          out.mockRestore();
          for (const held of holders) held.release();
        }
        return 2;
      },
    });
    expect((await f.start()).body.status).toBe('running');
    const done = await f.finish();
    expect(at).toBe(f.tree);
    expect(done.status).toBe('failed');
    expect(done.problems).toHaveLength(1);
    expect(done.problems[0].message).toMatch(/^Two snapshots are already running/);
  });

  it('counts the progress of a change in its own checkout apart from the one on main', async () => {
    const f = await linkedFixture({ hang: true });
    await f.start();
    await f.start('C-002');
    await new Promise<void>((resolve) => setImmediate(resolve));
    const [linked, main] = f.run.children as unknown as { stderr: PassThrough }[];
    linked?.stderr.emit('data', Buffer.from('Snapshot of 9 scenes:\n  Home: 0 problem(s)\n'));
    main?.stderr.emit('data', Buffer.from('Snapshot of 4 scenes:\n'));
    expect((await f.read('C-001')).progress).toEqual({ done: 1, total: 9 });
    expect((await f.read('C-002')).progress).toEqual({ done: 0, total: 4 });
    for (const change of ['C-001', 'C-002'])
      await f.call('/api/prototype/snapshot', { action: 'stop', change });
  });

  it('keeps ports, addresses and server output out of every reply', async () => {
    const { f } = await passed({ apiScenes: ['inbox'] });
    const replies = [await f.read(), (await f.start()).body, await f.finish()];
    const failing = await linkedFixture(
      {
        fail: {
          stderr: 'admin listening on http://127.0.0.1:5173 and [::1]:8081\n',
          json: {
            ok: false,
            problems: [
              {
                scene: 'home',
                detail: 'The admin server ended (exit code 1) for home',
                check: 'render',
              },
            ],
          },
        },
      },
      { stack: noStack },
    );
    await failing.start();
    replies.push(await failing.finish());
    for (const reply of replies)
      expect(JSON.stringify(reply)).not.toMatch(
        /127\.0\.0\.1|localhost|\[::1\]|https?:\/\/|:\d{4,5}\b/,
      );
  });

  it('labels a scene that called the API, on a report that says it was drawn on a stand-in', async () => {
    const { done } = await passed({ apiScenes: ['inbox'] });
    expect(done.result).toEqual({ scenes: 2, withoutApi: ['inbox'] });
    const plain = await passed({ standIn: false, apiScenes: ['inbox'] });
    expect(plain.done.result).toEqual({ scenes: 2 });
  });
});

describe('rows 35 and 36: Save for a change in its own checkout', () => {
  it('commits only the three files of the run, on the change’s branch, and nothing else the turn left', async () => {
    const { f } = await passed({ apiScenes: ['inbox'] });
    const folder = folderOf(f);
    const main = f.git('rev-parse', 'HEAD');
    // A coding turn left work behind: a changed source file and a new one.
    // A different length from the committed `value = 1`, so git can never read it as unchanged by size.
    const edited = 'export const value = 2222;';
    writeFileSync(join(f.tree, 'source.ts'), edited);
    writeFileSync(join(f.tree, 'notes.txt'), 'left over');
    const before = f.inTree('rev-parse', 'HEAD');
    const preview = await save(f);
    const files = [`${folder}/data.json`, `${folder}/design.json`, `${folder}/report.json`];
    expect(preview.preview).toEqual(files);
    expect(preview.other).toEqual(['notes.txt', 'source.ts']);
    const saved = await saveAll(f);
    expect(saved.ok).toBe(true);
    expect(saved.files).toEqual(files);
    expect(f.inTree('diff', '--name-only', `${before}..HEAD`).split('\n').sort()).toEqual(files);
    expect(f.inTree('log', '-1', '--format=%B')).toContain('Change: C-001');
    // The leftovers stay where they were (their bytes, not only what git reports); main did not move;
    // the PNGs were never committed.
    expect(readFileSync(join(f.tree, 'source.ts'), 'utf8')).toBe(edited);
    expect(readFileSync(join(f.tree, 'notes.txt'), 'utf8')).toBe('left over');
    expect(f.inTree('status', '--porcelain', '--', 'notes.txt', 'source.ts')).toMatch(
      /M source\.ts\s+\?\? notes\.txt/,
    );
    expect(f.git('rev-parse', 'HEAD')).toBe(main);
    expect(f.git('rev-parse', 'refs/heads/change/C-001-first')).toBe(f.inTree('rev-parse', 'HEAD'));
    expect(f.inTree('ls-tree', '-r', '--name-only', 'HEAD', '--', folder)).not.toContain('.png');
    // Saving again finds nothing left to save.
    expect(await save(f)).toMatchObject({ ok: true, files: [] });
  });

  it.each([
    ['report.json', (dir: string) => appendFileSync(join(dir, 'report.json'), ' ')],
    ['data.json', (dir: string) => writeFileSync(join(dir, 'data.json'), '{"records":[1]}')],
    ['design.json', (dir: string) => writeFileSync(join(dir, 'design.json'), '{"hash":"x"}')],
    ['design.json removed', (dir: string) => rmSync(join(dir, 'design.json'))],
    ['a PNG', (dir: string) => appendFileSync(join(dir, 'home.light.png'), 'x')],
    ['a PNG replaced', (dir: string) => writeFileSync(join(dir, 'home.light.png'), 'another')],
    ['a PNG removed', (dir: string) => rmSync(join(dir, 'home.light.png'))],
    ['the folder', (dir: string) => renameSync(dir, `${dir}-old`)],
  ])('refuses and commits nothing when %s was edited after the run', async (_name, edit) => {
    const { f } = await passed();
    const dir = join(f.tree, folderOf(f));
    const before = f.inTree('rev-parse', 'HEAD');
    edit(dir);
    const refused = await save(f);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain(again);
    expect(refused.preview).toBeUndefined();
    expect((await saveAll(f)).ok).toBe(false);
    expect(f.inTree('rev-parse', 'HEAD')).toBe(before);
  });

  it('refuses when a file is edited between the review and the confirmation', async () => {
    const { f } = await passed();
    const dir = join(f.tree, folderOf(f));
    const preview = await save(f);
    const reviewed = await save(f, { files: preview.preview });
    expect(reviewed.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const before = f.inTree('rev-parse', 'HEAD');
    appendFileSync(join(dir, 'report.json'), ' ');
    const refused = await save(f, { files: preview.preview, fingerprint: reviewed.fingerprint });
    expect(refused).toMatchObject({ ok: false });
    expect(refused.detail).toContain(again);
    expect(f.inTree('rev-parse', 'HEAD')).toBe(before);
  });

  it('refuses when the commit’s own checks edit a file after the confirmation, just before the branch moves', async () => {
    const { f } = await passed();
    // A pre-commit hook (outside the checkout, so the Save's hook check leaves it alone) edits the
    // report after the save's tree was taken.
    const hooks = mkdtempSync(join(tmpdir(), 'ape-s2s-hooks-'));
    writeFileSync(
      join(hooks, 'pre-commit'),
      '#!/bin/sh\nfor f in prototype/snapshots/*/report.json; do printf " " >> "$f"; done\n',
      { mode: 0o755 },
    );
    f.git('config', 'core.hooksPath', hooks);
    const before = f.inTree('rev-parse', 'HEAD');
    const refused = await saveAll(f);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain(again);
    expect(f.inTree('rev-parse', 'HEAD')).toBe(before);
    rmSync(hooks, { recursive: true, force: true });
  });

  it('refuses a part of the three', async () => {
    const { f } = await passed();
    const preview = await save(f);
    const part = await save(f, { files: preview.preview?.slice(0, 1) });
    expect(part.ok).toBe(false);
    expect(part.detail).toMatch(/staged files differ/);
  });

  it('saves nothing while a newer run takes the old one’s place, and nothing for another step', async () => {
    // The second run hangs: the first run's files are still whole, yet they are no longer the
    // newest run's, so nothing is saved until the newer one passes.
    const f = await linkedFixture({ hang: (run) => run > 1 }, { stack: noStack });
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    expect((await save(f)).preview).toHaveLength(3);
    const before = f.inTree('rev-parse', 'HEAD');
    expect((await f.start()).body.status).toBe('running');
    const refused = await saveAll(f);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toMatch(/^Nothing was saved\./);
    expect(f.inTree('rev-parse', 'HEAD')).toBe(before);
    await f.call('/api/prototype/snapshot', { action: 'stop', change: 'C-001' });
    // Another step never saves a change's checkout either.
    const other = await save(f, { step: 'brand' });
    expect(other.ok).toBe(false);
    expect(other.detail).toMatch(/^Nothing was saved\./);
  });

  it('refuses a proof taken in the other checkout, both ways', async () => {
    const { f } = await passed();
    const folder = folderOf(f);
    const dir = join(f.tree, folder);
    const saved = snapshotContents(
      readFileSync(join(dir, 'report.json')),
      readFileSync(join(dir, 'data.json')),
    );
    const commit = f.inTree('rev-parse', 'HEAD');
    const proof = {
      change: 'C-001',
      checkout: f.tree,
      commit,
      fingerprint: JSON.stringify(saved.fingerprints),
    };
    // Main refuses the worktree's proof, and the worktree refuses one that names main.
    expect(() => checkReviewProof(f.root, 'C-001', commit, saved.fingerprints, proof)).toThrow();
    expect(() =>
      checkReviewProof(f.tree, 'C-001', commit, saved.fingerprints, { ...proof, checkout: f.root }),
    ).toThrow();
    expect(() =>
      checkReviewProof(f.tree, 'C-001', commit, saved.fingerprints, proof),
    ).not.toThrow();
    // And Save refuses one the studio holds for the other checkout, though the files are the same.
    rememberLinkedSnapshot(f.root, { change: 'C-001', checkout: f.tree }, folder, {
      ...proof,
      checkout: f.root,
    });
    const refused = await save(f);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain(again);
    expect(f.inTree('rev-parse', 'HEAD')).toBe(commit);
  });
});

describe('the fix round', () => {
  it.each([
    ['main first, then the change in its own checkout', ['C-002', 'C-001']],
    ['the change in its own checkout first, then main', ['C-001', 'C-002']],
  ] as const)('never counts one as busy for the other: %s', async (_name, order) => {
    const f = await linkedFixture({ hang: true });
    for (const change of order) expect((await f.start(change)).body.status).toBe('running');
    // The same change twice is still refused, whichever one it is.
    for (const change of order) {
      const again = await f.call('/api/prototype/snapshot', {
        action: 'start',
        change,
        source: (await f.read(change)).source,
      });
      expect(again.status).toBe(409);
    }
    expect(f.run.started).toHaveLength(2);
    for (const change of order) await f.call('/api/prototype/snapshot', { action: 'stop', change });
  });

  it('ignores another step while a proof is held, and keeps the proof for the right one', async () => {
    const { f } = await passed();
    const before = f.inTree('rev-parse', 'HEAD');
    for (const step of ['brand', 'release']) {
      const other = await save(f, { step });
      expect(other.ok).toBe(false);
      expect(other.detail).toMatch(/^Nothing was saved\./);
      expect(other.preview).toBeUndefined();
    }
    expect(f.inTree('rev-parse', 'HEAD')).toBe(before);
    // The held proof is still there: the prototype step saves.
    expect((await saveAll(f)).ok).toBe(true);
  });

  it('refuses to save over a merge, rebase or cherry-pick under way in the worktree', async () => {
    const { f } = await passed();
    const before = f.inTree('rev-parse', 'HEAD');
    const gitDir = f.inTree('rev-parse', '--absolute-git-dir');
    writeFileSync(join(gitDir, 'MERGE_HEAD'), `${before}\n`);
    const refused = await saveAll(f);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toMatch(/staged files differ/);
    rmSync(join(gitDir, 'MERGE_HEAD'));
    expect(f.inTree('rev-parse', 'HEAD')).toBe(before);
    expect((await saveAll(f)).ok).toBe(true);
  });

  it('keeps no proof when the run’s result cannot be read', async () => {
    const review = await import('./commands/ui/prototype-review.ts');
    const read = vi.spyOn(review, 'localSnapshotResult').mockImplementation(() => {
      throw new Error('unreadable');
    });
    try {
      const f = await linkedFixture({}, { stack: noStack });
      await f.start();
      expect((await f.finish()).status).toBe('failed');
      const refused = await save(f);
      expect(refused.ok).toBe(false);
      expect(refused.preview).toBeUndefined();
      expect(refused.detail).toMatch(/^Nothing was saved\./);
    } finally {
      read.mockRestore();
    }
  });

  it('labels, after a restart, the scenes a committed stand-in report drew without an API', async () => {
    const f = await linkedFixture({ apiScenes: ['inbox'] });
    // A branch's report, merged: committed on main, read back from Git with no session.
    publishRun(f.root, { apiScenes: ['inbox'] });
    f.commit();
    expect((await f.read('C-002')).result).toEqual({ scenes: 2, withoutApi: ['inbox'] });
    publishRun(f.root, { apiScenes: ['inbox'], standIn: false });
    f.commit();
    expect((await f.read('C-002')).result).toBeUndefined();
  });
});
