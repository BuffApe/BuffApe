// @vitest-environment node
// Who may write and publish records, through every door (contract 4): the console, an API key,
// an MCP client and an agent. A writer drafts and asks; an editor publishes; a machine's call
// meets its dial; only the Owner deletes, and only in the console; every call leaves an audit line
// naming the person, and the client when one called.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import { type Actor, runAction } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiKey, CLIENT, createApp, doc, editor, KEY, owner, viaMcp, writer } from './test/app.ts';

const BASE = '/v1/admin/ext/publish/records';

let t: TestApp;
beforeAll(async () => {
  t = await createApp();
});
afterAll(() => t?.close());

type Method = 'GET' | 'POST' | 'PUT';
const call = (actor: Actor, method: Method, url: string, payload?: object) =>
  t.server.inject({
    method,
    url: `${BASE}${url}`,
    headers: actAs(actor),
    ...(payload ? { payload } : {}),
  });

/** A record an editor-free Owner drafted in the console, with its draft's version. */
async function drafted(
  path: string,
): Promise<{ itemId: string; versionId: string; revision: string }> {
  const made = await call(owner, 'POST', '', doc(path));
  expect(made.statusCode).toBe(200);
  return made.json();
}

/** Every write but a draft's, as a writer would try it on a drafted record. */
const editorsWrites = (itemId: string, draft: { versionId: string; revision: string }) =>
  [
    ['POST', `/${itemId}/publish`, draft],
    ['POST', `/${itemId}/schedule`, { ...draft, publishAt: new Date().toISOString() }],
    ['POST', `/${itemId}/unpublish`, {}],
    ['POST', `/${itemId}/roll-back`, {}],
  ] as const;

/** The record's draft as a caller saw it: what publish, schedule and a request name. */
const seen = async (itemId: string) => {
  const { draftVersionId: versionId, revision } = (await call(owner, 'GET', `/${itemId}`)).json();
  return { versionId, revision } as { versionId: string; revision: string };
};

/** The draft an update starts from, as its editor opened it. */
const base = async (itemId: string) => {
  const { versionId, revision } = await seen(itemId);
  return { baseVersionId: versionId, revision };
};

const statusOf = async (itemId: string) => (await call(owner, 'GET', `/${itemId}`)).json().status;

describe('the roles', () => {
  it('are the product’s to give: an Owner makes a key that carries only writer', async () => {
    const operators = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/operators',
      headers: actAs(owner),
    });
    expect(operators.json().availableRoles).toEqual(['owner', 'writer', 'editor']);
    const made = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/api-keys',
      headers: actAs(owner),
      payload: { kind: 'api', name: 'Writer key', roles: ['writer'] },
    });
    expect(made.statusCode).toBe(200);
    const headers = { 'x-api-key': made.json().secret };
    const { itemId } = await drafted('/docs/real-key');
    const read = await t.server.inject({ method: 'GET', url: `${BASE}/${itemId}`, headers });
    expect(read.statusCode).toBe(200);
    const refused = await t.server.inject({
      method: 'POST',
      url: `${BASE}/${itemId}/publish`,
      headers,
      payload: await seen(itemId),
    });
    expect(refused.json()).toMatchObject({
      code: 'forbidden',
      details: { needs: ['editor', 'owner'] },
    });
    const unknown = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/api-keys',
      headers: actAs(owner),
      payload: { kind: 'api', name: 'Other', roles: ['author'] },
    });
    expect(unknown.json()).toMatchObject({
      code: 'validation_failed',
      details: { unknownRoles: ['author'] },
    });
  });
});

