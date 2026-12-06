import { z } from 'zod';

/** Thrown when environment variables are missing or invalid. Entry points print it and exit. */
export class EnvError extends Error {
  override name = 'EnvError';
}

/**
 * Validate environment variables against a Zod object schema.
 * A bad value stops the process with one clear line per problem.
 */
export function defineEnv<T extends z.ZodObject>(
  schema: T,
  source: Record<string, string | undefined> = process.env,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
  throw new EnvError(`Invalid environment variables:\n${lines.join('\n')}`);
}

const flag = z
  .enum(['0', '1', 'true', 'false'])
  .optional()
  .transform((v) => v === '1' || v === 'true');

/**
 * What BuffCore's own examples hold (`.env.example`, the template's CI, the test kit): fine on a
 * laptop, never a production secret. A key is also read as base64, which is how keys are written.
 */
const EXAMPLE = /development-only|ci-only|test-only|change-me|-dev-secret$/;
export const isExampleSecret = (value: string) =>
  EXAMPLE.test(value) || EXAMPLE.test(Buffer.from(value, 'base64').toString('latin1'));

/** The secrets the production check reads; the database's password is in `DATABASE_URL`. */
const SECRETS = ['APE_AUTH_SECRET', 'APE_ENCRYPTION_KEY', 'APE_BACKUP_KEY', 'APE_S3_SECRET_KEY'];

/** The SHA-256 of the empty string: never a host key's. */
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

/** `APE_ENV`'s values. */
export const ENVIRONMENTS = ['development', 'test', 'staging', 'production'] as const;

/**
 * Whether an environment runs production's setup: secure cookies, real email and push services,
 * no pseudo-languages, no development pages. Staging is production's setup on another server,
 * where sample data (`ape seed`) and providers' test keys are allowed.
 */
export const productionSetup = (environment: string): boolean =>
  environment === 'production' || environment === 'staging';

/** Sign-up's bot check (Cloudflare Turnstile): production refuses to start without its keys. */
const BOT_CHECK_KEYS = ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'];

/**
 * The production check, on staging too (a server others reach): no secret from an example, and
 * no development database password (`<name>-dev`, as `ape create` writes it). Production alone
 * also needs sign-up's bot check, since sign-up is public (identity, E2); staging may go without.
 */
function productionCheck(env: Record<string, unknown>, ctx: z.RefinementCtx): void {
  if (!productionSetup(String(env.APE_ENV))) return;
  const example = `is an example value: ${env.APE_ENV} needs its own (ape server setup makes one)`;
  for (const key of SECRETS) {
    const value = env[key];
    if (typeof value === 'string' && isExampleSecret(value))
      ctx.addIssue({ code: 'custom', path: [key], message: example });
  }
  if (env.APE_ENV === 'production') {
    for (const key of BOT_CHECK_KEYS.filter((k) => !env[k]))
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message:
          'is needed in production: sign-up is public and asks for its bot check (Cloudflare Turnstile)',
      });
  }
  const url = String(env.DATABASE_URL);
  const password = URL.canParse(url) ? decodeURIComponent(new URL(url).password) : '';
  if (password.endsWith('-dev') || isExampleSecret(password))
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_URL'],
      message: `has a password that ${example}`,
    });
}

/** The variables every BuffCore app reads. Products add their own (e.g. ACME_*). */
export const coreEnvSchema = z
  .object({
    APE_ENV: z.enum(ENVIRONMENTS).default('development'),
    /** The release this process runs: a git tag or commit, shown on errors. */
    APE_RELEASE: z.string().default('dev'),
    APE_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    /**
     * What every Redis key and channel of this app starts with, for a Redis shared by several
     * apps, each held to its own by an ACL (`~<prefix>* &<prefix>*`). Unset: `defaultKeyPrefix`.
     */
    APE_REDIS_PREFIX: z
      .string()
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9_:-]{0,62}:$/,
        'must be letters, digits, _, - or :, start with a letter or digit, end with : and be at most 64 characters (for example acme:)',
      )
      .optional(),
    APE_API_PORT: z.coerce.number().int().default(4300),
    APE_API_URL: z.url().default('http://localhost:4300'),
    /** How many jobs the worker runs at once. */
    APE_WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(4),
    APE_ADMIN_URL: z.url().default('http://localhost:4301'),
    APE_APP_URL: z.url().default('http://localhost:4302'),
    /** Where the API and the product's processes listen: this computer only, or `0.0.0.0` in a container. */
    APE_HOST: z.string().default('127.0.0.1'),
    /** Signs sessions and tokens. At least 32 characters. */
    APE_AUTH_SECRET: z.string().min(32),
    /** Encrypts secret fields at rest: 32 bytes, base64. */
    APE_ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64-encoded'),
    APE_S3_ENDPOINT: z.url().optional(),
    APE_S3_REGION: z.string().default('us-east-1'),
    APE_S3_BUCKET: z.string().default('buffcore'),
    APE_S3_ACCESS_KEY: z.string().optional(),
    APE_S3_SECRET_KEY: z.string().optional(),
    APE_AI_MODE: z.enum(['fixture', 'record', 'live']).default('fixture'),
    APE_ALLOW_LIVE_AI: flag,
    ANTHROPIC_API_KEY: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    /**
     * Google Vertex AI: an express-mode API key, or a project and location with Google's
     * Application Default Credentials (`GOOGLE_APPLICATION_CREDENTIALS` or `gcloud auth`).
     */
    GOOGLE_VERTEX_API_KEY: z.string().optional(),
    GOOGLE_VERTEX_PROJECT: z.string().optional(),
    GOOGLE_VERTEX_LOCATION: z.string().default('us-central1'),
    /** Encrypts backups (`ape backup`): 32 random bytes, base64; checked when a backup runs. */
    APE_BACKUP_KEY: z.string().optional(),
    /**
     * Sign-up's bot check (Cloudflare Turnstile): the widget's site key and the server's secret
     * key. Development uses Cloudflare's test keys when they are unset.
     */
    TURNSTILE_SITE_KEY: z.string().optional(),
    TURNSTILE_SECRET_KEY: z.string().optional(),
    /**
     * The host's key's SHA-256, in hex (HS1): with `hostSettings` in `buffcore.config.ts`, a
     * request whose `x-host-key` hashes to it is the host's agent. The host keeps the key itself:
     * random, 32 bytes or more (a key under 32 characters is refused at sign-in).
     */
    APE_HOST_KEY_SHA256: z
      .string()
      .regex(/^[0-9a-f]{64}$/, "must be the host key's SHA-256: 64 lowercase hex characters")
      .refine(
        (hash) => hash !== EMPTY_SHA256,
        'is the SHA-256 of an empty key: hash a random key of 32 bytes or more',
      )
      .optional(),
  })
  .superRefine(productionCheck);

export type CoreEnv = z.infer<typeof coreEnvSchema>;
