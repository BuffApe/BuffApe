import { productionSetup, sessionHours, signInSettings } from '@buffcore/config';
import { PASSWORD_MIN_LENGTH } from '@buffcore/contracts/identity';
import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { bearer, emailOTP, twoFactor } from 'better-auth/plugins';
import { PostgresDialect } from 'kysely';
import pg from 'pg';
import { contributedAuthPlugins } from './auth-plugins.ts';
import { authRules } from './auth-rules.ts';
import { sendAccountExists, sendCode } from './emails.ts';
import { refuseLeaked } from './leaked-passwords.ts';
import { giveAccount, signupContext } from './new-account.ts';
import { CLOSED_PASSKEY_PATHS, operatorPasskeys, passkeySession } from './passkeys.ts';
import { passwordLock } from './password-lock.ts';
import { appLink, providerSignIn } from './provider-sign-in.ts';

export const CODE_MINUTES = 10;

/** Browsers keep a cookie at most 400 days, so "until sign-out" renews the session while it's used. */
const UNTIL_SIGN_OUT_DAYS = 400;

/**
 * The sign-in library's session expiry, in seconds: the longest the product allows. Shorter
 * lengths (e.g. operators' 12 hours) are checked on each request (`authenticate`).
 */
function longestSession(app: App): number {
  const hours = Object.values(signInSettings(app.product).sessions).map(sessionHours);
  if (hours.includes(null)) return UNTIL_SIGN_OUT_DAYS * 86_400;
  return Math.max(...hours.map(Number)) * 3_600;
}

