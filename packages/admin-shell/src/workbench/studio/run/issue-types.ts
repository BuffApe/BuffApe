// Issues from production and Setup: the sample's shapes.
import type { SeriesPoint } from './types.ts';

export type IssueKind = 'error' | 'feedback' | 'report' | 'deploy' | 'unusual' | 'server';
export type IssueState = 'new' | 'back' | 'planned' | 'gone' | 'ignored';

/** One thing a customer wrote: who (an ID, never a name), when, and the words. */
export interface Words {
  from: string;
  day: string;
  text: string;
  /** The person has passed it to a coding agent. */
  passed?: boolean;
}

export interface Issue {
  id: string;
  kind: IssueKind;
  state: IssueState;
  server: 'prod' | 'staging';
  where: string;
  title: string;
  people?: number;
  times?: number;
  first: string;
  last: string;
  words?: readonly Words[];
  failed?: string;
  frames?: readonly string[];
  byRelease?: readonly (readonly [string, number])[];
  series?: readonly SeriesPoint[];
  normal?: string;
  now?: string;
  /** The agent's read, from what the person passed on. */
  read?: string;
  readBy?: string;
  /** What the person can do about it. */
  decide: 'fix' | 'revise' | 'reopen' | 'hotfix' | 'reboot' | 'planned' | 'gone' | 'ignored';
  change?: string;
  fixedIn?: string;
  ignored?: string;
  hot?: boolean;
  caught?: string;
}

export interface IssuesSample {
  tab: 'needs' | 'fixing' | 'done';
  list: readonly Issue[];
  /** Counts for the three tabs. */
  counts: Record<'needs' | 'fixing' | 'done', number>;
  selected: string;
  auto: boolean;
  host: string;
}

export type SetupId = 'domain' | 'email' | 'push' | 'apple' | 'google' | 'pay' | 'ai';

export interface SetupItem {
  id: SetupId;
  /** What the server's own test said. */
  state: 'ok' | 'warn' | 'wait' | 'fail';
  /** The domain, the sender or the day the page words around. */
  facts?: Record<string, string>;
}

export interface SetupSample {
  host: string;
  file: string;
  items: readonly SetupItem[];
  testedDay: string;
  /** The one line about an upgrade, when one is on its way: the change and the version. */
  upgrade?: { change: string; version: string; waitsFor: string };
}
