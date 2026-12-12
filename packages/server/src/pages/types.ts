import type { App } from '../app.ts';
import type { Ctx } from '../module.ts';
import type { PAGE_FILE_TYPES, PAGE_TYPES } from './answer.ts';

/**
 * What a page handler gets: the path after normalizing (`..`, `.` and repeated slashes resolved,
 * percent-encoding decoded), whether the request asked for it in that form, and the query. No
 * headers and no cookies: a page is answered the same for everyone, signed in or not.
 */
export interface PageRequest {
  method: 'GET' | 'HEAD';
  path: string;
  /** False when the request's own path differs from `path` (a handler may redirect to it). */
  canonical: boolean;
  query: URLSearchParams;
  /**
   * The reader's address as the server trusts it (its proxy settings), for a page's own limits
   * (docs search's). Absent when a page is answered outside the door.
   */
  ip?: string;
}

/** A page: its body (HTML unless `type` says otherwise), status and a few headers (`PAGE_HEADERS`). */
export interface PageHtml {
  status: number;
  html: string;
  /** One of `PAGE_TYPES` (a sitemap, a feed, `llms.txt`, Markdown); sent with `charset=utf-8`. */
  type?: (typeof PAGE_TYPES)[number];
  headers?: Readonly<Record<string, string>>;
}

/** A redirect to a path on the same site (`/…`, never another host). 302 unless set. */
export interface PageRedirect {
  redirect: string;
  status?: 301 | 302 | 303 | 307 | 308;
}

/**
 * A picture a page path answers with, sent as it is stored: a raster image only (never SVG, which
 * can script), with `nosniff` and a policy that runs nothing, whatever the handler sets.
 */
export interface PageFile {
  status: 200;
  file: Uint8Array | ReadableStream<Uint8Array>;
  type: (typeof PAGE_FILE_TYPES)[number];
  /** `cache-control`, `etag`, `last-modified` and `vary` only. */
  headers?: Readonly<Record<string, string>>;
}

export type PageAnswer = PageHtml | PageRedirect | PageFile;

/** The handler's context has no actor: pages are signed out (`ctx.actor` is null). */
export type PageHandler = (request: PageRequest, ctx: Ctx) => Promise<PageAnswer>;

/**
 * A public path a package answers with HTML (`pages` on a module or extension). `path` is an
 * exact path (`/pricing`) or a prefix ending in `/*` (`/docs/*`, every path under `/docs/`):
 * lowercase letters, digits and `.`, `_`, `~`, `-` in each part. Only GET and HEAD reach it.
 * One package, the one the product's `root` names, may declare the root (`/`) and the fallback
 * (`/*`): every path nothing else answers (`patterns.ts`).
 */
export interface PageDef {
  path: string;
  handler: PageHandler;
}

/** What pages declared as a function read: the product's settings (its languages, above all). */
export type PageApp = Pick<App, 'product'>;

/**
 * A package's pages: a list, or a function of the app resolved once at start (and by `ape server
 * setup` and `ape dev`), for paths that follow the product's settings (`/<locale>/docs/*`).
 */
export type PageDefs = readonly PageDef[] | ((app: PageApp) => readonly PageDef[]);

/** A package's pages, resolved. A function needs the app; without one it is refused. */
export function pagesOf(pages: PageDefs | undefined, app?: PageApp): readonly PageDef[] {
  if (typeof pages !== 'function') return pages ?? [];
  if (!app) throw new Error('pages declared as a function need the app to resolve them');
  return pages(app);
}
