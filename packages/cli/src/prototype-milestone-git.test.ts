import { afterEach, expect, it } from 'vitest';
import { loadVersions as readVersions } from './commands/prototype/load-versions.ts';
import { change, cleanup, commit, fixture, save, version } from './test/milestone-fixture.ts';

afterEach(cleanup);

it('limits each milestone source file, allowing a batch larger than four MiB', () => {
  const { root } = fixture(['C-001', 'C-002']);
  for (const id of ['C-001', 'C-002']) change(root, id, 'M-001', 'x'.repeat(3 * 1024 * 1024));
  const source = commit(root);
  save(root, [version(source, ['C-001', 'C-002'])]);
  expect(readVersions(root, 'C-001').versions[0]).toMatchObject({ covers: ['C-001', 'C-002'] });
});

it('refuses a milestone source file exceeding its per-file limit', () => {
  const { root } = fixture();
  change(root, 'C-001', 'M-001', 'x'.repeat(4 * 1024 * 1024));
  const source = commit(root);
  save(root, [version(source)]);
  expect(() => readVersions(root, 'C-001')).toThrow(/source commit/);
});
