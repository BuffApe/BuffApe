// The blog's lists (P4): the index (`/blog`, the newest post large and the rest in a grid, the
// topics as links, the feed's link above and below), a topic's page (`/blog/topics/<slug>`: the
// posts naming any topic with that slug) and an author's (`/blog/authors/<name>-<tag>`), each paged
// (`…/page/2`), newest first, the posts a reader of the language sees (`read.ts`). A page past the
// last, a topic no post holds and an author with no post are null: the caller answers publish's
// not-found page.
import { html, localePath, type RenderedPage } from '@buffcore/publish';
import type { Ctx } from '@buffcore/server';
import { authorNames, findAuthor } from './authors.ts';
import { blogDocument, keptPage, listInput } from './frame.ts';
import { BLOG_PREFIX, topicSlug } from './kind.ts';
import { listPosts, type PostCard, topicNames, topicsIn } from './read.ts';
import { avatar, type BlogView, blogPath, blogView, pages, tile, topicLinks } from './view.ts';

/** Posts on a page of a list: the newest one large, then three rows of three. */
export const PAGE_SIZE = 10;

/** Which list, and its path without the page part (`/blog/topics/guides`, as the reader asks). */
export type List =
  | { type: 'index' }
  | { type: 'topic'; slug: string }
  | { type: 'author'; handle: string };

const grid = (view: BlogView, posts: readonly PostCard[]) =>
  posts.length ? html`<div class="bl-grid">${posts.map((p) => tile(view, p))}</div>` : '';

function head(view: BlogView, list: List, title: string, count: number) {
  if (list.type === 'author') {
    return html`<header class="bl-author">${avatar(title, true)}<span><h1 class="pp-title" translate="no">${title}</h1><span class="pp-muted">${view.t('blog.author.posts', { count })}</span></span></header>`;
  }
  return html`<h1 class="pp-title"${list.type === 'topic' ? html` translate="no"` : ''}>${title}</h1>`;
}

/** Which posts a list shows, its title and its address after `/blog`; null when it has none. */
async function resolveList(ctx: Ctx, locale: string, list: List) {
  if (list.type === 'index') return { filter: {}, title: null, base: '' };
  if (list.type === 'topic') {
    const names = (await topicNames(ctx, locale)).filter((n) => topicSlug(n) === list.slug);
    if (!names.length) return null;
    const base = `/topics/${encodeURIComponent(list.slug)}`;
    return { filter: { topics: names }, title: names[0] as string, base };
  }
  // Only the address as it is now: another name with the tag, or a raw ID, is a 404.
  const found = await findAuthor(ctx, list.handle);
  if (!found || found.handle !== list.handle) return null;
  const base = `/authors/${encodeURIComponent(found.handle)}`;
  return { filter: { author: found.id }, title: found.name, base };
}

/** One page of a list in `locale`, or null when there is nothing to show at that page. */
export async function listPage(
  ctx: Ctx,
  locale: string,
  list: List,
  page: number,
): Promise<RenderedPage | null> {
  const found = await resolveList(ctx, locale, list);
  if (!found) return null;
  const own = (n: number) => `${BLOG_PREFIX}${n > 1 ? `${found.base}/page/${n}` : found.base}`;
  const at = (n: number) => localePath(ctx.app, locale, own(n));
  const { posts, total } = await listPosts(ctx, locale, found.filter, {
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const count = Math.ceil(total / PAGE_SIZE);
  if (!posts.length && (page > 1 || list.type !== 'index')) return null;
  const names = await authorNames(
    ctx,
    posts.map((p) => p.author),
  );
  const view = blogView(ctx, locale, names);
  const t = view.t;
  const title = found.title ?? t('blog.title');
  const big = list.type === 'index' && page === 1 ? posts[0] : undefined;
  const rest = big ? posts.slice(1) : posts;
  const topics =
    list.type === 'author'
      ? ''
      : topicLinks(
          view,
          await topicsIn(ctx, locale),
          list.type === 'topic' ? list.slug : undefined,
        );
  const feedHref = blogPath(view, '/rss.xml');
  const feed =
    list.type === 'index'
      ? html`<a class="pp-control bl-rss" href="${feedHref}">${t('blog.rss.link')}</a>`
      : '';
  const foot = list.type === 'index' ? html`<footer class="bl-foot">${feed}</footer>` : '';
  const empty = posts.length ? '' : html`<p class="pp-lead">${t('blog.empty')}</p>`;
  const main = html`<div class="bl-wrap"><header class="bl-head"><div class="bl-head-row"><div>${head(view, list, title, total)}</div>${feed}</div>${topics}</header>${empty}${big ? tile(view, big, true) : ''}${grid(view, rest)}${pages(view, page, count, at)}${foot}</div>`;
  const input = await listInput(view, own(page));
  const pageTitle = page > 1 ? t('blog.pageTitle', { title, page }) : title;
  return keptPage(view, blogDocument(view, input, main, pageTitle));
}
