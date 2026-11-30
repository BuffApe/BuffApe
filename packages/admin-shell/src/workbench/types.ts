// The workbench's data: what `ape ui` knows about the stack and each command it ran.

/** The page's sections, in the rail's order, and the page on what BuffApe adds. */
export const SECTIONS = [
  'stack',
  'plan',
  'design',
  'prototype',
  'checks',
  'database',
  'builds',
  'server',
] as const;
export type WorkbenchSection = (typeof SECTIONS)[number] | 'buffape';

/** A command's result. Never run this session: no entry at all. */
export type RunState = 'running' | 'passed' | 'failed';

/** A result in words: a `workbench.summary.*` key, with numbers only (data goes in `files`). */
export interface RunSummary {
  key: string;
  values?: Readonly<Record<string, number>>;
}

export interface CommandRun {
  state: RunState;
  summary?: RunSummary;
  /** The end of its output, as printed. */
  output?: string;
  /** Failed snapshots and comparisons expose findings, never the tool's raw output. */
  problems?: readonly { path: string; line: number; message: string }[];
  problemCount?: number;
  durationMs?: number;
  /** What it made: a build's folders, a snapshot's report. */
  files?: readonly string[];
}

/** Each command's last run, by its id (`runIds`). */
export type Runs = Readonly<Record<string, CommandRun>>;

/** The id of each command the page runs; the server names its results the same way. */
export const runIds = {
  verify: 'verify',
  migrate: 'migrate',
  seed: (scenario: string) => `seed:${scenario}`,
  change: (id: string) => `change:${id}`,
  designCheck: 'design-check',
  snapshot: 'snapshot',
  build: (platform: BuildPlatform) => `build:${platform}`,
  setup: 'server-setup',
  deploy: 'deploy',
  backupTest: 'backup-test',
  backupList: 'backup-list',
} as const;

export type BuildPlatform = 'web' | 'android' | 'ios';

export type StackState = 'stopped' | 'starting' | 'running' | 'stopping';

/** `ape dev`, run by the workbench: its state, the addresses in `.env`, and its output. */
export interface StackInfo {
  state: StackState;
  app: string;
  admin: string;
  api: string;
  output?: string;
}

/** A change in `plan/changes`, as `ape change --json` lists it. */
export interface PlannedChange {
  id: string;
  title: string;
  type: string;
  milestone: string;
}

/** What the server section's commands need. Nothing is stored: it lives while the page is open. */
export interface ServerForm {
  destination: string;
  addressKind: 'domain' | 'network';
  address: string;
}

export interface WorkbenchViewProps {
  /** The product's name, from `buffcore.config.ts`. */
  product: string;
  section: WorkbenchSection;
  railCollapsed?: boolean;
  stack: StackInfo;
  changes: readonly PlannedChange[];
  /** The product's seed scenarios. */
  seeds: readonly string[];
  /** The product has `prototype/home.tsx`: the Prototype section can show and open the app. */
  prototypeHome: boolean;
  server: ServerForm;
  runs: Runs;
  onGo: (section: WorkbenchSection) => void;
  onToggleRail: () => void;
  onStart: () => void;
  onStop: () => void;
  /** Run the command with this id (`runIds`). */
  onRun: (id: string) => void;
  onServer: (form: ServerForm) => void;
}

/** What `ape ui`'s `GET /api/state` answers: everything the page shows but its own choices. */
export interface WorkbenchState {
  product: string;
  stack: StackInfo;
  changes: readonly PlannedChange[];
  seeds: readonly string[];
  /** The product has `prototype/home.tsx`. */
  prototypeHome: boolean;
  runs: Runs;
}

/** `ape ui`'s API: its paths and the token's header (`@buffcore/contracts/workbench`). */
export { workbenchApi } from '@buffcore/contracts/workbench';
