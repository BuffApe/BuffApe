// The one list of usage events (the community loop's contract 7). Nothing outside this file can be
// sent: the types below are derived from it, `checkBatch` reads it at run time, and a test holds
// the published Markdown to it. Every value is a choice from a fixed list, a range, a flag, a
// count or a version; the one exception is `install_merged.from`, an install ID.

/** A property's kind. A range is sent as the label of its bucket (`rangeLabels`). */
export type Prop =
  | { readonly kind: 'choice'; readonly values: readonly string[] }
  | {
      readonly kind: 'range';
      readonly unit: 'seconds' | 'files';
      readonly bounds: readonly number[];
    }
  | { readonly kind: 'flag' }
  | { readonly kind: 'count' }
  | { readonly kind: 'version' }
  | { readonly kind: 'install' };

export interface EventDeclaration {
  /** One plain sentence for the public list. */
  readonly about: string;
  readonly props: Readonly<Record<string, Prop>>;
}

export const SURFACES = ['studio', 'terminal', 'agent'] as const;
export const AGENTS = ['claude-code', 'codex', 'opencode', 'acp'] as const;

/**
 * BuffCore's public library of extensions, by package name. A test keeps it in step with the
 * packages that call `defineExtension`; any other extension is sent as `custom`.
 */
export const LIBRARY = [
  '@buffcore/affiliates',
  '@buffcore/blog',
  '@buffcore/docs',
  '@buffcore/feedback',
  '@buffcore/payments',
  '@buffcore/publish',
  '@buffcore/site',
  '@buffcore/waitlist',
] as const;

/** The studio's places (its rail's pages). */
export const PLACES = [
  'brief',
  'plan',
  'brand',
  'journeys',
  'structure',
  'prototype',
  'build',
  'release',
  'live',
  'work',
  'issues',
  'extensions',
  'content',
  'setup',
  'agents',
  'devices',
  'dev',
  'extension',
] as const;

/** `ape mcp`'s tools. */
export const MCP_TOOLS = [
  'app_inventory',
  'db_schema',
  'db_query',
  'recent_errors',
  'change_from_error',
  'run_tests',
  'search_docs',
  'report_draft',
  'report_send',
  'agents_who',
  'change_show',
  'change_check',
  'design_check',
  'design_diff',
  'prototype_snapshot',
  'prototype_data',
  'prototype_version',
  'prototype_versions',
  'prototype_compare',
  'services_list',
  'server_deploy',
] as const;

/**
 * Where an error showed: the studio's and `ape`'s pieces that show one (a place's own errors go
 * under the piece it belongs to, so the list stays short).
 */
export const ERROR_AREAS = [
  'create',
  'studio',
  'agent',
  'preview',
  'prototype',
  'checks',
  'merge',
  'install',
  'extensions',
  'content',
  'deploy',
  'upgrade',
  'community',
  'mcp',
] as const;

/**
 * What kind of error it was, never its message: the codes the studio's routes answer
 * (`offline`, `unavailable`, `invalid`, `missing`, `refused`, `failed`), the merge's and the
 * install's failure kinds (`timeout`, `conflict`, `check_failed`, `install_failed`), an agent that
 * wants signing in (`auth_required`) or doesn't speak ACP (`agent_not_acp`), and a crash.
 */
export const ERROR_CODES = [
  'offline',
  'unavailable',
  'invalid',
  'missing',
  'refused',
  'failed',
  'timeout',
  'conflict',
  'check_failed',
  'install_failed',
  'auth_required',
  'agent_not_acp',
  'crashed',
] as const;

const choice = <const V extends readonly string[]>(values: V) =>
  ({ kind: 'choice', values }) as const;
const flag = { kind: 'flag' } as const;
const version = { kind: 'version' } as const;
const seconds = { kind: 'range', unit: 'seconds', bounds: [5, 15, 60, 300, 900, 3600] } as const;
const files = { kind: 'range', unit: 'files', bounds: [2, 5, 20, 50, 200] } as const;
const agent = choice(AGENTS);

