import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { snapshotRedactor } from './commands/ui/snapshot-redaction.ts';

const finding = (message: string, path = 'src/view.tsx') => ({ path, line: 12, message });
const capture = (values: unknown[], hidden: string[] = []) =>
  snapshotFailure('/product', values, { redact: snapshotRedactor(hidden) });
const notice = 'This finding has details that are not shown here.';
const cases: Record<string, () => void> = {
  a: () =>
    expect(
      capture([finding('abc\u001b[31mdef\u200bghi\u202e')], ['abcdefghi', 'abcdef']).findings,
    ).toEqual([finding('[redacted]')]),
  b: () =>
    expect(
      capture([finding('path=%252Fhome%252Fprivate', '\uff0fproduct\uff0fsrc\uff0fview.tsx')])
        .findings,
    ).toEqual([finding(notice)]),
  c: () =>
    expect(
      capture(
        [finding('abc\ndefghijklmnopqr', 'src/abcdefghi.tsx')],
        ['abcdefghi', 'defghijkl', 'mnopqr'],
      ).findings,
    ).toEqual([finding('[redacted]', 'src/[redacted].tsx')]),
  d: () =>
    expect(capture([{ detail: 'src/view.tsx:12:3: Fix the label' }]).findings).toEqual([
      finding('Fix the label'),
    ]),
  e: () =>
    expect(
      capture(
        ['$HOME/private', '~/private', 'C:', '..'].map((path) => finding('Fix the label', path)),
      ).findings,
    ).toEqual([]),
  f: () =>
    expect(
      capture([finding('attribute (required) needs a label'), finding('at fn x.js:1:2')]).findings,
    ).toEqual([finding('attribute (required) needs a label'), finding(notice)]),
  g: () => {
    const result = capture(
      Array.from({ length: 23 }, (_, i) => finding(i === 22 ? 'abc\ndefghi' : 'Fix the label')),
      ['abcdefghi'],
    );
    expect(result.findings).toHaveLength(20);
    expect(result.total).toBe(23);
    expect(JSON.stringify(result)).not.toContain('abc');
  },
};
const header = readFileSync(new URL('./commands/ui/snapshot-problems.ts', import.meta.url), 'utf8');
const stages = [...header.matchAll(/\| ([a-g]) \|/gu)].map((match) => match[1]);
it('walks exactly the documented capture pipeline, in order', () =>
  expect(stages).toEqual(Object.keys(cases)));
it.each(stages)('capture pipeline stage %s', (stage) => cases[stage ?? '']?.());
