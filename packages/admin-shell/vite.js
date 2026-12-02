// `@buffcore/admin-shell/vite`: what the admin console needs from its Vite app. Plain JavaScript, so
// Node loads it in a product's vite.config.ts from node_modules.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// import.meta.url, which Vite keeps when it bundles a config that imports this file.
const here = dirname(fileURLToPath(import.meta.url));

export const SERVICE_WORKER = '/firebase-messaging-sw.js';
export const MANIFEST = '/manifest.webmanifest';
/** The element of the console's page that lists the design system's font files. */
export const FONT_LIST = 'buffcore-fonts';

const FONT_TYPES = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
const fontType = (/** @type {string} */ file) =>
  FONT_TYPES[/** @type {keyof typeof FONT_TYPES} */ (file.split('.').pop()?.toLowerCase() ?? '')];

/**
 * The design system's font files (`design/fonts/` beside the product's `buffcore.config.ts`, the
 * nearest one up from the console's folder, inside its repository), read each time: none when
 * the folder is missing.
 *
 * @param {string} from The console's folder.
 * @returns {string[]}
 */
export function designFontFiles(from) {
  let dir = resolve(from);
  while (!existsSync(join(dir, 'buffcore.config.ts'))) {
    if (dirname(dir) === dir || existsSync(join(dir, '.git'))) return [];
    dir = dirname(dir);
  }
  const fonts = join(dir, 'design', 'fonts');
  try {
    return readdirSync(fonts, { withFileTypes: true })
      .filter((entry) => entry.isFile() && fontType(entry.name))
      .map((entry) => join(fonts, entry.name))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Serves BuffCore's files at the console's root, in development and in the build, so a product
 * copies none of them: Firebase's service worker for pages on this device, and a web app manifest,
 * so the console added to a phone's home screen opens as an app (iOS gives push only to those).
 *
 * @param {{ name: string }} options The name under the icon on the home screen.
 */
export function adminConsole({ name }) {
  // Where the console's files are served from, once Vite has read its config.
  let root = process.cwd();
  let base = '/';
  const fontPath = (/** @type {string} */ file) => `_fonts/${encodeURIComponent(basename(file))}`;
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
    /** @param {{ root: string, base: string }} config */
    configResolved(config) {
      root = config.root;
      base = config.base;
    },
    /** @param {{ middlewares: { use: (handler: (req: { url?: string }, res: import('node:http').ServerResponse, next: () => void) => void) => void } }} server */
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://console').pathname;
        // The design system's fonts, by name: only the files listed, never a path.
        const font = path.startsWith(`${base}_fonts/`)
          ? designFontFiles(root).find((file) => `${base}${fontPath(file)}` === path)
          : undefined;
        if (font) {
          res.setHeader('Content-Type', fontType(font) ?? 'application/octet-stream');
          res.end(readFileSync(font));
          return;
        }
        const file = files[path];
        if (!file) return next();
        res.setHeader('Content-Type', file.type);
        res.end(file.source);
      });
    },
    /** @this {{ emitFile: (file: { type: 'asset'; fileName: string; source: string | Uint8Array }) => void }} */
    generateBundle() {
      for (const [path, file] of Object.entries(files))
        this.emitFile({ type: 'asset', fileName: path.slice(1), source: file.source });
      for (const font of designFontFiles(root))
        this.emitFile({
          type: 'asset',
          fileName: decodeURIComponent(fontPath(font)),
          source: readFileSync(font),
        });
    },
    /**
     * The manifest's link, and the design system's font files for the console to match to its
     * theme's families (`designFontCss`): a list the page reads, never runs.
     */
    transformIndexHtml() {
      const fonts = designFontFiles(root).map((font) => `${base}${fontPath(font)}`);
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: MANIFEST }, injectTo: 'head' },
        ...(fonts.length
          ? [
              {
                tag: 'script',
                attrs: { type: 'application/json', id: FONT_LIST },
                children: JSON.stringify(fonts).replaceAll('<', '\\u003c'),
                injectTo: 'head',
              },
            ]
          : []),
      ];
    },
  };
}
