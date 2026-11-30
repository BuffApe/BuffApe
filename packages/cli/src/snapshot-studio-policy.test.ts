import { afterEach, expect, it, vi } from 'vitest';
import { t as snapshotText } from './commands/prototype/messages.ts';
import { snapshotFailure as capture } from './commands/ui/snapshot-problems.ts';
import { snapshotRedactor } from './commands/ui/snapshot-redaction.ts';
import { diagnosticsText, visibleRuns } from './commands/ui/snapshot-view.ts';
import { failedSnapshotResult, snapshotFailure } from './test/snapshot-diagnostics.ts';

afterEach(() => vi.unstubAllEnvs());
const hiddenNotice = 'This finding has details that are not shown here.';
const problem = (message: string, path = 'src/view.tsx') => ({ path, line: 12, message });

// Normalization/redaction and token cases walk the capture pipeline table.
it.each([
  ['abcdefghi', 'abc\ndefghi'],
  ['abcdefghi', 'abc\r\n  defghi'],
  ['abcdefghi', 'abc defghi'],
  ['abc\ndefghi', 'abc\ndefghi'],
  ['abcdefghi\\n', 'abcdefghi\\ \nn'],
])(
  'Order: hides the entire wrapped value %j in %j before parsing or splitting',
  (secret, message) => {
    const redact = snapshotRedactor([secret]);
    expect(redact(message)).toBe('[redacted]');
    const raw = JSON.stringify({ ok: false, problems: [problem(message)] });
    const result = failedSnapshotResult('/product', raw, false, redact);
    expect(result.source).toEqual([problem('[redacted]')]);
    expect(result.view.problems).toEqual([problem('[redacted]')]);
  },
);

it('Order: merges adjacent and overlapping wrapped values, including one in a path', () => {
  const redact = snapshotRedactor(['abcdefghi', 'defghijkl', 'mnopqr']);
  const result = snapshotFailure(
    '/product',
    [problem('abc\ndefghijklmnopqr', 'src/abcdefghi.tsx')],
    { redact },
  );
  expect(result.problems).toEqual([problem('[redacted]', 'src/[redacted].tsx')]);
});

it('Order: transport keys and numeric coordinates are not mistaken for run text', () => {
  const redact = snapshotRedactor(['message', 'problems', '123456']);
  const result = failedSnapshotResult(
    '/product',
    JSON.stringify({
      problems: [{ path: 'src/view.tsx', line: 123456, message: 'message problems 123456' }],
    }),
    false,
    redact,
  );
  expect(result.view.problems).toEqual([
    { path: 'src/view.tsx', line: 123456, message: '[redacted] [redacted] [redacted]' },
  ]);
});

it('Order: control-only entries are removed before the source and display caps', () => {
  const result = failedSnapshotResult(
    '/product',
    JSON.stringify({
      problems: [
        problem('\u001b[31m\u200b'),
        ...Array.from({ length: 23 }, (_, i) => problem(`Fix label ${i}`)),
      ],
    }),
  );
  expect(result.source).toHaveLength(20);
  expect(result.view.problems).toHaveLength(20);
  expect(result.view.problemCount).toBe(23);
});

it('Order: derived strings are redacted again after control removal and path normalization', () => {
  const redact = snapshotRedactor(['abcdefghi']);
  const result = snapshotFailure(
    '/product',
    [problem('abc\u200bdefghi', 'src/abc\u200bdefghi.tsx')],
    { redact },
  );
  // Both the path and message are normalized before one merged-span redaction.
  expect(result.problems).toEqual([problem('[redacted]', 'src/[redacted].tsx')]);
  expect(snapshotFailure('/product', [problem('abc\u200bdefghi')], { redact }).problems).toEqual([
    problem('[redacted]'),
  ]);
});

it('Order: run words are hidden; generated notices, sentences and numeric counts stay readable', () => {
  const redact = snapshotRedactor(['details', 'Comparison']);
  const { view } = failedSnapshotResult(
    '/product',
    JSON.stringify({ problems: [problem('Comparison details'), problem('$HOME/private details')] }),
    true,
    redact,
  );
  expect(view.problems).toEqual([problem('[redacted] [redacted]'), problem(hiddenNotice)]);
  const final = visibleRuns({
    'compare:C-001:1:2': {
      state: 'failed',
      diagnostics: capture(
        '/product',
        [problem('Comparison details'), problem('$HOME/private details')],
        { compare: true, redact },
      ),
    },
  })['compare:C-001:1:2'];
  expect(final?.problems).toEqual(view.problems);
  expect(final?.output).toContain('pnpm ape prototype versions --json');
  expect(final?.problemCount).toBe(2);
});

