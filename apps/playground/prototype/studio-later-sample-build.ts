// The first build's board, for Notes: M1 under way, a clash between two changes, one merge at a time
// and the worktrees. Invented for the drawing.
import type { Card, WorkView } from '../admin/src/prototype/views.ts';
import { lanes, M1 } from './studio-later-sample-lanes.ts';

const first: Card[] = [
  { id: 'C-001', name: 'Members sign in', lane: 'M1', col: 'done' },
  { id: 'C-002', name: 'Write a note', lane: 'M1', col: 'done' },
  {
    id: 'C-003',
    name: 'The notes list',
    lane: 'M1',
    col: 'checks',
    checks: 'passed',
    merging: true,
    agent: 'Claude Code',
  },
  {
    id: 'C-004',
    name: 'Support finds a member’s notes',
    lane: 'M1',
    col: 'building',
    agent: 'Codex',
    clash: true,
    checks: 'running',
  },
  {
    id: 'C-005',
    name: 'Suggested titles',
    lane: 'M2',
    col: 'building',
    agent: 'Codex',
    clash: true,
    reason: {
      on: 'you',
      topic: 'clash',
      by: 'Codex, coding',
      why: 'Codex found that C-004 and C-005 both change the notes table, and proposes that C-005 waits for C-004 so neither redoes its migration. It is your call.',
      act: 'letWait',
    },
  },
  { id: 'C-006', name: 'Larger text, two languages', lane: 'M2', col: 'planned' },
  { id: 'C-007', name: 'Drafts that survive a bad network', lane: 'M3', col: 'planned' },
  { id: 'C-008', name: 'Members say what is wrong', lane: 'M3', col: 'planned' },
];

export const building: WorkView = {
  milestone: M1,
  stage: 'building',
  lanes: lanes('M1', 'M2', 'M3').map((l) => ({ ...l, done: false })),
  cards: first,
  waiting: [{ kind: 'price', ref: 'Payments', go: 'plan', sealed: true }],
  coder: 'Codex',
  validator: 'Claude Code',
  first: {
    queue: { merging: 'C-003', next: 'C-004', waiting: 'C-005' },
    clash: { a: 'C-004', b: 'C-005', table: 'notes' },
    worktrees: [
      {
        change: 'C-003',
        branch: 'c-003-notes-list',
        ports: '4410–4413',
        ahead: 6,
        behind: 0,
        merge: 'clean',
        dirty: false,
      },
      {
        change: 'C-004',
        branch: 'c-004-support-search',
        ports: '4420–4423',
        ahead: 4,
        behind: 2,
        merge: 'clean',
        dirty: true,
      },
      {
        change: 'C-005',
        branch: 'c-005-suggested-titles',
        ports: '4430–4433',
        ahead: 3,
        behind: 2,
        merge: 'conflict',
        dirty: true,
      },
    ],
  },
};
