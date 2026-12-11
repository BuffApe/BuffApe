/**
 * What the studio tells one ACP bridge run, as a JSON file: the agent's command, the folders, the
 * session to resume and the chat's history, the mode and settings, the images, the `ape` MCP
 * server, the permission channel, the hidden paths, the environment, the time limits and the
 * record file. Read by hand (plain Node, no Zod): anything malformed is refused whole. Fields
 * added after the first spec may be left out and take their defaults.
 */

export type AcpImageType = 'image/png' | 'image/jpeg' | 'image/webp';

/** Milliseconds; null means no limit. */
export interface AcpLimits {
  /** From the agent's start to its `initialize` answer (a first run may unpack). */
  startup: number | null;
  /** Each setup step after `initialize`: sign-in status, the session, the mode and settings. */
  setup: number | null;
  /** The whole prompt: none by default, the studio has its own. */
  turn: number | null;
  /** No message from the agent while it works (a question to the studio pauses it). */
  silence: number | null;
}

export const DEFAULT_LIMITS: AcpLimits = {
  startup: 120_000,
  setup: 60_000,
  turn: null,
  silence: 600_000,
};

export interface AcpSpec {
  agent: string;
  command: string;
  args: string[];
  cwd: string;
  root: string;
  session: string | null;
  /** The chat so far as text, for an agent that can't resume the session itself. */
  history: string | null;
  mode: 'ask' | 'plan';
  model: string | null;
  effort: string | null;
  images: { path: string; type: AcpImageType }[];
  mcp: { name: string; command: string; args: string[] } | null;
  channel: string;
  hidden: string[];
  authMethod: string | null;
  minimumProtocol: number;
  /** Names of the agent's own key variables, passed through when set. */
  keys: string[];
  /** The agent's fixed variables. */
  env: Record<string, string>;
  limits: AcpLimits;
  /** Where the turn's ACP traffic is kept as JSONL, or null. */
  record: string | null;
}

const IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);
/** A field added later: missing is its default. */
const optional = <T>(value: unknown, test: (value: unknown) => boolean, fallback: T) =>
  value === undefined ? { ok: true, value: fallback } : { ok: test(value), value: value as T };

function isImage(value: unknown): value is AcpSpec['images'][number] {
  return isRecord(value) && isText(value.path) && IMAGE_TYPES.includes(String(value.type));
}

function isMcp(value: unknown): value is AcpSpec['mcp'] {
  return (
    value === null ||
    (isRecord(value) && isText(value.name) && isText(value.command) && isTexts(value.args))
  );
}

const isEnv = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((item) => typeof item === 'string');

const isLimit = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === 'number' && Number.isFinite(value) && value > 0);

function toLimits(value: unknown): AcpLimits | null {
  if (value === undefined) return { ...DEFAULT_LIMITS };
  if (!isRecord(value)) return null;
  const limits = { ...DEFAULT_LIMITS };
  for (const name of Object.keys(DEFAULT_LIMITS) as (keyof AcpLimits)[]) {
    if (!isLimit(value[name])) return null;
    if (value[name] !== undefined) limits[name] = value[name] as number | null;
  }
  return limits;
}

/** The spec in a value, or null when any field is missing or of the wrong kind. */
export function toSpec(value: unknown): AcpSpec | null {
  if (!isRecord(value)) return null;
  const v = value;
  const history = optional<string | null>(v.history, isTextOrNull, null);
  const mode = optional<'ask' | 'plan'>(v.mode, (m) => m === 'ask' || m === 'plan', 'ask');
  const model = optional<string | null>(v.model, isTextOrNull, null);
  const effort = optional<string | null>(v.effort, isTextOrNull, null);
  const keys = optional<string[]>(v.keys, isTexts, []);
  const env = optional<Record<string, string>>(v.env, isEnv, {});
  const record = optional<string | null>(v.record, isTextOrNull, null);
  const limits = toLimits(v.limits);
  const valid =
    isText(v.agent) &&
    isText(v.command) &&
    isTexts(v.args) &&
    isText(v.cwd) &&
    isText(v.root) &&
    isTextOrNull(v.session) &&
    Array.isArray(v.images) &&
    v.images.every(isImage) &&
    isMcp(v.mcp) &&
    isText(v.channel) &&
    isTexts(v.hidden) &&
    isTextOrNull(v.authMethod) &&
    typeof v.minimumProtocol === 'number' &&
    Number.isInteger(v.minimumProtocol) &&
    v.minimumProtocol >= 0 &&
    [history, mode, model, effort, keys, env, record].every((field) => field.ok) &&
    limits !== null;
  if (!valid || !limits) return null;
  const mcp = v.mcp as AcpSpec['mcp'];
  return {
    agent: v.agent as string,
    command: v.command as string,
    args: [...(v.args as string[])],
    cwd: v.cwd as string,
    root: v.root as string,
    session: v.session as string | null,
    history: history.value,
    mode: mode.value,
    model: model.value,
    effort: effort.value,
    images: (v.images as AcpSpec['images']).map(({ path, type }) => ({ path, type })),
    mcp: mcp ? { name: mcp.name, command: mcp.command, args: [...mcp.args] } : null,
    channel: v.channel as string,
    hidden: [...(v.hidden as string[])],
    authMethod: v.authMethod as string | null,
    minimumProtocol: v.minimumProtocol as number,
    keys: [...keys.value],
    env: { ...env.value },
    limits,
    record: record.value,
  };
}

/** The spec in a file's text, or null when it is not JSON or not a whole spec. */
export function readSpec(text: string): AcpSpec | null {
  try {
    return toSpec(JSON.parse(text));
  } catch {
    return null;
  }
}
