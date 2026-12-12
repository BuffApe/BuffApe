// The studio's Content routes (CT14): every read and draft runs in a real, fresh child
// (`content-child.ts`) that opens the product, does the job, closes it and exits, so a block's
// newer code on disk is what the next read shows. The child opens a fake product here
// (`test/content-opener.ts`) in place of the CLI's `openApp`. Also: none without publish, a failed
// or stuck open, development only, and a draft from a template opening the console's editor.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { type ContentDeps, contentRoutes } from './commands/ui/content-routes.ts';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';

const opener = fileURLToPath(new URL('./test/content-opener.ts', import.meta.url));
const folders: string[] = [];
afterEach(() => {
  for (const dir of folders.splice(0))
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** A product folder: its fake app and its one block's code, at `version`. */
function product(fake: object, version = 1) {
  const root = mkdtempSync(join(tmpdir(), 'ape-ct14-content-'));
  folders.push(root);
  writeFileSync(join(root, 'fake.json'), JSON.stringify(fake));
  writeFileSync(join(root, 'block.mjs'), `export const version = ${version};\n`);
  return root;
}

const opened = (root: string) => readFileSync(join(root, 'opened.log'), 'utf8').trim().split('\n');

const call = (routes: UiRoute[], method: string, path: string, body: unknown = {}) => {
  const route = routes.find((r) => r.method === method && r.path === path) as UiRoute;
  return route.handle({ body: async () => body, req: { url: path } } as unknown as UiRequest);
};

/** Development, on main, through the test's opener. */
const routesFor = (root: string, deps: ContentDeps = {}) =>
  contentRoutes(root, {
    env: () => ({ APE_ENV: 'development' }),
    branch: async () => 'main',
    opener,
    ...deps,
  });

const LONG = 60_000;

describe('the Content routes', () => {
  it(
    'reads in a fresh child each time, so a block’s newer code on disk is read',
    async () => {
      const root = product({ publish: true, modules: ['publish', 'docs'] });
      const routes = routesFor(root, { version: (_root, p) => (p === 'docs' ? '1.0.0' : null) });
      expect(await call(routes, 'GET', '/api/content')).toEqual({
        status: 200,
        body: {
          installed: [
            { key: 'docs', version: '1.0.0' },
            { key: 'publish', version: null },
          ],
          available: ['blog', 'site'],
          branch: 'main',
          adminUrl: 'http://127.0.0.1:4301',
          content: { pieces: [{ key: 'docs' }], block: 1 },
        },
      });
      writeFileSync(join(root, 'block.mjs'), 'export const version = 2;\n');
      expect((await call(routes, 'GET', '/api/content')).body).toMatchObject({
        content: { block: 2 },
      });
      // Each child opened the product and closed it (its database and Redis) before exiting.
      expect(opened(root)).toEqual(['open', 'close', 'open', 'close']);
      expect(routes.find((r) => r.path === '/api/content')?.right).toBe('read:runs');
      expect(
        routes.filter((r) => r.method === 'POST').every((r) => r.right === 'build' && r.origin),
      ).toBe(true);
    },
    LONG,
  );

  it(
    'reads no content without publish, and says why an open failed',
    async () => {
      const root = product({ publish: false });
      const routes = routesFor(root, { version: () => null });
      expect((await call(routes, 'GET', '/api/content')).body).toMatchObject({
        installed: [],
        available: ['docs', 'blog', 'site', 'publish'],
        content: null,
      });
      expect(await call(routes, 'POST', '/api/content/draft', { template: 'blog.post' })).toEqual({
        status: 404,
        body: { error: 'no_publish' },
      });
      writeFileSync(join(root, 'fake.json'), JSON.stringify({ fail: 'database down' }));
      expect(await call(routes, 'GET', '/api/content')).toEqual({
        status: 503,
        body: { error: 'unavailable', message: 'database down' },
      });
    },
    LONG,
  );

  it(
    'stops a child that doesn’t answer in time',
    async () => {
      const root = product({ hang: true });
      const routes = routesFor(root, { timeout: 3000 });
      expect(await call(routes, 'GET', '/api/content')).toEqual({
        status: 503,
        body: { error: 'unavailable', message: "The product didn't answer within 3 seconds" },
      });
    },
    LONG,
  );

  it(
    'refuses every route outside development, before opening the product',
    async () => {
      const root = product({ publish: true });
      const unreadable = 'APE_ENV must be one of development, test, production';
      const cases: [ContentDeps['env'], unknown][] = [
        [() => ({ APE_ENV: 'production' }), { status: 403, body: { error: 'development_only' } }],
        [
          () => {
            throw new Error(unreadable);
          },
          { status: 503, body: { error: 'unavailable', message: unreadable } },
        ],
      ];
      for (const [env, refusal] of cases) {
        const routes = routesFor(root, { env });
        for (const [method, path, body] of [
          ['GET', '/api/content', {}],
          ['POST', '/api/content/draft', { template: 'blog.post' }],
        ] as const)
          expect(await call(routes, method, path, body)).toEqual(refusal);
      }
      // Nothing opened: no starter draft is made and no check runs there.
      expect(() => opened(root)).toThrow();
    },
    LONG,
  );

  it(
    'starts a draft from a template and answers the console editor’s address',
    async () => {
      const root = product({ publish: true, modules: ['publish', 'blog'] });
      const routes = routesFor(root);
      expect(await call(routes, 'POST', '/api/content/draft', { template: 'blog.post' })).toEqual({
        status: 200,
        body: {
          itemId: 'item-1',
          path: '/blog/post-draft',
          url: 'http://127.0.0.1:4301/ext/publish?record=item-1',
        },
      });
      expect(await call(routes, 'POST', '/api/content/draft', { template: 'Not a key' })).toEqual({
        status: 400,
        body: { error: 'invalid' },
      });
      expect(await call(routes, 'POST', '/api/content/draft', { template: 'blog.gone' })).toEqual({
        status: 409,
        body: { error: 'draft_failed', message: 'template_unknown' },
      });
      expect(opened(root)).toEqual(['open', 'close', 'open', 'close']);
    },
    LONG,
  );
});
