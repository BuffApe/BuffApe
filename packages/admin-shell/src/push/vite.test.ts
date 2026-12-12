// The console's Vite plugin serves BuffCore's service worker and manifest; a product copies neither.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminConsole, MANIFEST, productRoot, SERVICE_WORKER } from '../../vite.js';
import { SERVICE_WORKER_SCOPE } from './platform.ts';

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
      id: '/',
      name: 'Made-up admin',
      short_name: 'Made-up admin',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    });
  });

  it("starts the home-screen app at /app when a package answers the product's root", () => {
    const root = mkdtempSync(join(tmpdir(), 'manifest-'));
    try {
      const config = `// root: 'commented'\nexport default defineProduct({\n  name: 'demo',\n  auth: { root: 'nested' },\n  root: 'site',\n});\n`;
      writeFileSync(join(root, 'buffcore.config.ts'), config);
      mkdirSync(join(root, 'apps', 'admin'), { recursive: true });
      const hooks = plugin() as Hooks & { configResolved: (c: object) => void };
      hooks.configResolved({ root: join(root, 'apps', 'admin'), base: '/' });
      const emitFile = vi.fn();
      hooks.generateBundle.call({ emitFile });
      const manifest = emitFile.mock.calls.find(([f]) => f.fileName === 'manifest.webmanifest');
      // The console's paths sit beside the site's: the app's scope and id stay `/`.
      expect(JSON.parse(manifest?.[0].source)).toMatchObject({
        id: '/',
        start_url: '/app',
        scope: '/',
      });
      // The service worker's file and its push scope stay at the root, among the console's
      // paths (CONSOLE_PAGE_PARTS in @buffcore/server), not under the site's.
      expect([SERVICE_WORKER, SERVICE_WORKER_SCOPE]).toEqual([
        '/firebase-messaging-sw.js',
        '/firebase-cloud-messaging-push-scope',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reads the product's root from its config's own settings only", () => {
    expect(productRoot("export default { name: 'a', root: 'site' };")).toBe('site');
    expect(productRoot('export default defineProduct({\n  root: "site",\n});')).toBe('site');
    expect(productRoot("export default {\n  // root: 'site',\n};")).toBeUndefined();
    expect(productRoot("export default { auth: { root: 'site' } };")).toBeUndefined();
    expect(productRoot("export default { name: 'root: \\'site\\'' };")).toBeUndefined();
    expect(productRoot("export default { /* root: 'x' */ myroot: 'site' };")).toBeUndefined();
    expect(productRoot('export default { root: chooseRoot() };')).toBeUndefined();
    // Quoted keys, and a const the default export names.
    expect(productRoot("export default { 'root': 'site' };")).toBe('site');
    expect(productRoot('export default defineProduct({ "root": \'site\' });')).toBe('site');
    const named = "const product = defineProduct({ root: 'site' });\nexport default product;\n";
    expect(productRoot(named)).toBe('site');
    // Nothing before the default export is mistaken for it.
    const before = [
      "const other = { root: 'shop' };",
      "type Shape = { root: 'shop' };",
      "export default defineProduct({ name: 'a' });",
    ].join('\n');
    expect(productRoot(before)).toBeUndefined();
    expect(productRoot("const x = { root: 'shop' };\nexport default { root: 'site' };")).toBe(
      'site',
    );
    expect(productRoot('const s = \'export default { root: "x" }\';')).toBeUndefined();
    expect(
      productRoot("export default { list: [{ root: 'x' }], fn: f({ root: 'y' }) };"),
    ).toBeUndefined();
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
