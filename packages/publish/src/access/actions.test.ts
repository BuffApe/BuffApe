// @vitest-environment node
// The record actions' own edges: listing by kind, language and page; a missing record; rolling
// back without a move or without a set; a request without a note; and what a machine's waiting
// call says it changes and how to undo it.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp, doc, editor, owner, viaMcp, writer } from './test/app.ts';

const BASE = '/v1/admin/ext/publish/records';
const MISSING = '01900000-0000-7000-8000-00000000dead';

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());

const call = (actor = owner, method: 'GET' | 'POST' | 'PUT' = 'GET', url = '', payload?: object) =>
  t.server.inject({
    method,
    url: `${BASE}${url}`,
    headers: actAs(actor),
    ...(payload ? { payload } : {}),
  });

/** The record's draft as a caller saw it: what publish, schedule and a request name. */
const seen = async (itemId: string) => {
  const { draftVersionId: versionId, revision } = (await call(owner, 'GET', `/${itemId}`)).json();
  return { versionId, revision } as { versionId: string; revision: string };
};

async function published(path: string) {
  const made = (await call(owner, 'POST', '', doc(path))).json();
  await call(editor, 'POST', `/${made.itemId}/publish`, {
    versionId: made.versionId,
    revision: made.revision,
  });
  return made as { itemId: string; versionId: string; revision: string };
}

it('lists records by kind and language, a page at a time; an unknown kind is refused', async () => {
  const a = (await call(owner, 'POST', '', doc('/docs/list-a'))).json();
  const b = (await call(owner, 'POST', '', doc('/docs/list-b'))).json();
  const first = (await call(writer, 'GET', '?kind=doc&locale=en&limit=1')).json();
  expect(first.items.map((r: { itemId: string }) => r.itemId)).toEqual([b.itemId]);
  const next = (await call(writer, 'GET', `?kind=doc&limit=1&cursor=${first.nextCursor}`)).json();
  expect(next.items.map((r: { itemId: string }) => r.itemId)).toEqual([a.itemId]);
  expect((await call(writer, 'GET', '?locale=es')).json().items).toEqual([]);
  expect((await call(writer, 'GET', '?kind=tip')).json().code).toBe('kind_unknown');
  expect((await call(writer, 'GET', `/${MISSING}`)).statusCode).toBe(404);
});

it('rolls back to a version at the same path, and refuses a live version no set published', async () => {
  const { itemId } = await published('/docs/same');
  await call(editor, 'PUT', `/${itemId}`, {
    content: { title: 'Newer' },
    baseVersionId: null,
    revision: null,
  });
  await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
  const rolled = await call(editor, 'POST', `/${itemId}/roll-back`, {});
  expect(rolled.json()).toMatchObject({
    status: 'published',
    path: '/docs/same',
    title: 'Title of /docs/same',
  });

  const seeded = await published('/docs/seeded');
  await t.app.orm.em
    .fork()
    .execute('update content_versions set set_id = null where item_id = ?', [seeded.itemId]);
  expect((await call(editor, 'POST', `/${seeded.itemId}/roll-back`, {})).json().code).toBe(
    'not_live',
  );
});

it('opens a request without a note', async () => {
  const { itemId } = (await call(owner, 'POST', '', doc('/docs/plain-ask'))).json();
  const asked = await call(writer, 'POST', `/${itemId}/request-publish`, await seen(itemId));
  expect(asked.statusCode).toBe(200);
  const [row] = await t.app.orm.em
    .fork()
    .execute<{ subject: string; detail: Record<string, unknown> }[]>(
      'select subject, detail from inbox_items where id = ?',
      [asked.json().itemId],
    );
  expect(row).toEqual({
    subject: 'Title of /docs/plain-ask',
    detail: { itemId, note: null, by: writer.id, at: expect.any(String) },
  });
});

it('says what a waiting call changes, and how to undo it when it can be', async () => {
  const { itemId } = (await call(owner, 'POST', '', doc('/docs/said'))).json();
  const mcp = viaMcp(editor);
  const publish = await call(mcp, 'POST', `/${itemId}/publish`, await seen(itemId));
  const ask = await call(mcp, 'POST', `/${itemId}/request-publish`, await seen(itemId));
  const draft = async (id: string, language = 'en') =>
    (
      await t.server.inject({
        method: 'GET',
        url: `/v1/admin/automation/drafts/${id}`,
        headers: { ...actAs(owner), 'accept-language': language },
      })
    ).json();
  expect(await draft(publish.json().waiting.itemId)).toMatchObject({
    action: 'publish.publish_record',
    title: 'Publish a page',
    effects: ['The draft goes live at its path for everyone who can read it.'],
    undo: 'Roll the page back.',
  });
  expect(await draft(publish.json().waiting.itemId, 'es')).toMatchObject({
    title: 'Publicar una página',
    undo: 'Revierte la página.',
  });
  expect(await draft(ask.json().waiting.itemId)).toMatchObject({
    action: 'publish.request_publish',
    undo: null,
  });
});
