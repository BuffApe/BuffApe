// The root (`/`) and the fallback (`/*`): one package's, named by the product's `root`, answering
// GET and HEAD for paths nothing else answers. Reserved paths, other methods and paths another
// route or page answers behave as before.
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defineExtension } from '../extension-manifest.ts';
import { defineModule } from '../module.ts';
import { createTestApp, type TestApp } from '../testing.ts';
import { PAGE_POLICY } from './answer.ts';
import { pageDoor } from './mount.ts';
import {
  CONSOLE_PAGE_PARTS,
  checkServed,
  FALLBACK_PAGE,
  fallbackLeaves,
  pagePatterns,
  ROOT_PAGE,
  routeAnswers,
} from './patterns.ts';
import type { PageAnswer, PageRequest } from './types.ts';

const handler = async () => ({ status: 200, html: '' });
const pkg = (key: string, ...paths: string[]) => ({
  key,
  pages: paths.map((path) => ({ path, handler })),
});
const app = (root?: string) => ({ product: { root } }) as never;

describe('declaring the root and the fallback', () => {
  it('lets the package the product names take / and /*', () => {
    expect(pagePatterns([pkg('docs', '/docs/*'), pkg('site', '/', '/*')], app('site'))).toEqual([
      { path: '/docs/*', module: 'docs' },
      { path: '/', module: 'site' },
      { path: '/*', module: 'site' },
    ]);
  });

  it('refuses a second package claiming the root or the fallback', () => {
    expect(() => pagePatterns([pkg('site', '/', '/*'), pkg('shop', '/')])).toThrow(
      'shop: the page path "/" is claimed by site too: one package answers the root.',
    );
    expect(() => pagePatterns([pkg('site', '/'), pkg('shop', '/*')])).toThrow(
      'shop: the page path "/*" is claimed by site too',
    );
    expect(() => pagePatterns([pkg('site', '/', '/')])).toThrow(/is declared twice/);
  });

  it("refuses the root unless the product's root setting names the package", () => {
    expect(() => pagePatterns([pkg('site', '/', '/*')], app())).toThrow(
      `site: the page path "/" needs root: 'site' in buffcore.config.ts (ape add writes it).`,
    );
    expect(() => pagePatterns([pkg('site', '/*')], app('shop'))).toThrow(/needs root: 'site'/);
  });

  it('keeps every other check: the fallback overlaps no prefix, a page under /app is refused', () => {
    expect(pagePatterns([pkg('site', '/*'), pkg('docs', '/docs/*', '/pricing')])).toHaveLength(3);
    expect(() => pagePatterns([pkg('site', '/app')])).toThrow(
      /under \/app, which the product uses/,
    );
    expect(CONSOLE_PAGE_PARTS).toContain('app');
  });

  it('checks the root against served routes, and the fallback against none', () => {
    const pages = pagePatterns([pkg('site', ROOT_PAGE, FALLBACK_PAGE)]);
    expect(() => checkServed(pages, ['/v1/notes', '/hooks/:id'])).not.toThrow();
    expect(() => checkServed(pages, ['/'])).toThrow('site: the page path "/" overlaps /');
  });
});

describe('what the fallback leaves alone', () => {
  const pages = pagePatterns([pkg('docs', '/docs/*', '/pricing'), pkg('site', '/', '/*')]);
  const served = ['/v1/notes/:id', '/hooks/in', '/files/*'];

  it.each([
    '/v1/nope',
    '/V1/nope',
    '/health/x',
    '/mcp',
    '/dev/emails/x',
    '/app',
    '/app/x',
    '/admin',
    '/people/a',
    '/console.json',
    '/assets/x.js',
    '/oauth/consent',
    '/hooks/in',
    '/HOOKS/in',
    '/files/a/b',
  ])('%s: answered as today (the server not found)', (path) => {
    expect(fallbackLeaves(path, pages, served)).toBe('today');
  });

  it.each(['/docs/a', '/Docs/a', '/pricing'])('%s: another page answers it', (path) => {
    expect(fallbackLeaves(path, pages, served)).toBe('taken');
  });

  it.each(['/', '/about', '/es', '/es/about', '/hooks', '/hooks/in/x', '/applied', '/pricing/x'])(
    '%s: the fallback answers it',
    (path) => {
      expect(fallbackLeaves(path, pages, served)).toBeNull();
    },
  );

  it('matches a served route by its parameters and wildcards, in any case', () => {
    expect(routeAnswers('/v1/notes/:id', '/v1/notes/abc')).toBe(true);
    expect(routeAnswers('/v1/notes/:id', '/v1/notes')).toBe(false);
    expect(routeAnswers('/v1/notes/:id', '/v1/notes/a/b')).toBe(false);
    expect(routeAnswers('/files/*', '/FILES/a/b')).toBe(true);
    expect(routeAnswers('/', '/')).toBe(true);
    expect(routeAnswers('/', '/a')).toBe(false);
  });
});

