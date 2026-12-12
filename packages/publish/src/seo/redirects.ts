// A person's redirects (`update_redirects`, contract 4): from a path under a section of the site
// to another path on it, in one language, beside the ones a moved record leaves. Each is one hop:
// a redirect may not lead to itself, back, or to another redirect, and never off the site.
import { pathAllowed } from '@buffcore/contracts/content';
import { type EntityManager, uuidv7 } from '@buffcore/db';
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { App, Ctx } from '@buffcore/server';
import { changingPages } from '../cache/purge.ts';
import { pathTag } from '../cache/tags.ts';
import { recordKinds } from '../records/kinds.ts';
import { safeHref } from '../render/html.ts';
import { siteLocales } from '../render/locales.ts';
import { redirectLive, redirectLoop, redirectOutside, redirectUnserved } from './errors.ts';

export interface RedirectsInput {
  locale: string;
  /** From a path to another, both in `locale`'s pages, without its prefix (`/docs/old`). */
  add?: readonly { from: string; to: string }[];
  remove?: readonly string[];
}

/** A redirect in a language: a person's (`record` null) or one a move left (to the record's path). */
export interface RedirectRow {
  from: string;
  to: string | null;
  record: string | null;
}

/**
 * Whether the page door answers a path for records: under a record kind's prefix, or anywhere a
 * kind has none, and never a reserved path (`/v1`, `/media`, `/sitemap.xml`…).
 */
function served(app: App, path: string): boolean {
  return [...recordKinds.entries(app).values()].some(
    ({ pathPrefix: prefix }) => !prefix || path === prefix || path.startsWith(`${prefix}/`),
  );
}

/** A redirect's target as a path on this site, or refused: never another host or a scheme. */
function sitePath(to: string): string {
  const href = safeHref(to.trim());
  if (!href?.startsWith('/') || !pathAllowed(href)) throw redirectOutside;
  return href;
}

async function liveAt(em: EntityManager, locale: string, path: string): Promise<boolean> {
  const [row] = await em.execute<{ live: boolean }[]>(
    `select exists (select 1 from publish_paths p
       join ${CONTENT_SQL.items} i on i.id = p.item_id
       join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
       where p.locale = ? and p.path = ? and v.content ->> 'path' = p.path) as live`,
    [locale, path],
  );
  return Boolean(row?.live);
}

async function check(app: App, em: EntityManager, locale: string, from: string, to: string) {
  if (from === to) throw redirectLoop(from, to);
  if (!pathAllowed(from) || !served(app, from)) throw redirectUnserved(from);
  if (await liveAt(em, locale, from)) throw redirectLive(from);
  // One hop only: the target may not start a redirect, nor may another lead to this one's start.
  const [row] = await em.execute<{ chained: boolean }[]>(
    `select exists (select 1 from publish_redirects where locale = ?
       and (from_path = ? or (to_path = ? and from_path <> ?))) as chained`,
    [locale, to, from, from],
  );
  if (row?.chained) throw redirectLoop(from, to);
}

/** Every redirect in a language, by the path it starts from. */
export async function listRedirects(em: EntityManager, locale: string): Promise<RedirectRow[]> {
  const rows = await em.execute<{ from: string; to: string | null; record: string | null }[]>(
    `select r.from_path as "from", coalesce(r.to_path, v.content ->> 'path') as "to",
       r.item_id as "record"
     from publish_redirects r
     left join ${CONTENT_SQL.items} i on i.id = r.item_id
     left join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
     where r.locale = ? order by r.from_path`,
    [locale],
  );
  return rows.map((r) => ({ from: r.from, to: r.to ?? null, record: r.record ?? null }));
}

/**
 * Backs `update_redirects`: remove the redirects at `remove` (a person's or a move's), then add
 * each of `add` in order, replacing any at its path. Each is refused when it would loop, chain or
 * leave the site, start where a live page is, or start where the page door answers nothing. The
 * table is locked for the change, so two changes can't make a chain together; the pages at every
 * path touched are cleared once it commits.
 */
export async function updateRedirects(ctx: Ctx, input: RedirectsInput): Promise<RedirectRow[]> {
  const { locale } = input;
  if (!siteLocales(ctx.app).all.includes(locale)) throw redirectUnserved('/');
  return changingPages(ctx, async (em, changed) => {
    await em.execute('lock table publish_redirects in share row exclusive mode');
    const removed = [...new Set(input.remove ?? [])];
    if (removed.length) {
      await em.execute(
        'delete from publish_redirects where locale = ? and from_path = any(array[?]::text[])',
        [locale, removed],
      );
    }
    for (const { from, to: given } of input.add ?? []) {
      const to = sitePath(given);
      await check(ctx.app, em, locale, from, to);
      await em.execute(
        `insert into publish_redirects (id, locale, from_path, item_id, to_path, created_at)
         values (?, ?, ?, null, ?, now())
         on conflict (locale, from_path) do update
           set item_id = null, to_path = excluded.to_path, created_at = now()`,
        [uuidv7(), locale, from, to],
      );
      removed.push(from);
    }
    changed(removed.map((path) => pathTag(locale, path)));
    return listRedirects(em, locale);
  });
}