describe('a writer', () => {
  it('drafts and edits in the console, but can’t publish, schedule, take down or delete', async () => {
    const made = await call(writer, 'POST', '', doc('/docs/writer'));
    expect(made.statusCode).toBe(200);
    const { itemId } = made.json();
    const edited = await call(writer, 'PUT', `/${itemId}`, {
      content: { title: 'Edited' },
      ...(await base(itemId)),
    });
    expect(edited.json()).toMatchObject({ title: 'Edited', status: 'draft' });
    expect((await call(writer, 'GET', '')).json().items.length).toBeGreaterThan(0);
    for (const [method, url, body] of editorsWrites(itemId, await seen(itemId))) {
      const refused = await call(writer, method, url, body);
      expect(refused.statusCode, url).toBe(403);
      expect(refused.json(), url).toMatchObject({
        code: 'forbidden',
        details: { needs: ['editor', 'owner'] },
      });
    }
    const deleted = await call(writer, 'POST', `/${itemId}/delete`, {
      confirmPath: '/docs/writer',
    });
    expect(deleted.json()).toMatchObject({ code: 'forbidden', details: { needs: ['owner'] } });
    expect(await statusOf(itemId)).toBe('draft');
  });

  it('through an API key or an MCP client, drafts only after approval and never publishes', async () => {
    const { itemId } = await drafted('/docs/writer-doors');
    for (const door of [apiKey(['writer']), viaMcp(writer)]) {
      // Reads run at once; a draft waits for a person, as Ask first says for a low-risk action.
      expect((await call(door, 'GET', `/${itemId}`)).statusCode).toBe(200);
      const asked = await call(door, 'POST', '', doc(`/docs/by-${door.kind}`));
      expect(asked.statusCode).toBe(202);
      expect(asked.json().waiting.itemId).toBeTruthy();
      for (const [method, url, body] of editorsWrites(itemId, await seen(itemId))) {
        const refused = await call(door, method, url, body);
        expect(refused.json(), url).toMatchObject({
          code: 'forbidden',
          details: { needs: ['editor', 'owner'] },
        });
      }
    }
    expect(await statusOf(itemId)).toBe('draft');
  });

  it('asks an editor to publish: one review item, resolved when an editor publishes', async () => {
    const { itemId } = await drafted('/docs/asked');
    const asked = await call(writer, 'POST', `/${itemId}/request-publish`, {
      ...(await seen(itemId)),
      note: 'Ready for Friday.',
    });
    expect(asked.statusCode).toBe(200);
    const again = await call(writer, 'POST', `/${itemId}/request-publish`, {
      ...(await seen(itemId)),
      note: 'Ready now.',
    });
    expect(again.json().itemId).toBe(asked.json().itemId);
    const items = async () =>
      t.app.orm.em.fork().execute<
        {
          kind: string;
          status: string;
          resolution: string | null;
          detail: Record<string, unknown>;
        }[]
      >('select kind, status, resolution, detail from inbox_items where ref = ?', [
        `publish_request:${itemId}`,
      ]);
    expect(await items()).toEqual([
      expect.objectContaining({
        kind: 'publish_request',
        status: 'open',
        detail: expect.objectContaining({ itemId, note: 'Ready now.', by: writer.id }),
      }),
    ]);
    // A stale draft can't be asked for.
    const stale = await call(writer, 'POST', `/${itemId}/request-publish`, {
      versionId: itemId,
      revision: '00000000000000000000000000000000',
    });
    expect(stale.json().code).toBe('draft_stale');

    expect((await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId))).statusCode).toBe(
      200,
    );
    expect(await items()).toEqual([
      expect.objectContaining({ status: 'resolved', resolution: 'published' }),
    ]);
  });
});

