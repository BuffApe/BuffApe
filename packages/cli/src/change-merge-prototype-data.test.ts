import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { clearProducts, put } from './test/change-environment-fixture.ts';
import {
  addSamples,
  catchUp,
  changePlan,
  dataFixture,
  git,
  mainTip,
  other,
  own,
  save,
} from './test/prototype-data-fixture.ts';

// Real Git repositories and merges: the default 5 s is too short on a busy computer.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

afterEach(clearProducts);

it('merges a caught-up branch through the real prototype data check in both checkouts', async () => {
  const { root, tree } = dataFixture();
  const bin = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url)).replaceAll('\\', '/');
  put(
    tree,
    `plan/changes/${own}-first.md`,
    changePlan(own, 'First', `node "${bin}" prototype data --check --change ${own}`),
  );
  save(tree, 'Require the data check');
  addSamples(root);
  const old = save(root, `Draw samples\n\nChange: ${other}`);
  catchUp(tree);
  const tip = git(tree, ['rev-parse', 'HEAD']);
  const check = vi.fn(defaultMergeTools.check);
  const result = await mergeOne(root, own, { ...defaultMergeTools, check });
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  expect(check).toHaveBeenCalledTimes(2);
  const merged = mainTip(root);
  expect(git(root, ['rev-list', '--parents', '-1', merged])).toBe(`${merged} ${old} ${tip}`);
});
