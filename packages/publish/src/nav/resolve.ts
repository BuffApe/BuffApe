// Where a menu's record links lead for a reader (P2's answers): the record's live variant in the
// reader's language, at its path there; else the default language's, shown in place at the reader's
// path with its `locale`; else nowhere, and the link is left out. Read when a page renders, in one
// query, so a rename, a move, a publish or a take-down shows at the next render. A record outside
// its window (`pageGates`) leads nowhere, as its path answers: a reader's variant outside it isn't
// replaced by the default language's.
import type { Navigation } from '@buffcore/contracts/content';
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { Ctx } from '@buffcore/server';
import { recordKinds } from '../records/kinds.ts';
import { localePath, siteLocales } from '../render/locales.ts';
import type { MenuLink } from '../render/sources.ts';
import { shownAt } from '../seams/gates.ts';

/** Where a record link leads: its path for the reader, its title, and its language when in place. */
export interface Destination {
  href: string;
  title: string;
  locale?: string;
}

interface Row {
  id: string;
  locale: string;
  kind: string;
  path: string;
  title: string;
  fields: Record<string, unknown>;
}

/** Each linked record's live variants in `locales`, with their kind, path, title and fields. */
const LIVE_VARIANTS = `with linked as (
    select id, coalesce(source_item_id, id) as root from ${CONTENT_SQL.items}
    where id in (?) and kind in (?))
  select l.id, i.locale, i.kind, v.content->>'path' as path,
    coalesce(v.content->>'title', '') as title, v.content->'fields' as fields
  from linked l
  join ${CONTENT_SQL.items} i on (i.id = l.root or i.source_item_id = l.root)
  join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
  where i.locale in (?) and i.kind in (?) and v.content->>'path' is not null`;

/** Where each record leads for a reader of `locale`; a record with no live page there is absent. */
export async function destinations(
  ctx: Ctx,
  locale: string,
  itemIds: readonly string[],
): Promise<Map<string, Destination>> {
  const found = new Map<string, Destination>();
  const kinds = [...recordKinds.entries(ctx.app).keys()];
  if (!itemIds.length || !kinds.length) return found;
  const { fallback } = siteLocales(ctx.app);
  const locales = [...new Set([locale, fallback])];
  const rows = await ctx.em.execute<Row[]>(LIVE_VARIANTS, [
    [...new Set(itemIds)],
    kinds,
    locales,
    kinds,
  ]);
  // The reader's language first, so it wins over the default language's.
  const ordered = [...rows].sort(
    (a, b) => Number(b.locale === locale) - Number(a.locale === locale),
  );
  const decided = new Set<string>();
  for (const row of ordered) {
    if (decided.has(row.id)) continue;
    decided.add(row.id);
    if (shownAt(ctx.app, { kind: row.kind, fields: row.fields }).state !== 'shown') continue;
    found.set(row.id, {
      href: localePath(ctx.app, locale, row.path),
      title: row.title,
      ...(row.locale === locale ? {} : { locale: row.locale }),
    });
  }
  return found;
}

/** Every record a menu links to. */
export const linkedIds = (menu: Navigation): string[] =>
  menu.links.flatMap((l) => (l.itemId ? [l.itemId] : []));

/**
 * A stored menu's links for a reader of `locale`, resolved by `found`: a record's `href` (and its
 * `locale` when shown in place), a path or address as saved; a record with no live page is left
 * out.
 */
export function menuLinks(menu: Navigation, found: Map<string, Destination>): MenuLink[] {
  return menu.links.flatMap((link): MenuLink[] => {
    if (!link.itemId) return [{ label: link.label, href: link.href as string }];
    const to = found.get(link.itemId);
    if (!to) return [];
    return [
      {
        label: link.label,
        href: to.href,
        itemId: link.itemId,
        ...(to.locale ? { locale: to.locale } : {}),
      },
    ];
  });
}
