// What the blog's pages list, read from live versions only: a draft, a scheduled post, a post
// taken down and a live post's newer draft have no live version here, so they never show. Content's
// rows are read through its public `CONTENT_SQL`. A reader sees their language's posts and, as the
// docs sidebar does, the default language's posts that have no live translation in theirs (shown in
// place). A post's date is the day it first went live, so publishing an edit doesn't move it.
import { CONTENT_SQL } from '@buffcore/modules/content';
import { siteLocales } from '@buffcore/publish';
import type { Ctx } from '@buffcore/server';
import { POST_KIND, topicSlug } from './kind.ts';

/** A live post as a list shows it. */
export interface PostCard {
  itemId: string;
  /** Its own language: the reader's, or the default one when shown in place. */
  locale: string;
  path: string;
  title: string;
  summary: string | null;
  /** When it first went live (ISO). */
  date: string;
  /** When its live version was published (ISO). */
  modified: string;
  topics: string[];
  /** The author's user ID (internal: pages show the name). */
  author: string | null;
  cover: string | null;
}

/** Which posts: all a reader sees, one topic's (its exact names), or one author's (a user ID). */
export interface PostFilter {
  topics?: readonly string[];
  author?: string;
}

/** A live version always has a title and a path: its kind's schema holds them. */
interface Row {
  id: string;
  locale: string;
  path: string;
  title: string;
  summary: string | null;
  fields: Record<string, unknown>;
  first_at: Date | string;
  latest_at: Date | string;
  total: string | number;
}

const ITEMS = CONTENT_SQL.items;
const VERSIONS = CONTENT_SQL.versions;

/**
 * `posts`: the live posts a reader of `locale` sees, without their bodies. In the default language
 * only its own; in another, its own and the default language's that have no live translation there.
 */
function posts(ctx: Ctx, locale: string): { sql: string; params: unknown[] } {
  const { fallback } = siteLocales(ctx.app);
  const others =
    locale === fallback
      ? ''
      : ` or (i.locale = ? and not exists (select 1 from ${ITEMS} o where o.kind = i.kind
          and o.locale = ? and o.live_version_id is not null
          and coalesce(o.source_item_id, o.id) = coalesce(i.source_item_id, i.id)))`;
  const sql = `with posts as (
    select i.id, i.locale, v.content->>'path' as path, v.content->>'title' as title,
      v.content->>'summary' as summary, v.content->'fields' as fields, v.published_at as latest_at,
      (select min(f.published_at) from ${VERSIONS} f where f.item_id = i.id) as first_at
    from ${ITEMS} i join ${VERSIONS} v on v.id = i.live_version_id
    where i.kind = ? and (i.locale = ?${others}))`;
  return {
    sql,
    params: locale === fallback ? [POST_KIND, locale] : [POST_KIND, locale, fallback, locale],
  };
}

/** The topics a post holds, as a set of rows (none unless the field is a list). */
const TOPICS = `jsonb_array_elements_text(case when jsonb_typeof(p.fields->'topics') = 'array'
  then p.fields->'topics' else '[]'::jsonb end)`;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function card(row: Row): PostCard {
  const { fields } = row;
  return {
    itemId: row.id,
    locale: row.locale,
    path: row.path,
    title: row.title,
    summary: row.summary,
    date: new Date(row.first_at).toISOString(),
    modified: new Date(row.latest_at).toISOString(),
    topics: strings(fields.topics),
    author: text(fields.author),
    cover: text(fields.cover),
  };
}

/** One page of the posts a reader of `locale` sees, newest first, and how many there are in all. */
export async function listPosts(
  ctx: Ctx,
  locale: string,
  filter: PostFilter,
  page: { limit: number; offset: number },
): Promise<{ posts: PostCard[]; total: number }> {
  const live = posts(ctx, locale);
  const params = [...live.params];
  const where: string[] = [];
  if (filter.topics) {
    where.push(
      `exists (select 1 from ${TOPICS} t where t in (select jsonb_array_elements_text(?::jsonb)))`,
    );
    params.push(JSON.stringify(filter.topics));
  }
  if (filter.author !== undefined) {
    where.push(`p.fields->>'author' = ?`);
    params.push(filter.author);
  }
  const rows = await ctx.em.execute<Row[]>(
    `${live.sql} select p.*, count(*) over () as total from posts p
     ${where.length ? `where ${where.join(' and ')}` : ''}
     order by first_at desc, p.id desc limit ? offset ?`,
    [...params, page.limit, page.offset],
  );
  return { posts: rows.map(card), total: Number(rows[0]?.total ?? 0) };
}

/** Every topic name a reader's posts use, the most used first (each spelling apart). */
export async function topicNames(ctx: Ctx, locale: string, limit = 1000): Promise<string[]> {
  const live = posts(ctx, locale);
  const rows = await ctx.em.execute<{ name: string }[]>(
    `${live.sql} select t as name, count(*) as uses from posts p cross join lateral ${TOPICS} t
     group by t order by uses desc, t limit ?`,
    [...live.params, limit],
  );
  return rows.map((r) => r.name);
}

/** The topics to offer as links: the most used first, each slug once, by its most used name. */
export async function topicsIn(ctx: Ctx, locale: string, limit = 30): Promise<string[]> {
  const seen = new Set<string>();
  return (await topicNames(ctx, locale))
    .filter((name) => !seen.has(topicSlug(name)) && seen.add(topicSlug(name)))
    .slice(0, limit);
}

type Side = 'here' | 'newer' | 'older';

/** A post a reader sees (`here`, null when they don't) and those just newer and older. */
export async function neighbours(
  ctx: Ctx,
  locale: string,
  itemId: string,
): Promise<Record<Side, PostCard | null>> {
  const live = posts(ctx, locale);
  const rows = await ctx.em.execute<(Row & { side: Side })[]>(
    `${live.sql}, here as (select * from posts where id = ?)
     (select here.*, 0 as total, 'here' as side from here)
     union all
     (select p.*, 0 as total, 'newer' as side from posts p, here
       where (p.first_at, p.id) > (here.first_at, here.id) order by p.first_at, p.id limit 1)
     union all
     (select p.*, 0 as total, 'older' as side from posts p, here
       where (p.first_at, p.id) < (here.first_at, here.id) order by p.first_at desc, p.id desc limit 1)`,
    [...live.params, itemId],
  );
  const side = (name: Side) => {
    const row = rows.find((r) => r.side === name);
    return row ? card(row) : null;
  };
  return { here: side('here'), newer: side('newer'), older: side('older') };
}
