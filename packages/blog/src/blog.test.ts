// @vitest-environment node
// The blog end to end, on Postgres: the index at /blog (newest first, the newest large, the topics
// as links), a topic's and an author's page, a post's page (byline, cover, topics, newer and
// older, share tags), and the feed. A draft, a scheduled post, a post taken down and a live post's
// newer draft reach none of them.

import type { TestApp } from '@buffcore/modules/testing';
import {
  absolute,
  createFromTemplate,
  publishChecks,
  publishRecord,
  recordKinds,
  scheduleRecord,
  unpublishRecord,
  updateRecord,
} from '@buffcore/publish';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authorHandle, authorTag } from './authors.ts';
import { POST_KIND } from './kind.ts';
import { latestPosts } from './latest.ts';
import { readList } from './pages.ts';
import { topicsIn } from './read.ts';
import { POST_TEMPLATE } from './template.ts';
import { author, createApp, ctxOf, livePost, NO_URL, savePost, UPLOAD } from './testing.ts';

const authorAt = (id: string, name: string) => `/blog/authors/${authorHandle(id, name)}`;
const SECRETS = ['secretdraft', 'scheduledword', 'takendown', 'unreleasedword'];

describe('the blog', () => {
  let t: TestApp;
  let lena = '';
  let jun = '';
  let sync = '';
  const get = (url: string) => t.server.inject({ method: 'GET', url });

  beforeAll(async () => {
    t = await createApp();
    lena = await author(t, 'Lena Okafor');
    jun = await author(t, 'Jun Park');
    sync = await livePost(t, '/blog/faster-sync', {
      title: 'Faster sync',
      summary: 'Sync now takes seconds.',
      fields: { cover: UPLOAD, topics: ['Engineering', 'Release notes'], author: lena },
    });
    await livePost(t, '/blog/five-ways', {
      title: 'Five ways',
      fields: { topics: ['Guides'], author: jun, cover: NO_URL },
    });
    await livePost(t, '/blog/plain', { title: 'A plain post' });
    await livePost(t, '/blog/hola', { title: 'Hola', locale: 'es', fields: { topics: ['Guías'] } });
    // Never public: a draft, a scheduled post, a post taken down, and a live post's newer draft.
    await savePost(t, '/blog/draft', {
      title: 'A secretdraft post',
      fields: { topics: ['Guides'] },
    });
    const later = await savePost(t, '/blog/later', {
      title: 'A scheduledword post',
      fields: { topics: ['Guides', 'Hidden topic'], author: lena },
    });
    await scheduleRecord(ctxOf(t), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const gone = await livePost(t, '/blog/gone', {
      title: 'A takendown post',
      fields: { author: jun },
    });
    await unpublishRecord(ctxOf(t), gone);
    await updateRecord(ctxOf(t), sync, {
      content: { title: 'An unreleasedword title', fields: { topics: ['Unreleasedword'] } },
      baseVersionId: null,
      revision: null,
    });
    await drainJobs(t.app);
  });
  afterAll(() => t?.close());

  it('declares the post kind under /blog in the post layout, with a feed', () => {
    expect(recordKinds.entries(t.app).get(POST_KIND)).toMatchObject({
      layout: 'blog',
      pathPrefix: '/blog',
      listed: true,
      feed: true,
    });
  });

  it('lists live posts newest first at /blog, the newest large, with topics and the feed', async () => {
    const res = await get('/blog');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-language']).toBe('en');
    expect(res.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    const page = res.body;
    expect(page).toContain('<title>Blog · Mossgate</title>');
    expect(page).toContain(`<link rel="canonical" href="${absolute(t.app, '/blog')}">`);
    expect(page).toContain(
      `<link rel="alternate" type="application/rss+xml" title="Mossgate’s blog" href="${absolute(t.app, '/blog/rss.xml')}">`,
    );
    const titles = [...page.matchAll(/class="bl-tile-title" translate="no">([^<]+)</g)].map(
      (m) => m[1],
    );
    expect(titles).toEqual(['A plain post', 'Five ways', 'Faster sync']);
    expect(page).toContain('<a class="bl-tile bl-big" href="/blog/plain">');
    expect(page).toContain('<a class="bl-pill" href="/blog" aria-current="page">All</a>');
    for (const [slug, name] of [
      ['engineering', 'Engineering'],
      ['release-notes', 'Release notes'],
      ['guides', 'Guides'],
    ])
      expect(page).toContain(
        `<a class="bl-pill" href="/blog/topics/${slug}"><span translate="no">${name}</span></a>`,
      );
    expect(page).toContain('href="/blog/rss.xml">RSS feed</a>');
    // The feed's link at the top and again in the index's foot (P4).
    expect(page.match(/href="\/blog\/rss\.xml">RSS feed<\/a>/g)).toHaveLength(2);
    expect(page).toContain(
      '<footer class="bl-foot"><a class="pp-control bl-rss" href="/blog/rss.xml">RSS feed</a></footer>',
    );
    // A cover with an address is the picture; one without, and none, a drawing from the theme.
    expect(page).toContain(`<img src="/media/${UPLOAD}" alt="">`);
    expect(page).not.toContain(NO_URL);
    expect(page).toMatch(/<div class="pp-cover bl-look-\d" aria-hidden="true">/);
    expect(page).not.toContain('class="bl-pages"');
    expect(page).not.toMatch(/<script/);
  });

  it('lists a topic’s live posts at its slug, and an author’s at their profile', async () => {
    const topic = await get('/blog/topics/release-notes');
    expect(topic.statusCode).toBe(200);
    expect(topic.body).toContain('<h1 class="pp-title" translate="no">Release notes</h1>');
    expect(topic.body).toContain(
      '<a class="bl-pill" href="/blog/topics/release-notes" aria-current="page"><span translate="no">Release notes</span></a>',
    );
    expect(topic.body).toContain('Faster sync');
    expect(topic.body).not.toContain('A plain post');
    const moved = await get('/blog/topics/Release-Notes');
    expect([moved.statusCode, moved.headers.location]).toEqual([301, '/blog/topics/release-notes']);

    const page = (await get(authorAt(lena, 'Lena Okafor'))).body;
    expect(page).toContain('<h1 class="pp-title" translate="no">Lena Okafor</h1>');
    expect(page).toContain('<span class="pp-muted">1 post</span>');
    expect(page).toContain(
      '<span class="pp-avatar bl-avatar-big" aria-hidden="true" translate="no">L</span>',
    );
    expect(page).toContain('Faster sync');
    expect(page).not.toContain('Five ways');
  });

  it('answers the not-found page where a list has nothing', async () => {
    const missing = [
      '/blog/topics/nothing',
      '/blog/topics/hidden-topic',
      '/blog/authors/01900000-0000-7000-8000-00000000abcd',
      '/blog/authors/not-an-id',
      '/blog/authors/lena-okafor-000000',
      '/blog/page/1001',
      '/blog/page/99999',
      '/blog/page/2',
      '/blog/page/1',
      '/blog/page/x',
      '/blog/topics/guides/page',
      '/blog/topics/guides/other/2',
      '/blog/topics',
      '/blog/nothing',
    ];
    // Only an author's address as it is now answers: not a raw ID, not another name with the tag.
    missing.push(`/blog/authors/${lena}`, `/blog/authors/old-name-${authorTag(lena)}`);
    for (const path of missing) {
      const res = await get(path);
      expect([res.statusCode, res.headers['cache-control']], path).toEqual([404, 'no-store']);
    }
  });

  it('renders a post with its byline, cover, topics, newer and older posts, and share tags', async () => {
    const res = await get('/blog/five-ways');
    expect(res.statusCode).toBe(200);
    const page = res.body;
    expect(page).toContain('<title>Five ways · Mossgate</title>');
    // One rule for dates: published is first live, modified the latest publish.
    const published = /<meta property="article:published_time" content="([^"]+)">/.exec(page)?.[1];
    expect(page).toContain(`"datePublished":"${published}","dateModified":"`);
    expect(page).toContain('<meta property="article:modified_time" content="');
    expect(page).toContain('<a class="bl-all" href="/blog">All posts</a>');
    expect(page).toContain(`<a href="${authorAt(jun, 'Jun Park')}" translate="no">Jun Park</a>`);
    expect(page).toContain('· 1 min read');
    expect(page).toContain(
      '<a class="bl-pill" href="/blog/topics/guides" translate="no">Guides</a>',
    );
    expect(page).toMatch(
      /<a class="bl-turn" href="\/blog\/plain" rel="prev">.*Newer post.*A plain post/,
    );
    expect(page).toMatch(
      /<a class="bl-turn" href="\/blog\/faster-sync" rel="next">.*Next post.*Faster sync/,
    );
    expect(page).toContain('<meta property="og:type" content="article">');
    // The structured data names the author, never their profile's ID.
    expect(page).toContain('"author":{"@type":"Person","name":"Jun Park"}');
    expect(page).not.toContain(`"name":"${jun}"`);
    expect(page).toContain('application/rss+xml');

    const plain = (await get('/blog/plain')).body;
    expect(plain).not.toContain('class="pp-avatar');
    expect(plain).not.toContain('class="bl-post-topics"');
    expect(plain).not.toContain('rel="prev"');
    expect(plain).toContain('<div class="pp-cover bl-look-');
  });

  it('shows the default language’s post in place where it has no translation', async () => {
    const res = await get('/es/blog/five-ways');
    expect([res.statusCode, res.headers['content-language']]).toEqual([200, 'es']);
    expect(res.body).toContain('<p class="pp-note" role="note">');
    expect(res.body).toContain(
      '<h1 class="pp-title" translate="no" lang="en" dir="auto">Five ways</h1>',
    );
    expect(res.body).toContain('Todas las entradas');
    const index = (await get('/es/blog')).body;
    expect(index).toContain('Hola');
    // An English post with no Spanish translation is listed in place, marked as English.
    expect(index).toContain(
      '<span class="bl-tile-title" translate="no" lang="en" dir="auto">Five ways</span>',
    );
    expect(index).toContain('href="/es/blog/topics/gu%C3%ADas"');
    expect((await get('/es/blog/topics/gu%C3%ADas')).body).toContain('Hola');
  });

  it('links a post shown in place only to pages that answer and list it', async () => {
    const page = (await get('/es/blog/five-ways')).body;
    const links = [...page.matchAll(/href="(\/[^"]*)"/g)]
      .map((m) => (m[1] as string).replaceAll('&amp;', '&'))
      .filter((href) => href.startsWith('/es/blog'));
    const topic = '/es/blog/topics/guides';
    const author = `/es${authorAt(jun, 'Jun Park')}`;
    expect(links).toEqual(expect.arrayContaining(['/es/blog', topic, author]));
    expect(page).toMatch(
      /<a class="bl-turn" href="\/es\/blog\/(plain|hola|faster-sync)" rel="(prev|next)"/,
    );
    for (const href of new Set(links)) {
      const res = await get(href);
      expect([href, res.statusCode]).toEqual([href, 200]);
    }
    for (const list of ['/es/blog', topic, author]) {
      expect((await get(list)).body).toContain('href="/es/blog/five-ways"');
    }
  });

  it('leaks nothing unpublished into any list, the feed or a post', async () => {
    const paths = [
      '/blog',
      '/blog/topics/guides',
      authorAt(lena, 'Lena Okafor'),
      authorAt(jun, 'Jun Park'),
    ];
    for (const path of [...paths, '/blog/rss.xml', '/blog/faster-sync', '/blog/five-ways']) {
      const body = (await get(path)).body.toLowerCase();
      for (const secret of SECRETS) expect(body, `${path} ${secret}`).not.toContain(secret);
    }
    for (const path of ['/blog/draft', '/blog/later', '/blog/gone']) {
      expect((await get(path)).statusCode, path).toBe(404);
    }
    expect((await get('/blog/faster-sync')).body).toContain('Faster sync');
    expect(await topicsIn(ctxOf(t), 'en')).toEqual(['Engineering', 'Guides', 'Release notes']);
  });

  it('gives the newest live posts for a section of latest posts', async () => {
    const latest = await latestPosts(ctxOf(t), 'en', 2);
    expect(latest.map((p) => p.title)).toEqual(['A plain post', 'Five ways']);
    expect(latest[0]?.author).toBeNull();
    expect(latest[1]).toMatchObject({
      path: '/blog/five-ways',
      author: 'Jun Park',
      topics: ['Guides'],
    });
  });

  it('reads a list’s path, and checks only posts’ paths', async () => {
    expect(readList([])).toEqual({ list: { type: 'index' }, page: 1 });
    expect(readList(['page', '3'])).toEqual({ list: { type: 'index' }, page: 3 });
    expect(readList(['topics', 'a', 'page', '2'])).toEqual({
      list: { type: 'topic', slug: 'a' },
      page: 2,
    });
    for (const parts of [['other'], ['topics'], ['authors', 'x', 'page', '2', '3']])
      expect(readList(parts), String(parts)).toBeNull();
    const check = publishChecks.entries(t.app).get('blog.own_path');
    const record = (kind: string) => ({ kind, content: { path: '/blog' } }) as never;
    expect(await check?.(ctxOf(t), record('other.kind'))).toBeNull();
    expect(await check?.(ctxOf(t), record(POST_KIND))).toBe('blog.errors.pathTaken');
  });

  it('refuses a post at the index or a path the blog answers itself', async () => {
    for (const path of ['/blog', '/blog/topics/x', '/blog/page/2', '/blog/authors']) {
      const made = await savePost(t, path, { title: 'Taken' });
      await expect(
        publishRecord(ctxOf(t), made.itemId, {
          versionId: made.versionId,
          revision: made.revision as string,
        }),
        path,
      ).rejects.toMatchObject({ code: 'publish_refused', messageKey: 'blog.errors.pathTaken' });
    }
    // A topic name holds only letters, digits and single spaces or dashes, each slug once.
    for (const topics of [['<b>x</b>'], ['Guides', 'guides'], ['a  b']]) {
      await expect(
        savePost(t, '/blog/bad', { fields: { topics } }),
        String(topics),
      ).rejects.toThrow();
    }
  });

  it('starts a post from its template as a draft', async () => {
    const made = await createFromTemplate(ctxOf(t), POST_TEMPLATE, {
      locale: 'en',
      title: 'From the template',
      path: '/blog/from-template',
    });
    expect(made).toMatchObject({ kind: POST_KIND, status: 'draft' });
    expect((await get('/blog/from-template')).statusCode).toBe(404);
  });
});
