import { rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { localIdentity } from './commands/ui/host.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import * as server from './commands/ui/server.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture } from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const person = { identity: localIdentity(), hosted: false };
const OLD = 'prototype/snapshots/abcdef012345/report.json';

/** A product with a studio's earlier snapshot folder untracked in main, and a change beside it. */
function change() {
  const root = product();
  put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  commit(root);
  const tree = join(root, '.ape/change');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'changed\n');
  put(
    tree,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: [node -e "process.exit(0)"]\n---\nNotes.\n',
  );
  commit(tree);
  put(root, OLD, '{}\n');
  return { root, head: git(root, 'rev-parse', 'HEAD') };
}
const passing = () => {
  vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  return vi
    .spyOn(server, 'runPrototypeSnapshot')
    .mockResolvedValue({ state: 'passed', diagnostics: snapshotFailure('.') });
};

describe("the studio's merges set aside its own earlier snapshot folders", () => {
  it('the studio merge route merges, and the post-merge snapshot still runs', async () => {
    const f = change();
    const snapshot = passing();
    const post = () =>
      mergeRoutes(f.root)[0]?.handle({
        req: {} as IncomingMessage,
        params: {},
        body: async () => ({ change: 'C-001' }),
      });
    put(f.root, 'notes.txt', 'mine\n');
    expect(await post()).toMatchObject({ status: 409, body: { reason: 'dirty' } });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
    rmSync(join(f.root, 'notes.txt'));
    put(f.root, '.gitignore', '.ape/\n# edited\n');
    expect(await post()).toMatchObject({ status: 409, body: { reason: 'dirty' } });
    git(f.root, 'checkout', '--', '.gitignore');
    expect(await post()).toMatchObject({ status: 200, body: { ok: true } });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(git(f.root, 'status', '--porcelain', '--untracked-files=all')).toContain(OLD);
  }, 30_000);

  it('a host-delegated merge reads the same rule in its final check', async () => {
    const f = mergeFixture();
    const host = vi.fn(fixtureHost(f.root));
    for (let i = 0; i < 30; i++) put(f.root, `prototype/snapshots/abcdef012345/${i}.json`, '{}\n');
    put(f.root, 'notes.txt', 'mine\n');
    await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools, 'codex').catch(
      () => {},
    );
    expect(host).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
    rmSync(join(f.root, 'notes.txt'));
    await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools, 'codex');
    expect(host).toHaveBeenCalledOnce();
    expect(git(f.root, 'rev-parse', 'main')).not.toBe(f.base);
  }, 30_000);

  it('Autopilot merges too, and still stops for a personal untracked file', async () => {
    const f = change();
    const snapshot = passing();
    const tools = { ...defaultMergeTools, check: async () => true };
    put(f.root, 'notes.txt', 'mine\n');
    expect(await automaticMerge(f.root, 'C-001', person, () => true, tools)).toMatchObject({
      ok: false,
      reason: 'dirty',
    });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
    rmSync(join(f.root, 'notes.txt'));
    expect((await automaticMerge(f.root, 'C-001', person, () => true, tools)).ok).toBe(true);
    expect(snapshot).toHaveBeenCalledOnce();
  }, 30_000);
});
