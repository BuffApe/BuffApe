// @vitest-environment node
// The `ape-content-hooks` skill, followed in a scratch product: a record's events reach a
// subscriber, and a check before publish refuses with a reason the editor reads. The check runs
// under publish's lock and transaction, and can never publish by itself.

import { ContentItem } from '@buffcore/modules/content';
import { Event } from '@buffcore/modules/events';
import { actAs, drainJobs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteRecord, rollBackRecord } from '../access/actions.ts';
import { RevisionEntity, ScheduleEntity } from '../records/entities.ts';
import { getRecord, scheduleRecord, unpublishRecord, updateRecord } from '../server.ts';
import { heard } from './test/extras/hooks.ts';
import { block, createApp, DOC_KIND, draft, owner, probed, publishDraft } from './test/product.ts';

describe('the content hooks, followed in a product', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e) => e as { code: string; messageKey?: string; details?: Record<string, unknown> },
    );
  const events = async (itemId: string) =>
    (
      await t.app
        .ctx()
        .em.fork()
        .find(Event, { subjectId: itemId }, { orderBy: { at: 'asc' } })
    )
      .map((e) => [e.name, e.props])
      .filter(([name]) => name !== 'content_blocks_upgraded');

  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());
  beforeEach(() => {
    heard.length = 0;
  });

  it('emits published, scheduled, unpublished, rolled back and deleted, and a subscriber hears them', async () => {
    const made = await draft(t, DOC_KIND, { path: '/docs/events', summary: 'One.' });
    const first = await publishDraft(t, made);
    const next = await updateRecord(ctx(), made.itemId, {
      baseVersionId: null,
      revision: null,
      content: { path: '/docs/moved' },
    } as never);
    await scheduleRecord(ctx(), made.itemId, {
      versionId: next.versionId,
      revision: next.revision as string,
      publishAt: '2030-01-01T00:00:00.000Z',
    });
    await scheduleRecord(ctx(), made.itemId, {
      versionId: next.versionId,
      revision: next.revision as string,
      publishAt: null,
    });
    const second = await publishDraft(t, next);
    await rollBackRecord(ctx(), made.itemId);
    await unpublishRecord(ctx(), made.itemId);
    const { path } = await getRecord(t.app, t.app.ctx().em.fork(), made.itemId);
    await deleteRecord(ctx(), made.itemId, { confirmPath: path });
    const [published, scheduled, cleared, moved, rolled, down, deleted] = await events(made.itemId);
    expect(published).toEqual([
      'content_published',
      {
        version: first.liveVersionId,
        set: expect.any(String),
        first: true,
        scheduled: false,
        moved: false,
      },
    ]);
    expect(scheduled).toEqual(['content_scheduled', { version: next.versionId, cleared: false }]);
    expect(cleared).toEqual(['content_scheduled', { version: next.versionId, cleared: true }]);
    expect(moved?.[1]).toMatchObject({ version: second.liveVersionId, first: false, moved: true });
    expect(rolled).toEqual([
      'content_rolled_back',
      { set: expect.any(String), restored: first.liveVersionId },
    ]);
    expect(down).toEqual(['content_unpublished', { version: first.liveVersionId }]);
    expect(deleted).toEqual(['content_deleted', { first_published: true }]);
    await drainJobs(t.app);
    expect(heard.map((e) => [e.name, e.subject?.id])).toEqual([
      ['content_published', made.itemId],
      ['content_published', made.itemId],
    ]);
  });

  it('marks a scheduled publish, and a rollback that takes the first version down', async () => {
    const made = await draft(t, DOC_KIND, { path: '/docs/timed', summary: 'Timed.' });
    await scheduleRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt: new Date(Date.now() - 1000).toISOString(),
    });
    await drainJobs(t.app);
    const [, published] = await events(made.itemId);
    expect(published?.[1]).toMatchObject({ scheduled: true, first: true });
    await rollBackRecord(ctx(), made.itemId);
    const rolled = (await events(made.itemId)).at(-1);
    expect(rolled).toEqual(['content_rolled_back', { set: expect.any(String) }]);
    expect(heard.filter((e) => e.subject?.id === made.itemId)).toHaveLength(1);
  });

  it('refuses a publish the product check refuses, with its reason in the editor language', async () => {
    const made = await draft(t, DOC_KIND, { path: '/docs/bare' });
    const refused = await failure(publishDraft(t, made));
    expect(refused).toMatchObject({
      code: 'publish_refused',
      messageKey: 'extras.errors.needsSummary',
      details: { check: 'extras.needs_summary' },
    });
    const item = await t.app.ctx().em.fork().findOneOrFail(ContentItem, { id: made.itemId });
    expect(item.liveVersionId).toBeNull();
    expect(await events(made.itemId)).toEqual([]);
    // Through the door, the editor reads the reason in their language.
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/ext/publish/records/${made.itemId}/publish`,
      headers: { ...actAs(owner), 'accept-language': 'es' },
      payload: { versionId: made.versionId, revision: made.revision },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'publish_refused',
      message: 'Añade un resumen antes de publicar.',
    });
    // The schedule's job meets it too: the schedule is dropped, nothing goes live.
    await scheduleRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
      publishAt: new Date(Date.now() - 1000).toISOString(),
    });
    await drainJobs(t.app);
    const after = await t.app.ctx().em.fork().findOneOrFail(ContentItem, { id: made.itemId });
    expect(after.liveVersionId).toBeNull();
    expect((await events(made.itemId)).at(-1)).toEqual([
      'content_scheduled',
      { version: made.versionId, cleared: true, reason: 'refused' },
    ]);
  });

  it('says when a schedule is cleared: by a save, by its job (stale, no revision), never when there was none', async () => {
    const schedule = (
      made: { itemId: string; versionId: string; revision?: string | null },
      at: number,
    ) =>
      scheduleRecord(ctx(), made.itemId, {
        versionId: made.versionId,
        revision: made.revision as string,
        publishAt: new Date(at).toISOString(),
      });
    // Clearing with no schedule says nothing.
    const quiet = await draft(t, DOC_KIND, { path: '/docs/quiet', summary: 'Quiet.' });
    await scheduleRecord(ctx(), quiet.itemId, {
      versionId: quiet.versionId,
      revision: quiet.revision as string,
      publishAt: null,
    });
    expect(await events(quiet.itemId)).toEqual([]);
    // A save cancels the schedule, and says so.
    const saved = await draft(t, DOC_KIND, { path: '/docs/saved', summary: 'Saved.' });
    await schedule(saved, Date.now() + 3_600_000);
    await updateRecord(ctx(), saved.itemId, {
      baseVersionId: saved.versionId,
      revision: saved.revision,
      content: { title: 'Changed' },
    } as never);
    expect(await events(saved.itemId)).toEqual([
      ['content_scheduled', { version: saved.versionId, cleared: false }],
      ['content_scheduled', { version: saved.versionId, cleared: true }],
    ]);
    // The job drops a schedule whose draft changed under it (stale), or that has no revision.
    const stale = await draft(t, DOC_KIND, { path: '/docs/stale', summary: 'Stale.' });
    const bare = await draft(t, DOC_KIND, { path: '/docs/bare-schedule', summary: 'Bare.' });
    await schedule(stale, Date.now() - 1000);
    await schedule(bare, Date.now() - 1000);
    const em = t.app.ctx().em.fork();
    await em.nativeUpdate(RevisionEntity, { itemId: stale.itemId }, { revision: 'changed' });
    await em.nativeUpdate(ScheduleEntity, { itemId: bare.itemId }, { revision: null });
    await drainJobs(t.app);
    expect((await events(stale.itemId)).at(-1)).toEqual([
      'content_scheduled',
      { version: stale.versionId, cleared: true, reason: 'stale' },
    ]);
    expect((await events(bare.itemId)).at(-1)).toEqual([
      'content_scheduled',
      { version: bare.versionId, cleared: true, reason: 'no_revision' },
    ]);
  });

  it('runs a check under the publish lock, and nothing a check does stays', async () => {
    const other = await draft(t, DOC_KIND, { path: '/docs/other', summary: 'Other.' });
    const made = await draft(t, DOC_KIND, { path: '/docs/sneaky', summary: 'Sneaky.' });
    expect(await publishDraft(t, made)).toMatchObject({ status: 'published' });
    // It held the record's lock (in the publish's transaction) and published another record...
    expect(probed).toEqual([{ locked: true, published: expect.any(String) }]);
    // ...which was rolled back with its savepoint: not live, no event.
    const still = await t.app.ctx().em.fork().findOneOrFail(ContentItem, { id: other.itemId });
    expect(still.liveVersionId).toBeNull();
    expect(await events(other.itemId)).toEqual([]);
    // An error a check throws refuses the publish.
    const boom = await draft(t, DOC_KIND, { path: '/docs/boom', summary: 'Boom.' });
    await expect(publishDraft(t, boom)).rejects.toThrow('boom');
    const down = await t.app.ctx().em.fork().findOneOrFail(ContentItem, { id: boom.itemId });
    expect(down.liveVersionId).toBeNull();
  });

  it('passes a record the checks accept, its block upgraded first', async () => {
    const made = await draft(t, 'case_study', {
      path: '/cases/checked',
      summary: 'Checked.',
      body: [block('extras.before_after', { left: 'a', right: 'b' })],
    });
    expect(await publishDraft(t, made)).toMatchObject({ status: 'published' });
  });
});
