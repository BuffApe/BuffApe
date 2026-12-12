// Docs search (CT24): Postgres full-text search over the docs a reader sees, as the sidebar shows
// them (`liveDocs`): their language's, and the default language's ones they lack. Only live
// versions are read, through content's `CONTENT_SQL`, so a draft, a scheduled doc, one taken down
// or a newer draft's text never matches. Words match in the doc's own language (`searchConfig`,
// `simple` where Postgres has no dictionary), title first, then summary, then body. No index: the
// vectors are made at query time over at most `MAX_DOCS` docs, as `matchText` does.

import { CONTENT_SQL } from '@buffcore/modules/content';
import { localePath, type MenuLink, searchConfig, siteLocales } from '@buffcore/publish';
import type { Ctx } from '@buffcore/server';
import { liveDocs } from '../nav/source.ts';
import { docsMenu, type NavDoc } from '../nav/tree.ts';

/** The longest query read, in characters; the rest is dropped. */
export const MAX_QUERY = 100;
/** The most results a search answers. */
export const MAX_RESULTS = 10;

/** A piece of a title or snippet: plain text, or words the query matched. Never HTML. */
export interface SearchPart {
  text: string;
  match?: true;
}

export interface SearchResult {
  title: SearchPart[];
  /** The doc's path as the reader opens it (`/es/docs/install`). */
  path: string;
  /** The doc's own language: the default one for a doc the reader's language lacks. */
  locale: string;
  /** The tab it sits in, as the docs menu labels it; results are grouped by it. */
  section: string;
  /** Its sidebar group, or null. */
  group: string | null;
  snippet: SearchPart[];
}

// ts_headline marks matches with control characters no doc keeps (they are stripped first).
const START = '\u0001';
const STOP = '\u0002';
const MARKS = `StartSel=${START}, StopSel=${STOP}`;
const SNIPPET = `${MARKS}, MaxWords=24, MinWords=12, ShortWord=2`;
const TITLE = `${MARKS}, HighlightAll=true`;
/** Stripped from every text: the marks. Titles and summaries are plain text, kept as written. */
const MARK_CHARS = `${START}${STOP}`;
/** Stripped from the body's text too: Markdown's emphasis and code ticks. */
const STRIP = `${MARK_CHARS}*\``;
/** A Markdown link, kept as its text. */
const LINK = '\\[([^\\]]*)\\]\\([^)]*\\)';

/** The words a doc's blocks show: every string under these settings, at any depth. */
const KEYS = ['text', 'title', 'label', 'caption', 'alt', 'code'];
const BODY_TEXT = `strict $.** ? (@.type() == "object").keyvalue() ? (${KEYS.map((k) => `@.key == "${k}"`).join(' || ')}).value ? (@.type() == "string")`;

const clean = (expr: string) =>
  `translate(regexp_replace(coalesce(${expr}, ''), ?, ?, 'g'), ?, '')`;

const SEARCH = (ids: number) => `select d.id, ts_headline(d.cfg, d.title, d.query, ?) as title,
    ts_headline(d.cfg, case when d.text = '' then d.summary else d.text end, d.query, ?) as snippet
  from (
    select s.*, websearch_to_tsquery(s.cfg, ?) as query,
      setweight(to_tsvector(s.cfg, s.title), 'A') || setweight(to_tsvector(s.cfg, s.summary), 'B')
        || setweight(to_tsvector(s.cfg, s.text), 'C') as vector
    from (
      select i.id, (case when i.locale = ? then ? else ? end)::regconfig as cfg,
        translate(coalesce(v.content->>'title', ''), ?, '') as title,
        translate(coalesce(v.content->>'summary', ''), ?, '') as summary,
        ${clean(`(select string_agg(x #>> '{}', ' ') from jsonb_path_query(v.content->'body', ?::jsonpath) x)`)} as text
      from ${CONTENT_SQL.items} i join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
      where i.id in (${Array.from({ length: ids }, () => '?').join(', ')})
    ) s
  ) d
  where d.vector @@ d.query
  order by ts_rank(d.vector, d.query) desc, d.title, d.id
  limit ?`;

interface Row {
  id: string;
  title: string;
  snippet: string;
}

/** A headline as parts: the marked words matches, the rest plain. */
export function parts(text: string): SearchPart[] {
  const out: SearchPart[] = [];
  text.split(START).forEach((piece, i) => {
    const at = i === 0 ? -1 : piece.indexOf(STOP);
    const hit = piece.slice(0, Math.max(at, 0));
    const rest = piece.slice(at + 1);
    if (hit) out.push({ text: hit, match: true });
    if (rest) out.push({ text: rest });
  });
  return out;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: dropping control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** The query as read: control characters dropped, trimmed, at most `MAX_QUERY` characters. */
export const readQuery = (q: string) =>
  [...q.replace(CONTROL, ' ').trim()].slice(0, MAX_QUERY).join('').trim();

/** Each doc's link as the menu gives it, with the label of the tab it sits in. */
function sections(links: readonly MenuLink[]): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (label: string, items: readonly MenuLink[]) => {
    for (const item of items) {
      if (item.href) out.set(item.href, label);
      walk(label, item.children ?? []);
    }
  };
  for (const tab of links) walk(tab.label, [tab]);
  return out;
}

/** The live docs matching `q` for a reader of `locale`, best first, at most `MAX_RESULTS`. */
export async function searchDocs(ctx: Ctx, given: string, locale: string): Promise<SearchResult[]> {
  const q = readQuery(given);
  if (!q) return [];
  const docs = await liveDocs(ctx, locale);
  if (!docs.length) return [];
  const { app } = ctx;
  const { fallback } = siteLocales(app);
  const rows = await ctx.em.execute<Row[]>(SEARCH(docs.length), [
    ...[TITLE, SNIPPET, q, locale, searchConfig(locale), searchConfig(fallback)],
    ...[MARK_CHARS, MARK_CHARS, BODY_TEXT, LINK, '\\1', STRIP],
    ...docs.map((d) => d.id),
    MAX_RESULTS,
  ]);
  const href = (doc: NavDoc) => localePath(app, locale, doc.path);
  const homeLabel = app.i18n.forLocale(locale)('docs.nav.home');
  const tabs = sections(docsMenu(docs, { locale, href, homeLabel }));
  const byId = new Map(docs.map((d) => [d.id, d]));
  return rows.map((row) => {
    const doc = byId.get(row.id) as NavDoc;
    const path = href(doc);
    return {
      title: parts(row.title),
      path,
      locale: doc.locale,
      section: tabs.get(path) as string,
      group: doc.group,
      snippet: parts(row.snippet),
    };
  });
}
