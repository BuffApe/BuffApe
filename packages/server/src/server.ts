import { ACCOUNT_HEADER, type ApiError, type RouteDef } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { validationErrors } from '@buffcore/i18n';
import rateLimit from '@fastify/rate-limit';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  type FastifyRequest,
  LogController,
} from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler } from 'fastify-type-provider-zod';
import { auditEntry, checkCall, failedResult, isAudited } from './access.ts';
import { namesPathAccount, replayCaller, selectAccount } from './acting-account.ts';
import { isWaiting, Waiting } from './actions.ts';
import { checkActor } from './actor-kinds.ts';
import type { App } from './app.ts';
import { preserveMissingBody, routeValidatorCompiler } from './body-validation.ts';
import { registerCors } from './cors.ts';
import { allowOutOf, callRoute } from './doors.ts';
import { AppError, errorBody, isAppError } from './errors.ts';
import { securityHeaders } from './headers.ts';
import { healthRoute } from './health.ts';
import { routeLimit } from './limits.ts';
import { devEmailRoutes } from './mail.ts';
import type { Ctx, ModuleManifest } from './module.ts';
import { openApi, openApiRoute } from './openapi.ts';
import { pageDoor } from './pages/mount.ts';
import { redactText } from './redact.ts';
import { requestLocale } from './request-locale.ts';
import { inRequest } from './system-context.ts';
import { testActor } from './test-actor.ts';

declare module 'fastify' {
  interface FastifyRequest {
    ctx: Ctx;
  }
  interface FastifyContextConfig {
    def?: RouteDef;
    /** The route's key, `<package>.<name>`, for its audit row. */
    key?: string;
  }
}

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

/**
 * The HTTP API: every module's routes, with the API conventions (CONNECT.md). A product's side
 * service passes `serves` (its own module) to serve only that, with the app's sign-in and errors.
 */
