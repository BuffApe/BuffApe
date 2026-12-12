import { request as httpRequest } from 'node:http';
import { ok, route } from '@buffcore/contracts';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defineExtension } from '../extension-manifest.ts';
import { type Ctx, defineModule, handle } from '../module.ts';
import { createTestApp, type TestApp } from '../testing.ts';
import { PAGE_POLICY } from './answer.ts';
import { pageDoor } from './mount.ts';
import type { PageAnswer, PageRequest } from './types.ts';

const seen: { request: PageRequest; ctx: Ctx }[] = [];
const authenticated: string[] = [];
const reported: { message: string; where: string }[] = [];
let answer: (request: PageRequest) => PageAnswer = () => ({ status: 200, html: '<h1>Docs</h1>' });

const docs = defineExtension({
  key: 'docs',
  description: 'Public documentation pages.',
  pages: [
    {
      path: '/docs/*',
      handler: async (request, ctx) => {
        seen.push({ request, ctx });
        return answer(request);
      },
    },
  ],
});

const hello = route({
  name: 'get_hello',
  method: 'GET',
  path: '/v1/hello',
  access: 'public',
  response: ok,
});
// Signs every request in and sets a session cookie: pages must never reach it.
const signIn = defineModule({
  key: 'signin',
  description: 'A session for every request, for the test.',
  routes: [handle(hello, async () => ({ ok: true }))],
  // A plugin's cookie on every answer, set after the route ran: pages must still send none.
  plugin: async (fastify) => {
    fastify.addHook('onSend', async (_request, reply, payload) => {
      reply.header('set-cookie', 'plugin=1');
      return payload;
    });
  },
  hooks: {
    'server.authenticate': async (request, _app, reply) => {
      authenticated.push(String(request.headers.cookie ?? ''));
      reply?.header('set-cookie', ['session=abc; HttpOnly']);
      return { kind: 'member', id: 'u1', accountIds: ['a1'] };
    },
    'server.onError': async (error, report) => {
      reported.push({ message: (error as Error).message, where: report.where ?? '' });
    },
  },
});

const grant = { docs: { package: '@acme/docs', reads: [], hosts: [] } };

