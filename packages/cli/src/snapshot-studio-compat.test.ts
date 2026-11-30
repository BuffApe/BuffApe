import { afterEach, expect, it, vi } from 'vitest';
import { resultOf } from './commands/ui/commands.ts';
import { checkDiagnostics } from './commands/ui/snapshot-check-diagnostics.ts';
import { captureComparison, comparisonSchema } from './commands/ui/snapshot-compare.ts';
import { captureRecordedRun } from './commands/ui/snapshot-diagnostics.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { snapshotRedactor } from './commands/ui/snapshot-redaction.ts';
import { diagnosticsText, mergeView, runView } from './commands/ui/snapshot-view.ts';

afterEach(() => vi.unstubAllEnvs());
const redact = snapshotRedactor([]);
it('preserves complete successful comparison data, including partial design and future screen fields', () => {
  const comparison = {
    ok: true,
    scenes: { added: ['home'], removed: [] },
    changes: [{ change: 'changed', record: 'notes', from: { count: 1 }, to: { count: 2 } }],
    design: { changed: true },
    screens: [{ screen: 'home', before: 'a', after: 'b' }],
    summary: { changes: 2 },
    encodedData: '%2Fhome%2Fsample',
    unicodeData: '\uff21\uff22',
  };
  expect(comparisonSchema.parse(comparison)).toEqual(comparison);
  expect(captureComparison(comparison, [])).toEqual(comparison);
  expect(captureComparison({ ...comparison, private: 'abcdefghi' }, ['abcdefghi'])).toEqual({
    ...comparison,
    private: '[redacted]',
  });
  const sparse = { design: { changed: false }, scenes: { added: [], removed: [] } };
  const imported = captureRecordedRun(
    '/product',
    { state: 'passed', output: `command banner\n${JSON.stringify(sparse)}` },
    true,
    redact,
  );
  expect(runView(imported).output).toBe(JSON.stringify(sparse));
  expect(resultOf('compare:C-001:1:2', 0, JSON.stringify(comparison)).output).toBe(
    JSON.stringify(comparison),
  );
  const stored = captureRecordedRun(
    '/product',
    {
      state: 'passed',
      output: JSON.stringify(comparison),
      summary: { key: 'workbench.summary.done' },
    },
    true,
    redact,
  );
  expect(stored).not.toHaveProperty('output');
  expect(runView(stored).output).toBe(JSON.stringify(comparison));
  expect(runView(stored).summary).toEqual({ key: 'workbench.summary.done' });
});
it('keeps per-check tails, names and product paths without machine paths or hidden values', () => {
  const diagnostics = checkDiagnostics(
    '/product',
    [
      {
        command: 'node scripts/fail-a.cjs',
        ok: false,
        output: [
          ...Array.from({ length: 80 }, (_, i) => `old-A-${i}`),
          'error-A',
          'abcdefghi',
          'src/abc/./defghi.ts:12  Fix label',
          'C:\\private\\tool.js',
          'at fn (tool.js:1:2)',
          'at fn src/view.ts:1:2',
        ].join('\n'),
      },
      { command: 'node pass.cjs', ok: true, output: 'passing-B\n'.repeat(80) },
      { command: 'node fail-c.cjs', ok: false, output: 'error-C' },
    ],
    snapshotRedactor(['abcdefghi', 'abc/defghi']),
  );
  const view = runView({ state: 'failed', diagnostics });
  expect(view.output).toContain('$ node scripts/fail-a.cjs\n');
  expect(view.output).toContain('error-A');
  expect(view.output).toContain('[redacted]');
  expect(view.output).toContain('src/[redacted].ts:12  Fix label');
  expect(view.output).toContain('$ node fail-c.cjs\nerror-C');
  for (const value of ['old-A-0\n', 'passing-B', 'abcdefghi', 'abc/defghi', 'C:', 'at fn'])
    expect(JSON.stringify(diagnostics)).not.toContain(value);
});
it('shows a deferred-snapshot notice only when a check is deferred', () => {
  for (const deferred of [false, true]) {
    const diagnostics = checkDiagnostics(
      '/product',
      [
        { command: 'node pass.cjs', ok: true },
        ...(deferred ? [{ command: 'ape prototype snapshot', ok: false, afterMerge: true }] : []),
      ],
      redact,
    );
    const output = runView({ state: 'passed', diagnostics }).output;
    if (deferred) expect(output).toContain('after the merge');
    else expect(output).toBeUndefined();
  }
});
it.each(['en', 'es'])(
  'names the repository-owned merge lock and distinguishes releases (%s)',
  (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const held = mergeView({
      ok: false,
      diagnostics: snapshotFailure('', [], { sentence: 'change.merge.locked' }),
    });
    const release = mergeView({
      ok: false,
      diagnostics: snapshotFailure('', [], { sentence: 'change.merge.releasing' }),
    });
    expect(held).toHaveProperty('detail', expect.stringContaining('.git/ape-merge.lock'));
    expect(release).toHaveProperty(
      'detail',
      expect.stringContaining(locale === 'es' ? 'desplegando' : 'deploying'),
    );
    expect(JSON.stringify(release)).not.toContain('delete');
  },
);
it('keeps safe scene names in merge refusals without changing structured problem messages', () => {
  const diagnostics = snapshotFailure('/product', [{ scene: 'login-1', detail: 'too faint' }], {
    redact,
  });
  expect(diagnostics.findings).toEqual([
    { path: 'prototype/scenes.ts', line: 1, message: 'too faint' },
  ]);
  expect(mergeView({ ok: false, diagnostics })).toHaveProperty(
    'detail',
    expect.stringContaining('login-1'),
  );
  expect(diagnosticsText(diagnostics)).toContain('prototype/scenes.ts:1  too faint');
  const hidden = snapshotFailure('/product', [{ scene: 'login-1', detail: 'too faint' }], {
    redact: snapshotRedactor(['login-1']),
  });
  expect(JSON.stringify(hidden)).not.toContain('login-1');
});
