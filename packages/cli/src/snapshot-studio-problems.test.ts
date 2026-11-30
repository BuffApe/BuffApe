import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { redactOutput } from './commands/ui/redacted-stream.ts';
import { captureRecordedRun } from './commands/ui/snapshot-diagnostics.ts';
import { snapshotFailure as capture } from './commands/ui/snapshot-problems.ts';
import { diagnosticsView, visibleRuns } from './commands/ui/snapshot-view.ts';
import { failedSnapshotResult, snapshotFailure } from './test/snapshot-diagnostics.ts';

afterEach(() => vi.unstubAllEnvs());
const finding = (path: string) => ({ path, line: 4, message: 'Fix the label' });
it.each([
  ['C:\\product', 'C:\\product\\src\\view.tsx', 'src/view.tsx'],
  ['C:\\product', 'D:\\private\\view.tsx', 'view.tsx'],
  ['C:\\product', '\\\\server\\share\\private\\view.tsx', 'view.tsx'],
  ['\\\\server\\share\\product', '\\\\server\\share\\product\\src\\view.tsx', 'src/view.tsx'],
  ['/product', 'file:///product/src/view.tsx', 'src/view.tsx'],
  ['C:\\product', 'file:///C:/product/src/view.tsx', 'src/view.tsx'],
  ['C:\\product', 'file://server/share/private/view.tsx', 'view.tsx'],
  ['/product', '../private/view.tsx', 'view.tsx'],
  ['/product', 'src/../view.tsx', 'view.tsx'],
  ['/product', ' /product-other/view.tsx ', 'view.tsx'],
])('normalizes %s / %s using the path platform', (root, path, expected) => {
  expect(snapshotFailure(root, [finding(path)]).problems).toEqual([finding(expected)]);
});

it.each([
  finding('/product/node_modules/tool.js'),
  finding('..'),
  finding('.'),
  finding('C:'),
  finding('$HOME/private/tool.js'),
  finding('~/private/tool.js'),
  finding('C:\\machine\\node_modules\\tool.js'),
  finding('node_modules/../src/view.tsx'),
  finding('file://invalid%/src/view.tsx'),
  { ...finding('src/view.tsx'), line: 0 },
  { ...finding('src/view.tsx'), line: 1.5 },
  { ...finding('src/view.tsx'), message: '' },
  { ...finding('src/view.tsx'), message: '   ' },
  null,
  'raw',
  {},
])('drops internal, malformed and diagnostic-only entries (%j)', (value) => {
  expect(snapshotFailure('/product', [value])).toMatchObject({ problems: [], problemCount: 0 });
});

it('keeps the location of a structured detail while replacing its stack message', () => {
  expect(
    snapshotFailure('C:\\product', [
      {
        detail:
          'C:\\product\\src\\view.tsx:12:3: Fix the label\n    at internal (C:\\private\\tool.js:1:1)',
      },
    ]).problems,
  ).toEqual([
    {
      path: 'src/view.tsx',
      line: 12,
      message: 'This finding has details that are not shown here.',
    },
  ]);
});

it.each(['en', 'es'])(
  '%s: replaces unsafe messages while preserving the finding and count',
  (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const messages = [
      '/home/private/tool.js',
      'path=/home/private/tool.js',
      'path="/home/private/tool.js"',
      'path=[/home/private/tool.js]',
      '{"path":"/home/private/tool.js"}',
      'Fix this at /home/private/tool.js',
      'path=C:\\private\\tool.js',
      'path=C:/private/tool.js',
      'Failed at C:relative-path',
      'path=\\\\server\\share\\tool.js',
      'file:///home/private/tool.js',
      'path=file:///C:/private/tool.js',
      'path=node_modules/tool/index.js',
      'path="node_modules/tool/index.js"',
      'Failed at fn (C:\\x\\y.js:1:2)',
      'Fix this at fn (src/view.js:1:2)',
      'Fix this\n    at fn (src/view.js:1:2)',
      'private detail src/view.js:1:2)',
      'at internal (tool.js:1:2)',
      'path=node_\u0000modules/tool.js',
    ];
    const expected =
      locale === 'es'
        ? 'Este hallazgo tiene detalles que no se muestran aquí.'
        : 'This finding has details that are not shown here.';
    for (const message of messages) {
      const result = snapshotFailure('/product', [{ ...finding('src/view.tsx'), message }]);
      expect(result.problems, message).toEqual([
        { path: 'src/view.tsx', line: 4, message: expected },
      ]);
      expect(result.problemCount, message).toBe(1);
    }
  },
);

it.each([
  'Fix the label',
  'Save needs contrast 4.5:1',
  'Use a/b',
  'Use no-unused/vars',
  'Fix this at fn (internal)',
])('keeps an allowed message: %s', (message) => {
  expect(snapshotFailure('/product', [{ ...finding('src/view.tsx'), message }]).problems).toEqual([
    { path: 'src/view.tsx', line: 4, message },
  ]);
});

