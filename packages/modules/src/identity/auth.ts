import { productionSetup, sessionHours, signInSettings } from '@buffcore/config';
import { PASSWORD_MIN_LENGTH } from '@buffcore/contracts/identity';
import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { bearer, emailOTP, twoFactor } from 'better-auth/plugins';
import { PostgresDialect } from 'kysely';
import pg from 'pg';
import { fields } from './auth-fields.ts';
import { contributedAuthPlugins } from './auth-plugins.ts';
import { authRules, CODE_MINUTES, CODE_TRIES } from './auth-rules.ts';
import { sendAccountExists, sendCode } from './emails.ts';
import { refuseLeaked } from './leaked-passwords.ts';
import { giveAccount, signupContext } from './new-account.ts';
import { deviceSession } from './new-device.ts';
import { newDeviceConfirm } from './new-device-confirm.ts';
import { noteNewUser, outsideAccountHooks } from './outside/hooks.ts';
import { outsideLinks } from './outside/link.ts';
import { OUTSIDE_AUTH_PATHS } from './outside/tokens.ts';
import { CLOSED_PASSKEY_PATHS, operatorPasskeys, passkeySession } from './passkeys.ts';
import { passwordLock } from './password-lock.ts';
import { passwordOff, passwordsOff, refuseMemberPassword, staffAddress } from './password-off.ts';
import { appLink, providerSignIn } from './provider-sign-in.ts';
import { signupCookies } from './signup-points.ts';
import { refuseStaff } from './staff-sign-in.ts';

export { CODE_MINUTES } from './auth-rules.ts';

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
        // The member's known device this sign-in is on (`new-device.ts`).
        deviceId: { type: 'string', required: false, input: false, fieldName: 'device_id' },
      },
    },
    account: {
      modelName: 'auth_accounts',
      fields: fields.account,
      // A person links an outside identity themselves (outside/link.ts), whatever its address.
      accountLinking: { allowDifferentEmails: true },
    },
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
      ...OUTSIDE_AUTH_PATHS,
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
      // Outside providers' tokens are sealed before they're written (outside/tokens.ts).
      account: outsideAccountHooks(app),
      // Whoever signs up (email, Apple or Google) gets their own account.
      user: {
        create: {
          before: async (user) => void (await noteNewUser(user)),
          after: (user, ctx) => {
            const caller = signupContext.getStore();
            // A sign-up by emailed code makes its member outside the library's own endpoints.
            const cookie = ctx?.headers?.get('cookie') ?? (caller && signupCookies.get(caller));
            return giveAccount(
              caller ?? app.ctx(),
              user as { id: string; locale?: string },
              cookie,
            );
          },
        },
      },
      session: {
        create: {
          // Staff sign in with password and authenticator only (staff-sign-in.ts).
          async before(session, ctx) {
            await refuseStaff(app, session.userId, ctx?.path);
            await refuseMemberPassword(app, session.userId, ctx?.path);
            const device = await deviceSession(app, session, ctx);
            if (device) return device;
            if (ctx?.path !== '/sign-in/email-otp') return passkeySession(app, session, ctx?.path);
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
      passwordOff(app),
      newDeviceConfirm(app),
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
        allowedAttempts: CODE_TRIES,
        sendVerificationOnSignUp: true,
        overrideDefaultEmailVerification: true,
        // Sign-up is only through POST /v1/sign-up, never an emailed code.
        disableSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          // While passwords are off, a member's reset code would set nothing: it isn't sent.
          const only =
            type === 'forget-password' && passwordsOff(app)
              ? () => staffAddress(app, email)
              : undefined;
          sendCode(app, email, type, { code: otp, minutes: CODE_MINUTES }, only);
        },
      }),
      // Operators' passkeys in the console, beside the password or in its place.
      ...operatorPasskeys(app),
      bearer(),
      outsideLinks(app),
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
