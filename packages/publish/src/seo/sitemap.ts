// The sitemap's contents (contract 3): every live record of a listed kind, at its
// canonical URL in each language it has, with its other languages as `hreflang` alternates and
// the day it went live. Only live versions are read: a draft, a scheduled draft and a record taken
// down are never listed, nor a live record outside its window (`pageGates`). Served and kept by
// `sitemap-page.ts`.
import type { EntityManager } from '@buffcore/db';
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { App } from '@buffcore/server';
import { recordKinds } from '../records/kinds.ts';
import { escapeHtml } from '../render/html.ts';
import { absolute, localePath, siteLocales } from '../render/locales.ts';
import { nextChange, shownAt } from '../seams/gates.ts';

/** The most URLs one sitemap file holds (the protocol's limit); past it, an index of files. */
export const SITEMAP_URLS = 50_000;

/** One URL in the sitemap: its address, its other languages' and when it went live. */
export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
  alternates: { locale: string; href: string }[];
}

export const listedKinds = (app: App) =>
  [...recordKinds.entries(app).values()].filter((k) => k.listed).map((k) => k.kind);

/** When the sitemap next changes on its own: the soonest start or end ahead among gated records. */
export interface SitemapChange {
  next: Date | null;
}

/**
 * Every live record of a listed kind in a served language, grouped with its translations. `change`
 * is told when a record's window next starts or ends (`pageGates`), so a kept sitemap lasts no
 * longer.
 */
export async function sitemapEntries(
  app: App,
  em: EntityManager,
  change: SitemapChange = { next: null },
): Promise<SitemapEntry[]> {
  const kinds = listedKinds(app);
  const { all } = siteLocales(app);
  if (!kinds.length) return [];
  const read = await em.execute<
    {
      root: string;
      locale: string;
      kind: string;
      path: string;
      fields: Record<string, unknown>;
      published: Date | string;
    }[]
  >(
    `select coalesce(i.source_item_id, i.id) as root, i.locale, i.kind,
       v.content ->> 'path' as path, v.content -> 'fields' as fields,
       v.published_at as published
     from ${CONTENT_SQL.items} i join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
     where i.kind in (select jsonb_array_elements_text(?::jsonb))
       and i.locale in (select jsonb_array_elements_text(?::jsonb))
     order by root, i.locale`,
    [JSON.stringify(kinds), JSON.stringify(all)],
  );
  const rows = read.filter((r) => {
    const shown = shownAt(app, { kind: r.kind, fields: r.fields });
    const next = nextChange(shown);
    if (next && (!change.next || next < change.next)) change.next = next;
    return shown.state === 'shown';
  });
  const href = (r: (typeof rows)[number]) => absolute(app, localePath(app, r.locale, r.path));
  const groups = new Map<string, typeof rows>();
  for (const row of rows) groups.set(row.root, [...(groups.get(row.root) ?? []), row]);
  return rows.map((row) => {
    const group = groups.get(row.root) as typeof rows;
    return {
      loc: href(row),
      // A live version always has its publish time.
      lastmod: new Date(row.published).toISOString().slice(0, 10),
      alternates: group.length > 1 ? group.map((r) => ({ locale: r.locale, href: href(r) })) : [],
    };
  });
}

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const e = escapeHtml;

/** A sitemap file of these entries. */
export function urlSet(entries: readonly SitemapEntry[]): string {
  const urls = entries.map(
    (u) =>
      `<url><loc>${e(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${u.alternates
        .map((a) => `<xhtml:link rel="alternate" hreflang="${e(a.locale)}" href="${e(a.href)}"/>`)
        .join('')}</url>`,
  );
  return `${XML}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
}

/** An index of `files` sitemap files at `/sitemaps/<n>.xml`. */
export function sitemapIndex(app: App, files: number): string {
  const items = Array.from(
    { length: files },
    (_, i) => `<sitemap><loc>${e(absolute(app, `/sitemaps/${i + 1}.xml`))}</loc></sitemap>`,
  );
  return `${XML}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join('\n')}\n</sitemapindex>\n`;
}

/**
 * Every sitemap file, by path: `/sitemap.xml` alone holds every URL up to `max`; past that it is
 * an index, and `/sitemaps/<n>.xml` holds `max` each. `count` is how many files the index lists
 * (0 when there is no index).
 */
export function sitemapFiles(
  app: App,
  entries: readonly SitemapEntry[],
  max = SITEMAP_URLS,
): { count: number; files: Map<string, string> } {
  const count = entries.length > max ? Math.ceil(entries.length / max) : 0;
  if (!count) return { count, files: new Map([['/sitemap.xml', urlSet(entries)]]) };
  const files = new Map([['/sitemap.xml', sitemapIndex(app, count)]]);
  for (let n = 1; n <= count; n++) {
    files.set(`/sitemaps/${n}.xml`, urlSet(entries.slice((n - 1) * max, n * max)));
  }
  return { count, files };
}
