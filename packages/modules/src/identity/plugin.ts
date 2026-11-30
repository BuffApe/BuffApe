import type { ModuleManifest } from '@buffcore/server';
import { authHeaders, closeAuth, getAuth } from './auth.ts';
import { checkInitializedAuth } from './auth-plugins.ts';
import { signInLimits } from './limits.ts';
import { signupContext } from './new-account.ts';
import { providerStart } from './provider-sign-in.ts';
import { signupCookies } from './signup-points.ts';

/**
 * Serve the sign-in library's endpoints (sign-in, sign-out, codes, two-step, Apple's and Google's
 * callbacks) at /v1/auth/*, with sign-in's own limit on them and on sign-up (`limits.ts`), and the
 * start of a provider's sign-in (`provider-sign-in.ts`). Form-encoded bodies (Apple's callback,
 * OAuth's token endpoint) reach the library as sent.
 */
export const authRoutes: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  fastify.addHook('onRequest', async (request) => {
    if (request.method === 'POST' && request.url.split('?')[0] === '/v1/sign-up') {
      signupCookies.set(request.ctx, request.headers.cookie ?? '');
    }
  });
  await signInLimits(fastify, app);
  await providerStart(fastify, app);
  fastify.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_request, body, done) => done(null, body),
  );
  const auth = getAuth(app);
  try {
    checkInitializedAuth(await auth.$context);
  } catch (error) {
    await closeAuth(app);
    throw error;
  }
  fastify.route({
    method: ['GET', 'POST'],
    url: '/v1/auth/*',
    async handler(request, reply) {
      const url = new URL(request.url, app.env.APE_API_URL);
      const body =
        request.method === 'GET' || request.body === undefined
          ? undefined
          : typeof request.body === 'string'
            ? request.body
            : JSON.stringify(request.body);
      const authRequest = new Request(url, {
        method: request.method,
        headers: authHeaders(request.headers, request.ip),
        ...(body ? { body } : {}),
      });
      const response = await signupContext.run(request.ctx, () => auth.handler(authRequest));
      reply.status(response.status);
      for (const [key, value] of response.headers) {
        if (key.toLowerCase() !== 'set-cookie') reply.header(key, value);
      }
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies);
      return reply.send(response.body ? Buffer.from(await response.arrayBuffer()) : null);
    },
  });
};
