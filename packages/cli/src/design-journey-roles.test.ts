import { expect, it } from 'vitest';
import {
  planJourneysWithoutRole,
  prototypeJourneysWithoutRole,
} from './commands/design/journey-roles.ts';

it('names plan journeys whose Actor is empty or whose table has no Actor column', () => {
  const plan = [
    '| Person | They arrive |',
    '|---|---|',
    '| A member | signed out |',
    '',
    '| # | Journey | Actor | Steps |',
    '|---|---|---|---|',
    '| J1 | **Write a note** | new member | a → b |',
    '| J2 | Keep a note |  | a → b |',
    '',
    '| Journey | Steps |',
    '|---|---|',
    '| Read | a → b |',
  ].join('\n');
  expect(planJourneysWithoutRole(plan)).toEqual(['Keep a note', 'Read']);
  expect(planJourneysWithoutRole('')).toEqual([]);
});

it('names prototype journeys with no role', () => {
  const source = `export const JOURNEYS = [
  { key: 'first-note', role: 'app.role.member', title: 'a', base: 'x', steps: [{ screen: 'a' }] },
  { key: "keep", title: 'b', base: 'x', steps: [] },
  {
    key: 'read',
    title: 'c',
    role: \`app.role.reader\`,
    steps: [],
  },
];`;
  expect(prototypeJourneysWithoutRole(source)).toEqual(['keep']);
  expect(prototypeJourneysWithoutRole('')).toEqual([]);
});
