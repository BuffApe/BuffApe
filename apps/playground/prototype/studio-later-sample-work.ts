// The board for the later moments, for Notes: the first build, weeks after 1.0, a batch, a change
// that is behind main, an unplanned change and a hotfix. The changes are the
// plan's (C-001 to C-008) and the fixes that errors, feedback and reports made. Invented for the
// drawing.
import type { Card, Wait, WorkView } from '../admin/src/prototype/views.ts';
import { lanes, M2 } from './studio-later-sample-lanes.ts';

// ---- Weeks after 1.0

const live = (id: string, name: string, v = '1.0', more: Partial<Card> = {}): Card => ({
  id,
  name,
  lane: 'M1',
  col: 'done',
  live: v,
  ...more,
});

const base: Card[] = [
  {
    id: 'C-013',
    name: 'The list’s days follow the member’s time zone',
    lane: 'in',
    col: 'planned',
    from: 'back',
    reason: {
      on: 'you',
      topic: 'back',
      by: 'Codex, fixing errors',
      why: 'The list showed yesterday’s date again after 1.0.2, so C-013 did not fix it. Codex will not reopen a change you closed without asking.',
      act: 'reopen',
    },
  },
  live('C-001', 'Members sign in'),
  live('C-002', 'Write a note'),
  live('C-003', 'The notes list'),
  live('C-004', 'Support finds a member’s notes'),
  live('C-012', 'The list copes with an empty note', '1.0.2', { from: 'error' }),
  { id: 'C-005', name: 'Suggested titles', lane: 'M2', col: 'done', next: true },
  {
    id: 'C-006',
    name: 'Larger text, two languages',
    lane: 'M2',
    col: 'building',
    agent: 'Codex',
    note: { k: 'scenes', done: 3, total: 5 },
  },
  {
    id: 'C-011',
    name: 'Search the list by a word',
    lane: 'M2',
    col: 'prototype',
    from: 'marks',
    reason: {
      on: 'you',
      topic: 'prototype',
      by: 'Claude Code, design',
      why: 'Claude Code drew v1 from your marks on the list. A prototype is always yours to approve; nothing is built from it until you do.',
      always: true,
      act: 'openPrototype',
    },
  },
  { id: 'C-007', name: 'Drafts that survive a bad network', lane: 'M3', col: 'planned' },
  {
    id: 'C-008',
    name: 'Members say what is wrong',
    lane: 'M3',
    col: 'done',
    live: '1.0.1',
    from: 'moved',
  },
  {
    id: 'C-010',
    name: 'Edit a note after saving',
    lane: 'M3',
    col: 'planned',
    from: 'feedback',
    fromNote: '4 members',
  },
];

const servers = (prod = '1.0.2', hurt = false) => [
  { name: 'Staging', version: '1.0.3-rc.1', state: 'ok' as const },
  { name: 'Production', version: prod, state: hurt ? ('hurt' as const) : ('ok' as const) },
];
const waitRelease: Wait = { kind: 'release', ref: '1.0.3', go: 'release', sealed: true };
const waitProto: Wait = { kind: 'prototype', ref: 'C-011', go: 'prototype' };
const waitIssues: Wait = { kind: 'issues', count: 4, go: 'issues' };

const later = (extra: Partial<WorkView> = {}, cards: Card[] = base): WorkView => ({
  milestone: M2,
  stage: 'later',
  lanes: lanes('in', 'M1', 'M2', 'M3'),
  cards,
  waiting: [waitRelease, waitProto, waitIssues],
  servers: servers(),
  coder: 'Codex',
  validator: 'Claude Code',
  ...extra,
});

const withCards = (extra: Card[], patch: Record<string, Partial<Card>> = {}): Card[] => [
  ...extra,
  ...base.map((c) => ({ ...c, ...(patch[c.id] ?? {}) })),
];

export const work = later();

const c009: Card = {
  id: 'C-009',
  name: 'A note’s length counts what a member sees',
  lane: 'in',
  col: 'checks',
  checks: 'passed',
  from: 'error',
  note: { k: 'inBatch', batch: 7, with: 'C-016' },
};
const c016: Card = {
  id: 'C-016',
  name: 'Every button is in Spanish',
  lane: 'in',
  col: 'checks',
  checks: 'passed',
  from: 'report',
  note: { k: 'inBatch', batch: 7, with: 'C-009' },
};
const moved = [
  { id: 'C-012', what: 'The list copes with an empty note' },
  { id: 'C-005', what: 'Suggested titles' },
];

export const batch: WorkView = later({
  cards: withCards([c009, c016], {
    'C-006': { col: 'checks', note: { k: 'behind', count: 2 } },
  }),
  queue: {
    batch: { n: 7, ids: ['C-009', 'C-016'], merged: false },
    behind: {
      id: 'C-006',
      name: 'Larger text, two languages',
      branch: 'c-006-larger-text',
      since: '1.0.1',
      moved,
      caughtUp: false,
    },
  },
});

export const catchup: WorkView = later({
  cards: withCards(
    [
      { ...c009, col: 'done', next: true, note: undefined, checks: undefined },
      { ...c016, col: 'done', next: true, note: undefined, checks: undefined },
    ],
    { 'C-006': { col: 'checks', note: { k: 'caughtUp' } } },
  ),
  queue: {
    batch: { n: 7, ids: ['C-009', 'C-016'], merged: true },
    behind: {
      id: 'C-006',
      name: 'Larger text, two languages',
      branch: 'c-006-larger-text',
      since: '1.0.1',
      moved,
      caughtUp: true,
    },
  },
});

export const unplanned: WorkView = later({
  cards: withCards([
    {
      id: 'C-019',
      name: 'The welcome shows the member’s first name',
      lane: 'in',
      col: 'checks',
      checks: 'running',
      unplanned: true,
      from: 'pushed',
    },
  ]),
  banners: [
    {
      kind: 'unplanned',
      ref: 'C-019',
      facts: { branch: 'c-019-welcome-name', commits: 2 },
    },
  ],
});

export const hotfix: WorkView = later({
  waiting: [waitRelease, waitIssues],
  servers: servers('1.0.3', true),
  cards: withCards(
    [
      {
        id: 'C-014',
        name: 'The list without suggested titles',
        lane: 'hotfix',
        col: 'building',
        agent: 'Codex',
        from: 'error',
        fromNote: '41 members',
      },
    ],
    { 'C-005': { next: false, live: '1.0.3' } },
  ),
  lanes: [{ id: 'hotfix' }, ...lanes('in', 'M1', 'M2', 'M3')],
  banners: [
    {
      kind: 'hotfix',
      ref: '1.0.3',
      facts: {
        since: '10:02',
        people: 41,
        caught: '10:05',
        change: 'C-014',
        agent: 'Codex',
        next: '1.0.4',
        back: '1.0.2',
      },
    },
  ],
});

export const planView: WorkView = later({
  cards: base.filter((c) => c.lane !== 'in' || c.id === 'C-013'),
});
