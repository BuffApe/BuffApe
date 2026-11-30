// The console's Vite plugin serves BuffCore's service worker and manifest; a product copies neither.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminConsole, MANIFEST, SERVICE_WORKER } from '../../vite.js';

type Middleware = (
  req: { url?: string },
  res: { setHeader: (k: string, v: string) => void; end: (body: string) => void },
  next: () => void,
) => void;
interface Hooks {
  config: (
    config: { server?: { host?: string | boolean } },
    env: { command: 'serve' | 'build'; isPreview?: boolean },
  ) => unknown;
  configureServer: (server: { middlewares: { use: (m: Middleware) => void } }) => void;
  generateBundle: (this: { emitFile: (f: object) => void }) => void;
  transformIndexHtml: () => unknown;
}

const worker = readFileSync(
  fileURLToPath(import.meta.resolve('../../web/firebase-messaging-sw.js')),
  'utf8',
);
const plugin = () => adminConsole({ name: 'Made-up admin' }) as unknown as Hooks;

afterEach(() => vi.unstubAllEnvs());

function serve(url: string) {
  let middleware: Middleware = () => undefined;
  plugin().configureServer({ middlewares: { use: (m) => (middleware = m) } });
  const res = { headers: {} as Record<string, string>, body: '', next: false };
  middleware(
    { url },
    { setHeader: (k, v) => (res.headers[k] = v), end: (b) => (res.body = b) },
    () => (res.next = true),
  );
  return res;
}

describe('the admin console plugin', () => {
  it.each([
    [undefined, '127.0.0.1'],
    ['http://localhost:4701', '127.0.0.1'],
    ['http://[::1]:4701', '::1'],
  ])('binds development locally for APE_ADMIN_URL=%s', (url, host) => {
    vi.stubEnv('APE_ADMIN_URL', url);
    expect(plugin().config({}, { command: 'serve' })).toEqual({ server: { host } });
  });

  it('leaves explicit Vite hosts, builds and preview alone', () => {
    const { config } = plugin();
    expect(config({ server: { host: 'localhost' } }, { command: 'serve' })).toBeUndefined();
    expect(config({}, { command: 'build' })).toBeUndefined();
    expect(config({}, { command: 'serve', isPreview: true })).toBeUndefined();
  });

  it('serves the service worker at the root in development, whatever its query', () => {
    const res = serve(`${SERVICE_WORKER}?apiKey=made-up&projectId=made-up`);
    expect(res.headers['Content-Type']).toBe('text/javascript');
    expect(res.body).toBe(worker);
    expect(res.body).toContain('firebase.messaging()');
  });

  it('serves a manifest that opens the console as an app from the home screen', () => {
    const res = serve(MANIFEST);
    expect(JSON.parse(res.body)).toEqual({
      name: 'Made-up admin',
      short_name: 'Made-up admin',
      start_url: '/',
      display: 'standalone',
    });
  });

  it('leaves every other path to Vite', () => {
    expect(serve('/src/main.tsx').next).toBe(true);
  });

  it('puts both files at the root of the build and links the manifest', () => {
    const emitFile = vi.fn();
    plugin().generateBundle.call({ emitFile });
    expect(emitFile.mock.calls.map(([f]) => f.fileName)).toEqual([
      'firebase-messaging-sw.js',
      'manifest.webmanifest',
    ]);
    expect(plugin().transformIndexHtml()).toEqual([
      { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' }, injectTo: 'head' },
    ]);
  });
});
