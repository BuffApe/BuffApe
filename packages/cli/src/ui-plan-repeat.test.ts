import { expect, it } from 'vitest';
import type { Change } from './commands/change-file.ts';
import {
  boundedText,
  changeDetail,
  journeyDetail,
  journeySteps,
} from './commands/ui/plan-details.ts';
import {
  briefSection,
  journeyStepItems,
  parseBrief,
  parseJourneys,
  withoutComments,
} from './commands/ui/plan-files.ts';
import { appendText, clipText, savedBudget } from './commands/ui/plan-limits.ts';

const change = (body: string): Change => ({
  id: 'C-001',
  title: 'Read',
  milestone: 'First',
  type: 'feature',
  dependsOn: [],
  touches: { modules: [], screens: [], tables: [], services: [] },
  doneWhen: ['pnpm verify'],
  file: 'plan/changes/C-001-read.md',
  branch: 'change/C-001-read',
  body,
});

it.each(
  [
    '`<!-- visible -->`',
    '<open \u2192 act \u2192 confirm>',
    'a  b',
    '[A](https://example.test/a(b(c)))',
    'Compare `a < b` before updating.',
    '<b>',
    'x<y',
    'End <',
    '`<empty>`',
  ].flatMap((input) => ['\n', '\r\n'].map((eol) => [input, eol] as const)),
)('FU34 uses the base readers verbatim for %s with %j line endings', (input, eol) => {
  const expected = briefSection(withoutComments(input));
  const detail = changeDetail(change(['## Goal', input, '## Scope', input].join(eol)));
  expect(detail.goal).toBe(expected || undefined);
  expect(detail.scope ?? []).toEqual(
    expected
      .split('\n')
      .map((line) => line.replace(/^- /, ''))
      .filter(Boolean),
  );
  const journey = journeyDetail(['Base state'], [withoutComments(input)], 'Read');
  expect(journey?.base).toBe(expected || undefined);
  const group = parseJourneys(
    ['| Journey | Actor | Steps |', `| Read | Member | ${input} |`].join(eol),
  )[0];
  expect(group?.steps?.Read ?? []).toEqual(journeyStepItems(withoutComments(input)));
});

it.each(
  ['## Scope ##\nSaved', '##\nScope\nSaved', '## Goal\n```\n## Scope\nSaved\n```'].flatMap(
    (body) => [body, body.replace(/\n/g, '\r\n')],
  ),
)('FU34 inherits the base section grammar for %s', (body) => {
  const base = parseBrief(body)?.sections ?? {};
  const detail = changeDetail(change(body));
  expect(detail.goal).toBe(base.Goal || undefined);
  expect(detail.scope ?? []).toEqual(
    (base.Scope ?? '')
      .split('\n')
      .map((line) => line.replace(/^- /, ''))
      .filter(Boolean),
  );
});

it.each(['\n', '\r\n'])(
  'FU34 preserves arrows in detail cells while splitting Steps, with %j line endings',
  (eol) => {
    const text = 'Before \u2192 after';
    const goal = [text, 'Wrapped second line.'].join(eol);
    const body = ['## Goal', goal, '## Scope', text].join(eol);
    const detail = changeDetail(change(body));
    expect(detail.goal).toBe(briefSection(withoutComments(goal)));
    expect(detail.scope).toEqual([briefSection(withoutComments(text))]);
    expect(detail).not.toHaveProperty('truncated');
    const group = parseJourneys(
      [
        '| Journey | Actor | Steps | Base state | Failing paths |',
        '|---|---|---|---|---|',
        `| Read | Member | ${text} | ${text} | ${text} |`,
      ].join(eol),
    )[0];
    expect(group?.steps?.Read).toEqual(journeyStepItems(withoutComments(text)));
    expect(group?.details).toEqual([
      {
        name: 'Read',
        base: briefSection(withoutComments(text)),
        failure: [briefSection(withoutComments(text))],
      },
    ]);
  },
);

it.each([
  [100, 'DROPPED', true],
  [99, '', false],
  [99, 'LAST', false],
] as const)(
  'FU34 checks all three Steps columns after %i steps, with suffix %j',
  (count, suffix, truncated) => {
    const first = Array(count).fill('Saved').join(' \u2192 ');
    const expected = [...Array(count).fill('Saved'), ...(suffix && count < 100 ? [suffix] : [])];
    expect(journeySteps(['Steps', 'Steps', 'Steps'], [first, '', suffix])).toEqual({
      value: expected,
      truncated,
    });
    const group = parseJourneys(
      [
        '| Journey | Actor | Steps | Steps | Steps |',
        `| Read | Member | ${first} | | ${suffix} |`,
      ].join('\n'),
    )[0];
    expect(group?.steps?.Read).toEqual(expected);
    expect(group?.details).toEqual(truncated ? [{ name: 'Read', truncated: true }] : undefined);
  },
);

