import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { afterEach, expect, it, vi } from 'vitest';
import { loadVersions as readVersions } from './commands/prototype/load-versions.ts';
import {
  change,
  cleanup,
  commit,
  fixture,
  git,
  put,
  save,
  version,
} from './test/milestone-fixture.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('includes edited/restored scope on a fork created before the reviewed source', () => {
  const { root } = fixture();
  commit(root);
  git(root, 'checkout', '-qb', 'side');
  change(root, 'C-001', 'M-001', 'Unreviewed side work.');
  commit(root);
  change(root);
  commit(root);
  git(root, 'checkout', '-q', 'main');
  put(root, 'reviewed.txt', 'Reviewed');
  const reviewed = commit(root);
  save(root, [version(reviewed)]);
  git(root, 'merge', '--no-ff', '--no-edit', 'side');
  expect(() => readVersions(root, 'C-001')).toThrow(/next version/);
});

function history(count: number) {
  const f = fixture();
  const chunks: string[] = [];
  for (let index = 1; index <= count; index++) {
    const text = `# Roadmap\n## M-001: First\n- C-001: Notes\n<!-- note ${index} -->\n`;
    const message = `History ${index}`;
    chunks.push(
      `commit refs/heads/main\nmark :${index}\ncommitter Fixture <fixture@example.test> ${1800000000 + index} +0000\ndata ${message.length}\n${message}\nfrom ${index === 1 ? f.source : `:${index - 1}`}\nM 100644 inline plan/roadmap.md\ndata ${Buffer.byteLength(text)}\n${text}\n`,
    );
  }
  execFileSync('git', ['fast-import', '--quiet'], {
    cwd: f.root,
    input: chunks.join(''),
    timeout: 30000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  git(f.root, 'reset', '--hard', 'main');
  return f;
}
it('uses a bounded number of Git reads for a 20-commit history', () => {
  const { root } = history(20);
  vi.mocked(execFileSync).mockClear();
  expect(readVersions(root, 'C-001').versions).toHaveLength(1);
  expect(vi.mocked(execFileSync).mock.calls.length).toBeLessThan(18);
});
it('reads a generated 2000-commit history in one pass with a generous time bound', () => {
  const { root } = history(2000);
  vi.mocked(execFileSync).mockClear();
  const started = performance.now();
  expect(readVersions(root, 'C-001').versions).toHaveLength(1);
  const elapsed = performance.now() - started;
  expect(vi.mocked(execFileSync).mock.calls.length).toBeLessThan(18);
  expect(elapsed).toBeLessThan(4000);
  console.log(
    `2000-commit resolution: ${new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(elapsed)} ms`,
  );
}, 30000);