it.each([
  'error: needs a label',
  'attribute (required) needs a label',
  'at(fn)',
  'at fn (internal)',
  'AT fn (internal)',
  'Fixed at fn (internal)',
  'no-unused/vars',
  '1.2.3',
  '3/4',
  '2026/11/17',
  'a/b',
  '<button>',
  'Error: needs a label',
  '"Save" needs a label',
  '[redacted]',
  'a'.repeat(120),
])('Tokens: keeps harmless text %s', (message) => {
  expect(snapshotFailure('/product', [problem(message)]).problems).toEqual([problem(message)]);
});

it.each([
  '$HOME/private/tool.js',
  'C:',
  'd:',
  'path=z:',
  'path=%2Fhome%2Fprivate%2Ftool.js',
  'path=%25252Fhome%25252Fprivate',
  'path=%2525252Fhome',
  'path=\uff0fhome\uff0fprivate',
  'path=\uff3c\uff3cserver\uff3cshare',
  '../x',
  '~/x',
  '.hidden',
  '..',
  'at fn x.js:1:2',
  '"C:private"',
  '{"path":"C:private"}',
  'https://example.test/private',
  '\\\\server\\share\\tool.js',
  'C:/private/tool.js',
  '{"path":"/private/tool.js"}',
  'node_modules/pkg',
  'file:///private/tool.js',
  'src/view.tsx',
  'abcdefghijkl/m',
  'a'.repeat(121),
])('Tokens: substitutes the notice for %s while keeping the location', (message) => {
  expect(snapshotFailure('/product', [problem(message)]).problems).toEqual([problem(hiddenNotice)]);
});

it.each(['\u001b[31merror: needs a label\u001b[0m', 'error:\u200b needs a label\u202e'])(
  'Tokens: removes ANSI and format controls first (%j)',
  (message) => {
    expect(snapshotFailure('/product', [problem(message)]).problems).toEqual([
      problem('error: needs a label'),
    ]);
  },
);

it.each(['', '   ', '\r\n\t', '\u001b[31m\u200b'])(
  'Tokens: no text means no finding (%j)',
  (message) => {
    expect(snapshotFailure('/product', [problem(message)])).toMatchObject({
      problems: [],
      problemCount: 0,
      output: 'Snapshot failed before any problems could be listed; take it again.',
    });
  },
);

it.each(['\r\n', '\r', '\n', '\u2028', '\u2029'])(
  'Stage a/c: wrapped overlapping secrets normalize separator %j before merging spans',
  (separator) => {
    const redact = snapshotRedactor(['abcdefghi', 'abcdef', 'defghijkl', 'mnopqr']);
    const value = `abc\u001b[31mdef${separator}\u200bghijklmnopqr`;
    expect(redact(value)).toBe('[redacted]');
    expect(snapshotFailure('/product', [problem(value)], { redact }).problems).toEqual([
      problem('[redacted]'),
    ]);
  },
);

it.each(['en', 'es'])(
  'Stage g: counts before the cap and generates %s more words after redaction',
  (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const redact = snapshotRedactor(['more', 'm\u00e1s', 'abcdefghi']);
    const diagnostics = capture(
      '/product',
      Array.from({ length: 23 }, (_, i) => problem(i === 22 ? 'abcdefghi' : 'Fix label')),
      { redact },
    );
    expect(diagnostics.total).toBe(23);
    expect(diagnostics.findings).toHaveLength(20);
    expect(diagnosticsText(diagnostics)).toContain(locale === 'es' ? 'y 3 m\u00e1s' : 'and 3 more');
    expect(JSON.stringify(diagnostics)).not.toContain('abcdefghi');
  },
);

it('Stages a/b/f keep canonical harmless encodings while rejecting encoded stacks', () => {
  const redact = snapshotRedactor([]);
  expect(
    capture('/product', [problem('attribute (%72equired) needs a label')], { redact }).findings,
  ).toEqual([problem('attribute (required) needs a label')]);
  expect(capture('/product', [problem('%61%74 fn x.js%3A1%3A2')], { redact }).findings).toEqual([
    problem(hiddenNotice),
  ]);
});

