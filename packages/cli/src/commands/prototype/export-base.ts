// Where a prototype export is served from (`ape prototype export --base <path>`): the site's root
// path, `/` by default (the viewer under `/prototype/`, as before), any other plain path such as
// `/s/abc/`, or `./` for paths relative to the page. Any base but `/` makes the scene pages find
// their files from where they are opened, so one export plays under any path, framed or not.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from './messages.ts';

export const ROOT_BASE = '/';

/** A plain path's segments: letters, digits, `-`, `_`, `~` and dots, never starting with a dot. */
const PLAIN = /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*\/)*$/;

/**
 * The base, checked and ending in `/`: `./` (or `.`), or a plain absolute path. Anything else is
 * refused (a scheme, `..`, quotes or shell characters), since the base reaches a build command.
 */
export function exportBase(text: string | undefined): string {
  if (text === undefined) return ROOT_BASE;
  if (text === '.' || text === './') return './';
  const base = text.endsWith('/') ? text : `${text}/`;
  if (!text || !PLAIN.test(base)) throw new Error(t('prototype.baseInvalid', { base: text }));
  return base;
}

/** The viewer's own base for Vite: under `prototype/` of the site's root. */
export const viewerBase = (base: string): string => (base === './' ? './' : `${base}prototype/`);

/** A page of the export: the viewer, the admin's scene page, or the app's scene page. */
export type ExportPage = 'viewer' | 'admin' | 'app';

/** Where each page is under the export's root, found at the end of its path (regex source). */
const PAGE_AT: Record<ExportPage, string> = {
  viewer: String.raw`\/prototype\/?$`,
  admin: String.raw`\/prototype\/_scene\/?$`,
  app: String.raw`\/_scene\/?$`,
};

/**
 * Set before anything loads on an export's page: the export's root path (`__APE_EXPORT__` for the
 * viewer's pages), a `<base>` its files resolve from, and for the app's scene page the root to its
 * asset URLs (`__APE_SITE__`) and the path its router knows (`/_scene/`, a rewrite of the address
 * only: Expo's router follows a base path in production builds alone, and the export's are
 * development builds). Under a plain path the root is the one built in; only `./` finds it from
 * the address, with leading slashes collapsed, and only when it resolves on the page's own origin,
 * so an address such as `//other.example/..%2Fs/abc/_scene/` never sends the page elsewhere.
 */
export function pageScript(page: ExportPage, base: string): string {
  const built = base === './' ? 'null' : JSON.stringify(base);
  const set =
    page === 'app'
      ? 'b.href=r;g.__APE_SITE__=r.slice(0,-1);' +
        'if(m)history.replaceState(history.state,"",p.slice(m.index)+location.search+location.hash);'
      : `g.__APE_EXPORT__=r;${page === 'admin' ? 'b.href=r+"prototype/";' : ''}`;
  const find = String.raw`p=location.pathname.replace(/^[\/\\]+/,"/"),m=/${PAGE_AT[page]}/.exec(p);`;
  return (
    `<script>(function(){var g=globalThis,r=${built},${find}` +
    'if(r===null){if(!m)return;r=p.slice(0,m.index+1);' +
    'try{if(new URL(r,location.origin).origin!==location.origin)return}catch(e){return}}' +
    `${page === 'viewer' ? '' : 'var b=document.createElement("base");document.head.prepend(b);'}` +
    `${set}})()</script>`
  );
}

/**
 * Root-relative `src` and `href` in a page moved under the base: absolute under a plain path (so
 * the browser's early fetches find them too), or relative for `./`, resolved from its `<base>`.
 */
const movedLinks = (html: string, base: string) =>
  html.replace(/\b(src|href)="\/(?!\/)/g, `$1="${base === './' ? '' : base}`);

async function rewrite(file: string, change: (text: string) => string): Promise<void> {
  await writeFile(file, change(await readFile(file, 'utf8')));
}

/**
 * The app bundle's own files (its assets' `uri:"/assets/…"` or `exports="/assets/…"`, its chunks'
 * `"paths"`), from the site's path rather than the server's root: each value becomes an expression.
 */
export const siteAssets = (code: string) =>
  code.replace(
    /(?<=[:(,[?]|(?<![=!<>])=)"\/(assets|_expo)\//g,
    '(globalThis.__APE_SITE__||"")+"/$1/',
  );

/** Make an export with a base other than `/` play from wherever its root is served. */
export async function relocate(out: string, app: boolean, base: string): Promise<void> {
  const head = (page: ExportPage) => (html: string) =>
    html.replace(/<head[^>]*>/i, `$&${pageScript(page, base)}`);
  await rewrite(join(out, 'prototype', 'index.html'), head('viewer'));
  await rewrite(join(out, 'prototype', '_scene', 'index.html'), head('admin'));
  if (!app) return;
  await rewrite(join(out, '_scene', 'index.html'), (html) => head('app')(movedLinks(html, base)));
  const bundles = join(out, '_expo', 'static', 'js', 'web');
  const files = await readdir(bundles).catch(() => [] as string[]);
  for (const file of files.filter((f) => f.endsWith('.js')))
    await rewrite(join(bundles, file), siteAssets);
}
