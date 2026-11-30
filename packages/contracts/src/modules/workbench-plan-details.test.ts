import { expect, it } from 'vitest';
import { planFactsSchema } from './workbench-plan.ts';

const change = {
  id: 'C-001',
  title: 'Read',
  milestone: 'First',
  type: 'feature',
  dependsOn: [],
  touches: [],
  branch: 'change/C-001-read',
  state: 'planned',
};
const journey = { role: 'Customer', where: 'app', names: ['Cancel'] };
const plan = { brief: null, milestones: [], changes: [change], journeys: [journey], brand: null };

it('FU34 round-trips saved sections and still accepts the original payload without defaults', () => {
  const saved = {
    ...plan,
    changes: [
      {
        ...change,
        goal: 'Explain',
        scope: ['Deadline'],
        screens: ['Order'],
        data: ['Status'],
        checks: ['Still confirmed'],
      },
    ],
    journeys: [
      {
        ...journey,
        details: [
          {
            name: 'Cancel',
            base: 'Confirmed',
            alternate: ['Shop agrees'],
            failure: ['No answer'],
            branches: ['Saved combined paths'],
            end: 'Confirmed until recorded',
          },
        ],
      },
    ],
  };
  expect(planFactsSchema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  expect(planFactsSchema.parse(plan)).toEqual(plan);
});

it.each(['goal', 'scope', 'screens', 'data', 'checks'])(
  'FU34 bounds and types the change %s section',
  (key) => {
    const invalid =
      key === 'goal' ? ['x'.repeat(4001), 2] : [Array(101).fill('x'), ['x'.repeat(4001)], [2]];
    for (const value of invalid) {
      expect(
        planFactsSchema.safeParse({ ...plan, changes: [{ ...change, [key]: value }] }).success,
      ).toBe(false);
    }
  },
);

it.each(['base', 'alternate', 'failure', 'branches', 'end'])(
  'FU34 bounds and types the journey %s section',
  (key) => {
    const invalid =
      key === 'base' || key === 'end'
        ? ['x'.repeat(4001), 2]
        : [Array(101).fill('x'), ['x'.repeat(4001)], [2]];
    for (const value of invalid) {
      expect(
        planFactsSchema.safeParse({
          ...plan,
          journeys: [{ ...journey, details: [{ name: 'Cancel', [key]: value }] }],
        }).success,
      ).toBe(false);
    }
  },
);

it('FU34 bounds the fixed journey detail list and its saved names', () => {
  for (const details of [
    Array(101).fill({ name: 'Cancel' }),
    [{ name: 'x'.repeat(4001) }],
    'Cancel',
  ]) {
    expect(
      planFactsSchema.safeParse({ ...plan, journeys: [{ ...journey, details }] }).success,
    ).toBe(false);
  }
});

it('FU34 round-trips optional partial-read flags without changing old payloads', () => {
  for (const truncated of [true, false]) {
    const saved = {
      ...plan,
      changes: [{ ...change, truncated }],
      journeys: [
        { ...journey, detailsTruncated: truncated, details: [{ name: 'Cancel', truncated }] },
      ],
    };
    expect(planFactsSchema.parse(saved)).toEqual(saved);
  }
  expect(planFactsSchema.parse(plan)).toEqual(plan);
});

it('FU34 refuses non-boolean partial-read flags at every level', () => {
  for (const invalid of [
    { ...plan, changes: [{ ...change, truncated: 'yes' }] },
    { ...plan, journeys: [{ ...journey, detailsTruncated: 1 }] },
    { ...plan, journeys: [{ ...journey, details: [{ name: 'Cancel', truncated: [] }] }] },
  ])
    expect(planFactsSchema.safeParse(invalid).success).toBe(false);
});
