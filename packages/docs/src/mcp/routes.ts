// The docs tools' handlers: docs search (CT24's) and one live doc's Markdown, as its `.md` page
// gives it, both under CT24's limits (30 asks a minute across the two, counted per caller, and 4 at
// once in a process; past them, 429 or 503 with `retryAfter`). Published text only: both read live
// versions, as the public pages do. A read takes the paths a search answers (`/es/docs/…`).
import { normalizePath } from '@buffcore/contracts/content';
import { localePath, siteLocales, splitLocale } from '@buffcore/publish';
import { AppError, type Ctx, handle, notFound } from '@buffcore/server';
import { DOCS_PREFIX } from '../kind/index.ts';
import { docAt } from '../llms/read.ts';
import { guarded, isRefusal } from '../search/guard.ts';
import { type SearchPart, searchDocs } from '../search/query.ts';
import { readDocRoute, searchDocsRoute } from './contract.ts';

/** Moves a read follows: a renamed doc's old path leads to its new one. */
const MAX_HOPS = 3;

/** The language asked for, if the product serves it; else its default one. */
function served(ctx: Ctx, asked: string | undefined): string {
  const { all, fallback } = siteLocales(ctx.app);
  return asked && all.includes(asked) ? asked : fallback;
}

const text = (parts: readonly SearchPart[]) => parts.map((p) => p.text).join('');

/** A refusal's code and words: the tools' own, not search's. */
const REFUSED = {
  429: { code: 'rate_limited', messageKey: 'docs.tools.limited' },
  503: { code: 'busy', messageKey: 'docs.tools.busy' },
} as const;

/** Run a tool's read under CT24's limits, counted per caller; past them, its refusal. */
async function limitedFor<T>(ctx: Ctx, work: () => Promise<T>): Promise<T> {
  // A route with roles always has its caller.
  const caller = { ip: `actor:${(ctx.actor as { id: string }).id}` };
  const answer = await guarded(caller, ctx, work);
  if (!isRefusal(answer)) return answer;
  throw new AppError(
    { ...REFUSED[answer.status], status: answer.status },
    { retryAfter: answer.retryAfter },
  );
}

/** Search the live docs a reader of `locale` sees. */
export async function searchTool(ctx: Ctx, q: string, asked?: string) {
  const locale = served(ctx, asked);
  const results = await limitedFor(ctx, () => searchDocs(ctx, q, locale));
  return {
    locale,
    results: results.map((r) => ({
      title: text(r.title),
      path: r.path,
      locale: r.locale,
      section: r.section,
      group: r.group,
      snippet: text(r.snippet),
    })),
  };
}

/**
 * One live doc's Markdown at a doc path in a language: `/docs/install` (`.md` allowed) in `locale`,
 * or a path with its language's prefix, as a search answers it (`/es/docs/install`), in that one.
 */
export function readTool(ctx: Ctx, given: string, asked?: string) {
  return limitedFor(ctx, () => readDoc(ctx, given, asked));
}

async function readDoc(ctx: Ctx, given: string, asked?: string) {
  const split = splitLocale(ctx.app, normalizePath(given.trim().replace(/\.md$/i, '')));
  const prefixed = split.locale !== siteLocales(ctx.app).fallback;
  const locale = prefixed ? split.locale : served(ctx, asked);
  const bare = split.path;
  if (bare !== DOCS_PREFIX && !bare.startsWith(`${DOCS_PREFIX}/`)) throw notFound();
  let path = localePath(ctx.app, locale, bare);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const found = await docAt(ctx, { path, canonical: true });
    if (found.type === 'not_found') break;
    if (found.type === 'doc') {
      return { path, locale: found.locale, title: found.title, markdown: found.markdown };
    }
    path = found.to;
  }
  throw notFound();
}

export const docsToolRoutes = [
  handle(searchDocsRoute, ({ query }, ctx) => searchTool(ctx, query.q, query.locale)),
  handle(readDocRoute, ({ query }, ctx) => readTool(ctx, query.path, query.locale)),
];
