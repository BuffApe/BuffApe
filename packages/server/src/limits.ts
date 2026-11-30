import type { RouteDef } from '@buffcore/contracts';
import type { FastifyReply } from 'fastify';
import type { App } from './app.ts';
import { AppError } from './errors.ts';

/** This host's own addresses. */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * A tighter limit for one kind of request, on top of the global one: `tries` per client address in
 * `windowSeconds`, counted in Redis, and refused with 429 and `Retry-After` past that. The address
 * is the client's: the API trusts loopback and the product's named proxies (`server.ts`). A request straight
 * from this host, with no proxy between (the server's own processes, an in-process call, a
 * developer's browser, a test's `inject`), is not counted: everything from outside comes through
 * the proxy. Used as a route's `preHandler`, e.g. sign-in (identity).
 */
export function clientLimit(app: App, name: string, tries: number, windowSeconds: number) {
  return async (
    request: { ip: string; headers: Record<string, string | string[] | undefined> },
    reply: Pick<FastifyReply, 'header'>,
  ) => {
    if (LOOPBACK.has(request.ip) && request.headers['x-forwarded-for'] === undefined) return;
    const key = `${app.keyPrefix}limit:${name}:${request.ip}`;
    const replies = await app.redis
      .multi()
      .incr(key)
      .expire(key, windowSeconds, 'NX')
      .ttl(key)
      .exec();
    if (Number(replies?.[0]?.[1] ?? 0) <= tries) return;
    reply.header('retry-after', String(Math.max(1, Number(replies?.[2]?.[1] ?? windowSeconds))));
    throw new AppError('rate_limited');
  };
}

/**
 * A route's own limit, when it declares one (`limit: { tries, seconds }`): a public form such as a
 * waitlist's sign-up. Keyed by the route's key; empty when it has none, so the server spreads it.
 */
export function routeLimit(app: App, key: string, def: Pick<RouteDef, 'limit'>) {
  return def.limit ? [clientLimit(app, key, def.limit.tries, def.limit.seconds)] : [];
}