describe('an editor', () => {
  it('publishes, schedules, takes down and rolls back in the console', async () => {
    const { itemId } = await drafted('/docs/editor');
    const published = await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
    expect(published.json()).toMatchObject({ status: 'published', path: '/docs/editor' });

    const next = await call(editor, 'PUT', `/${itemId}`, {
      content: { title: 'Second', path: '/docs/editor-moved' },
      baseVersionId: null,
      revision: null,
    });
    expect(next.statusCode).toBe(200);
    const at = new Date(Date.now() + 3_600_000).toISOString();
    const scheduled = await call(editor, 'POST', `/${itemId}/schedule`, {
      ...(await seen(itemId)),
      publishAt: at,
    });
    expect(scheduled.json()).toMatchObject({ status: 'published', publishAt: at });
    await call(editor, 'POST', `/${itemId}/schedule`, { ...(await seen(itemId)), publishAt: null });
    await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));

    // Rolling back puts the first version back at its path, and the moved path redirects to it.
    const rolled = await call(editor, 'POST', `/${itemId}/roll-back`, {});
    expect(rolled.json()).toMatchObject({
      status: 'published',
      path: '/docs/editor',
      title: 'Title of /docs/editor',
    });
    const down = await call(editor, 'POST', `/${itemId}/roll-back`, {});
    expect(down.json()).toMatchObject({ status: 'unpublished' });
    const again = await call(editor, 'POST', `/${itemId}/roll-back`, {});
    expect(again.json().code).toBe('taken_down');

    await call(editor, 'PUT', `/${itemId}`, {
      content: {},
      baseVersionId: null,
      revision: null,
    });
    await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
    const taken = await call(editor, 'POST', `/${itemId}/unpublish`, {});
    expect(taken.json()).toMatchObject({ status: 'unpublished' });
  });

  it('publishes with no item in the inbox', async () => {
    const { itemId } = await drafted('/docs/quiet');
    const before = await inboxCount();
    expect((await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId))).statusCode).toBe(
      200,
    );
    expect(await inboxCount()).toBe(before);
  });

  it('through MCP, waits as a Draft by default, as Ask first when set, and is refused when Off', async () => {
    const mcp = viaMcp(editor);
    const { itemId } = await drafted('/docs/dialed');
    const waits = await call(mcp, 'POST', `/${itemId}/publish`, await seen(itemId));
    expect(waits.statusCode).toBe(202);
    expect(await statusOf(itemId)).toBe('draft');
    expect((await draftOf(waits.json().waiting.itemId)).edit).toBe(true);

    await setDial('publish.publish_record', 'ask_first');
    const asks = await call(mcp, 'POST', `/${itemId}/publish`, await seen(itemId));
    expect(asks.statusCode).toBe(202);
    expect(await statusOf(itemId)).toBe('draft');
    const approved = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/automation/drafts/${asks.json().waiting.itemId}/approve`,
      headers: actAs(owner),
      payload: {},
    });
    expect(approved.json()).toEqual({ resolution: 'approved' });
    expect(await statusOf(itemId)).toBe('published');

    await setDial('publish.unpublish_record', 'off');
    const off = await call(mcp, 'POST', `/${itemId}/unpublish`, {});
    expect(off.json().code).toBe('rule_refused');
    expect(await statusOf(itemId)).toBe('published');
  });

  it('through an agent, meets the same dial', async () => {
    const { itemId } = await drafted('/docs/agent');
    const ctx = t.app.ctx({ actor: { kind: 'agent', id: 'helper' } });
    const result = await runAction(ctx, 'publish.publish_record', {
      params: { itemId },
      body: await seen(itemId),
    });
    expect(result).toMatchObject({ waiting: { itemId: expect.any(String) } });
    expect(await statusOf(itemId)).toBe('draft');
  });
});

describe('deleting', () => {
  it('isn’t offered to machines, refuses anyone but the Owner, and frees the path', async () => {
    const { itemId } = await drafted('/docs/gone');
    for (const door of [viaMcp(owner), apiKey(['owner'])]) {
      const refused = await call(door, 'POST', `/${itemId}/delete`, { confirmPath: '/docs/gone' });
      expect(refused.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    }
    const tools = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/automation/dials',
      headers: actAs(owner),
    });
    const keys = tools.json().items.map((d: { action: string }) => d.action);
    expect(keys).toContain('publish.publish_record');
    expect(keys).not.toContain('publish.delete_record');
    expect(
      (await call(editor, 'POST', `/${itemId}/delete`, { confirmPath: '/docs/gone' })).statusCode,
    ).toBe(403);
    const wrong = await call(owner, 'POST', `/${itemId}/delete`, { confirmPath: '/docs/other' });
    expect(wrong.json().code).toBe('path_mismatch');
    const gone = await call(owner, 'POST', `/${itemId}/delete`, { confirmPath: '/docs/gone' });
    expect(gone.json()).toEqual({ ok: true });
    expect((await call(owner, 'GET', `/${itemId}`)).statusCode).toBe(404);
    const rows = await t.app.orm.em
      .fork()
      .execute('select 1 from publish_revisions where item_id = ?', [itemId]);
    expect(rows).toEqual([]);
    expect((await call(owner, 'POST', '', doc('/docs/gone'))).statusCode).toBe(200);
  });
});

describe('the audit log', () => {
  it('names the person for every action, and the client when one called', async () => {
    await setDial('publish.publish_record', 'ask_first');
    const { itemId } = await drafted('/docs/audited');
    const first = await call(writer, 'PUT', `/${itemId}`, {
      content: { title: 'A' },
      ...(await base(itemId)),
    });
    expect(first.statusCode).toBe(200);
    await call(writer, 'POST', `/${itemId}/request-publish`, await seen(itemId));
    const waits = await call(viaMcp(editor), 'POST', `/${itemId}/publish`, await seen(itemId));
    expect(waits.statusCode).toBe(202);
    await approve(waits.json().waiting.itemId);
    const next = await call(editor, 'PUT', `/${itemId}`, {
      content: {},
      baseVersionId: null,
      revision: null,
    });
    expect(next.statusCode).toBe(200);
    const at = new Date(Date.now() + 3_600_000).toISOString();
    await call(editor, 'POST', `/${itemId}/schedule`, { ...(await seen(itemId)), publishAt: at });
    await call(editor, 'POST', `/${itemId}/publish`, await seen(itemId));
    await call(editor, 'POST', `/${itemId}/roll-back`, {});
    await call(editor, 'POST', `/${itemId}/unpublish`, {});
    await call(apiKey(['writer']), 'POST', `/${itemId}/publish`, {
      versionId: itemId,
      revision: '00000000000000000000000000000000',
    });
    await call(owner, 'POST', `/${itemId}/delete`, { confirmPath: '/docs/audited' });

    const audit = async (query: string) =>
      (
        await t.server.inject({
          method: 'GET',
          url: `/v1/admin/audit?limit=100&${query}`,
          headers: actAs(owner),
        })
      ).json().items as AuditLine[];
    // A create names no record yet: it is found by its action.
    const rows = [
      ...(await audit(`objectId=${itemId}`)),
      ...(await audit('action=publish.create_record')),
    ];
    const line = (action: string, who: Partial<AuditLine>) =>
      expect(
        rows.filter((r) => r.action === `publish.${action}`),
        action,
      ).toEqual(expect.arrayContaining([expect.objectContaining(who)]));
    // Each person's own line: the writer's, the editor's and the Owner's, told apart.
    const by = (actor: { id: string }) => ({
      actorKind: 'operator',
      actorId: actor.id,
      via: null,
      result: 'ok',
    });
    line('create_record', by(owner));
    line('update_record', by(writer));
    line('request_publish', by(writer));
    line('update_record', by(editor));
    line('schedule_record', by(editor));
    line('publish_record', by(editor));
    line('roll_back_record', by(editor));
    line('unpublish_record', by(editor));
    line('delete_record', by(owner));
    const mine = (action: string, actor: { id: string }) =>
      rows.filter((r) => r.action === `publish.${action}` && r.actorId === actor.id);
    expect(mine('update_record', owner)).toEqual([]);
    expect(mine('delete_record', editor)).toEqual([]);
    // The MCP client's call ran once the Owner approved it: the editor, the client and the approver.
    line('publish_record', {
      actorId: editor.id,
      via: `mcp:${CLIENT}`,
      approvedBy: owner.id,
      result: 'ok',
    });
    // The writer's key was refused, and that is in the log too.
    line('publish_record', {
      actorKind: 'client',
      actorId: KEY,
      via: `api-key:${KEY}`,
      result: 'denied',
    });
  });
});

interface AuditLine {
  action: string;
  actorKind: string;
  actorId: string;
  via: string | null;
  result: string;
  objectId: string | null;
  approvedBy: string | null;
}

async function approve(itemId: string): Promise<void> {
  const approved = await t.server.inject({
    method: 'POST',
    url: `/v1/admin/automation/drafts/${itemId}/approve`,
    headers: actAs(owner),
    payload: {},
  });
  expect(approved.json()).toEqual({ resolution: 'approved' });
}

async function inboxCount(): Promise<number> {
  const [row] = await t.app.orm.em
    .fork()
    .execute<{ n: number }[]>('select count(*)::int as n from inbox_items');
  return row?.n ?? 0;
}

async function draftOf(itemId: string): Promise<{ edit?: boolean }> {
  const [row] = await t.app.orm.em
    .fork()
    .execute<{ detail: { edit?: boolean } }[]>('select detail from inbox_items where id = ?', [
      itemId,
    ]);
  return row?.detail ?? {};
}

async function setDial(action: string, dial: 'off' | 'draft' | 'ask_first'): Promise<void> {
  const set = await t.server.inject({
    method: 'POST',
    url: `/v1/admin/automation/dials/${action}`,
    headers: actAs(owner),
    payload: { dial },
  });
  expect(set.statusCode).toBe(200);
}
