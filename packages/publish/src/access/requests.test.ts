// @vitest-environment node
// Editors see what waits for them: the open requests to publish, each with its record, note, who
// asked and when, and the open request on the record itself. A writer can't list them. Also: the
// MCP server's real tool list, every contract 4 action bound or later, and no requests in a privacy
// export.

import { CONTENT_ACTIONS } from '@buffcore/contracts/content';
import { actAs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { recordsPrivacy } from '../records/privacy.ts';
import { LATER, routes } from './index.ts';
import { createApp, doc, editor, owner, viaMcp, writer } from './test/app.ts';
import { callsOn } from './test/calls.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());
const { call, read, seen } = callsOn(() => t);
const REQUESTS = '/v1/admin/ext/publish/requests';
const ACCOUNT = '01900000-0000-7000-8000-0000000000c1';

it('lists open requests for an editor, with who asked; a writer can’t list them', async () => {
  const { itemId } = (await call(writer, 'POST', '', doc('/docs/listed'))).json();
  const asked = await call(writer, 'POST', `/${itemId}/request-publish`, {
    ...(await seen(itemId)),
    note: 'Please look.',
  });
  const list = (await call(editor, 'GET', REQUESTS)).json();
  expect(list.items).toEqual([
    {
      id: asked.json().itemId,
      displayId: asked.json().displayId,
      note: 'Please look.',
      by: writer.id,
      at: expect.any(String),
      record: expect.objectContaining({ itemId, path: '/docs/listed', status: 'draft' }),
    },
  ]);
  expect((await read(itemId)).requested).toEqual({
    note: 'Please look.',
    by: writer.id,
    at: list.items[0].at,
  });
  const refused = await call(writer, 'GET', REQUESTS);
  expect(refused.json()).toMatchObject({
    code: 'forbidden',
    details: { needs: ['editor', 'owner'] },
  });
  // MCP offers it to an editor's client as a read: it runs at once.
  expect((await call(viaMcp(editor), 'GET', `${REQUESTS}?limit=1`)).statusCode).toBe(200);

  await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
  expect((await call(editor, 'GET', REQUESTS)).json().items).toEqual([]);
});

it('pages the list', async () => {
  for (const path of ['/docs/page-a', '/docs/page-b']) {
    const { itemId } = (await call(writer, 'POST', '', doc(path))).json();
    await call(writer, 'POST', `/${itemId}/request-publish`, await seen(itemId));
  }
  const first = (await call(editor, 'GET', `${REQUESTS}?limit=1`)).json();
  const next = (await call(editor, 'GET', `${REQUESTS}?limit=1&cursor=${first.nextCursor}`)).json();
  expect([first.items[0].record.path, next.items[0].record.path]).toEqual([
    '/docs/page-b',
    '/docs/page-a',
  ]);
});

it('offers a writer’s MCP client its tools through the MCP server, and its draft waits', async () => {
  const mcp = (body: object) =>
    t.server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...actAs(viaMcp(writer)), accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, ...body },
    });
  const names = (await mcp({ method: 'tools/list' }))
    .json()
    .result.tools.map((tool: { name: string }) => tool.name);
  expect(names).toEqual(
    expect.arrayContaining(['publish_create_record', 'publish_request_publish']),
  );
  for (const closed of ['publish_publish_record', 'publish_delete_record', 'publish_list_requests'])
    expect(names).not.toContain(closed);
  // A tool call is the route called again with the client's own token (connect's `dispatch`),
  // which a test actor has none of: the same call through the route, as that client, waits.
  const called = await call(viaMcp(writer), 'POST', '', doc('/docs/by-tool'));
  expect(called.statusCode).toBe(202);
  expect(called.json()).toMatchObject({ waiting: { itemId: expect.any(String) } });
});

it('binds every contract 4 action, or names the slice that will', () => {
  const bound = routes.map((r) => r.route.name);
  const later = Object.keys(LATER);
  expect([...bound, ...later].sort()).toEqual(Object.keys(CONTENT_ACTIONS).sort());
  expect(bound.filter((name) => later.includes(name))).toEqual([]);
});

it('exports no requests to publish: they are staff work', async () => {
  const { itemId } = (await call(writer, 'POST', '', doc('/docs/private'))).json();
  await call(writer, 'POST', `/${itemId}/request-publish`, {
    ...(await seen(itemId)),
    note: 'Mine.',
  });
  const ctx = t.app.ctx({ actor: owner });
  const people = { accountId: ACCOUNT, userIds: [writer.id], subjects: {} };
  const [exported] = recordsPrivacy as unknown as {
    answer: (c: typeof ctx, p: typeof people) => Promise<unknown>;
  }[];
  expect(await exported?.answer(ctx, people)).toEqual({});
  expect((await read(itemId)).requested).toMatchObject({ by: writer.id, note: 'Mine.' });
});
