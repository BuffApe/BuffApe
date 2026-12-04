// Work: the board once the first build starts, the merge queue, the worktrees, a plan revision.
// The sample is the product's own changes and the agents' words; the sentences around them come
// from the catalog.
import type { WorkFacts } from '@buffcore/contracts/workbench';
import type { StudioPage } from '../types.ts';

export const COLS = ['planned', 'prototype', 'building', 'checks', 'done'] as const;
export type Col = (typeof COLS)[number];

/** Where a change came from, when it isn't the plan's own. */
export type From =
  | 'error'
  | 'feedback'
  | 'report'
  | 'deploy'
  | 'unusual'
  | 'server'
  | 'marks'
  | 'extensions'
  | 'upgrade'
  | 'pushed'
  | 'added'
  | 'reopened'
  | 'back'
  | 'moved'
  | 'planV5';

/** A line on a card that the page words, from what the checks and git said. */
export type CardNote =
  | { k: 'inBatch'; batch: number; with: string }
  | { k: 'behind'; count: number }
  | { k: 'caughtUp' }
  | { k: 'scenes'; done: number; total: number }
  | { k: 'waitsOn'; ref: string }
  | { k: 'rework' }
  | { k: 'outWith'; version: string };

/** Why a card waits, and on whom. */
export interface Reason {
  /** Waits on the person, or on another change. */
  on: 'you' | 'change';
  /** What it waits for, as the chip words it. */
  topic: 'clash' | 'price' | 'prototype' | 'back' | 'other';
  /** The change it waits on, when it isn't the person. */
  ref?: string;
  /** Whose agent decided, and its reason (the agent's own words). */
  by: string;
  why: string;
  /** Always the person's, at any setting: no Overrule. */
  always?: boolean;
  /** Offered: Overrule or the action itself. */
  act?: 'overrule' | 'letWait' | 'seePrice' | 'openPrototype' | 'reopen';
}

export interface Card {
  id: string;
  name: string;
  lane: string;
  col: Col;
  /** Worktree or merge facts confirm the branch merged. */
  mergedBranch?: true;
  /** The agent working on it now. */
  agent?: string;
  from?: From;
  /** Where it came from in the product's words: "41 members". */
  fromNote?: string;
  note?: CardNote;
  live?: string;
  next?: boolean;
  paused?: boolean;
  unplanned?: boolean;
  money?: boolean;
  clash?: boolean;
  checks?: 'passed' | 'running' | 'failed';
  merging?: boolean;
  /** A merge the person can start. */
  canMerge?: boolean;
  needsRight?: 'merge';
  /** The upgrade change: a way into its page. */
  upgrade?: boolean;
  reason?: Reason;
  /** Details › Why is open. */
  open?: boolean;
}

export interface BoardLane {
  id: string;
  /** A milestone's own name; the Incoming and Hotfix lanes are worded by the page. */
  label?: string;
  done?: boolean;
}

/** What waits for the person. */
export interface Wait {
  kind:
    | 'price'
    | 'release'
    | 'revision'
    | 'prototype'
    | 'issues'
    | 'upgrade'
    | 'prototype-approval'
    | 'turn-stopped';
  ref?: string;
  count?: number;
  change?: string;
  go: StudioPage;
  /** Always the person's. */
  sealed?: boolean;
}

export interface ServerChip {
  name: string;
  version: string;
  state: 'ok' | 'hurt';
}

export interface Banner {
  kind: 'hotfix' | 'paused' | 'unplanned' | 'added' | 'wentBack';
  /** The change or the version it is about. */
  ref?: string;
  /** The facts the sentence needs (counts, times, a branch). */
  facts?: Record<string, string | number>;
}

/** The merge queue after 1.0: a batch, and a change whose branch Main has moved past. */
export interface Queue {
  batch: { n: number; ids: readonly string[]; merged: boolean };
  behind: {
    id: string;
    name: string;
    branch: string;
    since: string;
    moved: readonly { id: string; what: string }[];
    caughtUp: boolean;
  };
}

/** One merge at a time, in the first build. */
export interface FirstQueue {
  merging: string;
  next?: string;
  waiting?: string;
}

