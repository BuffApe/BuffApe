// What a job asks for, checked at the edge: the agent runs nothing it hasn't checked first. Each
// value reaches a build as one argument or one environment variable, never through a shell.

export const ENGINES = ['eas-local', 'simulator'] as const;
export type Engine = (typeof ENGINES)[number];

/** What a client sends with the archive. */
export interface JobInput {
  engine: Engine;
  /** The app's folder in the archive, relative: `.` by default. */
  app?: string;
  /** eas-local only: the build profile in eas.json (EAS's default when left out). */
  profile?: string;
  env?: Record<string, string>;
  /** Their values reach the build but never the log, the job's record or an answer. */
  secrets?: Record<string, string>;
  /** CFBundleVersion: the simulator engine writes it; both pass it on as `BUILD_NUMBER`. */
  buildNumber?: string;
  /** The commit the archive was made from, for the sidecar. */
  commit?: string;
}

export type JobParams = Required<Pick<JobInput, 'engine' | 'app' | 'env' | 'secrets'>> &
  Pick<JobInput, 'profile' | 'buildNumber' | 'commit'>;

export const LIMITS = {
  /** The parameters as JSON. */
  params: 16 * 1024,
  /** The archive. */
  archive: 1024 ** 3,
  /** Environment variables, plain and secret together. */
  vars: 64,
};

/** A request the agent turns down (400, or 413 when too large): the message says why. */
export class Refused extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const FOLDER = /^[\w.@-]+$/;
const PROFILE = /^[A-Za-z0-9][\w.-]{0,63}$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const BUILD_NUMBER = /^\d{1,9}(\.\d{1,9}){0,2}$/;
const COMMIT = /^[0-9a-f]{7,40}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A relative folder inside the archive: no `..`, no root, no backslashes. */
export function folderOf(value: unknown): string {
  if (value === undefined) return '.';
  const parts = typeof value === 'string' ? value.split('/').filter((p) => p && p !== '.') : [];
  if (
    typeof value !== 'string' ||
    value.length > 200 ||
    value.startsWith('/') ||
    parts.some((part) => part === '..' || !FOLDER.test(part))
  )
    throw new Refused(`app must be a folder inside the archive, like apps/mobile: ${value}`);
  return parts.join('/') || '.';
}

function varsOf(value: unknown, field: string): Record<string, string> {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Refused(`${field} must be an object of names and values.`);
  for (const [name, text] of Object.entries(value)) {
    if (!NAME.test(name)) throw new Refused(`${field}: ${name} isn't a variable name.`);
    if (typeof text !== 'string') throw new Refused(`${field}: ${name}'s value must be a string.`);
  }
  return value as Record<string, string>;
}

function matching(value: unknown, pattern: RegExp, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !pattern.test(value))
    throw new Refused(`${field} isn't valid: ${String(value).slice(0, 80)}`);
  return value;
}

/** The job's parameters, or `Refused` naming the first that isn't valid. */
export function parseParams(input: unknown): JobParams {
  if (!isRecord(input)) throw new Refused('The job must be a JSON object.');
  const known = ['engine', 'app', 'profile', 'env', 'secrets', 'buildNumber', 'commit'];
  const unknown = Object.keys(input).filter((key) => !known.includes(key));
  if (unknown.length) throw new Refused(`Unknown parameters: ${unknown.join(', ')}.`);
  const engine = input.engine as Engine;
  if (!ENGINES.includes(engine)) throw new Refused(`engine must be ${ENGINES.join(' or ')}.`);
  const profile = matching(input.profile, PROFILE, 'profile');
  if (profile && engine !== 'eas-local') throw new Refused('profile is for the eas-local engine.');
  const env = varsOf(input.env, 'env');
  const secrets = varsOf(input.secrets, 'secrets');
  if (Object.keys(env).length + Object.keys(secrets).length > LIMITS.vars)
    throw new Refused(`At most ${LIMITS.vars} environment variables.`);
  const both = Object.keys(env).filter((name) => name in secrets);
  if (both.length) throw new Refused(`Both plain and secret: ${both.join(', ')}.`);
  const buildNumber = matching(input.buildNumber, BUILD_NUMBER, 'buildNumber');
  const commit = matching(input.commit, COMMIT, 'commit');
  return {
    engine,
    app: folderOf(input.app),
    env,
    secrets,
    ...(profile ? { profile } : {}),
    ...(buildNumber ? { buildNumber } : {}),
    ...(commit ? { commit } : {}),
  };
}

/** The parameters as they travel: base64url JSON in the `x-build-job` header. */
export const HEADER = 'x-build-job';
export const encodeParams = (input: JobInput) =>
  Buffer.from(JSON.stringify(input)).toString('base64url');

export function decodeParams(header: string | undefined): JobParams {
  if (!header) throw new Refused(`The job's parameters go in the ${HEADER} header.`);
  const json = Buffer.from(header, 'base64url').toString('utf8');
  if (json.length > LIMITS.params)
    throw new Refused(`The parameters pass ${LIMITS.params} bytes.`, 413);
  try {
    return parseParams(JSON.parse(json));
  } catch (error) {
    if (error instanceof Refused) throw error;
    throw new Refused(`${HEADER} must be base64url JSON.`);
  }
}
