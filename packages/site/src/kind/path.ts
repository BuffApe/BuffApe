// Where a page may go live. A page has no prefix, so its path could fall where something else
// answers: a reserved path (`/v1`, `/sitemap.xml`, `/media`), a first part the product uses (the
// console's `/admin`, `/settings`), another kind's prefix (`/docs/…`), a page another package
// declares (`/docs/search`), or a language's prefix (`/es`). Publishing there is refused, so a page
// never shadows one of those, nor they it. A draft may sit at such a path; only going live is
// checked.
import { pathAllowed } from '@buffcore/contracts/content';
import { publishChecks, recordKinds, siteLocales } from '@buffcore/publish';
import { type App, pagesOf, RESERVED_PAGE_PARTS } from '@buffcore/server';
import { PAGE_KIND } from './index.ts';

/** Whether a page pattern (`/docs/*`, `/llms.txt`) answers `path`. */
const answers = (pattern: string, path: string) =>
  pattern.endsWith('/*')
    ? path === pattern.slice(0, -2) || path.startsWith(pattern.slice(0, -1))
    : path === pattern;

/** Why a page can't go live at `path`, or null when it may. */
export function sitePathProblem(app: App, path: string): string | null {
  if (!pathAllowed(path)) return 'reserved';
  const first = path.split('/')[1] as string;
  if (RESERVED_PAGE_PARTS.includes(first)) return 'reserved';
  // A language's prefix (`/es`, `/es/pricing`): its pages are the product's pages in that language.
  if (siteLocales(app).all.some((l) => l.toLowerCase() === first.toLowerCase())) return 'locale';
  for (const def of recordKinds.entries(app).values()) {
    const prefix = def.pathPrefix;
    if (prefix && (path === prefix || path.startsWith(`${prefix}/`))) return 'prefix';
  }
  for (const module of app.modules) {
    if (module.key === 'site') continue;
    const pages = pagesOf(module.pages, app);
    if (pages.some((page) => answers(page.path, path))) return 'page';
  }
  return null;
}

/** The check before publish: a page at a path that belongs to something else stays a draft. */
export const pathCheck = publishChecks.add({
  'site.path': async (ctx, record) => {
    if (record.kind !== PAGE_KIND) return null;
    return sitePathProblem(ctx.app, record.content.path) ? 'site.errors.pathTaken' : null;
  },
});
