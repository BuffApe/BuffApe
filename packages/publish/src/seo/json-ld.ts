// Structured data for search engines: an article for a post, a breadcrumb for a doc. It sits in
// `<script type="application/ld+json">`, a data block a browser never runs, so the page's
// `script-src 'self'` neither blocks nor needs to allow it. Its text can still end the element:
// every `<`, `>` and `&` is written as a JSON escape, so `</script` and `<!--` can't appear.
import type { RenderInput } from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { CONTENT_SQL } from '@buffcore/modules/content';
import type { App } from '@buffcore/server';
import { type Html, trusted } from '../render/html.ts';
import { absolute, localePath } from '../render/locales.ts';

type PageRecord = NonNullable<RenderInput['record']>;

const ESCAPED = /[<>&\u2028\u2029]/g;

/** Data as a JSON-LD script, with nothing in it that could end or comment out the element. */
export function jsonLd(data: unknown): Html {
  const json = JSON.stringify(data).replace(
    ESCAPED,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return trusted(`<script type="application/ld+json">${json}</script>`);
}

/** A post as an article: its headline, summary, picture, date, author and language. */
export function articleData(
  app: App,
  record: PageRecord,
  facts: { url: string; image: string | null },
) {
  const author = typeof record.fields.author === 'string' ? record.fields.author : null;
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: record.title,
    ...(record.summary ? { description: record.summary } : {}),
    ...(facts.image ? { image: [facts.image] } : {}),
    // A live post always has its publish time.
    datePublished: record.publishedAt,
    ...(author ? { author: { '@type': 'Person', name: author } } : {}),
    inLanguage: record.locale,
    mainEntityOfPage: facts.url,
    publisher: { '@type': 'Organization', name: app.name },
  };
}

/** The paths above a record's (`/docs/a/b` → `/docs`, `/docs/a`). */
const ancestors = (path: string) =>
  path
    .split('/')
    .slice(1, -1)
    .map((_part, i, parts) => `/${parts.slice(0, i + 1).join('/')}`);

/**
 * A doc's breadcrumb: the live pages at the paths above it in its language, then the doc. Null
 * when no page is above it (a trail of one says nothing).
 */
export async function breadcrumbData(app: App, em: EntityManager, record: PageRecord) {
  const above = ancestors(record.path);
  if (!above.length) return null;
  const rows = await em.execute<{ path: string; title: string }[]>(
    `select p.path, v.content ->> 'title' as title from publish_paths p
     join ${CONTENT_SQL.items} i on i.id = p.item_id
     join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
     where p.locale = ? and p.path = any(array[?]::text[]) and v.content ->> 'path' = p.path
     order by length(p.path)`,
    [record.locale, above],
  );
  if (!rows.length) return null;
  const trail = [...rows, { path: record.path, title: record.title }];
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((step, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: step.title,
      item: absolute(app, localePath(app, record.locale, step.path)),
    })),
  };
}
