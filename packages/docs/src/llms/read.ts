// Reading live docs as Markdown: one doc at a reader's path (the `.md` page, `read_doc`), and many
// docs' Markdown at once (`llms-full.txt`). Only live versions are read: a path resolves as its page
// does (publish's `resolvePath`: a draft has no page; a language without the doc shows the default
// one's in place, as the sidebar does), and the many come through content's `CONTENT_SQL`.
import type { SavedBlock } from '@buffcore/contracts/content';
import { CONTENT_SQL } from '@buffcore/modules/content';
import { absolute, currentBody, resolvePath, sourcesOf } from '@buffcore/publish';
import type { App, Ctx } from '@buffcore/server';
import { DOC_KIND } from '../kind/index.ts';
import { docMarkdown, type MarkdownContext, type MarkdownDoc } from './markdown.ts';

/** A doc found at a path: its Markdown, the language it is in, and its translations' root. */
export interface ReadDoc {
  type: 'doc';
  title: string;
  /** The doc's own language: the default one when the reader's lacks it. */
  locale: string;
  /** Its source's ID, else its own: publish's group tag clears it with its translations. */
  root: string;
  markdown: string;
}

export type DocAt = ReadDoc | { type: 'redirect'; to: string } | { type: 'not_found' };

/** The words and addresses a doc in `locale` is written with. */
export function markdownContext(app: App, locale: string): MarkdownContext {
  const t = app.i18n.forLocale(locale);
  const media = sourcesOf(app).mediaUrl;
  return {
    label: (tone) => t(`docs.callout.${tone}`),
    mediaUrl: (id) => {
      const path = media(id);
      return path ? absolute(app, path) : null;
    },
  };
}

/** A doc's Markdown from its live content, its blocks brought to their current versions. */
export function markdownOf(app: App, locale: string, content: MarkdownDoc): string {
  const body = currentBody(app, content.body) as SavedBlock[];
  return docMarkdown({ ...content, body }, markdownContext(app, locale));
}

/**
 * The live doc a reader opens at `path` (with its language's prefix), as its page resolves:
 * a redirect for a path not written as stored or moved away, nothing for a path with no live doc.
 */
export async function docAt(
  ctx: Ctx,
  request: { path: string; canonical: boolean },
): Promise<DocAt> {
  const resolved = await resolvePath(ctx.app, ctx.em, request);
  if (resolved.type === 'redirect') return { type: 'redirect', to: resolved.to };
  // Any live record at a docs path is public at its page, so its Markdown is too.
  if (resolved.type === 'not_found') return { type: 'not_found' };
  const { item, content } = resolved.live;
  return {
    type: 'doc',
    title: content.title,
    locale: item.locale,
    root: item.sourceItemId ?? item.id,
    markdown: markdownOf(ctx.app, item.locale, {
      title: content.title,
      summary: content.summary ?? null,
      body: content.body as SavedBlock[],
    }),
  };
}

export interface LiveRow {
  id: string;
  locale: string;
  title: string | null;
  summary: string | null;
  body: unknown;
}

/** The live version's title, summary and (when asked) body of docs by ID, through `CONTENT_SQL`. */
const LIVE_CONTENT = (ids: number, body: boolean) => `select i.id, i.locale,
    v.content->>'title' as title, v.content->>'summary' as summary,
    ${body ? "v.content->'body'" : 'null'} as body
  from ${CONTENT_SQL.items} i join ${CONTENT_SQL.versions} v on v.id = i.live_version_id
  where i.kind = ? and i.id in (${Array.from({ length: ids }, () => '?').join(', ')})`;

/** These docs' live titles and summaries, and their bodies when `body` is set, by ID. */
export async function liveContent(
  ctx: Ctx,
  ids: readonly string[],
  body = false,
): Promise<Map<string, LiveRow>> {
  if (!ids.length) return new Map();
  const rows = await ctx.em.execute<LiveRow[]>(LIVE_CONTENT(ids.length, body), [DOC_KIND, ...ids]);
  return new Map(rows.map((row) => [row.id, row]));
}