it('Stage e: hiding a machine-path prefix cannot turn its remaining folders into a product path', () => {
  const redact = snapshotRedactor(['/home/private', '$HOME', 'C:']);
  expect(
    capture(
      '/product',
      ['/home/private/tool.js', '$HOME/private/tool.js', 'C:\\private\\tool.js'].map((path) =>
        problem('Fix label', path),
      ),
      { redact },
    ).findings,
  ).toEqual([]);
  expect(
    capture('/product', [problem('Fix label', 'src/home-private.tsx')], { redact }).findings,
  ).toEqual([problem('Fix label', 'src/home-private.tsx')]);
});

// Walk every row in snapshot-tokens.ts's canonical shape table, including shape families.
it.each([
  ...Array.from('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ').flatMap((drive) =>
    ['', '.', '~private', 'private', '/private', '\\private'].map((suffix) => `${drive}:${suffix}`),
  ),
  ...['file', 'https', 'ssh', 'mailto', 'data', 'custom+v1', 'custom.v1', 'custom-v1'].flatMap(
    (scheme) =>
      ['private.txt', '.', '~private', '/private', '//private'].map(
        (suffix) => `${scheme}:${suffix}`,
      ),
  ),
  '~',
  '~private',
  'path=~private',
  'label:~private',
  '(~private)',
  'path="~private"',
])('Canonical shape hides %s after normalization', (message) => {
  for (const spelling of [
    message,
    encodeURIComponent(message),
    message.replaceAll(':', '\uff1a'),
  ]) {
    expect(snapshotFailure('/product', [problem(spelling)]).problems).toEqual([
      problem(hiddenNotice),
    ]);
  }
});
it.each([
  'note: needs a label',
  'error: needs a label',
  '4.5:1 contrast',
  'attribute (required) needs a label',
])('Canonical shape keeps a label, ratio or plain words: %s', (message) => {
  expect(snapshotFailure('/product', [problem(message)]).problems).toEqual([problem(message)]);
});

it.each([
  ...[';', ',', '|', '(', '"', '=', '['].flatMap((punctuation) =>
    ['C:private.txt', 'c:', 'file:private.txt', 'file:'].map((prefix) => ({
      message: `x${punctuation}${prefix}`,
      keep: false,
    })),
  ),
  ...['error:', 'Note:', '12:30', '1:2', 'attribute (required) needs a label'].map((message) => ({
    message,
    keep: true,
  })),
  ...['std::vector', 'a:b', 'http://x'].map((message) => ({ message, keep: false })),
])('FS1 last token punctuation table: $message (keep=$keep)', ({ message, keep }) => {
  expect(snapshotFailure('/product', [problem(message)]).problems).toEqual([
    problem(keep ? message : hiddenNotice),
  ]);
});

// Row 39 of docs/plans/snapshot-worktree.md: a worktree run's servers sit on loopback ports the
// system gave; no sentence a run can fail with, and so no studio reply, names a port or an address.
it.each([
  ['prototype.noFreePort', {}],
  ['prototype.noInstall', {}],
  ['prototype.installChanged', {}],
  ['prototype.portNotOurs', { server: 'admin' }],
  ['prototype.portLookupFailed', { server: 'app' }],
  ['prototype.serverNotReady', { server: 'admin', minutes: 3 }],
  ['prototype.noSurfaceFolder', { server: 'app' }],
  ['prototype.worktreeBusy', {}],
  ['prototype.noSlot', {}],
  ['prototype.serverUnavailable', { server: 'admin', status: 'exit code 1', scene: 'home' }],
] as const)('the snapshot reply for %s has no port or URL', (key, values) => {
  const detail = snapshotText(key, values as never);
  const result = failedSnapshotResult(
    '/product',
    JSON.stringify({
      ok: false,
      problems: [{ path: 'prototype/scenes.ts', line: 1, message: detail }],
    }),
  );
  const reply = JSON.stringify({ problems: result.view.problems, output: result.view.output });
  expect(reply).toContain('prototype/scenes.ts');
  expect(reply).not.toMatch(/127\.0\.0\.1|localhost|\[::1\]|https?:\/\/|:\d{2,5}\b|\bport \d/i);
});
