// The blog's page parts (P4): a post's card, its cover (the owner's picture, or one of three drawn
// from the theme, picked by its path), the avatar, the topic links, and the newer and older pages.
// Every control is a link, so nothing needs JavaScript. All text is escaped by `html`.
import { type Html, html, localePath, sourcesOf } from '@buffcore/publish';
import type { App, Ctx } from '@buffcore/server';
import { authorHandle } from './authors.ts';
import { BLOG_PREFIX, topicSlug } from './kind.ts';
import type { PostCard } from './read.ts';

/** A message in the reader's language. */
export type Words = (key: string, values?: Record<string, unknown>) => string;

/** What every part of a blog page reads. */
export interface BlogView {
  ctx: Ctx;
  app: App;
  /** The reader's language. */
  locale: string;
  t: Words;
  /** The names of the posts' authors, by user ID. */
  names: ReadonlyMap<string, string>;
}

export function blogView(ctx: Ctx, locale: string, names: ReadonlyMap<string, string>): BlogView {
  return { ctx, app: ctx.app, locale, t: ctx.app.i18n.forLocale(locale), names };
}

/** A path under the blog, in the reader's language (`/es/blog/topics/x`). */
export const blogPath = (view: BlogView, rest = '') =>
  localePath(view.app, view.locale, `${BLOG_PREFIX}${rest}`);

export const topicPath = (view: BlogView, name: string) =>
  blogPath(view, `/topics/${encodeURIComponent(topicSlug(name))}`);

export const authorPath = (view: BlogView, id: string, name: string) =>
  blogPath(view, `/authors/${encodeURIComponent(authorHandle(id, name))}`);

/** A text's own language, when it isn't the reader's (a post shown in place). */
export const ownLang = (view: BlogView, locale: string): Html | string =>
  locale === view.locale ? '' : html` lang="${locale}" dir="auto"`;

export const day = (view: BlogView, iso: string) =>
  new Intl.DateTimeFormat(view.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(iso),
  );

export const dateOf = (view: BlogView, iso: string) =>
  html`<time datetime="${iso}">${day(view, iso)}</time>`;

/** A drawing's look from the path: the same post always gets the same one. */
const lookOf = (path: string) => [...path].reduce((n, c) => n + c.charCodeAt(0), 0) % 3;

/** The cover: the post's picture when it has a public address, else one drawn from the theme. */
export function cover(view: BlogView, post: { path: string; cover: string | null }): Html {
  const src = post.cover ? sourcesOf(view.app).mediaUrl(post.cover) : null;
  if (src) return html`<figure class="pp-cover"><img src="${src}" alt=""></figure>`;
  const look = lookOf(post.path);
  const dot = (size: string, color: string, place: string) =>
    html`<span class="pp-dot" style="inline-size:${size};background:var(--${color});${place}"></span>`;
  const dots = [
    [
      dot('40%', 'brand-tint-strong', 'inset-block-start:-10%;inset-inline-start:8%'),
      dot('28%', 'brand-solid', 'inset-block-end:-6%;inset-inline-end:12%'),
    ],
    [
      dot('56%', 'brand-tint', 'inset-block-end:-30%;inset-inline-start:-6%'),
      dot('18%', 'brand-border', 'inset-block-start:18%;inset-inline-end:20%'),
    ],
    [
      dot('34%', 'brand-solid', 'inset-block-start:16%;inset-inline-start:33%'),
      dot('12%', 'surface-page', 'inset-block-end:14%;inset-inline-end:14%'),
    ],
  ][look];
  return html`<div class="pp-cover bl-look-${look}" aria-hidden="true">${dots}</div>`;
}

/** The author's initial, in a circle. */
export const avatar = (name: string, big = false) =>
  html`<span class="pp-avatar${big ? ' bl-avatar-big' : ''}" aria-hidden="true" translate="no">${name.slice(0, 1)}</span>`;

/** A post in a list: its cover, first topic, title, summary and date. */
export function tile(view: BlogView, post: PostCard, big = false): Html {
  const href = localePath(view.app, view.locale, post.path);
  const topic = post.topics[0];
  const lang = ownLang(view, post.locale);
  return html`<a class="bl-tile${big ? ' bl-big' : ''}" href="${href}">${cover(view, post)}<span>${topic ? html`<span class="bl-kicker" translate="no"${lang}>${topic}</span>` : ''}<span class="bl-tile-title" translate="no"${lang}>${post.title}</span>${post.summary ? html`<span class="pp-muted" translate="no"${lang}>${post.summary}</span>` : ''}<span class="pp-muted">${dateOf(view, post.date)}</span></span></a>`;
}

/** The topics as links, "All" (the index) first; the open one is marked. */
export function topicLinks(view: BlogView, topics: readonly string[], active?: string): Html {
  const pill = (href: string, label: Html | string, on: boolean) =>
    html`<a class="bl-pill" href="${href}"${on ? html` aria-current="page"` : ''}>${label}</a>`;
  return html`<nav class="bl-pills" aria-label="${view.t('blog.topics')}">${pill(blogPath(view), view.t('blog.all'), active === undefined)}${topics.map((name) => pill(topicPath(view, name), html`<span translate="no">${name}</span>`, topicSlug(name) === active))}</nav>`;
}

/** Newer and older pages as links, and where the reader is. `at(n)` is page n's path. */
export function pages(
  view: BlogView,
  page: number,
  count: number,
  at: (n: number) => string,
): Html {
  if (count < 2) return html``;
  const t = view.t;
  // A chevron that points the way the page reads (mirrored right to left); on a phone, alone.
  const chevron = (d: string) =>
    html`<svg class="bl-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const turn = (n: number, rel: 'prev' | 'next', label: string) => {
    if (n < 1 || n > count) return html`<span></span>`;
    const word = html`<span class="bl-turn-word">${label}</span>`;
    return rel === 'prev'
      ? html`<a class="pp-control" href="${at(n)}" rel="prev" aria-label="${label}">${chevron('M10 3 5 8l5 5')}${word}</a>`
      : html`<a class="pp-control" href="${at(n)}" rel="next" aria-label="${label}">${word}${chevron('M6 3l5 5-5 5')}</a>`;
  };
  return html`<nav class="bl-pages" aria-label="${t('blog.pages')}">${turn(page - 1, 'prev', t('blog.newer'))}<span class="pp-muted">${t('blog.page', { page, pages: count })}</span>${turn(page + 1, 'next', t('blog.older'))}</nav>`;
}
