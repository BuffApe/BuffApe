// @vitest-environment node
// Scheduled publishing: a record scheduled a minute ahead is live when its job runs a minute
// later, not before. The clock is faked in both places that read it: the code's `Date`, and the
// queue's run time, moved back by the minute instead of waiting for it.

import type { TestApp } from '@buffcore/modules/testing';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createRecord,
  getRecord,
  publishRecord,
  scheduleRecord,
  unpublishRecord,
  updateRecord,
} from './index.ts';
import { PUBLISH_SCHEDULED } from './schedule.ts';
import { createApp, doc, owner } from './test-app.ts';

describe('scheduled publishing', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());
  afterEach(() => {
    vi.useRealTimers();
  });

  const ctx = () => t.app.ctx({ actor: owner });
  const read = (itemId: string) => getRecord(t.app, t.app.orm.em.fork(), itemId);
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  /** A minute and a second pass: the code's clock and the queue's both move on. */
  const aMinutePasses = async () => {
    vi.setSystemTime(Date.now() + 61_000);
    await sql(
      `update buffcore_jobs set run_at = run_at - interval '61 seconds' where name = ? and state = 'waiting'`,
      [PUBLISH_SCHEDULED],
    );
  };

  it('publishes a record scheduled a minute ahead when its job runs, not before', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const made = await createRecord(ctx(), doc('/docs/launch'));
    const publishAt = new Date(Date.now() + 60_000).toISOString();
    await scheduleRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt,
    });
    await drainJobs(t.app);
    expect(await read(made.itemId)).toMatchObject({ status: 'scheduled', publishAt });

    await aMinutePasses();
    await drainJobs(t.app);
    const live = await read(made.itemId);
    expect(live).toMatchObject({
      status: 'published',
      publishAt: null,
      liveVersionId: made.versionId,
    });
    // Published as a set of one, approved by the person who scheduled it.
    const [set] = await sql<{ state: string; approved_by: string }>(
      'select s.state, s.approved_by from content_sets s join content_versions v on v.set_id = s.id where v.id = ?',
      [made.versionId],
    );
    expect(set).toEqual({ state: 'published', approved_by: owner.id });
  });

  it('follows a moved time, and does nothing once cleared or published by hand', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const moved = await createRecord(ctx(), doc('/docs/moved'));
    const soon = new Date(Date.now() + 60_000).toISOString();
    const later = new Date(Date.now() + 120_000).toISOString();
    await scheduleRecord(ctx(), moved.itemId, {
      versionId: moved.versionId,
      revision: moved.revision as string,
      publishAt: soon,
    });
    await scheduleRecord(ctx(), moved.itemId, {
      versionId: moved.versionId,
      revision: moved.revision as string,
      publishAt: later,
    });
    await aMinutePasses();
    await drainJobs(t.app);
    expect((await read(moved.itemId)).status).toBe('scheduled');
    await aMinutePasses();
    await drainJobs(t.app);
    expect((await read(moved.itemId)).status).toBe('published');

    const cleared = await createRecord(ctx(), doc('/docs/cleared'));
    const at = new Date(Date.now() + 60_000).toISOString();
    await scheduleRecord(ctx(), cleared.itemId, {
      versionId: cleared.versionId,
      revision: cleared.revision as string,
      publishAt: at,
    });
    const off = await scheduleRecord(ctx(), cleared.itemId, {
      versionId: cleared.versionId,
      revision: cleared.revision as string,
      publishAt: null,
    });
    expect(off).toMatchObject({ status: 'draft', publishAt: null });
    await aMinutePasses();
    await drainJobs(t.app);
    expect((await read(cleared.itemId)).status).toBe('draft');

    const byHand = await createRecord(ctx(), doc('/docs/by-hand'));
    await scheduleRecord(ctx(), byHand.itemId, {
      versionId: byHand.versionId,
      revision: byHand.revision as string,
      publishAt: at,
    });
    await publishRecord(ctx(), byHand.itemId, {
      versionId: byHand.versionId,
      revision: byHand.revision as string,
    });
    await updateRecord(ctx(), byHand.itemId, {
      content: { title: 'Next' },
      baseVersionId: null,
      revision: null,
    });
    await aMinutePasses();
    await drainJobs(t.app);
    expect(await read(byHand.itemId)).toMatchObject({ status: 'published', versionNo: 2 });
  });

  it('runs a job that comes early again for the rest of the time', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const early = await createRecord(ctx(), doc('/docs/early'));
    const publishAt = new Date(Date.now() + 60_000).toISOString();
    await scheduleRecord(ctx(), early.itemId, {
      versionId: early.versionId,
      revision: early.revision as string,
      publishAt,
    });
    // The queue's clock runs ahead of the code's.
    await sql(`update buffcore_jobs set run_at = now() - interval '1 second' where name = ?`, [
      PUBLISH_SCHEDULED,
    ]);
    await drainJobs(t.app);
    expect((await read(early.itemId)).status).toBe('scheduled');
    await aMinutePasses();
    await drainJobs(t.app);
    expect((await read(early.itemId)).status).toBe('published');
  });

  it('drops a schedule whose draft is gone when it comes due', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const gone = await createRecord(ctx(), doc('/docs/gone-draft'));
    const publishAt = new Date(Date.now() + 60_000).toISOString();
    await scheduleRecord(ctx(), gone.itemId, {
      versionId: gone.versionId,
      revision: gone.revision as string,
      publishAt,
    });
    // Its draft published another way (content's own sets), leaving the schedule behind.
    await sql(
      'update content_items set live_version_id = draft_version_id, draft_version_id = null where id = ?',
      [gone.itemId],
    );
    await aMinutePasses();
    await drainJobs(t.app);
    expect(await sql('select * from publish_schedules where item_id = ?', [gone.itemId])).toEqual(
      [],
    );
    // It never reads "scheduled" past its time.
    expect(await read(gone.itemId)).toMatchObject({ status: 'published', publishAt: null });
  });

  it('still publishes a scheduled draft of a record taken down meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const made = await createRecord(ctx(), doc('/docs/back-later'));
    await publishRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    const draft = await updateRecord(ctx(), made.itemId, {
      content: { title: 'Back' },
      baseVersionId: null,
      revision: null,
    });
    const publishAt = new Date(Date.now() + 60_000).toISOString();
    await scheduleRecord(ctx(), made.itemId, {
      versionId: draft.versionId,
      revision: draft.revision as string,
      publishAt,
    });
    expect((await unpublishRecord(ctx(), made.itemId)).status).toBe('scheduled');
    await aMinutePasses();
    await drainJobs(t.app);
    expect(await read(made.itemId)).toMatchObject({
      status: 'published',
      liveVersionId: draft.versionId,
      title: 'Back',
    });
  });

  /**
   * The job comes due and starts while another write holds the record and changes its schedule:
   * it waits for the lock, then reads the schedule that write left, never the one it was queued
   * for.
   */
  const raceWith = async (
    change: (
      c: ReturnType<typeof ctx>,
      itemId: string,
      versionId: string,
      revision: string,
    ) => Promise<unknown>,
  ) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const made = await createRecord(ctx(), doc(`/docs/race-${raced++}`));
    const publishAt = new Date(Date.now() + 60_000).toISOString();
    await scheduleRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt,
    });
    await aMinutePasses();
    let job: Promise<void> | undefined;
    await t.app.orm.em.fork().transactional(async (em) => {
      await em.execute('select id from content_items where id = ? for update', [made.itemId]);
      job = drainJobs(t.app);
      await new Promise((done) => setTimeout(done, 500)); // the job is now waiting on the lock
      await change({ ...ctx(), em }, made.itemId, made.versionId, made.revision as string);
    });
    await job;
    return read(made.itemId);
  };
  let raced = 0;

  it('publishes nothing when the schedule is cleared while its job waits for the record', async () => {
    const record = await raceWith((c, itemId, versionId, revision) =>
      scheduleRecord(c, itemId, { versionId, revision, publishAt: null }),
    );
    expect(record).toMatchObject({ status: 'draft', liveVersionId: null, publishAt: null });
  });

  it('publishes nothing when the schedule moves later while its job waits for the record', async () => {
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const record = await raceWith((c, itemId, versionId, revision) =>
      scheduleRecord(c, itemId, { versionId, revision, publishAt: later }),
    );
    expect(record).toMatchObject({ status: 'scheduled', liveVersionId: null, publishAt: later });
  });

  it('refuses to schedule without a draft, or a draft that changed', async () => {
    const made = await createRecord(ctx(), doc('/docs/no-draft'));
    await publishRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    const at = new Date(Date.now() + 60_000).toISOString();
    await expect(
      scheduleRecord(ctx(), made.itemId, {
        versionId: made.versionId,
        revision: made.revision as string,
        publishAt: at,
      }),
    ).rejects.toMatchObject({ code: 'no_draft' });
    const next = await updateRecord(ctx(), made.itemId, {
      content: { title: 'Next' },
      baseVersionId: null,
      revision: null,
    });
    await expect(
      scheduleRecord(ctx(), made.itemId, {
        versionId: made.versionId,
        revision: made.revision as string,
        publishAt: at,
      }),
    ).rejects.toMatchObject({ code: 'draft_stale' });
    expect(
      (
        await scheduleRecord(ctx(), made.itemId, {
          versionId: next.versionId,
          revision: next.revision as string,
          publishAt: at,
        })
      ).status,
    ).toBe('published');
  });
});