describe('the page door', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [signIn, docs], product: { extensions: grant } });
  });
  afterAll(async () => t?.close());
  beforeEach(() => {
    seen.length = 0;
    authenticated.length = 0;
    reported.length = 0;
    answer = () => ({ status: 200, html: '<h1>Docs</h1>' });
  });
  const get = (url: string, cookie = 'session=abc') =>
    t.server.inject({ method: 'GET', url, headers: { cookie } });

  it('answers a declared path with HTML, nosniff and the page policy', async () => {
    const res = await get('/docs/x?lang=es');
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('<h1>Docs</h1>');
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe(PAGE_POLICY);
    expect(seen[0]?.request).toMatchObject({ method: 'GET', path: '/docs/x', canonical: true });
    expect(seen[0]?.request.query.get('lang')).toBe('es');
    expect(seen[0]?.ctx.extension).toBe('docs');
    expect(seen[0]?.request.ip).toBe('127.0.0.1');
  });

  it('never reads or sets the session: no sign-in, no actor, no cookie', async () => {
    answer = () => ({
      status: 200,
      html: 'x',
      headers: { 'Set-Cookie': 'b=1', 'cache-control': 'max-age=60', 'retry-after': '2' },
    });
    const res = await get('/docs/x');
    expect(authenticated).toEqual([]);
    expect(seen[0]?.ctx.actor).toBeNull();
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('max-age=60');
    expect(res.headers['retry-after']).toBe('2');
    // The same request to the API is signed in: the hook works.
    const api = await get('/v1/hello');
    expect(authenticated).toEqual(['session=abc']);
    expect(api.headers['set-cookie']).toBeDefined();
  });

  it('answers HEAD with the same headers as GET and no body', async () => {
    const [head, full] = [
      await t.server.inject({ method: 'HEAD', url: '/docs/x' }),
      await get('/docs/x'),
    ];
    expect(head.statusCode).toBe(200);
    expect(head.body).toBe('');
    const {
      date: _a,
      'x-request-id': _b,
      'x-ratelimit-remaining': _e,
      ...headHeaders
    } = head.headers;
    const {
      date: _c,
      'x-request-id': _d,
      'x-ratelimit-remaining': _f,
      ...getHeaders
    } = full.headers;
    expect(headHeaders).toEqual(getHeaders);
    expect(seen.map((s) => s.request.method)).toEqual(['HEAD', 'GET']);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'refuses %s with 405, never reaching the handler',
    async (method) => {
      const res = await t.server.inject({
        method,
        url: '/docs/x',
        payload: {},
      });
      expect(res.statusCode).toBe(405);
      expect(res.headers.allow).toBe('GET, HEAD');
      expect(seen).toEqual([]);
      expect(authenticated).toEqual([]);
    },
  );

  it('leaves OPTIONS to the CORS preflight, never to the handler', async () => {
    const res = await t.server.inject({ method: 'OPTIONS', url: '/docs/x' });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(seen).toEqual([]);
  });

  it.each(['/blog/x', '/docs', '/docsx/a', '/v1/nope', '/'])(
    'never reaches a handler for an undeclared path (%s)',
    async (url) => {
      expect((await get(url)).statusCode).toBe(404);
      expect(seen).toEqual([]);
    },
  );

  it.each([
    '/docs/../blog/x',
    '/docs/%2e%2e/blog/x',
    '/docs/a%2fb',
    '/docs/%2e%2e/%2e%2e/x',
    '/docs/%00',
  ])("doesn't let %s escape the pattern", async (url) => {
    const res = await get(url);
    expect(res.statusCode).toBe(404);
    expect(seen).toEqual([]);
  });

  it('matches the normalized path, telling the handler when the request differs', async () => {
    await get('/docs//a/./b/../c');
    expect(seen[0]?.request).toMatchObject({ path: '/docs/a/c', canonical: false });
  });

  it('answers 500 with no stack or internal text when a handler throws', async () => {
    answer = () => {
      throw new Error('secret table content_items is broken at /srv/app/x.ts:12');
    };
    const res = await get('/docs/x');
    expect(res.statusCode).toBe(500);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['content-security-policy']).toBe(PAGE_POLICY);
    expect(res.body).not.toMatch(/secret|content_items|srv|\.ts|Error|at /);
  });

  it.each(['/.//evil.example', '/..//evil.example', '/docs/./x', '/docs/../x'])(
    'refuses a redirect with a dot part (%s) as the plain 500',
    async (next) => {
      answer = (request) => ({ redirect: request.query.get('next') ?? '/' });
      const res = await get(`/docs/x?next=${encodeURIComponent(next)}`);
      expect(res.statusCode).toBe(500);
      expect(res.headers.location).toBeUndefined();
    },
  );

  it('keeps the whole query, splitting the URL at its first ? only', async () => {
    await get('/docs/x?a=1?b=2');
    expect(seen[0]?.request.query.get('a')).toBe('1?b=2');
    expect(seen[0]?.request).toMatchObject({ path: '/docs/x', canonical: true });
  });

  it('redirects within the site only; a bad answer is a 500', async () => {
    answer = () => ({ redirect: '/docs/y', status: 301 });
    const moved = await get('/docs/x');
    expect([moved.statusCode, moved.headers.location]).toEqual([301, '/docs/y']);
    for (const bad of [
      { redirect: '//other.example/x' },
      { redirect: 'https://other.example/' },
      { redirect: '/\\other.example' },
      { status: 302, html: '' },
      { status: 99, html: '' },
    ] as PageAnswer[]) {
      answer = () => bad;
      const res = await get('/docs/x');
      expect(res.statusCode).toBe(500);
      expect(res.headers.location).toBeUndefined();
    }
  });
  it('reports a failing handler as the API reports errors', async () => {
    answer = () => {
      throw new Error('broken at /srv/app/x.ts');
    };
    expect((await get('/docs/x')).statusCode).toBe(500);
    expect(reported).toEqual([{ message: 'broken at /srv/app/x.ts', where: 'GET /docs/*' }]);
  });

  it.each([
    ['/docs//%E6%96%87', '/docs/%E6%96%87'],
    ['/docs//caf%C3%A9', '/docs/caf%C3%A9'],
    ['/docs//a%20b', '/docs/a%20b'],
    ['/docs//x%3Fy', '/docs/x%3Fy'],
    ['/docs//100%25', '/docs/100%25'],
    ['/docs//a%23b', '/docs/a%23b'],
  ])('redirects %s to its canonical path, percent-encoded (%s)', async (url, target) => {
    answer = (request) =>
      request.canonical
        ? { status: 200, html: `here ${request.path}` }
        : { redirect: request.path, status: 301 };
    const res = await get(url);
    expect([res.statusCode, res.headers.location]).toEqual([301, target]);
    expect(seen[0]?.request.path).toBe(decodeURIComponent(target));
    // The Location comes back to the same page, now canonical: no second redirect.
    const back = await get(String(res.headers.location));
    expect([back.statusCode, back.body]).toEqual([200, `here ${decodeURIComponent(target)}`]);
  });

  it('answers a header value the handler got wrong with the plain 500', async () => {
    const values: Record<string, string>[] = [
      { 'cache-control': ['a', 'b'].join(String.fromCharCode(10)) },
      { 'cache-control': `caf${String.fromCharCode(0xe9)}${String.fromCharCode(0x6587)}` },
      { 'bad name': 'x' },
    ];
    for (const headers of values) {
      answer = () => ({ status: 200, html: 'x', headers });
      const res = await get('/docs/x');
      expect(res.statusCode).toBe(500);
      expect(res.headers['cache-control']).toBeUndefined();
    }
  });

  it("keeps frame-ancestors, base-uri and object-src 'none' whatever policy a handler sets", async () => {
    answer = () => ({
      status: 200,
      html: 'x',
      headers: {
        'content-security-policy':
          "default-src *; script-src 'self' https://search.example; frame-ancestors *; BASE-URI *; object-src *",
      },
    });
    const policy = String((await get('/docs/x')).headers['content-security-policy']);
    expect(policy).toBe(
      "default-src *; script-src 'self' https://search.example; img-src 'self' data:; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
  });

  it.each([
    'frame-ancestors https://other.example',
    'base-uri https://other.example',
    'object-src https://other.example',
  ])('never lets a handler override a forced directive (%s)', async (directive) => {
    answer = () => ({ status: 200, html: 'x', headers: { 'content-security-policy': directive } });
    const policy = String((await get('/docs/x')).headers['content-security-policy']);
    expect(policy).not.toContain('other.example');
    expect(policy).toContain(`${directive.split(' ')[0]} 'none'`);
  });

  it('merges a handler policy directive by directive onto the default', async () => {
    answer = () => ({
      status: 200,
      html: 'x',
      headers: { 'content-security-policy': 'img-src https://cdn.example' },
    });
    const policy = String((await get('/docs/x')).headers['content-security-policy']);
    expect(policy).toBe(PAGE_POLICY.replace("img-src 'self' data:", 'img-src https://cdn.example'));
    expect(policy).toContain("default-src 'self'; script-src 'self'");
  });

  it.each(["default-src 'self', frame-ancestors *", ', base-uri *', ', object-src *'])(
    'refuses a policy with a comma, which would start a second policy (%s)',
    async (given) => {
      answer = () => ({ status: 200, html: 'x', headers: { 'content-security-policy': given } });
      const res = await get('/docs/x');
      expect(res.statusCode).toBe(500);
      expect(res.headers['content-security-policy']).toBe(PAGE_POLICY);
      expect(reported).toEqual([{ message: 'page policy refused', where: 'GET /docs/*' }]);
    },
  );

  it('never sends a cookie a plugin set, on a page or a 405', async () => {
    const res = await get('/docs/x');
    const refused = await t.server.inject({ method: 'POST', url: '/docs/x', payload: {} });
    expect([res.statusCode, refused.statusCode]).toEqual([200, 405]);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(refused.headers['set-cookie']).toBeUndefined();
    // The same plugin's cookie reaches an API answer: the strip is the page door's.
    expect((await get('/v1/hello')).headers['set-cookie']).toContain('plugin=1');
  });

  it('answers a sitemap, feed or text type with charset and nosniff, and refuses any other', async () => {
    answer = () => ({ status: 200, html: '<urlset/>', type: 'application/xml' });
    const xml = await get('/docs/sitemap.xml');
    expect(xml.headers['content-type']).toBe('application/xml; charset=utf-8');
    expect(xml.headers['x-content-type-options']).toBe('nosniff');
    answer = () => ({ status: 200, html: 'void 0;', type: 'text/javascript' });
    const script = await get('/docs/search.js');
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    // A script only at a path ending in `.js`.
    expect((await get('/docs/search')).statusCode).toBe(500);
    answer = () => ({ status: 200, html: '# Install\n', type: 'text/markdown' });
    const md = await get('/docs/install.md');
    expect(md.headers['content-type']).toBe('text/markdown; charset=utf-8');
    // Markdown only at a path ending in `.md`.
    expect((await get('/docs/install')).statusCode).toBe(500);
    answer = () => ({ status: 200, html: '<rss/>', type: 'application/rss+xml' });
    const rss = await get('/docs/rss.xml');
    expect(rss.headers['content-type']).toBe('application/rss+xml; charset=utf-8');
    // An RSS feed only at a path ending in `.xml`: never an HTML-looking path a browser renders.
    expect((await get('/docs/rss')).statusCode).toBe(500);
    expect((await get('/docs/feed.html')).statusCode).toBe(500);
    answer = () =>
      ({ status: 200, html: '<svg/>', type: 'image/svg+xml' }) as unknown as PageAnswer;
    const svg = await get('/docs/x.svg');
    expect([svg.statusCode, svg.headers['content-type']]).toEqual([
      500,
      'text/html; charset=utf-8',
    ]);
  });

  it('answers a raster picture as stored, with nosniff and a policy that runs nothing', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    answer = () => ({
      status: 200,
      file: bytes,
      type: 'image/png',
      headers: { 'cache-control': 'public, max-age=60', 'set-cookie': 'x=1', link: '</a>' },
    });
    const png = await get('/docs/a.png');
    expect(png.statusCode).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect(png.headers['x-content-type-options']).toBe('nosniff');
    expect(png.headers['content-security-policy']).toBe(
      "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
    expect(png.headers['cache-control']).toBe('public, max-age=60');
    expect([png.headers['set-cookie'], png.headers.link]).toEqual([undefined, undefined]);
    expect(new Uint8Array(png.rawPayload)).toEqual(bytes);

    answer = () => ({
      status: 200,
      file: new ReadableStream({
        start(c) {
          c.enqueue(bytes);
          c.close();
        },
      }),
      type: 'image/webp',
    });
    const streamed = await get('/docs/a.webp');
    expect([streamed.headers['content-type'], streamed.rawPayload.length]).toEqual([
      'image/webp',
      4,
    ]);

    answer = () => ({ status: 200, file: bytes, type: 'image/svg+xml' }) as unknown as PageAnswer;
    expect((await get('/docs/a.svg')).statusCode).toBe(500);
  });

  it('never lets a raw path escape the pattern over real HTTP', async () => {
    answer = (request) => ({ status: 200, html: `page ${request.path}` });
    const address = await t.server.listen({ port: 0, host: '127.0.0.1' });
    const raw = (path: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        // `path` goes on the wire as written: no client resolves its dots.
        const req = httpRequest(`${address}/`, { path, method: 'GET' }, (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on('error', reject).end();
      });
    expect(await raw('/docs/x')).toEqual({ status: 200, body: 'page /docs/x' });
    for (const path of ['/docs/../v1/hello', '/docs/%2e%2e/v1/hello', '/docs/x/../../v1/hello']) {
      const res = await raw(path);
      expect(res.status).toBe(404);
      expect(res.body).not.toContain('page');
    }
    expect(seen.map((s) => s.request.path)).toEqual(['/docs/x']);
  });
});

