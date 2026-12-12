import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminConsole, DEV_SERVER_PARTS, pageProxy } from '../../vite.js';

type Config = (
  config: { server?: { host?: string } },
  env: { command: 'serve' | 'build'; isPreview?: boolean },
) => { server: Record<string, unknown> } | undefined;
const config = (adminConsole({ name: 'Made-up admin' }) as unknown as { config: Config }).config;
const API = 'http://127.0.0.1:4300';

/** Whether Vite would send a path to the API: a key starting with ^ is a regular expression. */
const sent = (proxy: Record<string, unknown> | undefined, url: string) =>
  Object.keys(proxy ?? {}).some((key) => new RegExp(key).test(url));

afterEach(() => vi.unstubAllEnvs());

describe('the page door in development', () => {
  it('sends exactly the declared page paths to the API', () => {
    const proxy = pageProxy('/docs/*,/pricing,/llms.txt', API);
    expect(proxy).toEqual({
      '^/docs/': { target: API },
      '^/pricing(?:\\?|$)': { target: API },
      '^/llms\\.txt(?:\\?|$)': { target: API },
    });
    for (const url of ['/docs/x', '/docs/', '/pricing', '/pricing?a=1', '/llms.txt']) {
      expect(sent(proxy, url)).toBe(true);
    }
    for (const url of ['/docs', '/docsx', '/pricing/x', '/pricings', '/llmsxtxt', '/', '/admin']) {
      expect(sent(proxy, url)).toBe(false);
    }
  });

  it('proxies nothing without pages, without the API, or for a malformed path', () => {
    expect(pageProxy(undefined, API)).toBeUndefined();
    expect(pageProxy('', API)).toBeUndefined();
    expect(pageProxy('/docs/*', undefined)).toBeUndefined();
    expect(pageProxy('/*,/Docs/*,docs,/a/../b,/(.*)', API)).toBeUndefined();
  });

  it("with a package at the root, sends every path but the console's and its own to the API", () => {
    const proxy = pageProxy('/docs/*', API, 'app,people,console.json,logo.svg');
    expect(Object.keys(proxy ?? {})).toHaveLength(2);
    for (const url of ['/', '/about', '/es/about?x=1', '/docs/x', '/apps', '/console.jsonx']) {
      expect(sent(proxy, url)).toBe(true);
    }
    for (const url of [
      '/app',
      '/APP',
      '/People/a',
      '/Logo.SVG',
      '/app/',
      '/app?x=1',
      '/people/a',
      '/console.json',
      '/logo.svg',
      '/@vite/client',
      '/@fs/C:/x.ts',
      '/src/main.tsx',
      '/node_modules/.vite/deps/react.js',
      '/prototype',
      '/_scene',
    ]) {
      expect(sent(proxy, url)).toBe(false);
    }
    // Without pages of its own, only the root's entry; a malformed part is left out.
    const anyCase = (part: string) =>
      part
        .replaceAll('.', '\\.')
        .replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
    expect(Object.keys(pageProxy(undefined, API, 'app,a b,/x') ?? {})).toEqual([
      `^/(?!(?:${['app', ...DEV_SERVER_PARTS].map(anyCase).join('|')})(?:[/?#]|$))`,
    ]);
    expect(pageProxy(undefined, API, '')).toBeUndefined();
  });

  it("names the console's paths to its development server when ape dev gives them", () => {
    vi.stubEnv('APE_CONSOLE_PATHS', 'app,people');
    vi.stubEnv('APE_API_URL', API);
    vi.stubEnv('APE_ADMIN_URL', 'http://127.0.0.1:4301');
    const server = config({}, { command: 'serve' })?.server as { proxy: Record<string, unknown> };
    expect(sent(server.proxy, '/')).toBe(true);
    expect(sent(server.proxy, '/app')).toBe(false);
  });

  it("adds the proxy to the console's development server, beside its host", () => {
    vi.stubEnv('APE_PAGE_PATHS', '/docs/*');
    vi.stubEnv('APE_API_URL', API);
    vi.stubEnv('APE_ADMIN_URL', 'http://127.0.0.1:4301');
    const proxy = { '^/docs/': { target: API } };
    expect(config({}, { command: 'serve' })).toEqual({ server: { host: '127.0.0.1', proxy } });
    expect(config({ server: { host: 'localhost' } }, { command: 'serve' })).toEqual({
      server: { proxy },
    });
    expect(config({}, { command: 'build' })).toBeUndefined();
  });
});
