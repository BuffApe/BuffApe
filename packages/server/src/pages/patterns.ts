// The page door's paths: which patterns a package may declare, and how a request's path is
// normalized and matched. Pure, so `ape server setup` and `ape dev` read the same list the API
// mounts (`pagePatterns`).
import { OAUTH_CONSENT_PATH } from '@buffcore/contracts/connect';
import { CONSOLE_HOME_AT_ROOT } from '@buffcore/contracts/content';
import type { ModuleManifest } from '../module.ts';
import { type PageApp, pagesOf } from './types.ts';

/** `/a/b` or `/a/*`: lowercase parts that start with a letter or digit, `*` only as the last. */
const PATTERN = /^(\/[a-z0-9][a-z0-9._~-]*)+(\/\*)?$/;

/** The first part of a path (`/oauth/consent` is `oauth`). */
const firstPart = (path: string) => path.split('/')[1] ?? '';

/** First parts the API answers: its routes, health, MCP and its discovery, the development tools. */
export const API_PAGE_PARTS: readonly string[] = ['v1', 'health', 'mcp', '.well-known', 'dev'];

/**
 * First parts the admin console answers at the product's address: the OAuth consent screen, its
 * settings and built files, its own screens (BuffCore's sections, `/your-sign-in`, extensions'
 * `/ext/…`), and `/app`, where it opens when a package answers the root (`ROOT_PAGE`).
 */
export const CONSOLE_PAGE_PARTS: readonly string[] = [
  firstPart(OAUTH_CONSENT_PATH),
  'console.json',
  'index.html',
  'assets',
  '_expo',
  '_fonts',
  'firebase-messaging-sw.js',
  'firebase-cloud-messaging-push-scope',
  'manifest.webmanifest',
  'favicon.ico',
  'admin',
  'ai',
  'analytics',
  firstPart(CONSOLE_HOME_AT_ROOT),
  'assistant',
  'automation',
  'content',
  'ext',
  'inbox',
  'operations',
  'overview',
  'people',
  'rights',
  'settings',
  'your-sign-in',
];

/**
 * First parts that belong to something else at the product's address: the API's
 * (`API_PAGE_PARTS`) and the admin console's (`CONSOLE_PAGE_PARTS`). A page under any of them is
 * refused, and the fallback never answers one. A test reads the admin console's source and fails
 * when one of its top-level paths is missing here; a product's own admin screens are checked by
 * `ape server setup` and `ape dev` (`checkServed` with the screens' paths).
 */
export const RESERVED_PAGE_PARTS: readonly string[] = [...API_PAGE_PARTS, ...CONSOLE_PAGE_PARTS];

/** The product's root, which one package may answer (with the product's `root` setting naming it). */
export const ROOT_PAGE = '/';
/** Every path nothing else answers (no route, no other page, nothing reserved): the same package's. */
export const FALLBACK_PAGE = '/*';
const ROOT_PATHS: readonly string[] = [ROOT_PAGE, FALLBACK_PAGE];
/** Whether a page pattern is the root or the fallback. */
export const isRootPage = (path: string) => ROOT_PATHS.includes(path);

/** A path's fixed parts, and whether it goes on to anything below them (`*`, `:param`). */
interface Shape {
  parts: string[];
  open: boolean;
}

/**
 * The shape of a page pattern or of a route the server serves (`/v1/notes/:id` is open), in lower
 * case: Caddy matches paths whatever their case, so `/Reports` and `/reports` clash.
 */
export function shapeOf(path: string): Shape {
  const parts: string[] = [];
  for (const part of path.toLowerCase().split('/').filter(Boolean)) {
    if (part.includes('*') || part.includes(':')) return { parts, open: true };
    parts.push(part);
  }
  return { parts, open: false };
}

/** Whether two paths could answer the same request. A prefix and its own exact path overlap. */
export function overlaps(a: Shape, b: Shape): boolean {
  const n = Math.min(a.parts.length, b.parts.length);
  for (let i = 0; i < n; i++) if (a.parts[i] !== b.parts[i]) return false;
  if (a.parts.length === b.parts.length) return true;
  return (a.parts.length < b.parts.length ? a : b).open;
}

/** One declared page: its pattern and the package that answers it. */
export interface PagePattern {
  path: string;
  module: string;
}

/**
 * Every page the packages declare, checked: a well-formed pattern, under nothing reserved, and
 * claimed by one package only (one package may declare overlapping paths, `/docs`, `/docs/*`
 * and `/docs/api/*`, and the most specific answers; never one path twice). The root (`/`) and
 * the fallback (`/*`) are one package's only, the one the product's `root` setting names (checked
 * when `app` is given). Pages declared as a function are resolved with `app`. Throws, naming the
 * package and the path, so the app doesn't start.
 */