export interface Worktree {
  change: string;
  branch: string;
  ports?: string;
  path?: string;
  ahead: number;
  behind: number;
  merge: 'clean' | 'conflict' | 'merged' | 'unknown';
  dirty: boolean | number;
  /** A merged worktree the last sweep kept: in use, or its removal failed. */
  kept?: 'inUse' | 'unknown';
}

/** A worktree that is no change's (a builder's, say). */
export type OtherWorktree = { path: string; branch?: string };

export interface Clash {
  a: string;
  b: string;
  table?: string;
  shared?: readonly string[];
  entities?: WorkFacts['clashes'][number]['entities'];
}

export interface WorkView {
  /** The milestone the page is about: "M1 Write and keep". */
  milestone: string;
  /** The page's headline: how far along it is. */
  stage: 'building' | 'merged' | 'live' | 'later';
  lanes: readonly BoardLane[];
  cards: readonly Card[];
  waiting: readonly Wait[];
  servers?: readonly ServerChip[];
  banners?: readonly Banner[];
  queue?: Queue;
  /** The first build's extras under the board. */
  first?: {
    queue?: FirstQueue;
    clash?: Clash;
    clashes?: readonly Clash[];
    worktrees: readonly Worktree[];
    others?: readonly OtherWorktree[];
  };
  /** Who codes and who validates, for the line under the title. */
  coder: string;
  validator: string;
}

export interface WorkCallbacks {
  onMerge?: (change: string) => void;
  onSelect?: (change: string) => void;
}

export type WorkMode = 'list' | 'milestone' | 'journey' | 'board';
/** The board's swim lanes: none, or one lane per milestone or journey. */
export type BoardLanes = 'none' | 'milestone' | 'journey';
/** The board's columns, in the order a change moves through them. */
export const BOARD_COLS = ['planned', 'ready', 'building', 'checking', 'waiting', 'done'] as const;
export type BoardCol = (typeof BOARD_COLS)[number];
export type WorkState =
  | 'waiting'
  | 'building'
  | 'finished'
  | 'ready'
  | 'blocked'
  | 'done'
  | 'later';
export type WorkNext =
  | 'approve'
  | 'confirm'
  | 'matching'
  | 'prototype'
  | 'ready'
  | 'building'
  | 'later'
  | 'running'
  | 'failed'
  | 'passed'
  | 'merging'
  | 'host'
  | 'merged'
  | 'stopped';

export interface WorkChange {
  card: Card;
  milestone: string;
  journey: string;
  state: WorkState;
  next?: WorkNext;
  approvalVersion?: number;
  markBuilt?: { version: number; commit: string };
  /** The change's latest turn ended badly: why, and the chat that Retry sends again. */
  stopped?: { how: 'stopped' | 'failed'; reason?: string; chat: string };
  /** Unfinished dependencies, in the order named by the change. */
  blockers?: readonly string[];
}

export interface WorkPlan {
  changes: readonly WorkChange[];
  /** In roadmap order. An empty name means the change has no assignment. */
  milestones: readonly string[];
  journeys: readonly string[];
  currentMilestone?: string;
}

export interface WorkFilters {
  query: string;
  milestone?: string;
  journey?: string;
}

export interface WorkUi {
  mode: WorkMode;
  filters: WorkFilters;
  open: Readonly<Record<string, boolean>>;
  full: Readonly<Record<string, boolean>>;
  /** The board's lanes (a lane per milestone when unset). */
  lanes?: BoardLanes;
  /** The board's column a phone shows (the first that needs the person when unset). */
  column?: BoardCol;
}

/** A plan revision: what it changes and what happens to work already started. */
export interface Revision {
  v: string;
  /** The person's reason, in their words. */
  why: string;
  by: string;
  source: string;
  plan: readonly {
    kind: 'added' | 'moved' | 'changed' | 'dropped';
    id: string;
    name: string;
    detail: string;
    money?: boolean;
  }[];
  started: readonly {
    id: string;
    name: string;
    now: string;
    pick: 'keep' | 'pause' | 'rework' | 'drop';
    cost: string;
  }[];
  paused: boolean;
}

export interface PlanHistory {
  v: string;
  day: string;
  commit: string;
  what: string;
  by: string;
}
