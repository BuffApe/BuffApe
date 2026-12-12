// Where the `docs` menu comes from: a render source (publish's `renderSources`) that reads every
// live doc of the reader's language and the default one in one query, and builds the menu
// (`tree.ts`) for docs pages only. Drafts and scheduled docs have no live version, so they never
// show. The page holding the menu is kept by publish's cache; `clear.ts` clears it when docs change.
// A site lists at most `MAX_DOCS` docs in its menu: past that, the first by order, with a warning.

import { CONTENT_SQL } from '@buffcore/modules/content';
import {
  localePath,
  type Menu,
  type RenderSource,
  renderSources,
  siteLocales,
} from '@buffcore/publish';
import type { App, Ctx } from '@buffcore/server';
import { DOC_KIND } from '../kind/index.ts';
import { byPlace, docsFor, docsMenu, type NavDoc } from './tree.ts';

/** The most docs a site's menu lists, in each language read. */
export const MAX_DOCS = 1000;

/** The apps already warned that their docs pass `MAX_DOCS`: once each. */
const warned = new WeakSet<App>();

interface Row {
  id: string;
  source_item_id: string | null;
  locale: string;
  path: string | null;
  title: string | null;
  group: string | null;
  order: string | number | null;
}

/**
 * The live docs in the reader's language and the default one, the reader's first, each in its
 * place by order: only the parts the menu shows, never the version's whole content. Content's rows
 * are read through its public `CONTENT_SQL`. At most `MAX_DOCS` per language, plus one to tell
 * that more were left out.
 */
const LIVE_DOCS = `select * from (
  select i.id, i.source_item_id, i.locale,
    v.content->>'path' as path, v.content->>'title' as title,
    v.content->'fields'->>'group' as "group", v.content->'fields'->>'order' as "order",
    row_number() over (partition by i.locale
      order by (v.content->'fields'->>'order')::numeric nulls last, v.content->>'title', i.id) as n
  from ${CONTENT_SQL.items} i join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
  where i.kind = ? and i.locale in (?, ?)
) docs where n <= ?`;

function navDoc(row: Row): NavDoc | null {
  if (!row.path || !row.title) return null;
  const order = row.order === null ? Number.NaN : Number(row.order);
  return {
    id: row.id,
    sourceItemId: row.source_item_id,
    locale: row.locale,
    path: row.path,
    title: row.title,
    group: row.group || null,
    order: Number.isFinite(order) ? order : null,
  };
}

/** The contexts that read each language's live docs once (`sharingLiveDocs`), with what they read. */
const shared = new WeakMap<Ctx, Map<string, Promise<NavDoc[]>>>();

/**
 * A copy of `ctx` that reads each language's live docs once, however many parts ask: the search
 * results page's menu and its search share one query.
 */
export function sharingLiveDocs(ctx: Ctx): Ctx {
  const own = { ...ctx };
  shared.set(own, new Map());
  return own;
}

/** The live docs a reader of `locale` sees in the menu: one query (once per `sharingLiveDocs`). */
export function liveDocs(ctx: Ctx, locale: string): Promise<NavDoc[]> {
  const memo = shared.get(ctx);
  if (!memo) return readLiveDocs(ctx, locale);
  const read = memo.get(locale) ?? readLiveDocs(ctx, locale);
  memo.set(locale, read);
  return read;
}

async function readLiveDocs(ctx: Ctx, locale: string): Promise<NavDoc[]> {
  const { fallback } = siteLocales(ctx.app);
  const rows = await ctx.em.execute<Row[]>(LIVE_DOCS, [DOC_KIND, locale, fallback, MAX_DOCS + 1]);
  const docs = rows.flatMap((row) => navDoc(row) ?? []);
  const shown = docsFor(docs, locale, fallback);
  if (shown.length <= MAX_DOCS) return shown;
  if (!warned.has(ctx.app)) {
    warned.add(ctx.app);
    ctx.log.warn({ docs: { max: MAX_DOCS } }, 'docs menu lists only the first docs by order');
  }
  return shown.sort(byPlace(locale)).slice(0, MAX_DOCS);
}

/** The `docs` menu in `locale`, for docs pages; other layouts get none (and no query). */
export const docsMenus: RenderSource['menus'] = async (
  ctx,
  locale,
  layout,
): Promise<Record<string, Menu>> => {
  if (layout !== 'docs') return {};
  const docs = await liveDocs(ctx, locale);
  if (!docs.length) return {};
  const t = ctx.app.i18n.forLocale(locale);
  const links = docsMenu(docs, {
    locale,
    href: (doc) => localePath(ctx.app, locale, doc.path),
    homeLabel: t('docs.nav.home'),
  });
  const menu: Menu = { links };
  return { docs: menu };
};

/** The render source docs adds to publish: the `docs` menu. */
export const docsNavSource = renderSources.add({ docs: { menus: docsMenus } });