/** The sign-in library's tables, in BuffCore's snake_case convention. */
const fields = {
  user: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
  session: {
    expiresAt: 'expires_at',
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    ipAddress: 'ip_address',
    userAgent: 'user_agent',
    userId: 'user_id',
  },
  account: {
    accountId: 'account_id',
    providerId: 'provider_id',
    userId: 'user_id',
    accessToken: 'access_token',
    refreshToken: 'refresh_token',
    idToken: 'id_token',
    accessTokenExpiresAt: 'access_token_expires_at',
    refreshTokenExpiresAt: 'refresh_token_expires_at',
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
  verification: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
};

function createAuth(app: App) {
  const { env, product, redis, keyPrefix } = app;
  const signIn = signInSettings(product);
  const emailCode = signIn.methods.includes('email-code');
  const contributed = contributedAuthPlugins(app);
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: env.APE_ENV === 'test' ? 2 : 5,
  });
  // An idle connection the database ends (a restart, a test database dropped) is replaced on the
  // next query; without a listener, pg throws its error and the process stops.
  pool.on('error', (error) => app.log.warn(`sign-in database connection ended: ${error.message}`));
  const auth = betterAuth({
    appName: product.name,
    baseURL: env.APE_API_URL,
    basePath: '/v1/auth',
    secret: env.APE_AUTH_SECRET,
    // The app on a phone too: a provider's sign-in comes back to its own link.
    trustedOrigins: [env.APE_ADMIN_URL, env.APE_APP_URL, env.APE_API_URL, appLink(app)],
    telemetry: { enabled: false },
    // The sign-in library's own errors (e.g. a code email that failed to send) reach the log and
    // error tracking like any other; its warnings reach the log.
    logger: {
      level: 'warn',
      log(level, message, ...args) {
        if (level !== 'error') return void app.log.warn(`sign-in library: ${message}`);
        const error = args.find((a) => a instanceof Error) ?? new Error(message);
        app.log.error({ error: { message: String(error) } }, `sign-in library: ${message}`);
        void app.hooks
          .call(
            'server.onError',
            error,
            { source: 'api', where: 'identity', release: env.APE_RELEASE },
            app,
          )
          .catch(() => undefined);
      },
    },
    database: { dialect: new PostgresDialect({ pool }), type: 'postgres', casing: 'snake' },
    secondaryStorage: {
      get: (key) => redis.get(`${keyPrefix}auth:${key}`),
      getAndDelete: (key) => redis.getdel(`${keyPrefix}auth:${key}`),
      async set(key, value, ttl) {
        if (ttl) await redis.set(`${keyPrefix}auth:${key}`, value, 'EX', ttl);
        else await redis.set(`${keyPrefix}auth:${key}`, value);
      },
      async increment(key, ttl) {
        const k = `${keyPrefix}auth:${key}`;
        const results = await redis.multi().incr(k).expire(k, ttl, 'NX').exec();
        return Number(results?.[0]?.[1] ?? 0);
      },
      delete: async (key) => void (await redis.del(`${keyPrefix}auth:${key}`)),
    },
    user: {
      modelName: 'users',
      fields: fields.user,
      additionalFields: { locale: { type: 'string', required: false, input: true } },
    },
    session: {
      modelName: 'auth_sessions',
      fields: fields.session,
      expiresIn: longestSession(app),
      // Renew at most once a day while the session is used.
      updateAge: 24 * 60 * 60,
      storeSessionInDatabase: true,
      // A sign-in that waits for a passkey while they're required (`passkeys.ts`).
      additionalFields: {
        passkeyNeeded: {
          type: 'boolean',
          required: false,
          input: false,
          fieldName: 'passkey_needed',
        },
      },
    },
    account: { modelName: 'auth_accounts', fields: fields.account },
    verification: { modelName: 'auth_verifications', fields: fields.verification },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      // Sign-up answers an address with an account as it answers a new one (sign-up.ts); only
      // that address learns it already has one, by email.
      onExistingUserSignUp: async ({ user }) => sendAccountExists(app, user.email),
    },
    // Sign-up goes through POST /v1/sign-up, which asks for the bot check first.
    // Signing in with an emailed code is on only when the product lists `email-code`.
    // A password is reset only with an emailed code (auth-rules.ts), never a link.
    disabledPaths: [
      '/sign-up/email',
      ...(emailCode ? [] : ['/sign-in/email-otp']),
      '/forget-password/email-otp',
      '/request-password-reset',
      '/reset-password',
      ...CLOSED_PASSKEY_PATHS,
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const body = (ctx.body ?? {}) as { email?: unknown; type?: unknown };
        const unused = body.type === 'forget-password' || (body.type === 'sign-in' && !emailCode);
        if (ctx.path === '/email-otp/send-verification-otp' && unused) {
          throw new APIError('NOT_FOUND');
        }
      }),
    },
    databaseHooks: {
      // Whoever signs up (email, Apple or Google) gets their own account.
      user: {
        create: {
          after: (user, ctx) =>
            giveAccount(
              signupContext.getStore() ?? app.ctx(),
              user as { id: string; locale?: string },
              ctx?.headers?.get('cookie'),
            ),
        },
      },
      session: {
        create: {
          // Operators always sign in with their password and authenticator, never a code alone.
          // Asked once the code is right, so a wrong code answers alike for every address.
          async before(session, ctx) {
            if (ctx?.path !== '/sign-in/email-otp') return passkeySession(app, session, ctx?.path);
            const operators = await app.orm.em
              .fork()
              .execute("select 1 from operators where user_id = ? and status = 'active'", [
                session.userId,
              ]);
            if (operators.length === 0) return;
            throw new APIError('FORBIDDEN', {
              code: 'USE_PASSWORD',
              message: 'Staff sign in with their password and authenticator app.',
            });
          },
        },
      },
    },
    advanced: {
      cookiePrefix: product.name,
      database: { generateId: () => uuidv7() },
      defaultCookieAttributes: {
        sameSite: 'strict',
        httpOnly: true,
        secure: productionSetup(env.APE_ENV),
      },
      // A provider's sign-in comes back from its own site: its state cookie must go with it.
      cookies: { state: { attributes: { sameSite: 'lax' } } },
    },
    plugins: [
      authRules(app),
      passwordLock(app),
      // `warn` leaves a leaked password to the screen to tell; `off` checks none.
      ...(signIn.leakedPasswords === 'refuse' ? [refuseLeaked(app)] : []),
      providerSignIn(app),
      twoFactor({
        issuer: product.name,
        schema: {
          user: { fields: { twoFactorEnabled: 'two_factor_enabled' } },
          twoFactor: {
            modelName: 'auth_two_factors',
            fields: {
              backupCodes: 'backup_codes',
              userId: 'user_id',
              failedVerificationCount: 'failed_verification_count',
              lockedUntil: 'locked_until',
            },
          },
        },
      }),
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        sendVerificationOnSignUp: true,
        overrideDefaultEmailVerification: true,
        // Sign-up is only through POST /v1/sign-up, never an emailed code.
        disableSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          sendCode(app, email, type, { code: otp, minutes: CODE_MINUTES });
        },
      }),
      // Operators' passkeys in the console, beside the password or in its place.
      ...operatorPasskeys(app),
      bearer(),
      // Other packages' plugins: OAuth 2.1 for MCP clients, with `mcp-server` on (connect).
      ...contributed,
    ],
  });
  return { auth, pool };
}

export type Auth = ReturnType<typeof createAuth>['auth'];

const instances = new WeakMap<App, ReturnType<typeof createAuth>>();

/** One sign-in library instance per app. */
export function getAuth(app: App): Auth {
  let entry = instances.get(app);
  if (!entry) {
    entry = createAuth(app);
    instances.set(app, entry);
  }
  return entry.auth;
}

/**
 * End the sign-in library's connections. It starts work when it is made (its first request waits
 * for that), so a test that never signs anyone in lets it finish first, or its last query would
 * find the pool closed.
 */
export async function closeAuth(app: App): Promise<void> {
  const entry = instances.get(app);
  instances.delete(app);
  if (!entry) return;
  await Promise.allSettled([entry.auth.$context]);
  await entry.pool.end();
}

/** Node request headers as Web headers, without a client's unchecked forwarded address. */
export function toHeaders(raw: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(raw)) {
    if (key.toLowerCase() === 'x-forwarded-for') continue;
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else if (value !== undefined) headers.set(key, value);
  }
  return headers;
}

/** Better-auth receives only the address Fastify resolved, required at this boundary. */
export function authHeaders(raw: Parameters<typeof toHeaders>[0], ip: string): Headers {
  const headers = toHeaders(raw);
  headers.set('x-forwarded-for', ip);
  return headers;
}
