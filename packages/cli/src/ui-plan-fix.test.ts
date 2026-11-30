import { performance } from 'node:perf_hooks';
import { expect, it, vi } from 'vitest';
import type { Change } from './commands/change-file.ts';
import * as details from './commands/ui/plan-details.ts';
import { changeDetail } from './commands/ui/plan-details.ts';
import * as base from './commands/ui/plan-files.ts';
import { parseJourneys } from './commands/ui/plan-files.ts';
import { savedBudget } from './commands/ui/plan-limits.ts';

const change = (body: string): Change => ({
  id: 'C-001',
  title: 'Cancel',
  milestone: 'First',
  type: 'feature',
  dependsOn: [],
  touches: { modules: [], screens: [], tables: [], services: [] },
  doneWhen: ['pnpm verify'],
  file: 'plan/changes/C-001-cancel.md',
  branch: 'change/C-001-cancel',
  body,
});
const table = (rows: string[]) =>
  ['| Journey | Actor | Steps | Base state | End state |', '|---|---|---|---|---|', ...rows].join(
    '\n',
  );

it('FU34 marks a clipped goal rather than silently dropping the warning after it', () => {
  const result = changeDetail(change(`## Goal\n${'x'.repeat(4000)}DO NOT CANCEL`));
  expect(result.goal).toHaveLength(4000);
  expect(result.truncated).toBe(true);
});

it('FU34 marks list items beyond 100 and a file beyond the total detail budget', () => {
  const list = changeDetail(
    change(`## Data\n${Array.from({ length: 101 }, (_, i) => `- Saved ${i}`).join('\n')}`),
  );
  expect(list.data).toHaveLength(100);
  expect(list.truncated).toBe(true);
  const file = changeDetail(change(`## Goal\n${'x'.repeat(65536)}\n## Checks\n- DO NOT CANCEL`));
  expect(file.truncated).toBe(true);
  expect(file.checks).toBeUndefined();
});

it('FU34 distinguishes omitted journey details from unsaved sections after row 100', () => {
  const groups = parseJourneys(
    table(
      Array.from(
        { length: 101 },
        (_, i) => `| Journey ${i} | Customer | Read | Saved ${i} | Finished |`,
      ),
    ),
  );
  expect(groups[0]?.names).toHaveLength(101);
  expect(groups[0]?.details).toHaveLength(100);
  expect(groups[0]?.detailsTruncated).toBe(true);
  expect(groups[0]?.details?.some((detail) => detail.name === 'Journey 100')).toBe(false);
});

it.each(['\n', '\r\n'])(
  'FU34 keeps the row before the exact 64 KiB cut and omits crossing/suffix details with %j endings',
  (eol) => {
    // ASCII makes UTF-8 bytes and UTF-16 units identical; compute every offset including CRLF.
    const header = `| Journey | Actor | Steps | Base state | End state |${eol}`;
    const before = `| Before | Member | Keep | Saved before | Ready before |${eol}`;
    const crossing = `| Crossing | Member | Omitted step | UNSAVED CROSS | UNSAVED END |${eol}`;
    const after = `| After | Member | Omitted suffix | UNSAVED AFTER | UNSAVED END |${eol}`;
    const cutWithinRow = Buffer.byteLength(
      `${crossing.slice(0, crossing.indexOf('UNSAVED CROSS'))}UNSAVED`,
    );
    const padBytes = savedBudget - Buffer.byteLength(header + before) - cutWithinRow;
    const padding = ' '.repeat(padBytes - Buffer.byteLength(eol)) + eol;
    const source = padding + header + before + crossing + after;
    const crossingStart = Buffer.byteLength(padding + header + before);
    const afterStart = Buffer.byteLength(padding + header + before + crossing);
    expect(Buffer.byteLength(padding)).toBe(padBytes);
    expect(crossingStart).toBe(savedBudget - cutWithinRow);
    expect(crossingStart).toBeLessThan(savedBudget);
    expect(afterStart).toBeGreaterThan(savedBudget);
    expect(Buffer.from(source).subarray(0, savedBudget).toString()).toBe(
      source.slice(0, savedBudget),
    );
    expect(source.slice(savedBudget)).toBe(crossing.slice(cutWithinRow) + after);
    const group = parseJourneys(source)[0];
    expect(group?.names).toEqual(['Before', 'Crossing', 'After']);
    expect(group?.steps).toEqual({ Before: ['Keep'] });
    expect(group?.details).toEqual([
      { name: 'Before', base: 'Saved before', end: 'Ready before' },
      { name: 'Crossing', truncated: true },
      { name: 'After', truncated: true },
    ]);
    expect(JSON.stringify(group)).not.toContain('UNSAVED');
    expect(group).not.toHaveProperty('detailsTruncated');
  },
);

it.each(['\n', '\r\n'])(
  'FU34 includes a row ending exactly at 64 KiB and omits the next row with %j endings',
  (eol) => {
    const header = `| Journey | Actor | Steps | Base state | End state |${eol}`;
    const before = `| Before | Member | Keep | Saved before | Ready before |${eol}`;
    const after = `| After | Member | Omitted | UNSAVED AFTER | UNSAVED END |${eol}`;
    const padBytes = savedBudget - Buffer.byteLength(header + before);
    const prefix = ' '.repeat(padBytes - Buffer.byteLength(eol)) + eol + header + before;
    expect(Buffer.byteLength(prefix)).toBe(savedBudget);
    const group = parseJourneys(prefix + after)[0];
    expect(group?.names).toEqual(['Before', 'After']);
    expect(group?.steps).toEqual({ Before: ['Keep'] });
    expect(group?.details).toEqual([
      { name: 'Before', base: 'Saved before', end: 'Ready before' },
      { name: 'After', truncated: true },
    ]);
    expect(JSON.stringify(group)).not.toContain('UNSAVED');
  },
);