export function pagePatterns(
  modules: readonly Pick<ModuleManifest, 'key' | 'pages'>[],
  app?: PageApp,
) {
  const found: PagePattern[] = [];
  for (const m of modules) {
    for (const { path } of pagesOf(m.pages, app)) {
      const refuse = (why: string) => {
        throw new Error(`${m.key}: the page path "${path}" ${why}.`);
      };
      if (isRootPage(path)) {
        const other = found.find((p) => isRootPage(p.path) && p.module !== m.key);
        if (other) refuse(`is claimed by ${other.module} too: one package answers the root`);
        if (found.some((p) => p.path === path)) refuse('is declared twice');
        if (app && app.product.root !== m.key) {
          refuse(`needs root: '${m.key}' in buffcore.config.ts (ape add writes it)`);
        }
        found.push({ path, module: m.key });
        continue;
      }
      if (typeof path !== 'string' || !PATTERN.test(path)) {
        refuse('is not an exact path or a prefix ending in /* (lowercase parts, no ".." or "//")');
      }
      const shape = shapeOf(path);
      const first = shape.parts[0] ?? '';
      if (RESERVED_PAGE_PARTS.includes(first)) refuse(`is under /${first}, which the product uses`);
      const other = found.find(
        (p) =>
          !isRootPage(p.path) &&
          (p.path === path || (p.module !== m.key && overlaps(shapeOf(p.path), shape))),
      );
      if (other) refuse(`overlaps "${other.path}", which ${other.module} declares`);
      found.push({ path, module: m.key });
    }
  }
  return found;
}

/**
 * Refuse a page that overlaps a path something else answers: by default the routes the server
 * already serves (their URLs); `/x` stands for itself and everything under it when `under` is set
 * (an admin screen's own routes).
 */
export function checkServed(
  pages: readonly PagePattern[],
  served: readonly string[],
  what = 'which the server already serves',
  under = false,
): void {
  for (const page of pages) {
    // The fallback answers only what nothing else does (`fallbackOwner`), so it overlaps nothing.
    if (page.path === FALLBACK_PAGE) continue;
    const url = served.find((u) =>
      overlaps({ ...shapeOf(u), open: under || shapeOf(u).open }, shapeOf(page.path)),
    );
    if (url !== undefined) {
      throw new Error(`${page.module}: the page path "${page.path}" overlaps ${url}, ${what}.`);
    }
  }
}

/**
 * A request's path, normalized: the query dropped, percent-encoding decoded, empty and `.` parts
 * removed and `..` resolved. Null when it can't be read safely: an encoded slash or backslash, a
 * control character, bad encoding, or `..` above the root.
 */
export function normalizePagePath(url: string): string | null {
  const raw = url.split(/[?#]/)[0] ?? '';
  if (!raw.startsWith('/') || /%2f|%5c|\\/i.test(raw)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;
  const parts: string[] = [];
  for (const part of decoded.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  const trailing = parts.length > 0 && /\/\.{0,2}$/.test(decoded);
  return `/${parts.join('/')}${trailing ? '/' : ''}`;
}

/** Whether a normalized path is one a pattern declares: the exact path, or anything under a prefix. */
export function matchesPage(pattern: string, path: string): boolean {
  return pattern.endsWith('/*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern;
}

/**
 * A normalized path as it goes on the wire: each part percent-encoded, `%`, `?` and `#` included,
 * so a redirect to it comes back to the same path. A request is canonical when its path is this.
 */
export function encodePagePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** Whether a route the server serves (`/v1/notes/:id`, `/files/*`) answers `path`, in any case. */
export function routeAnswers(url: string, path: string): boolean {
  const want = url.toLowerCase().split('/').filter(Boolean);
  const got = path.toLowerCase().split('/').filter(Boolean);
  for (const [i, part] of want.entries()) {
    if (part.includes('*')) return true;
    const asked = got[i];
    if (asked === undefined || (!part.startsWith(':') && part !== asked)) return false;
  }
  return want.length === got.length;
}

/**
 * Why the fallback leaves a normalized path alone: `today` when the product answers it otherwise
 * (a reserved first part, or a route the server serves by any method), so the server's own not
 * found answers as before; `taken` when another declared page answers it (a path that reached the
 * fallback only because it was written another way). Null when the fallback answers it.
 */
export function fallbackLeaves(
  path: string,
  pages: readonly PagePattern[],
  served: readonly string[],
): 'today' | 'taken' | null {
  const lower = path.toLowerCase();
  if (RESERVED_PAGE_PARTS.includes(firstPart(lower))) return 'today';
  if (served.some((url) => routeAnswers(url, lower))) return 'today';
  const other = pages.find((p) => !isRootPage(p.path) && matchesPage(p.path, lower));
  return other ? 'taken' : null;
}
