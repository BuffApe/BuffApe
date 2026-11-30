import type { ApiError } from '@buffcore/contracts';
import { MAINTENANCE_ERROR, MAINTENANCE_SWITCH, type Maintenance } from '@buffcore/contracts/ops';
import type { Actor, App, Ctx, FastifyInstance } from '@buffcore/server';
import { switchState } from './switches.ts';

/**
 * Maintenance mode: the kill switch `apps` (declared by `ops`). While it is off, the apps' routes
 * answer 503 `maintenance`; the admin console, sign-in, password reset and health keep working.
 * It reads the switch through its cache, so switching back on reaches every instance within
 * `SWITCH_CACHE_MS`.
 */

/** Paths that answer during maintenance, whoever calls. */
const OPEN_PATHS = ['/health', '/v1/maintenance', '/v1/openapi.json'];
/** Admin routes (their roles decide), the sign-in library (sign-in, codes, password reset), provider webhooks, development pages. */
const OPEN_PREFIXES = ['/v1/admin/', '/v1/auth/', '/v1/webhooks/', '/dev/'];

/** An operator in the console, or their API key, keeps working; a preview shows what the app shows. */
const isOperator = (actor: Actor | null) =>
  !!actor && (actor.kind === 'operator' || actor.kind === 'client') && !actor.preview;

/** Whether this request answers during maintenance. */
export function passesMaintenance(url: string, actor: Actor | null): boolean {
  const path = url.split('?')[0] ?? url;
  return (
    OPEN_PATHS.includes(path) || OPEN_PREFIXES.some((p) => path.startsWith(p)) || isOperator(actor)
  );
}

/** Whether the apps are in maintenance mode, and when the Owner expects them back. */
export async function maintenance(ctx: Pick<Ctx, 'app'>): Promise<Maintenance> {
  const { off, backBy } = await switchState(ctx, MAINTENANCE_SWITCH);
  return { maintenance: off, backBy: off && backBy ? backBy.toISOString() : null };
}

/** The "back by" time in the reader's language, in UTC (the server can't know their zone). */
const formatBackBy = (locale: string, at: Date) =>
  new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(at);

/** The 503 body: the fixed notice in the reader's language, with the time while it is ahead. */
export function maintenanceError(
  ctx: Pick<Ctx, 't' | 'locale' | 'requestId'>,
  backBy: Date | null,
): ApiError {
  const ahead = backBy && backBy.getTime() > Date.now() ? backBy : null;
  const message = ahead
    ? ctx.t('ops.errors.maintenanceUntil', { backBy: formatBackBy(ctx.locale, ahead) })
    : ctx.t(MAINTENANCE_ERROR.messageKey);
  return {
    code: MAINTENANCE_ERROR.code,
    messageKey: MAINTENANCE_ERROR.messageKey,
    message,
    ...(ahead ? { details: { backBy: ahead.toISOString() } } : {}),
    requestId: ctx.requestId,
  };
}

/**
 * The request hook (the module's plugin adds it): after the caller is known, a request that
 * doesn't pass meets 503 while `apps` is off. Live sessions can't start, since their tickets come
 * from app routes and their sockets are app requests too.
 */
export async function maintenanceGate(fastify: FastifyInstance, app: App): Promise<void> {
  fastify.addHook('onRequest', async (request, reply) => {
    const ctx = request.ctx;
    if (!ctx || passesMaintenance(request.url, ctx.actor)) return;
    const { off, backBy } = await switchState({ app }, MAINTENANCE_SWITCH);
    if (!off) return;
    const body = maintenanceError(ctx, backBy);
    if (body.details) {
      const seconds = Math.ceil(((backBy as Date).getTime() - Date.now()) / 1000);
      reply.header('retry-after', String(seconds));
    }
    // A socket's upgrade is answered here, before the socket plugin sees it: close it once sent.
    if (request.headers.upgrade) reply.raw.once('finish', () => request.raw.socket.destroy());
    return reply.status(MAINTENANCE_ERROR.status).send(body);
  });
}
