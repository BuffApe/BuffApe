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

/** The folder of the nearest `buffcore.config.ts` up from `from`, inside its repository. */
function productFolder(/** @type {string} */ from) {
  let dir = resolve(from);
  while (!existsSync(join(dir, 'buffcore.config.ts'))) {
    if (dirname(dir) === dir || existsSync(join(dir, '.git'))) return undefined;
    dir = dirname(dir);
  }
  return dir;
}

/** The text with its comments blanked and its strings' insides masked, index for index. */
function codeOnly(/** @type {string} */ text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
      const close = text[i + 1] === '/' ? '\n' : '*/';
      const end = text.indexOf(close, i + 2);
      const stop = end < 0 ? text.length : end + close.length - 1;
      out += text.slice(i, stop + 1).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      for (; j < text.length && text[j] !== c; j++) if (text[j] === '\\') j++;
      out += `${c}${'_'.repeat(Math.max(0, Math.min(j, text.length) - i - 1))}${j < text.length ? c : ''}`;
      i = j;
    } else out += c;
  }
  return out.slice(0, text.length);
}

/** Where the object a value starts with begins: `{…}` itself, or a call's `({…})` argument. */
function objectAt(/** @type {string} */ code, /** @type {number} */ from) {
  const found = /^\s*(?:[A-Za-z_$][\w$]*\s*(?:<[^>]*>)?\s*\(\s*)?\{/.exec(code.slice(from));
  return found ? from + found[0].length - 1 : -1;
}

/**
 * The product's `root` (the package answering its root, which `ape add` writes as a plain string
 * among the config's own settings), read from the text of its `buffcore.config.ts`: only the
 * default export's object counts (`export default {…}`, `export default defineProduct({…})`, or a
 * `const` it names), with `root` as a plain or quoted key; comments and strings are skipped.
 *
 * @param {string} text
 * @returns {string | undefined}
 */
export function productRoot(text) {
  const code = codeOnly(text);
  const exported = /\bexport\s+default\s+/.exec(code);
  if (!exported) return undefined;
  let open = objectAt(code, exported.index + exported[0].length);
  const named = /^([A-Za-z_$][\w$]*)\s*(?:;|$|satisfies\b|as\b)/.exec(
    code.slice(exported.index + exported[0].length),
  );
  if (open < 0 && named) {
    const name = named[1]?.replace(/\$/g, '\\$');
    const declared = new RegExp(`\\b(?:const|let|var)\\s+${name}\\s*(?::[^=]*)?=`).exec(code);
    if (declared) open = objectAt(code, declared.index + declared[0].length);
  }
  if (open < 0) return undefined;
  let depth = 0;
  let key = false;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (key && /\S/.test(c ?? '')) {
      key = false;
      const found = /^(?:root|'root'|"root")\s*:\s*(['"])([a-z][a-z0-9-]*)\1/.exec(text.slice(i));
      if (found) return found[2];
    }
    if (c === '{' || c === '[' || c === '(') {
      depth++;
      if (depth === 1) key = true;
    } else if (c === '}' || c === ']' || c === ')') {
      depth--;
      if (depth === 0) return undefined;
    } else if (c === ',' && depth === 1) key = true;
  }
  return undefined;
}

/**
 * Where the console opens (`CONSOLE_HOME_AT_ROOT` in `@buffcore/contracts/content`): `/app` when
 * a package answers the product's root, `/` otherwise.
 *
 * @param {string} from The console's folder.
 */
export function consoleStart(from) {
  const dir = productFolder(from);
  const text = dir ? readFileSync(join(dir, 'buffcore.config.ts'), 'utf8') : '';
  return productRoot(text) ? '/app' : '/';
}

/**
 * The design system's font files (`design/fonts/` beside the product's `buffcore.config.ts`, the
 * nearest one up from the console's folder, inside its repository), read each time: none when
 * the folder is missing.
 *
 * @param {string} from The console's folder.
 * @returns {string[]}
 */
export function designFontFiles(from) {
  const dir = productFolder(from);
  if (!dir) return [];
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

/** The development server's own first parts: Vite's modules and files, and the prototype's pages. */
export const DEV_SERVER_PARTS = [
  '@vite',
  '@fs',
  '@id',
  '@react-refresh',
  '__vite_ping',
  '__open-in-editor',
  'node_modules',
  'src',
  'prototype',
  '_scene',
];

const literal = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A literal matched whatever its letters' case, as Caddy's path matchers do. */
const anyCase = (/** @type {string} */ text) =>
  literal(text).replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);

/**
 * The page door in development: `ape dev` names the pages the product's packages declare
 * (`APE_PAGE_PATHS`, e.g. `/docs/*,/pricing`), and the console's server sends exactly those to
 * the API, as Caddy does in production. When a package answers the root, `ape dev` names the
 * console's first parts too (`APE_CONSOLE_PATHS`, e.g. `app,people,favicon.svg`, its public
 * folder's files among them, the list Caddy gets): those, whatever their case, and the development
 * server's own (`DEV_SERVER_PARTS`) stay here, and every other path, `/` included, goes to the
 * API. Nothing when there is nothing to send.
 *
 * @param {string | undefined} paths
 * @param {string | undefined} api
 * @param {string | undefined} [consolePaths]
 * @returns {Record<string, { target: string }> | undefined}
 */
export function pageProxy(paths, api, consolePaths) {
  const list = (paths ?? '')
    .split(',')
    .filter((p) => /^(\/[a-z0-9][a-z0-9._~-]*)+(\/\*)?$/.test(p));
  const parts = (consolePaths ?? '').split(',').filter((p) => /^[a-z0-9._~-]+$/.test(p));
  if ((!list.length && !parts.length) || !api) return undefined;
  const pages = list.map((p) => [
    p.endsWith('/*') ? `^${literal(p.slice(0, -1))}` : `^${literal(p)}(?:\\?|$)`,
    { target: api },
  ]);
  if (!parts.length) return Object.fromEntries(pages);
  const kept = [...new Set([...parts, ...DEV_SERVER_PARTS])].map(anyCase).join('|');
  return Object.fromEntries([...pages, [`^/(?!(?:${kept})(?:[/?#]|$))`, { target: api }]]);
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
    // The console's paths sit at the root beside the site's pages, so the app's scope is `/`,
    // and its id stays `/` when its start moves to `/app`: the phone keeps the same app.
    [MANIFEST]: {
      type: 'application/manifest+json',
      get source() {
        const start_url = consoleStart(root);
        return JSON.stringify({
          id: '/',
          name,
          short_name: name,
          start_url,
          scope: '/',
          display: 'standalone',
        });
      },
    },
  };
  return {
    name: 'buffape-admin-console',
    /**
     * @param {{ server?: { host?: string | boolean } }} config
     * @param {{ command: 'serve' | 'build', isPreview?: boolean }} env
     */
    config(config, { command, isPreview }) {
      if (command !== 'serve' || isPreview) return;
      const proxy = pageProxy(
        process.env.APE_PAGE_PATHS,
        process.env.APE_API_URL,
        process.env.APE_CONSOLE_PATHS,
      );
      if (config.server?.host !== undefined) return proxy ? { server: { proxy } } : undefined;
      const address = URL.parse(process.env.APE_ADMIN_URL ?? '');
      const host = address?.hostname === '[::1]' ? '::1' : '127.0.0.1';
      return { server: { host, ...(proxy ? { proxy } : {}) } };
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