export async function createServer(
  app: App,
  options: { serves?: readonly ModuleManifest[] } = {},
): Promise<FastifyInstance> {
  const { env, product } = app;
  const fastify = Fastify({
    // Read the forwarded chain from the nearest hop, stopping at the first untrusted address.
    trustProxy: ['loopback', ...(product.trustedProxies ?? [])],
    loggerInstance: app.log as FastifyBaseLogger,
    // One line per request (the onResponse hook below), instead of Fastify's two.
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: (req) => {
      const given = req.headers['x-request-id'];
      return typeof given === 'string' && /^[\w-]{8,64}$/.test(given) ? given : uuidv7();
    },
  });
  // Before any route: the page door notes what the server serves, and mounts the pages last.
  const pages = pageDoor(fastify, options.serves ?? app.modules, app);
  fastify.setValidatorCompiler(routeValidatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);

  // Continue Fastify's request lifecycle inside the provenance scope, including raw plugin routes.
  fastify.addHook('onRequest', (_request, _reply, done) => inRequest(done));
  await registerCors(fastify, env);

  fastify.decorateRequest('ctx', null as unknown as Ctx);
  const headers = securityHeaders(env);
  fastify.addHook('onRequest', async (_request, reply) => void reply.headers(headers));
  fastify.addHook('onResponse', async (request, reply) => {
    if (request.url === '/health') return;
    request.log.info(
      { status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
      `${request.method} ${request.url.split('?')[0]}`,
    );
  });

  fastify.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    // Health and the page door's pages are answered signed out: no session is read.
    const actor =
      request.url === '/health' || request.routeOptions.config.page
        ? null
        : checkActor(
            testActor(request.headers, env) ??
              (await app.hooks.first('server.authenticate', request, app, reply)),
          );
    const { locale, words } = requestLocale(
      request.headers['accept-language'],
      actor?.locale,
      product.locales,
      app.i18n.locales,
    );
    const screen = request.headers['x-ape-screen'];
    request.ctx = {
      requestId: request.id,
      actor,
      locale,
      t: app.i18n.forLocale(words),
      em: app.orm.em.fork(),
      log: request.log,
      app,
      ...(typeof screen === 'string' ? { screen: screen.slice(0, 100) } : {}),
    };
  });

  // Routing and the global limiter have run before an account selection can refuse a request.
  fastify.addHook('preParsing', async ({ ctx, headers, params }) => {
    if (!namesPathAccount(params)) ctx.actor = selectAccount(ctx.actor, headers[ACCOUNT_HEADER]);
  });

  await fastify.register(rateLimit, {
    global: true,
    // Each route's own onRequest, after the context above and before anything checks access: a
    // request the route refuses (401, 403) counts too.
    hook: 'onRequest',
    max: 300,
    timeWindow: '1 minute',
    redis: app.redis,
    nameSpace: `${app.keyPrefix}rl:`,
    // Per credential and whom it acts for: an API key, or an MCP client's grant (one person's), so
    // people sharing a client never use up each other's limit; else per person, else per address.
    keyGenerator: (request) => {
      const actor = request.ctx?.actor;
      return actor?.credentialId ? `${actor.credentialId}:${actor.id}` : (actor?.id ?? request.ip);
    },
    errorResponseBuilder: () => new AppError('rate_limited'),
  });

  await openApi(fastify, app);

  /** The reader's language for an error's `message`; English before the request has a context. */
  const readerT = (request: FastifyRequest) => request.ctx?.t ?? app.i18n.forLocale('en');

  fastify.setErrorHandler(async (error: FastifyError, request, reply) => {
    const ctx = request.ctx;
    let body: ApiError;
    let status: number;
    if (hasZodFastifySchemaValidationErrors(error)) {
      const localize = validationErrors(ctx?.locale ?? 'en');
      const issues = error.validation.map((v) => {
        let message = v.message ?? '';
        try {
          const localized = localize({ ...v.params, code: v.keyword } as never);
          message = typeof localized === 'string' ? localized : (localized?.message ?? message);
        } catch {
          // keep Zod's English message
        }
        return { path: `${error.validationContext ?? ''}${v.instancePath}`, message };
      });
      status = 400;
      body = {
        code: 'validation_failed',
        messageKey: 'core.errors.validationFailed',
        details: { issues },
      };
    } else if (isAppError(error)) {
      status = error.status;
      body = {
        code: error.code,
        messageKey: error.messageKey,
        ...(error.details ? { details: error.details } : {}),
      };
    } else if (error.statusCode && error.statusCode < 500) {
      status = error.statusCode === 429 ? 429 : error.statusCode;
      body =
        status === 429
          ? { code: 'rate_limited', messageKey: 'core.errors.rateLimited' }
          : { code: 'bad_request', messageKey: 'core.errors.badRequest' };
    } else {
      status = 500;
      body = { code: 'internal', messageKey: 'core.errors.internal' };
      request.log.error(
        {
          error: {
            type: error.name,
            message: redactText(error.message),
            stack: redactText(error.stack ?? ''),
          },
        },
        'unhandled error',
      );
      const def = request.routeOptions.config.def;
      await app.hooks
        .call(
          'server.onError',
          error,
          {
            source: 'api',
            requestId: request.id,
            ...(ctx?.actor ? { actorId: ctx.actor.id } : {}),
            where: def
              ? `${def.method} ${def.path}`
              : `${request.method} ${request.routeOptions.url ?? 'unknown'}`,
            release: env.APE_RELEASE,
          },
          app,
        )
        .catch((hookError: unknown) =>
          request.log.error({ err: hookError }, 'error capture failed'),
        );
    }
    const { def, key } = request.routeOptions.config;
    if (def && key && ctx && status !== 400 && isAudited(def, ctx, failedResult(status))) {
      const entry = auditEntry(key, ctx, request.params, failedResult(status));
      await app.hooks.call('server.audit', ctx, entry).catch(() => undefined);
    }
    return reply.status(status).send(errorBody(readerT(request), body, request.id));
  });

  fastify.setNotFoundHandler(async (request, reply) =>
    reply
      .status(404)
      .send(
        errorBody(
          readerT(request),
          { code: 'not_found', messageKey: 'core.errors.notFound' },
          request.id,
        ),
      ),
  );

  healthRoute(fastify, app);

  if (env.APE_ENV === 'development') await devEmailRoutes(fastify);

  const allowOut = allowOutOf(app);
  for (const module of options.serves ?? app.modules) {
    if (module.plugin) await module.plugin(fastify, app);
    for (const bound of module.routes ?? []) {
      const def = bound.route;
      const found = { module: module.key, key: `${module.key}.${def.name}`, ...bound };
      fastify.route({
        method: def.method,
        url: def.path,
        config: { def, key: found.key },
        schema: {
          ...(def.params ? { params: def.params } : {}),
          ...(def.query ? { querystring: def.query } : {}),
          ...(def.body ? { body: def.body } : {}),
          // A call to an action its rule holds waits for a person (doors.ts).
          response: { 200: def.response, ...(def.action ? { 202: Waiting } : {}) },
          tags: [module.key],
          ...(def.description ? { description: def.description } : {}),
        },
        ...(def.body ? { preValidation: preserveMissingBody } : {}),
        preHandler: [
          ...routeLimit(app, found.key, def),
          async (request) => checkCall(request.ctx, found.key, def, request.params, allowOut),
        ],
        handler: async (request, reply) => {
          const ctx = request.ctx;
          const waits = (answer: unknown) => Boolean(def.action) && isWaiting(answer);
          const idemHeader = request.headers['idempotency-key'];
          const idemKey =
            def.method !== 'GET' &&
            !def.noReplay &&
            typeof idemHeader === 'string' &&
            idemHeader.length <= 200
              ? `${app.keyPrefix}idem:${replayCaller(ctx.actor, request.ip, request.params)}:${def.method}:${request.url}:${idemHeader}`
              : undefined;
          if (idemKey) {
            const cached = await app.redis.get(idemKey);
            if (cached) {
              reply.header('idempotent-replay', 'true');
              const answer: unknown = JSON.parse(cached);
              if (waits(answer)) reply.code(202);
              return answer;
            }
          }
          const input = {
            params: request.params as never,
            query: request.query as never,
            body: request.body as never,
          };
          const answer = await callRoute(ctx, found, input, (kept) =>
            idemKey
              ? app.redis.set(idemKey, JSON.stringify(kept), 'EX', IDEMPOTENCY_TTL_SECONDS)
              : Promise.resolve(),
          );
          if (waits(answer)) reply.code(202);
          return answer;
        },
      });
    }
  }

  openApiRoute(fastify, app);
  pages.mount();
  return fastify;
}
