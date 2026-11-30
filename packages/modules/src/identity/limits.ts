import { signUp } from '@buffcore/contracts/identity';
import { clientLimit, type ModuleManifest } from '@buffcore/server';

/**
 * Sign-in, sign-up and password reset share a limit tighter than the global one (300 requests a
 * minute): tries per client address in a window, each attempt counting, right or wrong. A password
 * or a code is guessed by trying, and each emailed code costs an email.
 */
export const SIGN_IN_TRIES = 30;
export const SIGN_IN_WINDOW_SECONDS = 10 * 60;

/** The sign-in library's paths that take a password, a code or an address to email. */
export const SIGN_IN_PATHS = /^\/v1\/auth\/(sign-in\/|two-factor\/(verify|send)-|email-otp\/)/;

/**
 * Each step of signing in with a passkey or adding one (`passkeys.ts`), whatever its method: the
 * options are a GET, and each makes a challenge.
 */
export const PASSKEY_PATHS =
  /^\/v1\/auth\/passkey\/(generate-(authenticate|register)-options|verify-(authentication|registration))(\?|$)/;

/**
 * Adds the limit to `POST /v1/sign-up`, those paths (POST) and the passkey paths as they are
 * registered (before the routes).
 */
export const signInLimits: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  const limit = clientLimit(app, 'sign-in', SIGN_IN_TRIES, SIGN_IN_WINDOW_SECONDS);
  const onAuthPaths = async (
    request: Parameters<typeof limit>[0] & { method: string; url: string },
    reply: Parameters<typeof limit>[1],
  ) => {
    const counted =
      (request.method === 'POST' && SIGN_IN_PATHS.test(request.url)) ||
      PASSKEY_PATHS.test(request.url);
    if (counted) await limit(request, reply);
  };
  fastify.addHook('onRoute', (options) => {
    const first =
      options.config?.def === signUp ? limit : options.url === '/v1/auth/*' ? onAuthPaths : null;
    if (first) options.preHandler = [first, options.preHandler ?? []].flat();
  });
};