it('FU34 preserves legacy whitespace and long names as lookup keys', () => {
  const long = 'L'.repeat(4001);
  const group = parseJourneys(
    table([
      '| A  B | Customer | First | One | First end |',
      '| A B | Customer | Second | Two | Second end |',
      `| ${long} | Customer | Third | Three | Third end |`,
    ]),
  )[0];
  expect(group?.names).toEqual(['A  B', 'A B', long]);
  expect(group?.steps).toEqual({ 'A  B': ['First'], 'A B': ['Second'], [long]: ['Third'] });
  expect(group?.details?.slice(0, 2)).toEqual([
    { name: 'A  B', base: 'One', end: 'First end' },
    { name: 'A B', base: 'Two', end: 'Second end' },
  ]);
  expect(group?.detailsTruncated).toBe(true);
});

it.each(['Steps', 'Goal', 'Scope', 'Screens', 'Data', 'Checks'])(
  'FU34 hides unfinished comment content before extracting %s or steps',
  (heading) => {
    const detail = changeDetail(
      change(`<!-- unfinished\n## ${heading}\n1. Draft\n## Steps\n1. Draft`),
    );
    for (const key of ['goal', 'scope', 'screens', 'data', 'checks', 'steps'])
      expect(detail).not.toHaveProperty(key);
    expect(detail.done).toEqual(['pnpm verify']);
  },
);

// Wall-clock caps are not part of verify (a busy PC fails them): run these with APE_PERF=1.
// The call counts in the tests below are the deterministic bound verify holds.
const perf = it.skipIf(process.env.APE_PERF !== '1');

perf('FU34 reads a 1 MiB hostile journey table in under 200 ms', () => {
  const row = `| Read | Member | ${'['.repeat(64)} | Saved base | Saved end |\n`;
  const source = `| Journey | Actor | Steps | Base state | End state |\n${row.repeat(Math.ceil((1024 * 1024) / row.length))}`;
  const start = performance.now();
  parseJourneys(source);
  expect(performance.now() - start).toBeLessThan(200);
});

perf.each(['Data', 'Goal'])('FU34 reads 1 MiB hostile %s in under 200 ms', (key) => {
  const part = key === 'Data' ? `- ${'['.repeat(8000)}\n` : `## Goal\n${'['.repeat(1000)}\n`;
  const source =
    (key === 'Data' ? '## Data\n' : '') + part.repeat(Math.ceil((1024 * 1024) / part.length));
  const start = performance.now();
  changeDetail(change(source));
  expect(performance.now() - start).toBeLessThan(200);
});

it('FU34 bounds detail and step work for 1 MiB hostile journey tables and a doubled tail', () => {
  const row = `| Read | Member | ${'['.repeat(64)} | Saved base | Saved end |\n`;
  const heading = '| Journey | Actor | Steps | Base state | End state |\n';
  const source = heading + row.repeat(Math.ceil((1024 * 1024) / row.length));
  const detailSpy = vi.spyOn(details, 'journeyDetail');
  const stepsSpy = vi.spyOn(details, 'journeySteps');
  const counts: number[][] = [];
  try {
    for (const input of [source, source + row.repeat(Math.ceil(source.length / row.length))]) {
      detailSpy.mockClear();
      stepsSpy.mockClear();
      const group = parseJourneys(input)[0];
      expect(group?.names).toEqual(['Read']);
      expect(group?.steps?.Read).toHaveLength(100);
      expect(group?.details?.[0]?.truncated).toBe(true);
      counts.push([detailSpy.mock.calls.length, stepsSpy.mock.calls.length]);
    }
    expect(counts[0]?.[0]).toBeLessThan(700);
    expect(counts[0]?.[1]).toBeLessThanOrEqual(100);
    expect(counts[1]).toEqual(counts[0]);
  } finally {
    vi.restoreAllMocks();
  }
});

it.each(['Data', 'Goal'])(
  'FU34 bounds base-helper work for 1 MiB hostile %s and an appended tail',
  (key) => {
    const part = key === 'Data' ? `- ${'['.repeat(8000)}\n` : `## Goal\n${'['.repeat(1000)}\n`;
    const source =
      (key === 'Data' ? '## Data\n' : '') + part.repeat(Math.ceil((1024 * 1024) / part.length));
    const spy = vi.spyOn(base, 'briefSection');
    const work: number[][] = [];
    try {
      for (const input of [source, source + part.repeat(Math.ceil(source.length / part.length))]) {
        spy.mockClear();
        const detail = changeDetail(change(input));
        expect(detail.truncated).toBe(true);
        if (key === 'Data') expect(detail.data?.[0]).toHaveLength(4000);
        else expect(detail.goal).toHaveLength(4000);
        const processed = spy.mock.calls.reduce((size, [text]) => size + text.length, 0);
        expect(processed).toBeGreaterThan(0);
        expect(processed).toBeLessThanOrEqual(64 * 1024);
        work.push([spy.mock.calls.length, processed]);
      }
      expect(work[1]).toEqual(work[0]);
    } finally {
      vi.restoreAllMocks();
    }
  },
);
