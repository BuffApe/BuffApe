// The product running: the agents' own states, this computer's dev server and devices, the release,
// Live, the servers, issues from production and Setup. The sample is what the servers and the
// agents said; the words around it come from the catalog.
import type { BuildPlatform, Runs, StackState } from '../../types.ts';
/** An agent's own state: a permission prompt, its plan's limit, its sign-in, a question. */
export interface AgentAlert {
  kind: 'perm' | 'limit' | 'signin' | 'blocked';
  /** The agent it is about (its name). */
  agent: string;
  /** The agent's own words, or the command it asks to run. */
  detail: string;
  /** What the person sees it asks, in a few of their own words (the command, the question). */
  command?: string;
  /** When its limit resets, or what is paused. */
  at?: string;
  paused?: readonly string[];
  choices?: readonly string[];
  /** The agent that takes the paused tasks. */
  other?: string;
}

export interface DevProcess {
  name: string;
  how: string;
  port: string;
  /** Runs in Docker. */
  docker?: boolean;
  state?: StackState;
}

export interface DevSample {
  processes: readonly DevProcess[];
  /** Stopped: the containers are down while the dev server is stopped too, as expected. */
  docker: 'ok' | 'stuck' | 'stopped' | 'unknown';
  /** Present for the real stack; absent in the approved sample scenes. */
  state?: StackState;
  output?: string;
  runs?: Runs;
  /** How long everything has been up. */
  hours: number;
  scenarios: readonly string[];
  scenario: string;
}

export interface DeviceRow {
  target?: BuildPlatform;
  key:
    | 'androidEmulator'
    | 'iphoneSim'
    | 'ownPhone'
    | 'tabletEmulator'
    | 'ipadSim'
    | 'ownTablet'
    | 'thisBrowser'
    | 'otherBrowsers';
  /** The device the computer found, as it names itself. */
  found?: string;
  /** The button, when there is one here; none: not here. */
  act?: 'start' | 'add' | 'buildLink' | 'open';
}

export interface DevicesSample {
  runs?: Runs;
  /** The web app on the same Wi-Fi. */
  lan: string;
  classes: readonly { id: 'mobile' | 'tablet' | 'desktop'; rows: readonly DeviceRow[] }[];
}

/** What was measured on main for the release, and where it goes; the page words each check. */
export interface ReleaseSample {
  version: string;
  /** The milestone it carries: "M1 Write and keep". */
  milestone: string;
  changes: string;
  commit: string;
  journeys: number;
  scenes: { match: number; total: number; change: string; v: string; fingerprint: string };
  migrations: number;
  staging: string;
  prod: string;
  at: string;
}

export interface ServerCard {
  name: string;
  host: string;
  version: string;
  note?: string;
  state: 'ok' | 'hurt';
  /** The dev server on this computer has no Status. */
  here?: boolean;
}

export interface ReleaseRow {
  v: string;
  day: string;
  what: string;
  how: 'ok' | 'back' | 'hurt' | 'yours';
  fixed?: readonly string[];
  /** The release on production now. */
  now?: boolean;
  /** The one a go-back returns to. */
  prev?: boolean;
}

export interface StoreRow {
  id: 'android' | 'ios';
  live: string;
  next?: string;
}

export interface ReleasesSample {
  runs?: Runs;
  live: string;
  servers: readonly ServerCard[];
  /** The next release, waiting for the person. */
  ready?: { v: string; what: string };
  stores: readonly StoreRow[];
  history: readonly ReleaseRow[];
}

export type TileKey = 'up' | 'requests' | 'errors' | 'response' | 'jobs' | 'deploys' | 'ai';
export type TileSub =
  | 'checked'
  | 'down'
  | 'week'
  | 'p95'
  | 'jobs'
  | 'release'
  | 'back'
  | 'normal'
  | 'aiNormal';

/** One of BuffCore's own numbers, on for every product. */
export interface Tile {
  key: TileKey;
  n: string;
  sub: TileSub;
  /** What the sub line needs ("2 minutes", "under 0.1%"). */
  facts?: Record<string, string>;
  odd?: boolean;
}

export interface SeriesPoint {
  d: string;
  n: number;
  odd?: boolean;
  rel?: string;
}

export interface KeyNumber {
  /** The product's own words for what it counts. */
  label: string;
  n: string;
  unit: string;
  normal: string;
  unusual?: 'drop' | 'spike';
  series: readonly SeriesPoint[];
}

export type NumKey =
  | 'sent'
  | 'closed'
  | 'open'
  | 'waiting'
  | 'invited'
  | 'referred'
  | 'plans'
  | 'failed';

export interface ExtNumber {
  name: string;
  by: string;
  rows: readonly (readonly [NumKey, string])[];
  /** Waits for a change to turn it on: the change. */
  waits?: string;
}

export type CostKey = 'prod' | 'staging' | 'email' | 'ai';

export interface LiveSample {
  host: string;
  at: string;
  version: string;
  /** The week it covers, as two days. */
  week: [string, string];
  hurting?: boolean;
  tiles: readonly Tile[];
  keys: readonly KeyNumber[];
  extensions: readonly ExtNumber[];
  /** The unusual number the watch raised, and the issue it became. */
  unusual?: readonly {
    key: 'ai' | 'notes' | 'errors';
    now: string;
    normal: string;
    issue: string;
  }[];
  costs: {
    month: string;
    rows: readonly { key: CostKey; amount: string; host?: string; doubled?: boolean }[];
    total: string;
  };
  needYou: number;
}

export type StatusNumber = 'cpu' | 'memory' | 'disk' | 'database';

export interface ServerStatus {
  id: 'prod' | 'staging';
  name: string;
  host: string;
  /** Where people reach it. */
  at: string;
  size: { cores: number; ram: number; disk: number };
  version: string;
  off?: boolean;
  /** Out of reach since this time. */
  since?: string;
  numbers: readonly {
    key: StatusNumber;
    n: string;
    sub: 'busiest' | 'steady' | 'fullIn' | 'grows' | 'quiet' | 'plenty' | 'sample';
    facts?: Record<string, string | number>;
  }[];
  processes: readonly {
    name: string;
    detail: { restarts: number } | { files: true } | { size: string };
  }[];
  backups: { at: string; size: string; test: 'passed' | 'restored' };
  certDays: number;
  updates: 'upToDate' | { reboot: number } | { rebooted: number };
  needsReboot?: boolean;
}

export interface UsageClass {
  id: 'mobile' | 'tablet' | 'desktop';
  share: number;
  load: string;
  systems: readonly (readonly [string, number])[];
}

export interface UsageSample {
  visits: number;
  classes: readonly UsageClass[];
  versions: readonly {
    v: string;
    share: number;
    crashFree: string;
    since: string;
    issue?: string;
  }[];
  minimum: string;
  stores: readonly StoreRow[];
}

export * from './issue-types.ts';
