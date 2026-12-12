// @vitest-environment node
// The feed and paging, on Postgres: `rss.xml` is RSS 2.0 of the newest 20 live posts of its
// language, escaped, with absolute links, kept and cleared on a change; the lists page by ten.
// And XSS: a title, a summary and an author's name holding markup come out inert in the HTML and
// the feed.

import type { TestApp } from '@buffcore/modules/testing';
import { absolute, unpublishRecord } from '@buffcore/publish';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authorHandle } from './authors.ts';
import { PAGE_SIZE } from './listing.ts';
import { minutesOf } from './post.ts';
import { FEED_SIZE, xml } from './rss.ts';
import { author, BROKEN_SHARE, createApp, ctxOf, livePost, para } from './testing.ts';

const SCRIPT = '<script>alert(1)</script>';
const ATTRIBUTE = '"><img src=x onerror=alert(2)>';
const NAME = '<img src=x onerror=alert(3)>Eve & Co';

describe('the feed, paging and markup in posts', () => {
  let t: TestApp;
  let eve = '';
  let stranger = '';
  let first = '';
  const get = (url: string) => t.server.inject({ method: 'GET', url });

  beforeAll(async () => {
    t = await createApp();
    eve = await author(t, NAME);
    stranger = await author(t, 'Not Staff', false);
    await livePost(t, '/blog/xss', {
      title: SCRIPT,
      summary: ATTRIBUTE,
      fields: { author: eve, topics: ['Security'] },
      body: [
        { type: 'heading', version: 1, settings: { level: 2, text: 'A heading' } },
        para('Five words in this one.'),
      ],
    });
    await livePost(t, '/blog/stranger', { title: 'By a stranger', fields: { author: stranger } });
    await livePost(t, '/blog/broken', { title: BROKEN_SHARE });
    // 21 posts in Arabic, newer than the three English ones an Arabic reader also sees (in place):
    // three pages of the index, and more than the feed holds.
    for (let n = 1; n <= FEED_SIZE + 1; n++) {
      const id = await livePost(t, `/blog/p${n}`, { title: `منشور ${n}`, locale: 'ar' });
      if (n === 1) first = id;
    }
    await drainJobs(t.app);
  });
  afterAll(() => t?.close());

  it('is RSS 2.0 of the newest 20 live posts of its language, with absolute links', async () => {
    const res = await get('/ar/blog/rss.xml');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/rss+xml; charset=utf-8');
    expect(res.headers['content-language']).toBe('ar');
    expect(res.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    const feed = res.body;
    expect(feed.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"')).toBe(
      true,
    );
    expect(feed).toContain(`<link>${absolute(t.app, '/ar/blog')}</link>`);
    expect(feed).toContain(
      `<atom:link href="${absolute(t.app, '/ar/blog/rss.xml')}" rel="self" type="application/rss+xml"/>`,
    );
    expect(feed).toContain('<language>ar</language>');
    expect(feed.match(/<item>/g)).toHaveLength(FEED_SIZE);
    const link = absolute(t.app, '/ar/blog/p21');
    expect(feed).toContain(
      `<item><title>منشور 21</title><link>${link}</link><guid isPermaLink="true">${link}</guid><pubDate>`,
    );
    expect(feed).not.toContain('منشور 1<');
    expect(feed).toMatch(/<pubDate>\w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} GMT<\/pubDate>/);
    expect(feed.endsWith('</channel></rss>\n')).toBe(true);
  });

  it('is kept, and cleared when a post of its language changes', async () => {
    expect((await get('/ar/blog/rss.xml')).body).toContain('منشور 2<');
    await unpublishRecord(ctxOf(t), first);
    await livePost(t, '/blog/p22', { title: 'منشور 22', locale: 'ar' });
    await drainJobs(t.app);
    const after = (await get('/ar/blog/rss.xml')).body;
    expect(after).toContain('منشور 22<');
    expect(after).not.toContain('منشور 2<');
    expect(after.match(/<item>/g)).toHaveLength(FEED_SIZE);
  });

  it('pages a list by ten, newer and older as links', async () => {
    expect(PAGE_SIZE).toBe(10);
    const one = (await get('/ar/blog')).body;
    expect(one.match(/class="bl-tile[ "]/g)).toHaveLength(PAGE_SIZE);
    expect(one).toContain(
      '<a class="pp-control" href="/ar/blog/page/2" rel="next" aria-label="Older posts"><span class="bl-turn-word">Older posts</span><svg class="bl-chevron"',
    );
    expect(one).not.toContain('rel="prev"');
    const two = await get('/ar/blog/page/2');
    expect(two.statusCode).toBe(200);
    expect(two.body).toContain(
      '<a class="pp-control" href="/ar/blog" rel="prev" aria-label="Newer posts"><svg class="bl-chevron"',
    );
    expect(two.body).not.toContain('class="bl-tile bl-big"');
    expect(two.body).toContain(
      `<link rel="canonical" href="${absolute(t.app, '/ar/blog/page/2')}">`,
    );
    const three = (await get('/ar/blog/page/3')).body;
    // The last page: the oldest Arabic post, then the three English ones, in place.
    expect(three.match(/class="bl-tile[ "]/g)).toHaveLength(4);
    expect(three).toContain(
      '<span class="bl-tile-title" translate="no" lang="en" dir="auto">By a stranger</span>',
    );
    expect(three).not.toContain('rel="next"');
    expect(three).not.toContain('منشور 1<');
    expect((await get('/ar/blog/page/4')).statusCode).toBe(404);
    expect((await get('/ar/blog')).body).toContain('dir="rtl"');
  });

  it('keeps markup in a title, a summary and an author’s name inert, in the page and the feed', async () => {
    for (const path of [
      '/blog',
      '/blog/xss',
      `/blog/authors/${authorHandle(eve, NAME)}`,
      '/blog/topics/security',
    ]) {
      const page = (await get(path)).body;
      expect(page, path).not.toContain(SCRIPT);
      expect(page, path).not.toContain('<img src=x');
      expect(page, path).not.toMatch(/<script(?! type="application\/ld\+json")/);
    }
    const post = (await get('/blog/xss')).body;
    expect(post).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(post).toContain('&quot;&gt;&lt;img src=x onerror=alert(2)&gt;');
    expect(post).toContain('&lt;img src=x onerror=alert(3)&gt;Eve &amp; Co</a>');
    // The structured data's `<` is escaped too.
    expect(post).toContain('"name":"\\u003cimg src=x onerror=alert(3)\\u003eEve \\u0026 Co"');
    const feed = (await get('/blog/rss.xml')).body;
    expect(feed).toContain('<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>');
    expect(feed).toContain(
      '<description>&quot;&gt;&lt;img src=x onerror=alert(2)&gt;</description>',
    );
    expect(feed).toContain(
      '<dc:creator>&lt;img src=x onerror=alert(3)&gt;Eve &amp; Co</dc:creator>',
    );
    expect(feed).toContain('<category>Security</category>');
    expect(xml("a\u0000b\u001fc'")).toBe('abc&apos;');
  });

  it('names only an active operator as an author, and keeps a page whose share tags fail', async () => {
    const page = (await get('/blog/stranger')).body;
    expect(page).not.toContain('Not Staff');
    expect(page).not.toContain('class="pp-avatar');
    expect((await get(`/blog/authors/${authorHandle(stranger, 'Not Staff')}`)).statusCode).toBe(
      404,
    );
    expect((await get('/blog/rss.xml')).body).not.toContain('Not Staff');
    const broken = await get('/blog/broken');
    expect(broken.statusCode).toBe(200);
    expect(broken.body).not.toContain('og:type');
    expect(broken.body).toContain('<h1 class="pp-title" translate="no">Broken share</h1>');
  });

  it('reads a minute for every 200 words, at least one', () => {
    expect(minutesOf([para('one two')])).toBe(1);
    expect(minutesOf([para(Array(600).fill('word').join(' '))])).toBe(3);
  });
});
