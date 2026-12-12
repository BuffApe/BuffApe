// @vitest-environment node
// A writer's later save never goes live unseen: publish, schedule and a request name the draft's
// revision the caller saw, refused once anyone saved since; a save cancels a schedule; an Ask-first
// approval of a publish whose draft changed meanwhile is refused; a request stays open after a
// save, and the editor publishes the revision they see.

import { actAs, drainJobs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp, doc, editor, owner, viaMcp, writer } from './test/app.ts';
import { callsOn } from './test/calls.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());
const { call, read, seen, base } = callsOn(() => t);

/** A draft the writer started, and the writer's later edit to it. */
async function drafted(path: string) {
  const { itemId } = (await call(writer, 'POST', '', doc(path))).json();
  const edit = async (title: string) => {
    const saved = await call(writer, 'PUT', `/${itemId}`, {
      content: { title },
      ...(await base(itemId)),
    });
    expect(saved.statusCode).toBe(200);
  };
  return { itemId, edit };
}

it('refuses an update whose revision another save made stale', async () => {
  const { itemId } = await drafted('/docs/rev-update');
  const opened = await base(itemId);
  const first = await call(writer, 'PUT', `/${itemId}`, { content: { title: 'One' }, ...opened });
  expect(first.json()).toMatchObject({ title: 'One' });
  // Same draft version, but its text changed: the second editor's save is refused.
  expect(first.json().versionId).toBe(opened.baseVersionId);
  const second = await call(editor, 'PUT', `/${itemId}`, { content: { title: 'Two' }, ...opened });
  expect(second.json().code).toBe('draft_stale');
  expect((await read(itemId)).title).toBe('One');
});

it('cancels a schedule when the writer saves after it, so the edit never goes live unseen', async () => {
  const { itemId, edit } = await drafted('/docs/rev-schedule');
  const past = new Date(Date.now() - 1000).toISOString();
  const set = await call(editor, 'POST', `/${itemId}/schedule`, {
    ...(await seen(itemId)),
    publishAt: past,
  });
  expect(set.json()).toMatchObject({ status: 'scheduled' });
  await edit('Unreviewed');
  expect(await read(itemId)).toMatchObject({ status: 'draft', publishAt: null });
  await drainJobs(t.app);
  expect(await read(itemId)).toMatchObject({ status: 'draft', liveVersionId: null });
  // A schedule naming the revision before the edit is refused.
  const stale = {
    versionId: (await seen(itemId)).versionId,
    revision: '00000000000000000000000000000000',
  };
  const again = await call(editor, 'POST', `/${itemId}/schedule`, { ...stale, publishAt: past });
  expect(again.json().code).toBe('draft_stale');
});

it('refuses an Ask-first approval when the draft changed after the call was asked', async () => {
  await call(owner, 'POST', '/v1/admin/automation/dials/publish.publish_record', {
    dial: 'ask_first',
  });
  const { itemId, edit } = await drafted('/docs/rev-ask');
  const waits = await call(viaMcp(editor), 'POST', `/${itemId}/publish`, await seen(itemId));
  expect(waits.statusCode).toBe(202);
  await edit('Unreviewed');
  const approved = await t.server.inject({
    method: 'POST',
    url: `/v1/admin/automation/drafts/${waits.json().waiting.itemId}/approve`,
    headers: actAs(owner),
    payload: {},
  });
  expect(approved.json().code).toBe('draft_stale');
  expect(await read(itemId)).toMatchObject({ status: 'draft', liveVersionId: null });
});

it('keeps a request open after a save; the editor publishes the revision they see', async () => {
  const { itemId, edit } = await drafted('/docs/rev-request');
  const asked = await seen(itemId);
  expect((await call(writer, 'POST', `/${itemId}/request-publish`, asked)).statusCode).toBe(200);
  await edit('Changed after asking');
  expect((await read(itemId)).requested).toMatchObject({ by: writer.id });
  // The revision the request was made at is stale now: it can't be published unseen.
  expect((await call(editor, 'POST', `/${itemId}/publish`, asked)).json().code).toBe('draft_stale');
  const live = await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
  expect(live.json()).toMatchObject({ status: 'published', title: 'Changed after asking' });
  expect((await read(itemId)).requested).toBeNull();
});

