// @vitest-environment node
// CT17's "done when": a scheduled post appears in the index, its topic's and its author's pages and
// `rss.xml` at its time, not before, though each was kept in the cache before. The clock is faked
// where the code reads it (`Date`) and the queue's run time is moved back by the minute, as
// publish's own schedule test does.

import type { TestApp } from '@buffcore/modules/testing';
import { PUBLISH_SCHEDULED, scheduleRecord } from '@buffcore/publish';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { authorHandle } from './authors.ts';
import { author, createApp, ctxOf, livePost, savePost } from './testing.ts';

describe('a scheduled post', () => {
  let t: TestApp;
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());
  afterEach(() => {
    vi.useRealTimers();
  });

  const aMinutePasses = async () => {
    vi.setSystemTime(Date.now() + 61_000);
    await t.app.orm.em
      .fork()
      .execute(
        `update buffcore_jobs set run_at = run_at - interval '61 seconds' where name = ? and state = 'waiting'`,
        [PUBLISH_SCHEDULED],
      );
  };

  it('shows an empty index and feed before any post is live', async () => {
    expect((await get('/blog')).body).toContain('<p class="pp-lead">No posts yet.</p>');
    const feed = (await get('/blog/rss.xml')).body;
    expect(feed).not.toContain('<item>');
    expect(feed).not.toContain('<lastBuildDate>');
  });

  it('appears in the index, its lists and the feed when its job runs, not before', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const writer = await author(t, 'Ada Lindqvist');
    await livePost(t, '/blog/older', {
      title: 'Older post',
      fields: { topics: ['Launch'], author: writer },
    });
    const made = await savePost(t, '/blog/launch', {
      title: 'Launch day',
      fields: { topics: ['Launch'], author: writer },
    });
    await scheduleRecord(ctxOf(t), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await drainJobs(t.app);
    const lists = [
      '/blog',
      '/blog/rss.xml',
      '/blog/topics/launch',
      `/blog/authors/${authorHandle(writer, 'Ada Lindqvist')}`,
    ];
    // Read (and kept) before its time: the post isn't there.
    for (const path of lists) {
      const res = await get(path);
      expect(res.statusCode, path).toBe(200);
      expect(res.body, path).toContain('Older post');
      expect(res.body, path).not.toContain('Launch day');
    }
    expect((await get('/blog/launch')).statusCode).toBe(404);
    // The only live post has no newer or older one to link.
    expect((await get('/blog/older')).body).not.toContain('class="bl-turns"');

    await aMinutePasses();
    await drainJobs(t.app);
    for (const path of lists) expect((await get(path)).body, path).toContain('Launch day');
    expect((await get('/blog/launch')).statusCode).toBe(200);
    // Newest first: the post that went live at its time leads.
    const index = (await get('/blog')).body;
    expect(index.indexOf('Launch day')).toBeLessThan(index.indexOf('Older post'));
  });
});
