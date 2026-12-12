// @vitest-environment node
// The cache of public pages through the page door, on the test Redis: the second request is
// served without a render; publish, unpublish, a move, roll back, delete, a translation and a
// scheduled publish each change the page on the next request; previews, drafts and not-found
// pages are never kept; the clear is queued in the change's transaction (an outbox).

import type { TestApp } from '@buffcore/modules/testing';
import type { Ctx, PageRequest } from '@buffcore/server';
import { drainJobs, queuedJobs, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteRecord, rollBackRecord } from '../access/actions.ts';
import { publishRecord, unpublishRecord } from '../records/publish.ts';
import { scheduleRecord } from '../records/schedule.ts';
import { createRecord, updateRecord } from '../records/write.ts';
import { answerPath, previewRecord, type RenderedPage } from '../render/page.ts';
import { createApp, live, owner, renders } from '../render/test-app.ts';
import { cachedPage, NOT_FOUND_CACHE_CONTROL, PAGE_CACHE_CONTROL, pageStore } from './cache.ts';
import { CLEAR_PAGES, changingPages, clearAllPages, clearKind, clearPaths } from './purge.ts';
import { groupTag, kindTag, pageTags, recordTags } from './tags.ts';

describe('the cache of public pages', () => {
  let t: TestApp;
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  const ctx = () => t.app.ctx({ actor: owner });
  /** The response, and how many pages were drawn to answer it. */
  const fetch = async (url: string) => {
    const before = renders.count;
    const res = await get(url);
    return { res, drawn: renders.count - before };
  };
  const kept = async (locale: string, path: string) =>
    (await pageStore(t.app).get(`page:${locale}:${path}`)).entry;
  const edit = async (itemId: string, content: Record<string, unknown>) => {
    const draft = await updateRecord(ctx(), itemId, {
      content,
      baseVersionId: null,
      revision: null,
    });
    return { versionId: draft.versionId, revision: draft.revision as string };
  };
  const republish = async (itemId: string, content: Record<string, unknown>) =>
    publishRecord(ctx(), itemId, await edit(itemId, content));

  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  it('serves the second request from the cache, with headers safe for any cache', async () => {
    await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/kept', title: 'Kept' } });
    const first = await fetch('/docs/kept');
    expect(first).toMatchObject({ drawn: 1, res: { statusCode: 200 } });
    expect(first.res.headers['cache-control']).toBe(PAGE_CACHE_CONTROL);
    const second = await fetch('/docs/kept');
    expect(second.drawn).toBe(0);
    expect(second.res.body).toBe(first.res.body);
    expect(second.res.headers).toMatchObject({
      'cache-control': PAGE_CACHE_CONTROL,
      'content-language': 'en',
    });
    expect(second.res.headers['set-cookie']).toBeUndefined();
    // HEAD is answered from the same page.
    expect((await t.server.inject({ method: 'HEAD', url: '/docs/kept' })).statusCode).toBe(200);
  });

  it('changes the page on the next request after a publish, and keeps no draft', async () => {
    const id = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/change', title: 'Before' },
    });
    expect((await get('/docs/change')).body).toContain('Before');
    // A saved draft changes nothing public, and its preview is never kept or served.
    const draft = await edit(id, { title: 'Drafted' });
    expect(await fetch('/docs/change')).toMatchObject({ drawn: 0 });
    const preview = await previewRecord(t.app.ctx({ actor: { ...owner, preview: {} } }), id);
    expect(preview).toMatchObject({ cacheable: false });
    expect(preview.html).toContain('Drafted');
    expect((await kept('en', '/docs/change'))?.html).not.toContain('Drafted');

    const after = await updateRecord(ctx(), id, {
      content: { title: 'After' },
      baseVersionId: draft.versionId,
      revision: draft.revision,
    });
    await publishRecord(ctx(), id, {
      versionId: after.versionId,
      revision: after.revision as string,
    });
    const next = await fetch('/docs/change');
    expect(next.drawn).toBe(1);
    expect(next.res.body).toContain('After');
    expect(next.res.body).not.toContain('Before');
  });

  it('removes an unpublished page, and never keeps a not-found page', async () => {
    const id = await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/gone' } });
    await get('/docs/gone');
    await unpublishRecord(ctx(), id);
    const after = await get('/docs/gone');
    expect(after.statusCode).toBe(404);
    expect(after.headers['cache-control']).toBe(NOT_FOUND_CACHE_CONTROL);
    // A burst of random paths stores nothing.
    for (let i = 0; i < 20; i += 1) {
      const path = `/docs/random-${Math.random().toString(36).slice(2)}`;
      expect(await fetch(path)).toMatchObject({ drawn: 1, res: { statusCode: 404 } });
      expect(await kept('en', path)).toBeNull();
    }
    expect(await testRedisKeys(t.app.redis, '*:page:*/docs/random-*')).toEqual([]);
    await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/soon', title: 'Soon' } });
    expect((await get('/docs/soon')).body).toContain('Soon');
  });

  it('clears the old path after a move, and pages listing the kind', async () => {
    const id = await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/old-place' } });
    await live(t, { kind: 'doc', locale: 'en', content: { path: '/docs/sibling' } });
    await get('/docs/old-place');
    await get('/docs/sibling');
    await republish(id, { path: '/docs/new-place' });
    const old = await get('/docs/old-place');
    expect(old).toMatchObject({ statusCode: 301, headers: { location: '/docs/new-place' } });
    expect((await get('/docs/new-place')).statusCode).toBe(200);
    // The docs menu on a sibling may list it: pages of the kind in its language are cleared.
    expect(await kept('en', '/docs/sibling')).toBeNull();
  });

  it('clears a translation group: alternates and a page shown in place', async () => {
    const en = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/tongue', title: 'English words' },
    });
    expect((await get('/es/docs/tongue')).body).toContain('English words');
    expect(await kept('es', '/docs/tongue')).not.toBeNull();
    await live(t, {
      kind: 'doc',
      locale: 'es',
      sourceItemId: en,
      content: { path: '/docs/tongue', title: 'Palabras' },
    });
    expect((await get('/es/docs/tongue')).body).toContain('Palabras');
    // The English page now lists the Spanish one among its alternates.
    expect((await get('/docs/tongue')).body).toContain('/es/docs/tongue');
  });

  it('clears on roll back and on delete', async () => {
    const id = await live(t, {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/back', title: 'First' },
    });
    await republish(id, { title: 'Second' });
    expect((await get('/docs/back')).body).toContain('Second');
    await rollBackRecord(ctx(), id);
    expect((await get('/docs/back')).body).toContain('First');
    await deleteRecord(ctx(), id, { confirmPath: '/docs/back' });
    expect((await get('/docs/back')).statusCode).toBe(404);
  });

  it('clears after a scheduled publish commits, through a job queued in its transaction', async () => {
    const made = await createRecord(ctx(), {
      kind: 'doc',
      locale: 'en',
      content: { path: '/docs/timed', title: 'Timed', fields: {}, body: [] },
    });
    expect((await get('/docs/timed')).statusCode).toBe(404);
    await scheduleRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt: new Date(Date.now() - 1000).toISOString(),
    });
    await drainJobs(t.app);
    expect((await get('/docs/timed')).statusCode).toBe(200);
  });

  it('queues the clear in the change’s transaction, and rolls it back with it', async () => {
    await drainJobs(t.app);
    const id = await live(t, { kind: 'page', locale: 'en', content: { path: '/about/held' } });
    expect(await queuedJobs(t.app, CLEAR_PAGES)).toHaveLength(1);
    await drainJobs(t.app);
    await get('/about/held');
    // Inside a caller's transaction: queued in it, nothing cleared before it commits.
    await t.app.orm.em.fork().transactional(async (em) => {
      await changingPages({ ...ctx(), em }, async (_em, changed) =>
        changed(recordTags({ id, kind: 'page', locale: 'en' })),
      );
      expect(await kept('en', '/about/held')).not.toBeNull();
    });
    expect(await queuedJobs(t.app, CLEAR_PAGES)).toHaveLength(1);
    await drainJobs(t.app);
    expect(await kept('en', '/about/held')).toBeNull();
    // A change that rolls back takes its queued clear with it.
    await get('/about/held');
    const failed = changingPages(ctx(), async (_em, changed) => {
      changed(['all']);
      throw new Error('refused');
    });
    await expect(failed).rejects.toThrow('refused');
    expect(await queuedJobs(t.app, CLEAR_PAGES)).toEqual([]);
    expect(await kept('en', '/about/held')).not.toBeNull();
  });

  it('clears every page, a kind, or paths on request', async () => {
    await live(t, { kind: 'post', locale: 'en', content: { path: '/blog/one' } });
    await live(t, { kind: 'page', locale: 'en', content: { path: '/about/one' } });
    const warm = () => Promise.all(['/blog/one', '/about/one'].map(get));
    await warm();
    await clearKind(t.app, 'en', 'post');
    expect(await kept('en', '/blog/one')).toBeNull();
    expect(await kept('en', '/about/one')).not.toBeNull();
    await warm();
    await clearPaths(t.app, 'en', ['/about/one']);
    expect(await kept('en', '/about/one')).toBeNull();
    expect(await kept('en', '/blog/one')).not.toBeNull();
    await warm();
    await clearAllPages(t.app);
    expect(await kept('en', '/blog/one')).toBeNull();
    expect(await kept('en', '/about/one')).toBeNull();
  });

  it('keeps pages under the release, language and path, in the product’s Redis', async () => {
    await live(t, { kind: 'page', locale: 'en', content: { path: '/about/key' } });
    await get('/about/key');
    const release = t.app.env.APE_RELEASE;
    const value = await t.app.redis.get(`${t.app.keyPrefix}content:${release}:page:en:/about/key`);
    expect(JSON.parse(value as string)).toMatchObject({ status: 200 });
  });

  it('refuses, in Redis, a page rendered before a clear that came while it rendered', async () => {
    const store = pageStore(t.app);
    const { stamp } = await store.get('page:en:/about/race');
    await store.clear(['nothing']);
    const page = { status: 200, html: 'old', headers: {} };
    await store.set('page:en:/about/race', page, ['all'], 60, stamp);
    expect(await kept('en', '/about/race')).toBeNull();
    const now = await store.get('page:en:/about/race');
    await store.set('page:en:/about/race', page, ['all'], 60, now.stamp);
    expect(await kept('en', '/about/race')).toEqual(page);
  });

  it('leaves the clear to its job when Redis fails at once', async () => {
    const id = await live(t, { kind: 'page', locale: 'en', content: { path: '/about/retry' } });
    await drainJobs(t.app);
    await get('/about/retry');
    const failing = vi.spyOn(t.app.redis, 'eval').mockRejectedValueOnce(new Error('down'));
    await republish(id, { title: 'Retried' });
    failing.mockRestore();
    expect(await kept('en', '/about/retry')).not.toBeNull();
    await drainJobs(t.app);
    expect((await get('/about/retry')).body).toContain('Retried');
  });

  it('never keeps the old page when a publish lands while it renders', async () => {
    const id = await live(t, {
      kind: 'page',
      locale: 'en',
      content: { path: '/about/race2', title: 'Old' },
    });
    const request: PageRequest = {
      method: 'GET',
      path: '/about/race2',
      canonical: true,
      query: new URLSearchParams(),
    };
    const sent = await cachedPage(request, t.app.ctx(), async () => {
      const page = await answerPath(request, t.app.ctx());
      await republish(id, { title: 'New' });
      return page;
    });
    expect((sent as { html: string }).html).toContain('Old');
    expect(await kept('en', '/about/race2')).toBeNull();
    expect((await get('/about/race2')).body).toContain('New');
  });

  describe('what is never kept', () => {
    const request = (path: string, canonical = true): PageRequest => ({
      method: 'GET',
      path,
      canonical,
      query: new URLSearchParams(),
    });
    const page = (over: Partial<RenderedPage> = {}): RenderedPage => ({
      status: 200,
      html: '<p>page</p>',
      headers: {},
      cacheable: true,
      tags: [],
      ...over,
    });
    const twice = async (
      path: string,
      answer: () => Promise<never>,
      use: Ctx,
      canonical = true,
    ) => {
      const render = vi.fn(answer);
      await cachedPage(request(path, canonical), use, render);
      const second = await cachedPage(request(path, canonical), use, render);
      return { renders: render.mock.calls.length, second };
    };

    it('a preview, a redirect, a failure, another path or a development page', async () => {
      const preview = page({ cacheable: false, headers: { 'cache-control': 'no-store' } });
      const cases: [string, () => Promise<never>, boolean?][] = [
        ['/x/preview', async () => preview as never],
        ['/x/moved', async () => ({ redirect: '/x/new', status: 301 }) as never],
        ['/x/teapot', async () => page({ status: 418 }) as never],
        ['/x//a', async () => ({ redirect: '/x/a', status: 301 }) as never, false],
      ];
      for (const [path, answer, canonical] of cases) {
        expect((await twice(path, answer, ctx(), canonical)).renders).toBe(2);
      }
      expect((await twice('/x/preview', async () => preview as never, ctx())).second).toEqual({
        status: 200,
        html: '<p>page</p>',
        headers: { 'cache-control': 'no-store' },
      });
      const dev = { ...ctx(), app: { ...t.app, env: { ...t.app.env, APE_ENV: 'development' } } };
      expect((await twice('/x/dev', async () => page() as never, dev as Ctx)).renders).toBe(2);
    });

    it('anything, when Redis fails: the page is rendered and sent', async () => {
      const reads = vi.spyOn(t.app.redis, 'mget').mockRejectedValueOnce(new Error('down'));
      const sent = await cachedPage(request('/x/down'), ctx(), async () => page());
      expect(sent).toMatchObject({ status: 200, headers: { 'cache-control': PAGE_CACHE_CONTROL } });
      reads.mockRestore();
      const writes = vi.spyOn(t.app.redis, 'eval').mockRejectedValueOnce(new Error('down'));
      expect(await cachedPage(request('/x/down'), ctx(), async () => page())).toMatchObject({
        status: 200,
      });
      writes.mockRestore();
      expect(await kept('en', '/x/down')).toBeNull();
    });
  });

  it('tags a page by kind and group, and clears a record’s group from its source', () => {
    const input = { locale: 'es', record: { kind: 'doc' } } as never;
    expect(pageTags(input, 'r1')).toEqual([kindTag('es', 'doc'), groupTag('r1')]);
    expect(pageTags(input, null)).toEqual([kindTag('es', 'doc')]);
    expect(pageTags({ locale: 'en', record: null } as never, null)).toEqual([]);
    // A docs page in another language lists the default language's docs: it carries their kind.
    const docs = { locale: 'es', layout: 'docs', record: { kind: 'doc' } } as never;
    expect(pageTags(docs, 'r1', 'en')).toEqual([
      kindTag('es', 'doc'),
      kindTag('en', 'doc'),
      groupTag('r1'),
    ]);
    expect(pageTags(docs, null, 'es')).toEqual([kindTag('es', 'doc')]);
    expect(pageTags(input, null, 'en')).toEqual([kindTag('es', 'doc')]);
    const tags = recordTags({ id: 'b', sourceItemId: 'a', kind: 'doc', locale: 'es' });
    expect(tags).toEqual([groupTag('a'), kindTag('es', 'doc')]);
  });
});