/** The events. `surface` is on every one and is not repeated here. */
export const EVENTS = {
  studio_opened: {
    about: 'The studio opened.',
    props: {
      version,
      system: choice(['windows', 'macos', 'linux', 'other']),
      processor: choice(['x64', 'arm64', 'other']),
      node: { kind: 'count' },
      agent: choice([...AGENTS, 'none']),
      level: choice(['auto', 'guide', 'review', 'lead']),
    },
  },
  create_finished: { about: '`ape create` finished.', props: { ok: flag, seconds } },
  agent_connected: { about: 'A coding agent was connected.', props: { agent, ok: flag } },
  loop_step_done: {
    about: 'A step of the loop was approved.',
    props: { step: choice(['brief', 'brand', 'prototype', 'plan', 'build']) },
  },
  preview_started: {
    about: 'The app started in the preview.',
    props: { ok: flag, seconds, target: choice(['web', 'ios', 'android']) },
  },
  place_opened: { about: 'A place in the studio was opened.', props: { place: choice(PLACES) } },
  agent_turn_finished: {
    about: "An agent's turn finished (never what was said).",
    props: { agent, ok: flag, seconds, stopped: flag },
  },
  check_finished: {
    about: 'A check finished.',
    props: { kind: choice(['types', 'lint', 'tests', 'sizes']), ok: flag },
  },
  change_merged: { about: 'A change was merged.', props: { files } },
  extension_added: {
    about: 'An extension was added: its name from the public library, otherwise `custom`.',
    props: { name: choice([...LIBRARY, 'custom']) },
  },
  deploy_finished: { about: 'A deploy finished.', props: { ok: flag, first: flag } },
  upgrade_finished: {
    about: 'An upgrade finished.',
    props: { from: version, to: version, ok: flag },
  },
  update_notice: {
    about: 'The new-version notice was shown or acted on.',
    props: {
      action: choice(['shown', 'opened', 'skipped', 'upgrade_started']),
      from: version,
      to: version,
    },
  },
  error_shown: {
    about: 'An error was shown: where, and its kind, never its message.',
    props: { area: choice(ERROR_AREAS), code: choice(ERROR_CODES) },
  },
  community_action: {
    about: 'A community action was taken.',
    props: { action: choice(['heart_opened', 'letter', 'star', 'report']) },
  },
  install_merged: {
    about: 'Two copies of the install ID differed; the older stayed. `from` is the replaced ID.',
    props: { from: { kind: 'install' } },
  },
  mcp_tool_used: {
    about: 'An `ape mcp` tool was used.',
    props: { tool: choice(MCP_TOOLS), ok: flag },
  },
} as const satisfies Record<string, EventDeclaration>;

export type EventName = keyof typeof EVENTS;
export type Surface = (typeof SURFACES)[number];

type ValueOf<P> = P extends { kind: 'choice'; values: readonly (infer V)[] }
  ? V
  : P extends { kind: 'flag' }
    ? boolean
    : P extends { kind: 'count' }
      ? number
      : string;

/** An event's properties, `surface` included. */
export type EventProps<N extends EventName> = { surface: Surface } & {
  -readonly [K in keyof (typeof EVENTS)[N]['props']]: ValueOf<(typeof EVENTS)[N]['props'][K]>;
};

/** One event as a batch carries it. */
export type UsageEvent = {
  [N in EventName]: { name: N; at: string; props: EventProps<N> };
}[EventName];

/** A range's labels, lowest first: bounds `[5, 15]` give `0-5`, `5-15` and `15+`. */
export function rangeLabels(bounds: readonly number[]): string[] {
  return [...bounds.map((b, i) => `${i ? bounds[i - 1] : 0}-${b}`), `${bounds.at(-1)}+`];
}

/** The label of the bucket a measured value falls in (a value equal to a bound goes above it). */
export function bucket(value: number, bounds: readonly number[]): string {
  const labels = rangeLabels(bounds);
  const index = bounds.findIndex((b) => value < b);
  return labels[index === -1 ? bounds.length : index] as string;
}

export const secondsRange = (value: number): string => bucket(value, seconds.bounds);
export const filesRange = (value: number): string => bucket(value, files.bounds);

/** An extension's name as `extension_added` sends it. */
export function extensionName(pkg: string): (typeof LIBRARY)[number] | 'custom' {
  return (LIBRARY as readonly string[]).includes(pkg)
    ? (pkg as (typeof LIBRARY)[number])
    : 'custom';
}
