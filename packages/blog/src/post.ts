// A post's page (P4): "All posts", the title and summary, the byline (the author's page, the day it
// first went live, the reading time), the cover, the body, the topics as links, and the newer and
// older posts. Resolved as publish resolves every record page (live versions only, redirects, the
// default language's post in place), and kept under its record's and the post kind's tags.
import type { Body, RenderInput } from '@buffcore/contracts/content';
import {
  answerPath,
  groupTag,
  type Html,
  html,
  kindTag,
  localePath,
  outline,
  type RenderedPage,
  recordInput,
  renderBody,
  resolvePath,
  siteLocales,
  sourcesOf,
  trusted,
} from '@buffcore/publish';
import type { Ctx, PageRedirect, PageRequest } from '@buffcore/server';
import { authorNames } from './authors.ts';
import { blogDocument, keptPage } from './frame.ts';
import { POST_KIND } from './kind.ts';
import { neighbours, type PostCard } from './read.ts';
import {
  authorPath,
  avatar,
  type BlogView,
  blogPath,
  blogView,
  cover,
  dateOf,
  ownLang,
  topicPath,
} from './view.ts';

type Shown = NonNullable<RenderInput['record']>;

/** Words a reader reads in a minute, for the reading time. */
const WORDS_A_MINUTE = 200;

function words(value: unknown): number {
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean).length;
  if (Array.isArray(value)) return value.reduce((n: number, v) => n + words(v), 0);
  if (value && typeof value === 'object') return words(Object.values(value));
  return 0;
}

/** The reading time in minutes, at least one: every text in the body's settings. */
export const minutesOf = (body: Body) =>
  Math.max(1, Math.round(words(body.map((b) => b.settings)) / WORDS_A_MINUTE));

/** The content's own language, when it isn't the reader's (a post shown in place). */
const own = (view: BlogView, record: Shown) =>
  record.locale === view.locale ? '' : html` lang="${record.locale}" dir="auto"`;

function fallbackNote(view: BlogView, record: Shown): Html | string {
  if (record.locale === view.locale) return '';
  const language = new Intl.DisplayNames([view.locale], { type: 'language' }).of(record.locale);
  return html`<p class="pp-note" role="note"><strong>${view.t('publish.page.fallback', { language })}</strong> ${view.t('publish.page.fallbackMore')}</p>`;
}

function byline(view: BlogView, author: string | null, date: string, minutes: number): Html {
  const name = author ? view.names.get(author) : undefined;
  const who = name
    ? html`<a href="${authorPath(view, author as string, name)}" translate="no">${name}</a>`
    : '';
  return html`<div class="pp-byline bl-byline">${name ? avatar(name) : ''}<span>${who}${name ? html`<br>` : ''}<span class="pp-muted">${dateOf(view, date)} · ${view.t('blog.minutes', { minutes })}</span></span></div>`;
}

function turn(view: BlogView, post: PostCard | null, rel: 'prev' | 'next'): Html | string {
  if (!post) return '';
  const href = localePath(view.app, view.locale, post.path);
  return html`<a class="bl-turn" href="${href}" rel="${rel}"><span class="pp-label">${view.t(rel === 'prev' ? 'blog.newerPost' : 'blog.olderPost')}</span><strong translate="no"${ownLang(view, post.locale)}>${post.title}</strong><span class="pp-muted">${post.summary ? html`<span translate="no"${ownLang(view, post.locale)}>${post.summary}</span> · ` : ''}${dateOf(view, post.date)}</span></a>`;
}

/** The post's main part. */
function article(
  view: BlogView,
  record: Shown,
  near: Record<'here' | 'newer' | 'older', PostCard | null>,
): Html {
  const here = near.here as PostCard;
  const sources = sourcesOf(view.app);
  const log = view.ctx.log.child({ record: record.itemId, kind: record.kind });
  const body = renderBody(view.app, log, record.body, {
    anchors: new Map(outline(record.body).map((e) => [e.index, e.id])),
    mediaUrl: sources.mediaUrl,
    locale: view.locale,
    t: view.t,
  });
  const topics = here.topics.length
    ? html`<section class="bl-post-topics"><h2>${view.t('blog.topics')}</h2>${here.topics.map((name) => html`<a class="bl-pill" href="${topicPath(view, name)}" translate="no"${own(view, record)}>${name}</a>`)}</section>`
    : '';
  const turns =
    near.newer || near.older
      ? html`<nav class="bl-turns" aria-label="${view.t('blog.morePosts')}">${turn(view, near.newer, 'prev')}${turn(view, near.older, 'next')}</nav>`
      : '';
  return html`<article class="pp-narrow bl-post"><header>${fallbackNote(view, record)}<a class="bl-all" href="${blogPath(view)}">${view.t('blog.allPosts')}</a><h1 class="pp-title" translate="no"${own(view, record)}>${record.title}</h1>${record.summary ? html`<p class="pp-lead" translate="no"${own(view, record)}>${record.summary}</p>` : ''}${byline(view, here.author, here.date, minutesOf(record.body))}</header>${cover(view, here)}<div class="pp-body"${own(view, record)}>${body}</div>${topics}${turns}</article>`;
}

/**
 * The share tags, with the author's name for their ID and the dates the blog shows everywhere: when
 * the post first went live as published, and its latest publish as modified (`dateModified` in the
 * structured data, `article:modified_time`). A failing source leaves them out, never the page.
 */
async function shareOf(view: BlogView, input: RenderInput, record: Shown, here: PostCard) {
  const { author: _id, ...fields } = record.fields;
  const name = here.author ? view.names.get(here.author) : undefined;
  const shared = {
    ...input,
    record: {
      ...record,
      publishedAt: here.date,
      fields: name ? { ...fields, author: name } : fields,
    },
  };
  try {
    // Publish's own source always answers for a live record.
    const tags = (await sourcesOf(view.app).shareTags(view.ctx, shared)) as Html;
    const published = `"datePublished":"${here.date}"`;
    const data = tags.html.replace(published, `${published},"dateModified":"${here.modified}"`);
    return html`${trusted(data)}<meta property="article:modified_time" content="${here.modified}">`;
  } catch (error) {
    view.ctx.log.warn({ err: error }, 'share tags not rendered');
    return null;
  }
}

/** A post's page, or publish's answer for anything else at the path (a redirect, not found). */
export async function postAnswer(
  request: PageRequest,
  ctx: Ctx,
): Promise<PageRedirect | RenderedPage> {
  const resolved = await resolvePath(ctx.app, ctx.em, request);
  if (resolved.type !== 'page' || resolved.live.item.kind !== POST_KIND) {
    return answerPath(request, ctx);
  }
  const { item } = resolved.live;
  const input = await recordInput(ctx, resolved.live, { locale: resolved.locale, preview: false });
  const record = input.record as Shown;
  const near = await neighbours(ctx, resolved.locale, item.id);
  const here = near.here as PostCard;
  const names = await authorNames(ctx, [here.author]);
  const view = blogView(ctx, resolved.locale, names);
  const share = await shareOf(view, input, record, here);
  const doc = blogDocument(view, input, article(view, record, near), record.title, share);
  return keptPage(view, doc, [
    groupTag(item.sourceItemId ?? item.id),
    kindTag(siteLocales(ctx.app).fallback, POST_KIND),
  ]);
}
