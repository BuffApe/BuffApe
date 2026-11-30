// `@buffcore/admin-shell/vite`: what the admin console needs from its Vite app. Plain JavaScript, so
// Node loads it in a product's vite.config.ts from node_modules.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// import.meta.url, which Vite keeps when it bundles a config that imports this file.
const here = dirname(fileURLToPath(import.meta.url));

export const SERVICE_WORKER = '/firebase-messaging-sw.js';
export const MANIFEST = '/manifest.webmanifest';

/**
 * Serves BuffCore's files at the console's root, in development and in the build, so a product
 * copies none of them: Firebase's service worker for pages on this device, and a web app manifest,
 * so the console added to a phone's home screen opens as an app (iOS gives push only to those).
 *
 * @param {{ name: string }} options The name under the icon on the home screen.
 */
export function adminConsole({ name }) {
  const files = {
    [SERVICE_WORKER]: {
      type: 'text/javascript',
      source: readFileSync(join(here, 'web/firebase-messaging-sw.js'), 'utf8'),
    },
    [MANIFEST]: {
      type: 'application/manifest+json',
      source: JSON.stringify({ name, short_name: name, start_url: '/', display: 'standalone' }),
    },
  };
  return {
    name: 'buffape-admin-console',
    /**
     * @param {{ server?: { host?: string | boolean } }} config
     * @param {{ command: 'serve' | 'build', isPreview?: boolean }} env
     */
    config(config, { command, isPreview }) {
      if (command !== 'serve' || isPreview || config.server?.host !== undefined) return;
      const address = URL.parse(process.env.APE_ADMIN_URL ?? '');
      return { server: { host: address?.hostname === '[::1]' ? '::1' : '127.0.0.1' } };
    },
    /** @param {{ middlewares: { use: (handler: (req: { url?: string }, res: import('node:http').ServerResponse, next: () => void) => void) => void } }} server */
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files[new URL(req.url ?? '/', 'http://console').pathname];
        if (!file) return next();
        res.setHeader('Content-Type', file.type);
        res.end(file.source);
      });
    },
    /** @this {{ emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void }} */
    generateBundle() {
      for (const [path, file] of Object.entries(files))
        this.emitFile({ type: 'asset', fileName: path.slice(1), source: file.source });
    },
    transformIndexHtml() {
      return [{ tag: 'link', attrs: { rel: 'manifest', href: MANIFEST }, injectTo: 'head' }];
    },
  };
}