it('redacts machine-path secrets before deciding whether the message can be shown', () => {
  const redact = (text: string) => redactOutput(text, ['/home/private/tool.js']).text;
  expect(
    snapshotFailure(
      '/product',
      [{ ...finding('src/view.tsx'), message: 'Fix path=/home/private/tool.js' }],
      { redact },
    ).problems,
  ).toEqual([{ path: 'src/view.tsx', line: 4, message: 'Fix path=[redacted]' }]);
});

it('anchors rendered findings to scene declarations and theme checks to the theme file', () => {
  const root = mkdtempSync(join(tmpdir(), 'fs1-problems-'));
  if (!root.startsWith(join(tmpdir(), 'fs1-problems-'))) throw new Error('Unexpected fixture');
  try {
    mkdirSync(join(root, 'prototype'));
    writeFileSync(
      join(root, 'prototype/scenes.ts'),
      "export default { scenes: [\n  { key: 'notes-empty' },\n] };\n",
    );
    expect(
      snapshotFailure(root, [
        { scene: 'notes-empty', detail: 'Save: needs more contrast', check: 'contrast' },
        { check: 'theme', detail: 'text-disabled needs more contrast' },
      ]).problems,
    ).toEqual([
      { path: 'prototype/scenes.ts', line: 2, message: 'Save: needs more contrast' },
      { path: 'design/theme.ts', line: 1, message: 'text-disabled needs more contrast' },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('redacts overlapping and adjacent values before parsing or shortening any field', () => {
  const redact = (text: string) => redactOutput(text, ['abcdef', 'defghi', 'jklmnop']).text;
  const result = snapshotFailure(
    '/product',
    [
      {
        path: 'src/abcdefghijklmnop.tsx',
        line: 4,
        message: 'Fix abcdefghijklmnop\n    at private',
      },
    ],
    { redact },
  );
  expect(result.problems).toEqual([
    { path: 'src/[redacted].tsx', line: 4, message: 'Fix [redacted]' },
  ]);
  expect(JSON.stringify(result)).not.toContain('ghi');
});

it.each(['en', 'es'])(
  'uses translated empty, timeout, limit and compare sentences in %s',
  (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const prefix = locale === 'es' ? 'La captura' : 'Snapshot';
    for (const reason of [undefined, 'timeout', 'output', 'servers'] as const) {
      const failure = snapshotFailure('/product', [], { reason });
      expect(
        failure.output.startsWith(
          reason === 'servers' ? (locale === 'es' ? 'Inicia' : 'Start') : prefix,
        ),
      ).toBe(true);
      expect(diagnosticsView(capture('/product', [], { reason })).output).toBe(failure.output);
      expect(failure.output.split('.')).toHaveLength(2);
    }
    expect(snapshotFailure('/product', [], { compare: true }).output).toContain(
      locale === 'es'
        ? 'La comparación falló de forma inesperada.'
        : 'The comparison failed unexpectedly.',
    );
  },
);

it.each(['en', 'es'])('only a compare timeout suggests a retry in %s', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const timeout = snapshotFailure('/product', [], { compare: true, reason: 'timeout' });
  expect(timeout.output).toContain(locale === 'en' ? 'time limit' : 'límite de tiempo');
  expect(timeout.output).toMatch(/try comparing again|vuelve a intentarlo/i);
});

it.each(['en', 'es'])('a compare output cap directs the person to a terminal in %s', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const { view } = failedSnapshotResult('/product', 'private output', true, undefined, 'output');
  expect(view.output).toBe(
    locale === 'en'
      ? 'Comparison output was cut at its limit. Run the same pnpm ape prototype compare command in a terminal.'
      : 'La salida de la comparación se cortó al alcanzar su límite. Ejecuta el mismo comando pnpm ape prototype compare en una terminal.',
  );
  expect(view.problems).toEqual([]);
});

it('captures running diagnostics, preserves passed compare JSON and discards non-JSON text', () => {
  const runs = visibleRuns({
    snapshot: captureRecordedRun('/product', {
      state: 'running',
      output: 'private-stderr C:\\node_modules\\tool.js',
    }),
    'compare:C-001:1:2': captureRecordedRun(
      '/product',
      { state: 'passed', output: '{"versions":[1,2]}' },
      true,
    ),
  });
  expect(runs).toEqual({
    snapshot: { state: 'running' },
    'compare:C-001:1:2': { state: 'passed', output: '{"versions":[1,2]}' },
  });
  const plain = captureRecordedRun(
    '/product',
    { state: 'passed', output: 'private-stderr C:\\node_modules\\tool.js' },
    true,
  );
  expect(visibleRuns({ 'compare:C-001:2:3': plain })).toEqual({
    'compare:C-001:2:3': { state: 'passed' },
  });
});
