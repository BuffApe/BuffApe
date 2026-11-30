import type { CoreEnv } from '@buffcore/config';
import cors from '@fastify/cors';
import type { FastifyInstance } from 'fastify';

/** What any web page may call, never with cookies (CONNECT.md): OAuth's and the MCP server's. */
const ANY_ORIGIN = /^\/(\.well-known\/oauth-|v1\/auth\/oauth2\/(token|revoke)(\?|$)|mcp(\?|$))/;
const LOOPBACK_NAMES = ['localhost', '127.0.0.1'];

function developmentOrigins(address: string): string[] {
  const url = URL.parse(address);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return [address];
  if (!LOOPBACK_NAMES.includes(url.hostname) && url.hostname !== '[::1]') return [address];
  const port = url.port ? `:${url.port}` : '';
  return [address, url.origin, ...LOOPBACK_NAMES.map((host) => `${url.protocol}//${host}${port}`)];
}

export async function registerCors(
  server: FastifyInstance,
  env: Pick<CoreEnv, 'APE_ENV' | 'APE_ADMIN_URL' | 'APE_APP_URL'>,
): Promise<void> {
  const development = env.APE_ENV === 'development';
  const configured = [env.APE_ADMIN_URL, env.APE_APP_URL];
  const origin = development ? [...new Set(configured.flatMap(developmentOrigins))] : configured;
  const methods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
  const apps = { origin, credentials: true, methods };
  const withoutCredentials = { ...apps, credentials: false };
  const machines = { origin: '*', methods, exposedHeaders: ['www-authenticate'] };

  // Reflect requested headers, including X-Account-Id and product credential headers.
  await server.register(cors, {
    delegator(request, done) {
      if (ANY_ORIGIN.test(request.url)) return done(null, machines);
      const refused = development && !origin.includes(request.headers.origin ?? '');
      return done(null, refused ? withoutCredentials : apps);
    },
  });
}