it('gives every save a new random revision, the same text included, and refuses the old one', async () => {
  const { itemId } = await drafted('/docs/rev-random');
  const same = { content: { title: 'Same' } };
  const first = await call(writer, 'PUT', `/${itemId}`, { ...same, ...(await base(itemId)) });
  const opened = await base(itemId);
  const second = await call(writer, 'PUT', `/${itemId}`, { ...same, ...opened });
  expect(second.json().content).toEqual(first.json().content);
  expect(second.json().revision).toMatch(/^[0-9a-f]{32}$/);
  expect(second.json().revision).not.toBe(first.json().revision);
  const old = { versionId: opened.baseVersionId, revision: opened.revision };
  expect((await call(editor, 'POST', `/${itemId}/publish`, old)).json().code).toBe('draft_stale');
  // No publish without a revision, at any door.
  const bare = await call(editor, 'POST', `/${itemId}/publish`, { versionId: old.versionId });
  expect(bare.statusCode).toBe(400);
});

it('publishes a schedule only at the revision scheduled, else drops it', async () => {
  const { itemId } = await drafted('/docs/rev-scheduled');
  const past = new Date(Date.now() - 1000).toISOString();
  await call(editor, 'POST', `/${itemId}/schedule`, { ...(await seen(itemId)), publishAt: past });
  // The draft's revision moves on without a save's cancelling (as a write past these routes would).
  await t.app.orm.em
    .fork()
    .execute(`update publish_revisions set revision = repeat('a', 32) where item_id = ?`, [itemId]);
  await drainJobs(t.app);
  expect(await read(itemId)).toMatchObject({
    status: 'draft',
    liveVersionId: null,
    publishAt: null,
  });
});

it('takes the draft, not the live version, as an update’s base, as `get_record` says', async () => {
  const { itemId } = await drafted('/docs/rev-base');
  await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
  const live = await read(itemId);
  expect(live).toMatchObject({ draftVersionId: null, revision: null });
  const wrong = await call(writer, 'PUT', `/${itemId}`, {
    content: { title: 'Next' },
    baseVersionId: live.versionId,
    revision: null,
  });
  expect(wrong.json().code).toBe('draft_stale');
  const right = await call(writer, 'PUT', `/${itemId}`, {
    content: { title: 'Next' },
    baseVersionId: live.draftVersionId,
    revision: live.revision,
  });
  expect(right.json()).toMatchObject({ content: { title: 'Next' }, status: 'published' });
  expect(right.json().draftVersionId).not.toBe(live.versionId);
});

it('reads a draft with no revision of its own as none, until a save gives it one', async () => {
  const { itemId } = await drafted('/docs/rev-none');
  await t.app.orm.em.fork().execute('delete from publish_revisions where item_id = ?', [itemId]);
  const bare = await read(itemId);
  expect(bare.revision).toBeNull();
  expect(
    (await call(editor, 'POST', `/${itemId}/request-publish`, await seen(itemId))).statusCode,
  ).toBe(400);
  const saved = await call(writer, 'PUT', `/${itemId}`, {
    content: { title: 'Saved' },
    baseVersionId: bare.draftVersionId,
    revision: null,
  });
  expect(saved.json().revision).toMatch(/^[0-9a-f]{32}$/);
});

it('refuses a request for a record with no draft', async () => {
  const { itemId } = await drafted('/docs/rev-no-draft');
  const draft = await seen(itemId);
  await call(editor, 'POST', `/${itemId}/publish`, draft);
  const asked = await call(writer, 'POST', `/${itemId}/request-publish`, draft);
  expect(asked.json().code).toBe('no_draft');
});

it('drops a schedule with no revision when its time comes, publishing nothing', async () => {
  const { itemId } = await drafted('/docs/rev-null-schedule');
  const past = new Date(Date.now() - 1000).toISOString();
  await call(editor, 'POST', `/${itemId}/schedule`, { ...(await seen(itemId)), publishAt: past });
  await t.app.orm.em
    .fork()
    .execute('update publish_schedules set revision = null where item_id = ?', [itemId]);
  await drainJobs(t.app);
  expect(await read(itemId)).toMatchObject({
    status: 'draft',
    liveVersionId: null,
    publishAt: null,
  });
});