describe('the root and the fallback, served', () => {
  const seen: PageRequest[] = [];
  let answer: (request: PageRequest) => PageAnswer = (request) => ({
    status: 200,
    html: `site ${request.path}`,
  });
  const record = (request: PageRequest) => {
    seen.push(request);
    return answer(request);
  };
  const site = defineExtension({
    key: 'site',
    description: 'Pages at the root and every free path.',
    pages: [
      { path: '/', handler: async (request) => record(request) },
      { path: '/*', handler: async (request) => record(request) },
    ],
  });
  const docs = defineExtension({
    key: 'docs',
    description: 'Docs pages.',
    pages: [{ path: '/docs/*', handler: async () => ({ status: 200, html: 'docs' }) }],
  });
  const hooks = defineModule({
    key: 'hooks',
    description: 'A raw POST route outside the API, and the API itself.',
    plugin: async (fastify) => {
      fastify.post('/hooks/in', async () => ({ ok: true }));
    },
  });
  const grant = { package: '@acme/x', reads: [], hosts: [] };
  let t: TestApp;
  let plain: TestApp;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [hooks, docs, site],
      product: { extensions: { site: grant, docs: grant }, root: 'site' },
    });
    plain = await createTestApp({
      modules: [hooks, docs],
      product: { extensions: { docs: grant } },
    });
  });
  afterAll(async () => {
    await t?.close();
    await plain?.close();
  });
  beforeEach(() => {
    seen.length = 0;
    answer = (request) => ({ status: 200, html: `site ${request.path}` });
  });
  const send = (target: TestApp, method: 'GET' | 'HEAD' | 'POST' | 'PUT', url: string) =>
    target.server.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) });

  it('answers / and a free path with the package, under the page policy', async () => {
    for (const [url, body] of [
      ['/', 'site /'],
      ['/about', 'site /about'],
      ['/es/about?x=1', 'site /es/about'],
    ] as const) {
      const res = await send(t, 'GET', url);
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe(body);
      expect(res.headers['content-security-policy']).toBe(PAGE_POLICY);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    expect(seen.map((r) => r.method)).toEqual(['GET', 'GET', 'GET']);
  });

  it('answers HEAD at the root and on the fallback, with no body', async () => {
    for (const url of ['/', '/about']) {
      const res = await send(t, 'HEAD', url);
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('');
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    }
    expect(seen.map((r) => r.method)).toEqual(['HEAD', 'HEAD']);
  });

  it('sends a not-found answer as the package gives it, kept by nothing', async () => {
    answer = () => ({ status: 404, html: 'gone', headers: { 'cache-control': 'no-store' } });
    const res = await send(t, 'GET', '/nowhere');
    expect(res.statusCode).toBe(404);
    expect(res.body).toBe('gone');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it.each(['/v1/nope', '/V1/nope', '/app', '/admin/x', '/health/x', '/hooks/in', '/HOOKS/in'])(
    'never answers %s: the same not found as a product without it',
    async (url) => {
      const [res, before] = [await send(t, 'GET', url), await send(plain, 'GET', url)];
      expect(seen).toEqual([]);
      expect(res.statusCode).toBe(before.statusCode);
      expect(res.json().code).toBe(before.json().code);
    },
  );

  it.each([
    ['POST', '/about'],
    ['POST', '/'],
    ['PUT', '/about'],
  ] as const)('never answers %s %s: not found, as before', async (method, url) => {
    const [res, before] = [await send(t, method, url), await send(plain, method, url)];
    expect(seen).toEqual([]);
    expect(res.statusCode).toBe(404);
    expect(before.statusCode).toBe(404);
    expect(res.json().code).toBe('not_found');
  });

  it('leaves a path another route or page answers to it', async () => {
    expect((await send(t, 'POST', '/hooks/in')).json()).toEqual({ ok: true });
    expect((await send(t, 'GET', '/docs/a')).body).toBe('docs');
    // Written another way (Caddy matches any case), it reaches the fallback: the door's not found.
    const odd = await send(t, 'GET', '/Docs/a');
    expect(odd.statusCode).toBe(404);
    expect(odd.body).toContain('Not found');
    expect(seen).toEqual([]);
  });

  it('fails at start when a second package claims the root', async () => {
    const shop = defineModule({
      key: 'shop',
      description: 'Another root.',
      pages: [{ path: '/', handler }],
    });
    await expect(
      createTestApp({
        modules: [site, shop],
        product: { extensions: { site: grant }, root: 'site' },
      }),
    ).rejects.toThrow('shop: the page path "/" is claimed by site too');
  });

  it('fails at start without the root setting', async () => {
    await expect(
      createTestApp({ modules: [site], product: { extensions: { site: grant } } }),
    ).rejects.toThrow(`needs root: 'site'`);
  });

  it('mounts the fallback last, after routes a plugin adds later', async () => {
    const fastify = Fastify();
    const door = pageDoor(fastify, [site]);
    door.mount();
    fastify.register(async (child) => {
      child.get('/late', async () => 'late');
    });
    await fastify.ready();
    expect((await fastify.inject({ method: 'GET', url: '/late' })).body).toBe('late');
    await fastify.close();
  });
});