it('FU34 clips supplementary characters safely at every text bound', () => {
  const text = `x${'\u{1f600}'.repeat(2000)}`;
  const expected = briefSection(clipText(text).value);
  const detail = changeDetail(change(`## Goal\n${text}\n## Scope\n- ${text}`));
  expect(detail.goal).toBe(expected);
  expect(detail.scope).toEqual([expected]);
  expect(detail.truncated).toBe(true);
  expect(boundedText(text)).toEqual({ value: expected, truncated: true });
  for (const value of [
    detail.goal,
    detail.scope?.[0],
    appendText('x', text).value,
    clipText(`x${'\u{1f600}'.repeat(savedBudget)}`, savedBudget).value,
    journeyDetail(['Base state'], [text], 'Read')?.base,
  ]) {
    expect(value).not.toMatch(/[\ud800-\udfff]/u);
  }
});

it.each(['goal', 'scope', 'screens', 'data', 'checks', 'steps'] as const)(
  'FU34 combines repeated change %s sections in file order',
  (key) => {
    const first = key === 'steps' ? '1. First' : 'First';
    const second = key === 'steps' ? '1. Second' : 'Second';
    const detail = changeDetail(
      change(`## ${key}\n${first}\n## Notes\nUnrelated\n## ${key}\n${second}`),
    );
    expect(detail[key]).toEqual(key === 'goal' ? 'First Second' : ['First', 'Second']);
    expect(detail).not.toHaveProperty('truncated');
  },
);

it.each(['goal', 'scope', 'screens', 'data', 'checks', 'steps'] as const)(
  'FU34 flags combined change %s overflow',
  (key) => {
    const value = key === 'goal' ? 'x'.repeat(3000) : Array(60).fill('- Saved').join('\n');
    const detail = changeDetail(change(`## ${key}\n${value}\n## ${key}\n${value}`));
    if (key === 'goal') expect(detail.goal).toHaveLength(4000);
    else expect(detail[key]).toHaveLength(100);
    expect(detail.truncated).toBe(true);
  },
);

const journeySections = [
  ['Base state', 'base'],
  ['Alternate path', 'alternate'],
  ['Failure path', 'failure'],
  ['Branches and failures', 'branches'],
  ['End state', 'end'],
] as const;
it.each(journeySections)('FU34 combines repeated journey %s columns', (column, key) => {
  const detail = journeyDetail([column, column], ['First', 'Second'], 'Read');
  expect(detail?.[key]).toEqual(
    key === 'base' || key === 'end' ? 'First Second' : ['First', 'Second'],
  );
  expect(detail).not.toHaveProperty('truncated');
});

it.each(journeySections)('FU34 flags combined journey %s overflow', (column, key) => {
  const value =
    key === 'base' || key === 'end' ? 'x'.repeat(3000) : Array(60).fill('- Saved').join('\n');
  const detail = journeyDetail([column, column], [value, value], 'Read');
  expect(detail?.[key]).toHaveLength(key === 'base' || key === 'end' ? 4000 : 100);
  expect(detail?.truncated).toBe(true);
});

it('FU34 combines repeated journey rows and Steps columns without duplicate cards or lost fields', () => {
  const group = parseJourneys(
    [
      '| Journey | Actor | Steps | Steps | Base state | Alternate path | Failure path | Branches and failures | End state |',
      '| Read | Member | First | Second | First base | First alternate | First failure | First branch | First end |',
      '| Read | Member | Third | Fourth | Second base | Second alternate | Second failure | Second branch | Second end |',
    ].join('\n'),
  )[0];
  expect(group?.names).toEqual(['Read']);
  expect(group?.steps?.Read).toEqual(['First', 'Second', 'Third', 'Fourth']);
  expect(group?.details).toEqual([
    {
      name: 'Read',
      base: 'First base Second base',
      alternate: ['First alternate', 'Second alternate'],
      failure: ['First failure', 'Second failure'],
      branches: ['First branch', 'Second branch'],
      end: 'First end Second end',
    },
  ]);
});

it.each(journeySections)('FU34 bounds repeated journey rows for %s', (column, key) => {
  const scalar = key === 'base' || key === 'end';
  const value = scalar ? 'x'.repeat(3000) : 'Saved';
  const group = parseJourneys(
    [
      `| Journey | Actor | ${column} |`,
      ...Array(scalar ? 2 : 101).fill(`| Read | Member | ${value} |`),
    ].join('\n'),
  )[0];
  expect(group?.names).toEqual(['Read']);
  expect(group?.details?.[0]?.[key]).toHaveLength(scalar ? 4000 : 100);
  expect(group?.details?.[0]?.truncated).toBe(true);
});

it('FU34 bounds repeated journey Steps columns and marks the unread suffix', () => {
  const value = Array(60).fill('Saved').join(' \u2192 ');
  const group = parseJourneys(
    `| Journey | Actor | Steps | Steps |\n| Read | Member | ${value} | ${value} |`,
  )[0];
  expect(group?.steps?.Read).toHaveLength(100);
  expect(group?.details).toEqual([{ name: 'Read', truncated: true }]);
});
