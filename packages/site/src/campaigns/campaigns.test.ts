// @vitest-environment node
// Campaign dates end to end, on a fake clock, in a product with publish and site: the fields are
// kept in UTC and never lead off the site; before its start a live page is 404 and out of the
// sitemap, and a clear at the start shows it; after its end its path answers a 302 to `afterEnd` (or 404), the sitemap drops it, and its kept
// page is cleared by the job at the end and never kept past the end; the target must be a shown
// live page, so no draft is revealed and no loop forms.
import type { TestApp } from '@buffcore/modules/testing';
import {
  answerPath,
  createRecord,
  pageStore,
  type RenderedPage,
  recordPageHandler,
  scheduleRecord,
  shownAt,
} from '@buffcore/publish';
import type { JobDef } from '@buffcore/server';
import { drainJobs, queuedJobs } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PAGE_KIND } from '../kind/index.ts';
import { createApp, owner, publishDraft, request } from '../test-app.ts';
import { CAMPAIGN_CHANGED, campaignJobs } from './index.ts';

const HOUR = 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();

describe('campaign dates', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const answer = async (path: string) =>
    (await answerPath(request(path), t.app.ctx())) as RenderedPage & {
      redirect?: string;
      status: number;
    };
  const sitemap = async () =>
    (await t.server.inject({ method: 'GET', url: '/sitemap.xml' })).body as string;
  const kept = async (path: string) => (await pageStore(t.app).get(`page:en:${path}`)).entry;
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e) => e as { code: string; messageKey?: string },
    );
  const draft = (path: string, fields: Record<string, unknown>, locale = 'en') =>
    createRecord(ctx(), {
      kind: PAGE_KIND,
      locale,
      content: { title: `Page ${path}`, path, fields, body: [] },
    });
  const live = async (path: string, fields: Record<string, unknown> = {}) => {
    const made = await draft(path, fields);
    await publishDraft(t, made);
    return made;
  };
  /** The clock moves on by `ms`, the queue's with it. */
  const later = async (ms: number) => {
    vi.setSystemTime(Date.now() + ms);
    await t.app.orm.em
      .fork()
      .execute(
        `update buffcore_jobs set run_at = run_at - (? || ' milliseconds')::interval where state = 'waiting'`,
        [String(ms)],
      );
  };

  beforeAll(async () => {
    t = await createApp();
    await live('/pricing');
  });
  afterAll(() => t?.close());
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps dates in UTC and refuses a target off the site', async () => {
    const made = await draft('/offer', {
      campaignStart: '2026-01-01T09:00:00+02:00',
      campaignEnd: '2026-01-31T23:59:00-05:00',
      afterEnd: '/pricing',
    });
    expect(made.content.fields).toMatchObject({
      campaignStart: '2026-01-01T07:00:00.000Z',
      campaignEnd: '2026-02-01T04:59:00.000Z',
    });
    for (const afterEnd of ['https://example.com', '//example.com/x', '/v1/x', 'pricing']) {
      expect(await failure(draft('/offer-bad', { afterEnd }))).toMatchObject({
        code: 'validation_failed',
      });
    }
    expect(await failure(draft('/offer-late', { campaignEnd: '2026-01-31' }))).toMatchObject({
      code: 'validation_failed',
    });
    const byId = await draft('/offer-id', { afterEnd: made.itemId });
    expect(byId.content.fields).toEqual({ menu: 'shown', afterEnd: made.itemId });
  });

  it('hides a page live before its start, and shows it at the start', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const start = Date.now() + 3 * 60_000;
    const made = await draft('/soon', { campaignStart: iso(start) });
    // A schedule set before the start publishes then; the page waits for its start.
    await scheduleRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt: iso(Date.now() + 60_000),
    });
    await later(61_000);
    await drainJobs(t.app);
    expect(await queuedJobs(t.app, CAMPAIGN_CHANGED)).toHaveLength(1);
    expect((await answer('/soon')).status).toBe(404);
    expect(await sitemap()).not.toContain('/soon<');
    // The kept sitemap lasts no longer than the start.
    const key = `${t.app.keyPrefix}content:${t.app.env.APE_RELEASE}:sitemap:*:/sitemap.xml`;
    expect(await t.app.redis.ttl(key)).toBeLessThanOrEqual(120);
    await later(2 * 60_000);
    await drainJobs(t.app);
    expect((await answer('/soon')).status).toBe(200);
    expect(await sitemap()).toContain('/soon<');
  });

  it('refuses an end before the start and a target that is the page itself', async () => {
    const now = Date.now();
    const dates = await draft('/backwards', {
      campaignStart: iso(now - HOUR),
      campaignEnd: iso(now - 2 * HOUR),
    });
    expect(await failure(publishDraft(t, dates))).toMatchObject({
      messageKey: 'site.errors.campaignDates',
    });
    const self = await draft('/self', { afterEnd: '/self' });
    expect(await failure(publishDraft(t, self))).toMatchObject({
      messageKey: 'site.errors.campaignLoop',
    });
  });

  it('after its end redirects to its target (302), leaves the sitemap and the cache', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const end = Date.now() + 2 * 60_000;
    await live('/spring', { campaignEnd: iso(end), afterEnd: '/pricing' });
    await drainJobs(t.app);
    expect(await queuedJobs(t.app, CAMPAIGN_CHANGED)).toHaveLength(1);
    const first = await recordPageHandler(request('/spring'), t.app.ctx());
    expect(first).toMatchObject({ status: 200 });
    expect(await kept('/spring')).not.toBeNull();
    // Kept no longer than the end: a missed job can't serve it.
    const key = `${t.app.keyPrefix}content:${t.app.env.APE_RELEASE}:page:en:/spring`;
    expect(await t.app.redis.ttl(key)).toBeLessThanOrEqual(120);
    expect(await sitemap()).toContain('/spring<');

    await later(2 * 60_000 + 1000);
    expect(await answer('/spring')).toEqual({ redirect: '/pricing', status: 302 });
    expect(await answer('/es/spring')).toEqual({ redirect: '/es/pricing', status: 302 });
    await drainJobs(t.app);
    expect(await kept('/spring')).toBeNull();
    expect(await sitemap()).not.toContain('/spring<');
    expect(await sitemap()).toContain('/pricing<');
    expect(await recordPageHandler(request('/spring'), t.app.ctx())).toEqual({
      redirect: '/pricing',
      status: 302,
    });
  });

  it('keeps a page ending within a second not at all', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    await live('/flash', { campaignEnd: iso(Date.now() + 500) });
    expect(await recordPageHandler(request('/flash'), t.app.ctx())).toMatchObject({ status: 200 });
    expect(await kept('/flash')).toBeNull();
  });

  it('leads a translated campaign to its target shown in place when it lacks a translation', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const end = iso(Date.now() + 60_000);
    const spring = await live('/spring-sale', { campaignEnd: end, afterEnd: '/pricing' });
    const spanish = await createRecord(ctx(), {
      kind: PAGE_KIND,
      locale: 'es',
      sourceItemId: spring.itemId,
      content: {
        title: 'Primavera',
        path: '/primavera',
        fields: { campaignEnd: end, afterEnd: '/pricing' },
        body: [],
      },
    });
    await publishDraft(t, spanish);
    await later(61_000);
    // `/pricing` has no Spanish page: the English one shows at `/es/pricing`.
    expect(await answer('/es/primavera')).toEqual({ redirect: '/es/pricing', status: 302 });
    expect((await answer('/es/pricing')).status).toBe(200);
  });

  it('leads to a record by ID, and answers 404 without a target or with one not live', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const end = iso(Date.now() + HOUR);
    const target = await live('/plans');
    const hidden = await draft('/unannounced', {});
    const other = await live('/other-end', { campaignEnd: end, afterEnd: '/loop-b' });
    await live('/by-id', { campaignEnd: end, afterEnd: target.itemId });
    await live('/to-draft', { campaignEnd: end, afterEnd: '/unannounced' });
    await live('/to-draft-id', { campaignEnd: end, afterEnd: hidden.itemId });
    await live('/to-nothing', { campaignEnd: end });
    await live('/to-missing', { campaignEnd: end, afterEnd: '/nowhere' });
    await live('/loop-b', { campaignEnd: end, afterEnd: '/other-end' });
    expect(other).toBeDefined();
    await later(HOUR + 1000);
    expect(await answer('/by-id')).toEqual({ redirect: '/plans', status: 302 });
    for (const path of ['/to-draft', '/to-draft-id', '/to-nothing', '/to-missing', '/loop-b']) {
      const res = await answer(path);
      expect(res.status, path).toBe(404);
      expect(res.html).not.toContain('Page /unannounced');
    }
    expect((await answer('/other-end')).status).toBe(404);
  });

  it('reads no window on pages without dates or of other kinds', () => {
    expect(shownAt(t.app, { kind: PAGE_KIND, fields: { menu: 'shown' } })).toEqual({
      state: 'shown',
      until: null,
    });
    expect(shownAt(t.app, { kind: 'other.help', fields: { campaignEnd: iso(0) } })).toEqual({
      state: 'shown',
      until: null,
    });
    const soonest = iso(Date.now() + HOUR);
    expect(
      shownAt(t.app, { kind: PAGE_KIND, fields: { campaignStart: iso(0), campaignEnd: soonest } }),
    ).toEqual({ state: 'shown', until: new Date(soonest) });
  });

  it('queues nothing for a page taken down, deleted, without an end or another kind', async () => {
    const run = (on: string) =>
      (campaignJobs.find((j) => j.on === on) as JobDef).run as (p: unknown, c: unknown) => unknown;
    const before = (await queuedJobs(t.app, CAMPAIGN_CHANGED)).length;
    const plain = await live('/plain');
    const c = t.app.ctx();
    await run('content_rolled_back')({ subject: { id: plain.itemId } }, c);
    await run('content_rolled_back')(
      { subject: { id: '01900000-0000-7000-8000-0000000000ff' } },
      c,
    );
    await run('content_rolled_back')({ subject: null }, c);
    const help = await createRecord(ctx(), {
      kind: 'other.help',
      locale: 'en',
      content: { title: 'Help', path: '/help/x', fields: {}, body: [] },
    });
    await publishDraft(t, help);
    await run('content_published')({ subject: { id: help.itemId } }, c);
    const unpublished = await draft('/never', { campaignEnd: iso(Date.now() + HOUR) });
    await run('content_published')({ subject: { id: unpublished.itemId } }, c);
    expect(await queuedJobs(t.app, CAMPAIGN_CHANGED)).toHaveLength(before);
  });
});
