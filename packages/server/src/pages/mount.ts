// The page door: the public GET paths packages declare (`pages`), answered with HTML. Signed out:
// no session is read or set. Only declared patterns are mounted, after every other route, and a
// pattern that overlaps one the server serves stops the start.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ModuleManifest } from '../module.ts';
import { redactText } from '../redact.ts';
import { PAGE_HEADERS, PAGE_POLICY, sendPage } from './answer.ts';
import {
  checkServed,
  encodePagePath,
  FALLBACK_PAGE,
  fallbackLeaves,
  isRootPage,
  matchesPage,
  normalizePagePath,
  type PagePattern,
  pagePatterns,
} from './patterns.ts';
import { type PageApp, type PageDef, pagesOf } from './types.ts';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** A page door's route: the request is answered signed out (`server.ts` skips sign-in). */
    page?: boolean;
  }
}

const OTHER_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
const html = (title: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1></body></html>`;

function plain(reply: FastifyReply, status: number, title: string) {
  for (const name of [...PAGE_HEADERS, 'location']) reply.removeHeader(name);
  reply.header('content-security-policy', PAGE_POLICY);
  return reply.status(status).type('text/html; charset=utf-8').send(html(title));
}

/** A handler's failure: logged redacted and reported as the API's errors are, never sent. */
async function failed(request: FastifyRequest, page: PageDef, error: unknown) {
  const err = error instanceof Error ? error : new Error(String(error));
  request.log.error(
    {
      error: {
        type: err.name,
        message: redactText(err.message),
        stack: redactText(err.stack ?? ''),
      },
    },
    'page failed',
  );
  const { app } = request.ctx;
  await app.hooks
    .call(
      'server.onError',
      err,
      {
        source: 'api',
        requestId: request.id,
        where: `${request.method} ${page.path}`,
        release: app.env.APE_RELEASE,
      },
      app,
    )
    .catch((hookError: unknown) => request.log.error({ err: hookError }, 'error capture failed'));
}

function pageRoute(module: ModuleManifest, page: PageDef) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('content-security-policy', PAGE_POLICY);
    const path = normalizePagePath(request.url);
    if (path === null || !matchesPage(page.path, path)) return plain(reply, 404, 'Not found');
    // Split at the first `?` only: the query keeps any later `?` (`?a=1?b=2`).
    const at = request.url.indexOf('?');
    const raw = at < 0 ? request.url : request.url.slice(0, at);
    const search = at < 0 ? '' : request.url.slice(at + 1);
    const ctx = {
      ...request.ctx,
      actor: null,
      ...(module.extension ? { extension: module.key } : {}),
    };
    try {
      const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
      const query = new URLSearchParams(search);
      const canonical = raw === encodePagePath(path);
      const answer = await page.handler({ method, path, canonical, query, ip: request.ip }, ctx);
      return await sendPage(reply, answer, path);
    } catch (error) {
      await failed(request, page, error);
      return plain(reply, 500, 'Something went wrong');
    }
  };
}

/**
 * The fallback (`/*`): Fastify gives it only paths no route and no other page's pattern matches.
 * A reserved path, or one a route answers by another method, gets the server's own not found, as
 * before; one another page answers once normalized gets the door's plain not found.
 */
function fallbackRoute(
  module: ModuleManifest,
  page: PageDef,
  pages: readonly PagePattern[],
  served: readonly string[],
) {
  const answer = pageRoute(module, page);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const path = normalizePagePath(request.url);
    const leaves = path === null ? 'today' : fallbackLeaves(path, pages, served);
    if (leaves === 'today') return reply.callNotFound();
    if (leaves === 'taken') return plain(reply, 404, 'Not found');
    return answer(request, reply);
  };
}

/** Never a cookie on a page's answer: a route's own hook runs after every shared one. */
async function noCookie(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  reply.removeHeader('set-cookie');
  return payload;
}

/**
 * Start the door before any route is added (it notes each one the server serves), and `mount` it
 * after the last: the declared pages are checked, then each pattern gets GET (and HEAD, which
 * Fastify answers with GET's headers and no body), and 405 for every other method. The root and
 * the fallback get GET and HEAD only: any other method there is not found, as before. When the
 * server is ready they are checked again, against routes a plugin added later.
 */
export function pageDoor(
  fastify: FastifyInstance,
  modules: readonly ModuleManifest[],
  app?: PageApp,
) {
  // Each package's pages resolved once: the list checked here is the list mounted.
  const resolved = modules.map((module) => ({ module, pages: pagesOf(module.pages, app) }));
  const patterns = pagePatterns(
    resolved.map(({ module, pages }) => ({ key: module.key, pages })),
    app,
  );
  const served: string[] = [];
  fastify.addHook('onRoute', (route) => {
    const methods = [route.method].flat();
    // The CORS preflight's catch-all answers OPTIONS anywhere; it isn't a page's rival.
    if (route.url === '*' && methods.every((m) => m === 'OPTIONS')) return;
    if (!route.config?.page) served.push(route.url);
  });
  fastify.addHook('onReady', async () => checkServed(patterns, served));
  return {
    mount() {
      checkServed(patterns, served);
      for (const { module, pages } of resolved) {
        for (const page of pages) {
          const shared = { url: page.path, config: { page: true }, onSend: noCookie };
          const handler =
            page.path === FALLBACK_PAGE
              ? fallbackRoute(module, page, patterns, served)
              : pageRoute(module, page);
          fastify.route({ ...shared, method: 'GET', handler });
          if (isRootPage(page.path)) continue;
          fastify.route({
            ...shared,
            method: [...OTHER_METHODS],
            handler: async (_request, reply) =>
              plain(reply.header('allow', 'GET, HEAD'), 405, 'Method not allowed'),
          });
        }
      }
    },
  };
}
