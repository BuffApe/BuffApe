import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { planFactsSchema } from '@buffcore/contracts/workbench';
import { afterEach, expect, it } from 'vitest';
import { readChanges } from './commands/change-file.ts';
import { changeStates, parseJourneys } from './commands/ui/plan-files.ts';

const root = resolve('.fu34-reader-tests');
const file = 'C-001-cancel.md';
const header = `---
id: C-001
title: Explain cancellation
milestone: First
type: feature
touches: { screens: [Order] }
doneWhen: [pnpm verify]
---
`;
afterEach(() => rmSync(root, { recursive: true, force: true }));
async function read(body: string) {
  mkdirSync(resolve(root, 'plan/changes'), { recursive: true });
  writeFileSync(resolve(root, 'plan/changes', file), header + body);
  const { changes } = await readChanges(root);
  const facts = {
    brief: null,
    milestones: [],
    journeys: [],
    brand: null,
    changes: await changeStates(root, changes),
  };
  return planFactsSchema.parse(facts).changes[0];
}

it('FU34 reads each saved change section with paragraphs and wrapped items, preserving header checks', async () => {
  expect(
    await read(`## Goal
Explain **late** cancellation.
<!-- private draft -->
## Scope (what it uses, what it builds)
Show the deadline
and contact details.

Keep the order confirmed.
## Screens
- Order details
  on a phone
## Data
Read the saved status.
## Steps
1. Open the order
## Checks
- A phone call changes nothing
`),
  ).toMatchObject({
    goal: 'Explain late cancellation.',
    scope: ['Show the deadline and contact details.', 'Keep the order confirmed.'],
    screens: ['Order details on a phone'],
    data: ['Read the saved status.'],
    steps: ['Open the order'],
    checks: ['A phone call changes nothing'],
    done: ['pnpm verify'],
  });
});

it('FU34 omits absent, blank, commented and unfinished sections without borrowing touched screens', async () => {
  const result = await read(
    '## Goal\nSaved goal\n## Scope\n<!-- sample -->\n## Screens\n<Write screens>\n## Data\n-\n## Checks\n<!-- unfinished\n- not saved',
  );
  expect(result).toMatchObject({ goal: 'Saved goal' });
  for (const key of ['scope', 'screens', 'data', 'checks']) expect(result).not.toHaveProperty(key);
});

it.each(['scope', 'screens', 'data', 'checks'])(
  'FU34 caps the change %s list and text',
  async (key) => {
    const result = await read(
      `## Goal\n${'g'.repeat(5000)}\n## ${key}\n${Array(105).fill('- x').join('\n')}`,
    );
    expect(result?.goal).toHaveLength(4000);
    const list = result?.[key as 'scope'];
    expect(list).toHaveLength(100);
    expect(list?.every((line) => line === 'x')).toBe(true);
    const long = await read(`## ${key}\n- ${'x'.repeat(5000)}\n- ${'y'.repeat(5000)}`);
    const longList = long?.[key as 'scope'];
    expect(longList).toHaveLength(2);
    expect(longList?.every((line) => line.length === 4000)).toBe(true);
    expect(long?.truncated).toBe(true);
  },
);

const table = (columns: string, rows: string) =>
  `| Journey | Actor | Steps | ${columns} |\n|---|---|---|---|\n${rows}`;
it('FU34 carries separately saved journey outcomes per name within the original role group', () => {
  const groups = parseJourneys(
    table(
      'Base state | Alternate path | Failure path | End state',
      '| Cancel | Customer | Open → Call | Confirmed | Shop agrees | No answer | Still confirmed |\n| Read | Customer | Open | Saved order | | | Read only |',
    ),
  );
  expect(groups[0]).toMatchObject({
    names: ['Cancel', 'Read'],
    details: [
      {
        name: 'Cancel',
        base: 'Confirmed',
        alternate: ['Shop agrees'],
        failure: ['No answer'],
        end: 'Still confirmed',
      },
      { name: 'Read', base: 'Saved order', end: 'Read only' },
    ],
  });
  const facts = { brief: null, milestones: [], changes: [], journeys: groups, brand: null };
  expect(planFactsSchema.parse(facts)).toEqual(facts);
});

it('FU34 keeps combined branches honest and omits blank/template/unfinished facts', () => {
  const groups = parseJourneys(
    table(
      'Base state | Branches and failures | End state',
      '| Cancel | Customer | Call | <Unanswered> | Too late; already cancelled | <!-- unfinished |\n| Read | Customer | Open | | | |',
    ),
  );
  expect(groups[0]?.details).toEqual([
    { name: 'Cancel', branches: ['Too late; already cancelled'] },
  ]);
  expect(parseJourneys('| Journey | Actor |\n| Cancel | Customer |')[0]).not.toHaveProperty(
    'details',
  );
});

it.each(['Base state', 'Alternate paths', 'Failing paths', 'Branches and failures', 'End state'])(
  'FU34 bounds the journey %s section',
  (column) => {
    const rows = Array.from(
      { length: 105 },
      (_, i) => `| Path ${i} | Customer | Open | ${'x'.repeat(5000)} |`,
    ).join('\n');
    const groups = parseJourneys(table(column, rows));
    expect(groups[0]?.details).toHaveLength(100);
    const detail = groups[0]?.details?.[0];
    const key = {
      'Base state': 'base',
      'Alternate paths': 'alternate',
      'Failing paths': 'failure',
      'Branches and failures': 'branches',
      'End state': 'end',
    }[column] as 'base';
    const value = detail?.[key];
    expect(
      typeof value === 'string' ? value.length : (value as unknown as string[])?.[0]?.length,
    ).toBe(4000);
  },
);

it('FU34 leaves malicious saved text inert while removing Markdown prompts and comments', async () => {
  const result = await read(
    '## Goal\n[Call](javascript:alert(1)) & <script>bad()</script>\n## Data\n- `</p><img src=x onerror=bad()>`\n- <!-- draft -->\n',
  );
  expect(result).toMatchObject({
    goal: 'Call & bad()',
    data: ['</p><img src=x onerror=bad()>'],
  });
});
