import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { SIGN_IN_PROVIDERS, type SignInProvider } from '@buffcore/contracts/identity';
import { type App, AppError, clientLimit, type ModuleManifest } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import type { OAuthProvider } from 'better-auth/oauth2';
import { storedServiceConfig } from '../ops/index.ts';
import { authHeaders, getAuth } from './auth.ts';
import { SIGN_IN_TRIES, SIGN_IN_WINDOW_SECONDS } from './limits.ts';
import { listedOutside, oauthProviderOf, sawUnverified } from './outside/provider.ts';
import { providerForAction } from './providers.ts';

/**
 * Signing in (and up) with Apple, Google or an outside provider (`outside/`), in the browser:
 * 1. the app opens `GET /v1/sign-in/<provider>/start?to=<where to come back>`, which starts the
 *    sign-in library's redirect there (its state cookie lands in that browser) and sends the
 *    browser to the provider;
 * 2. the provider comes back to the library's callback, which signs the person in (or up: a new
 *    person gets their account, `new-account.ts`) and sends the browser to `to`;
 * 3. on the web, `to` is the web app, now holding the session cookie. On a phone, `to` is the
 *    app's own link (`<product>://?challenge=<c>`), and the session goes with a one-time code
 *    (`?signin=<code>`) that the app trades once, within two minutes, for its token
 *    (`POST /v1/sign-in/finish`). A failure comes back as `?error=<reason>`.
 *
 * The code is bound to the app that started (PKCE, RFC 7636, S256): it keeps a random verifier in
 * memory and starts with `challenge = base64url(sha256(verifier))`; only that verifier redeems the
 * code. Another app that registers the same link can catch the return, but not use it.
 */

const CODE_SECONDS = 120;

/** The app on a phone: the scheme its build registers, the product's name (`ape create`). */
export const appLink = (app: Pick<App, 'product'>) => `${app.product.name}://`;

/** Where a provider's sign-in may come back to: the web app, or the app on a phone. */
export function returnAllowed(app: Pick<App, 'env' | 'product'>, to: string): boolean {
  const web = app.env.APE_APP_URL.replace(/\/$/, '');
  return to === web || to.startsWith(`${web}/`) || to.startsWith(appLink(app));
}

const codeKey = (app: App, code: string) => `${app.keyPrefix}provider-sign-in:${code}`;

/** A phone's challenge: base64url of a SHA-256, 43 characters. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/** The challenge an address back to the app carries, if any. */
function challengeOf(to: string): string | null {
  const challenge = URL.canParse(to) ? new URL(to).searchParams.get('challenge') : null;
  return challenge && CHALLENGE.test(challenge) ? challenge : null;
}

/**
 * The sign-in library's plugin: its Apple and Google providers, read from Admin › Services on each
 * use (so turning one on or off reaches every server within seconds), and the one-time code a
 * phone's sign-in comes back with.
 */
export function providerSignIn(app: App) {
  const current = (provider: SignInProvider) => async () => {
    const fields = await storedServiceConfig({ app }, provider);
    // An off provider is found by no name: the library answers as for one it doesn't know.
    return fields ? providerForAction(app, provider, fields) : { id: `${provider}:off` };
  };
  const outside = listedOutside(app).map((def) => async () => {
    const fields = await storedServiceConfig({ app }, def.id);
    return fields ? oauthProviderOf(app, def) : { id: `${def.id}:off` };
  });
  return {
    id: 'buffcore-provider-sign-in',
    init: () => ({
      context: {
        socialProviders: [
          ...SIGN_IN_PROVIDERS.map(current),
          ...outside,
        ] as unknown as OAuthProvider[],
      },
    }),
    hooks: {
      after: [
        {
          // An outside account with no verified email: say so, not a generic failure.
          matcher: (ctx) => ctx.path === '/callback/:id',
          handler: createAuthMiddleware(async (ctx) => {
            const location = ctx.context.responseHeaders?.get('location');
            if (!location || !URL.canParse(location) || !(await sawUnverified())) return;
            const back = new URL(location);
            back.searchParams.set('error', 'outside_email_unverified');
            ctx.setHeader('location', back.toString());
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/callback/:id',
          handler: createAuthMiddleware(async (ctx) => {
            const location = ctx.context.responseHeaders?.get('location');
            const token = ctx.context.newSession?.session.token;
            if (!location?.startsWith(appLink(app)) || !token) return;
            const challenge = challengeOf(location);
            if (!challenge) return;
            const code = randomBytes(24).toString('base64url');
            const kept = JSON.stringify({ token, challenge });
            await app.redis.set(codeKey(app, code), kept, 'EX', CODE_SECONDS);
            const back = new URL(location);
            back.searchParams.set('signin', code);
            ctx.setHeader('location', back.toString());
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

export const signInCodeInvalid = new AppError({
  code: 'sign_in_code_invalid',
  status: 400,
  messageKey: 'identity.errors.signInCodeInvalid',
});

/**
 * A phone's one-time code for its session's token, with the verifier its challenge was made from.
 * The code is spent whatever the verifier: a wrong or missing one can't try again.
 */
export async function finishSignIn(
  app: App,
  code: string,
  verifier: string | undefined,
): Promise<{ token: string }> {
  const kept = await app.redis.getdel(codeKey(app, code));
  if (!kept || !verifier) throw signInCodeInvalid;
  const { token, challenge } = JSON.parse(kept) as { token: string; challenge: string };
  const made = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const expected = Buffer.from(challenge);
  if (made.length !== expected.length || !timingSafeEqual(made, expected)) throw signInCodeInvalid;
  return { token };
}

/** Back to `to`, with why it didn't work. */
const failed = (to: string, error: string) => {
  const url = new URL(to);
  url.searchParams.set('error', error);
  return url.toString();
};

/** `GET /v1/sign-in/<provider>/start?to=…`, under sign-in's limit. */
export const providerStart: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  const limit = clientLimit(app, 'sign-in', SIGN_IN_TRIES, SIGN_IN_WINDOW_SECONDS);
  fastify.get<{ Params: { provider: string }; Querystring: { to?: string } }>(
    '/v1/sign-in/:provider/start',
    { preHandler: limit },
    async (request, reply) => {
      const { provider } = request.params;
      const to = request.query.to ?? '';
      const known =
        SIGN_IN_PROVIDERS.includes(provider as SignInProvider) ||
        listedOutside(app).some((p) => p.id === provider);
      if (!known || !returnAllowed(app, to)) {
        return reply
          .status(400)
          .send({ code: 'validation_failed', message: 'Unknown provider or return address.' });
      }
      // A phone binds the code it will get to itself (PKCE): no challenge, no start.
      if (to.startsWith(appLink(app)) && !challengeOf(to)) {
        return reply
          .status(400)
          .send({ code: 'validation_failed', message: "A phone's sign-in needs a challenge." });
      }
      try {
        const { headers, response } = await getAuth(app).api.signInSocial({
          body: {
            provider: provider as SignInProvider,
            callbackURL: to,
            errorCallbackURL: to,
            disableRedirect: true,
          },
          headers: authHeaders(request.headers, request.ip),
          returnHeaders: true,
        });
        const cookies = headers.getSetCookie();
        if (cookies.length) reply.header('set-cookie', cookies);
        return reply.redirect(response.url ?? failed(to, 'unavailable'));
      } catch {
        // Turned off since the app asked, or the provider's settings don't make a sign-in.
        return reply.redirect(failed(to, 'unavailable'));
      }
    },
  );
};
