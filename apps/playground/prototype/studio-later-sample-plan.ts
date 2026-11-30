// A plan revision, for Notes: what changes in the plan and what happens to work already started, and
// the plan's history. Invented for the drawing.
import type { PlanHistory, Revision } from '../admin/src/prototype/views.ts';

const you = 'Noor Haddad';

export const revision: Revision = {
  v: 'v5',
  why: 'Members keep asking to edit a note. Do editing before suggested titles go any further.',
  by: you,
  source: 'editing a note first',
  paused: true,
  plan: [
    {
      kind: 'moved',
      id: 'C-010',
      name: 'Edit a note after saving',
      detail: 'M3 to M2, from 4 members’ feedback',
    },
    {
      kind: 'changed',
      id: 'C-005',
      name: 'Suggested titles',
      detail: 'A title follows an edit: it can be suggested again',
    },
    {
      kind: 'added',
      id: 'C-015',
      name: 'An edited note keeps its first version',
      detail: 'M2, after C-010',
    },
    {
      kind: 'moved',
      id: 'C-011',
      name: 'Search the list by a word',
      detail: 'M2 to M3, to make room',
    },
  ],
  started: [
    {
      id: 'C-005',
      name: 'Suggested titles',
      now: 'In main, in release 1.0.3',
      pick: 'rework',
      cost: 'Its title step is redone for edited notes, about 25 minutes of agent time',
    },
    {
      id: 'C-011',
      name: 'Search the list by a word',
      now: 'Prototype v1, waiting for you',
      pick: 'pause',
      cost: 'v1 is kept; it picks up in M3',
    },
    {
      id: 'C-006',
      name: 'Larger text, two languages',
      now: 'Building, 3 of 5 scenes · Codex',
      pick: 'keep',
      cost: 'Not touched by the revision',
    },
  ],
};

export const history: PlanHistory[] = [
  {
    v: 'v4',
    day: '2026-10-28',
    commit: 'c3f0b52',
    what: 'Added C-009, from an error',
    by: 'Codex · only adds',
  },
  {
    v: 'v3',
    day: '2026-10-26',
    commit: 'e41c9a0',
    what: 'Added C-011, from your marks on the prototype',
    by: you,
  },
  {
    v: 'v2',
    day: '2026-10-22',
    commit: '9b27d14',
    what: 'Added C-012 and C-013, from errors; C-008 moved up to 1.0.1',
    by: 'Claude Code · only adds',
  },
  {
    v: 'v1',
    day: '2026-10-18',
    commit: '1a9d2e0',
    what: 'The first plan: three milestones, eight changes',
    by: you,
  },
];
