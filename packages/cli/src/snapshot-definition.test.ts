import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { snapshotDefinition } from './commands/ui/snapshot-evidence.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';

vi.mock('node:child_process', async (load) => {
  const actual = await load<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
beforeEach(() => {
  vi.mocked(execFileSync).mockImplementation(actual.execFileSync);
});
afterEach(() => {
  vi.mocked(execFileSync).mockImplementation(actual.execFileSync);
  clearProducts();
});

it.each([false, true])(
  'decides prototype=%s from a tree listing larger than 1 MiB',
  (prototype) => {
    const { root } = product(prototype);
    const listing = [
      'buffcore.config.ts',
      ...(prototype ? ['prototype/scenes.ts'] : []),
      ...Array.from({ length: 23_000 }, (_, n) => `src/${n}-${'x'.repeat(48)}.ts`),
    ].join('\n');
    expect(Buffer.byteLength(listing)).toBeGreaterThan(1024 * 1024);
    vi.mocked(execFileSync).mockImplementation(((...args: unknown[]) => {
      const options = args[2] as { maxBuffer?: number };
      if (Buffer.byteLength(listing) > (options.maxBuffer ?? 1024 * 1024))
        throw Object.assign(new Error('listing too large'), { code: 'ENOBUFS' });
      return listing;
    }) as typeof execFileSync);
    expect(snapshotDefinition(root, 'fixture-commit')).toEqual({ product: true, prototype });
  },
);

it('reports the landed merge and requires Snapshot when its definition listing throws', async () => {
  const { root, tree } = product(true);
  const file = 'plan/changes/C-001-first.md';
  put(
    tree,
    file,
    readFileSync(join(tree, file), 'utf8').replace('  - pnpm ape prototype snapshot\n', ''),
  );
  commit(tree);
  const old = git(root, 'rev-parse', 'HEAD');
  let promoted = false;
  vi.mocked(execFileSync).mockImplementation(((...args: unknown[]) => {
    if (promoted && Array.isArray(args[1]) && args[1][0] === 'diff-tree')
      throw new Error('listing refused');
    return Reflect.apply(actual.execFileSync, undefined, args);
  }) as typeof execFileSync);
  const result = await mergeOne(root, 'C-001', {
    check: async () => true,
    git: async (cwd, args) => {
      const value = await defaultMergeTools.git(cwd, args);
      if (args[0] === 'update-ref' && args[1] === 'refs/heads/main') promoted = true;
      return value;
    },
  });
  expect(result.ok, JSON.stringify(result)).toBe(true);
  const head = git(root, 'rev-parse', 'HEAD');
  expect(head).not.toBe(old);
  expect(result).toMatchObject({ ok: true, commit: head, snapshotRequired: true });
  expect(git(root, 'status', '--porcelain')).toBe('');
}, 30_000);