describe('the page door at start', () => {
  const page = (key: string, path: string) =>
    defineModule({
      key,
      description: 'Pages.',
      pages: [{ path, handler: async () => ({ status: 200, html: '' }) }],
    });

  it('refuses a page under the API when the app starts', async () => {
    await expect(createTestApp({ modules: [page('docs', '/v1/*')] })).rejects.toThrow(
      'docs: the page path "/v1/*" is under /v1, which the product uses.',
    );
  });

  it('serves pages declared as a function of the app, a root beside its prefix', async () => {
    const localized = defineModule({
      key: 'guides',
      description: 'Pages in each of the product languages.',
      pages: (app) => [
        { path: '/guides', handler: async () => ({ status: 200, html: 'root' }) },
        ...app.product.locales.map((l, i) => ({
          path: i ? `/${l}/guides/*` : '/guides/*',
          handler: async (request: PageRequest) => ({ status: 200, html: request.path }),
        })),
      ],
    });
    const t = await createTestApp({ modules: [localized], product: { locales: ['en', 'es'] } });
    try {
      expect((await t.server.inject({ method: 'GET', url: '/guides' })).body).toBe('root');
      expect((await t.server.inject({ method: 'GET', url: '/guides/a' })).body).toBe('/guides/a');
      expect((await t.server.inject({ method: 'GET', url: '/es/guides/a' })).body).toBe(
        '/es/guides/a',
      );
      expect((await t.server.inject({ method: 'GET', url: '/fr/guides/a' })).statusCode).toBe(404);
    } finally {
      await t.close();
    }
  });

  it('resolves pages declared as a function once, and mounts exactly the list it checked', async () => {
    let calls = 0;
    const shifting = defineModule({
      key: 'shifting',
      description: 'A different answer on each call.',
      pages: () => {
        calls++;
        const path = calls === 1 ? '/first/*' : '/v1/*';
        return [{ path, handler: async () => ({ status: 200, html: `call ${calls}` }) }];
      },
    });
    const t = await createTestApp({ modules: [shifting] });
    try {
      expect(calls).toBe(1);
      expect((await t.server.inject({ method: 'GET', url: '/first/a' })).body).toBe('call 1');
      expect((await t.server.inject({ method: 'GET', url: '/v1/a' })).statusCode).toBe(404);
    } finally {
      await t.close();
    }
  });

  it('answers overlapping paths of one package with the most specific', async () => {
    const answer = (html: string) => async () => ({ status: 200, html });
    const nested = defineModule({
      key: 'nested',
      description: 'Overlapping paths in one package.',
      pages: [
        { path: '/docs/*', handler: answer('any') },
        { path: '/docs/api/*', handler: answer('api') },
        { path: '/docs/api/x', handler: answer('exact') },
        { path: '/docs', handler: answer('root') },
      ],
    });
    const t = await createTestApp({ modules: [nested] });
    try {
      const body = async (url: string) => (await t.server.inject({ method: 'GET', url })).body;
      expect(await body('/docs')).toBe('root');
      expect(await body('/docs/a')).toBe('any');
      expect(await body('/docs/api/y')).toBe('api');
      expect(await body('/docs/api/x')).toBe('exact');
      expect(await body('/docs/api/x/z')).toBe('api');
    } finally {
      await t.close();
    }
  });

  it('refuses two packages claiming the same pattern', () => {
    expect(() => pageDoor(Fastify(), [page('docs', '/docs/*'), page('blog', '/docs/*')])).toThrow(
      'blog: the page path "/docs/*" overlaps "/docs/*", which docs declares.',
    );
  });

  it('refuses a page over a path the server already serves', async () => {
    const fastify = Fastify();
    const door = pageDoor(fastify, [page('docs', '/hooks/*')]);
    fastify.get('/hooks/:id', async () => 'raw');
    expect(() => door.mount()).toThrow(
      'docs: the page path "/hooks/*" overlaps /hooks/:id, which the server already serves.',
    );
    const other = Fastify();
    const exact = pageDoor(other, [page('docs', '/pricing')]);
    other.get('/pricing', async () => 'raw');
    expect(() => exact.mount()).toThrow(/already serves/);
  });

  it('refuses, when the server is ready, a page over a route a plugin added later', async () => {
    const fastify = Fastify();
    const door = pageDoor(fastify, [page('docs', '/hooks/*')]);
    door.mount();
    fastify.register(async (child) => {
      child.get('/hooks/:id', async () => 'raw');
    });
    await expect(fastify.ready()).rejects.toThrow(/overlaps \/hooks\/:id/);
  });
});
