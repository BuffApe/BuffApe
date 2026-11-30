import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { Runner } from './commands/ui/runner.ts';
import { snapshotFiles, writeSnapshotEvidence } from './commands/ui/snapshot-evidence.ts';
import type { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';
import { evidence } from './test/snapshot-evidence-fixture.ts';

afterEach(clearProducts);

/** The studio's state, read the way a poll reads it, with the runner's cached runs supplied. */
function poll(root: string, runs: Record<string, { state: 'running' | 'passed' | 'failed' }> = {}) {
  const options = {
    product: 'Fixture',
    stack: { info: () => ({ state: 'stopped', app: '', api: '', admin: '' }) } as unknown as Stack,
    runner: { all: () => runs } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  return studioState(root, options, async () => [])();
}

describe("the studio's one release fact (ruling A)", () => {
  it('reads main proof bound to its commit as passed, and writes nothing', async () => {
    const { root } = product(true);
    await writeSnapshotEvidence(root, evidence(root));
    const file = snapshotFiles(root).evidence;
    const before = readFileSync(file, 'utf8');
    const main = git(root, 'rev-parse', 'main');
    const state = await poll(root);
    expect(state.release).toEqual({ commit: main, required: true, state: 'passed' });
    expect(state.runs['post-merge']).toEqual({ state: 'passed' });
    expect(readFileSync(file, 'utf8')).toBe(before);
  }, 30_000);

  it('reads unknown when main moves past the commit the proof describes', async () => {
    const { root } = product(true);
    await writeSnapshotEvidence(root, evidence(root));
    const proven = git(root, 'rev-parse', 'main');
    put(root, 'src/more.ts', 'export const more = 1;');
    const moved = commit(root);
    expect(moved).not.toBe(proven);
    const state = await poll(root);
    expect(state.release).toEqual({ commit: moved, required: true, state: 'unknown' });
    expect(state.runs['post-merge']?.state).toBe('failed');
  }, 30_000);

  it("reads unknown for another commit's proof, even a passed one", async () => {
    const { root } = product(true);
    await writeSnapshotEvidence(root, { ...evidence(root), commit: '0'.repeat(40) });
    const state = await poll(root);
    expect(state.release).toMatchObject({ required: true, state: 'unknown' });
    expect(state.release?.commit).toBe(git(root, 'rev-parse', 'main'));
  }, 30_000);

  it('reads missing, corrupt and locked proof as unknown, never passed', async () => {
    const { root } = product(true);
    expect((await poll(root)).release?.state).toBe('unknown');
    writeFileSync(snapshotFiles(root).evidence, 'not json');
    expect((await poll(root)).release?.state).toBe('unknown');
    await writeSnapshotEvidence(root, evidence(root));
    writeFileSync(snapshotFiles(root).lock, 'held');
    expect((await poll(root)).release?.state).toBe('unknown');
  }, 30_000);

  it('keeps failed proof for main failed, and a run in progress running', async () => {
    const { root } = product(true);
    await writeSnapshotEvidence(root, evidence(root, 'failed'));
    const main = git(root, 'rev-parse', 'main');
    expect((await poll(root)).release).toEqual({ commit: main, required: true, state: 'failed' });
    expect(
      (await poll(root, { [`post-merge:${main}`]: { state: 'running' } })).release?.state,
    ).toBe('running');
  }, 30_000);

  it('says not required, carrying required false, when main has no prototype scenes', async () => {
    const { root } = product();
    const state = await poll(root);
    expect(state.release).toMatchObject({
      commit: git(root, 'rev-parse', 'main'),
      required: false,
    });
    expect(state.runs['post-merge']).toBeUndefined();
  }, 30_000);
});
