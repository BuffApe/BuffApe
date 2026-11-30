// AI drafts: a machine's call to an action waits for a person under its dial (its rule for
// machines). Ask first: Approve runs it as who asked. Draft: the person may edit its body, and it
// runs with the edits. Reject closes it; Off refuses the call. Made-up IDs and names only.
import { uuidv7 } from '@buffcore/db';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createKey } from '../connect/api-keys.ts';
import { closeAuth } from '../identity/auth.ts';
import { InboxItem } from '../inbox/entities.ts';
import { openItem } from '../inbox/service.ts';
import { approve as approveDraft, requestApproval } from '../rules/index.ts';
import { CLIENT, deskApp, mcp, OWNER, owner, ownerActor, ran, SUPPORT } from './test/desk.ts';

const BOOK = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
const READER = uuidv7();

describe('AI drafts', () => {
  let t: TestApp;
  let key: { id: string; secret: string };

  const send = (
    url: string,
    headers: Record<string, string>,
    payload?: object,
    method: 'GET' | 'POST' = payload ? 'POST' : 'GET',
  ) => t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  type Headers = Record<string, string>;
  const withKey = (): Headers => ({ 'x-api-key': key.secret });
  const lend = (to: string, headers: Headers = withKey()) =>
    send(`/v1/admin/books/${BOOK}/lend`, headers, { to });
  const note = (text: string, headers: Headers = mcp) =>
    send(`/v1/admin/readers/${READER}/note`, headers, { text });
  const draft = (id: string, headers: Headers = owner) =>
    send(`/v1/admin/automation/drafts/${id}`, headers);
  const approve = (id: string, payload: object = {}) =>
    send(`/v1/admin/automation/drafts/${id}/approve`, owner, payload);
  const reject = (id: string) =>
    send(`/v1/admin/automation/drafts/${id}/reject`, owner, undefined, 'POST');
  const item = (id: string) => t.app.orm.em.fork().findOneOrFail(InboxItem, { id });
  const refusal = (promise: Promise<unknown>) =>
    promise.then(
      () => 'ran',
      (error: { code?: string }) => error.code,
    );
  const audits = async (objectId: string) =>
    t.app.orm.em
      .fork()
      .execute(
        'select actor_kind, actor_id, via, action, result, detail from audit_log where object_id = ? order by at, id',
        [objectId],
      );

  beforeAll(async () => {
    t = await deskApp();
    const ctx = t.app.ctx({ actor: ownerActor });
    const made = await createKey(ctx, {
      kind: 'api',
      name: 'Lending script',
      roles: ['support'],
      expiresInDays: 30,
    });
    key = { id: made.key.id, secret: made.secret };
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(() => {
    ran.length = 0;
  });

  it("makes a key's call to a low-risk action wait as Ask first; Approve runs it as the key", async () => {
    const asked = await lend('Ada');
    expect(asked.statusCode).toBe(202);
    const { itemId, displayId } = asked.json().waiting;
    expect(displayId).toMatch(/^IN-/);
    expect(ran).toEqual([]);

    const list = await send('/v1/admin/automation/drafts', owner);
    expect(list.json().items).toEqual([
      expect.objectContaining({
        id: itemId,
        action: 'desk.lend_book',
        title: 'Lend a book',
        dial: 'ask_first',
        caller: { kind: 'client', id: key.id, via: 'api-key', credentialId: key.id },
        status: 'open',
        resolution: null,
      }),
    ]);
    const opened = await draft(itemId, { ...owner, 'accept-language': 'es' });
    expect(opened.json()).toMatchObject({
      title: 'Prestar un libro',
      rule: null,
      input: { params: { bookId: BOOK }, query: {}, body: { to: 'Ada' } },
      effects: ['Presta el libro a Ada.'],
      undo: 'Pídele el libro a Ada.',
      audited: false,
    });
    expect((await item(itemId)).ref).toBe(`book:${BOOK}`);

    // Ask first runs as drafted: no edits.
    const edited = await approve(itemId, { body: { to: 'Grace' } });
    expect(edited.statusCode).toBe(400);
    expect(edited.json().code).toBe('approval_not_editable');
    expect(ran).toEqual([]);

    const approved = await approve(itemId);
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`lend to Ada as client:${key.id}`]);
    expect(await item(itemId)).toMatchObject({
      status: 'resolved',
      resolution: 'approved',
      resolvedBy: OWNER,
    });
    expect((await approve(itemId)).json().code).toBe('approval_closed');
    expect(ran).toHaveLength(1);

    // The key's call waited, then ran once the person approved it: both audited as the key's, the
    // run naming the approval and who approved it.
    const asKey = { actor_kind: 'client', actor_id: key.id, via: `api-key:${key.id}` };
    expect(await audits(BOOK)).toEqual([
      { ...asKey, action: 'desk.lend_book', result: 'ok', detail: { waiting: itemId } },
      {
        ...asKey,
        action: 'desk.lend_book',
        result: 'ok',
        detail: { approval: itemId, approvedBy: OWNER },
      },
    ]);
    expect(await audits(itemId)).toEqual([
      expect.objectContaining({
        actor_id: OWNER,
        action: 'automation.approve_draft',
        result: 'ok',
      }),
      expect.objectContaining({ action: 'automation.approve_draft' }),
    ]);
  });

  it('refuses to run a call once its key is revoked, keeping it open to decline (BC-D23)', async () => {
    const { itemId } = (await lend('Bo')).json().waiting;
    const em = t.app.orm.em.fork();
    await em.execute('update api_keys set revoked_at = now() where id = ?', [key.id]);
    try {
      const gone = await approve(itemId);
      expect(gone.statusCode).toBe(409);
      expect(gone.json().code).toBe('requester_gone');
      expect(ran).toEqual([]);
      expect((await item(itemId)).status).toBe('open');
    } finally {
      await em.execute('update api_keys set revoked_at = null where id = ?', [key.id]);
    }
    expect((await reject(itemId)).json()).toEqual({ resolution: 'rejected' });
  });

  it('makes a high-risk call wait as Draft, and runs it with the edited body', async () => {
    const asked = await note('Your book is due on Friday.');
    expect(asked.statusCode).toBe(202);
    const { itemId } = asked.json().waiting;
    expect(await item(itemId)).toMatchObject({ ref: `profile:${READER}`, profileId: READER });
    expect((await draft(itemId)).json()).toMatchObject({
      dial: 'draft',
      caller: { kind: 'operator', id: OWNER, via: 'mcp', credentialId: CLIENT },
      effects: [],
      undo: null,
    });

    // A body the action refuses: nothing runs, and the draft stays open.
    const invalid = await approve(itemId, { body: { text: '' } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe('validation_failed');
    expect((await item(itemId)).status).toBe('open');

    const sent = await approve(itemId, { body: { text: 'Keep it a week longer.' } });
    expect(sent.json()).toEqual({ resolution: 'edited' });
    expect(ran).toEqual([`note "Keep it a week longer." as operator:${OWNER}`]);
    expect((await draft(itemId)).json()).toMatchObject({
      status: 'resolved',
      resolution: 'edited',
      input: { body: { text: 'Your book is due on Friday.' } },
      edited: { text: 'Keep it a week longer.' },
    });
  });

  it('approves a Draft sent back unchanged as approved', async () => {
    const { itemId } = (await note('See you soon.')).json().waiting;
    const sent = await approve(itemId, { body: { text: 'See you soon.' } });
    expect(sent.json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`note "See you soon." as operator:${OWNER}`]);
  });

  it('lists drafts a page at a time: waiting ones oldest first, finished ones newest first', async () => {
    const asked: string[] = [];
    for (const to of ['Ada', 'Grace', 'Lin']) asked.push((await lend(to)).json().waiting.itemId);
    const page = async (query: string) =>
      (await send(`/v1/admin/automation/drafts?limit=1${query}`, owner)).json() as {
        items: { id: string }[];
        nextCursor: string | null;
      };
    const waiting: string[] = [];
    for (let cursor = ''; ; ) {
      const { items, nextCursor } = await page(cursor && `&cursor=${cursor}`);
      waiting.push(...items.map((i) => i.id));
      if (!nextCursor) break;
      cursor = nextCursor;
    }
    expect(waiting.filter((id) => asked.includes(id))).toEqual(asked);
    for (const id of asked) await reject(id);
    const first = await page('&status=resolved');
    const second = await page(`&status=resolved&cursor=${first.nextCursor}`);
    expect([first.items[0]?.id, second.items[0]?.id]).toEqual([asked[2], asked[1]]);
  });

  it('makes a draft the account’s or profile’s its input names, by ID only', async () => {
    const ctx = t.app.ctx({ actor: { kind: 'agent', id: 'desk.helper' } });
    const account = uuidv7();
    const { itemId } = await requestApproval(ctx, {
      action: 'desk.lend_book',
      input: { params: { accountId: account, profileId: 'not-an-id' }, query: {}, body: {} },
    });
    expect(await item(itemId)).toMatchObject({
      ref: `account:${account}`,
      accountId: account,
      profileId: null,
    });
  });

  it('closes a rejected draft without running it', async () => {
    const { itemId } = (await lend('Grace')).json().waiting;
    const rejected = await reject(itemId);
    expect(rejected.json()).toEqual({ resolution: 'rejected' });
    expect(ran).toEqual([]);
    expect((await approve(itemId)).json().code).toBe('approval_closed');
    expect((await reject(itemId)).statusCode).toBe(409);
    const finished = await send('/v1/admin/automation/drafts?status=resolved', owner);
    expect(finished.json().items[0]).toMatchObject({ id: itemId, resolution: 'rejected' });
  });

  it('opens a draft again when its action fails, and runs it once when two people approve it', async () => {
    const failing = (await lend('nobody')).json().waiting.itemId;
    expect((await approve(failing)).statusCode).toBe(500);
    expect(await item(failing)).toMatchObject({ status: 'open', resolution: null });

    // Two people at once: the second read it while it waited, but the first closed it before the
    // second could. The draft closes before its action runs, so the second runs nothing.
    const { itemId } = (await lend('Lin')).json().waiting;
    const second = t.app.ctx({ actor: ownerActor });
    const asRead = await second.em.findOneOrFail(InboxItem, { id: itemId });
    second.em.findOne = (async () => asRead) as never;
    expect((await approve(itemId)).statusCode).toBe(200);
    expect(await refusal(approveDraft(second, itemId))).toBe('approval_closed');
    expect(ran).toEqual([`lend to Lin as client:${key.id}`]);
  });

  it("refuses a call while its action's dial is off, and waits again once it isn't", async () => {
    const off = await send('/v1/admin/automation/dials/desk.lend_book', owner, { dial: 'off' });
    expect(off.json()).toMatchObject({ action: 'desk.lend_book', dial: 'off' });
    const refused = await lend('Ada');
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe('rule_refused');
    await send('/v1/admin/automation/dials/desk.lend_book', owner, { dial: 'ask_first' });
    expect((await lend('Ada')).statusCode).toBe(202);
  });

  it('keeps drafts to Owners in the console: no machine or other operator ends one', async () => {
    const { itemId } = (await lend('Ada')).json().waiting;
    const url = `/v1/admin/automation/drafts/${itemId}/approve`;
    expect((await send(url, withKey(), {})).statusCode).toBe(403);
    expect((await send(url, mcp, {})).json()).toMatchObject({ details: { offered: false } });
    expect(
      (await send(url, actAs({ kind: 'operator', id: SUPPORT, roles: ['support'] }), {}))
        .statusCode,
    ).toBe(403);
    expect((await draft(itemId, withKey())).statusCode).toBe(403);
    expect(ran).toEqual([]);
  });

  it("can't run a draft whose action no module serves, and records opening it", async () => {
    const ctx = t.app.ctx({ actor: ownerActor });
    const { id } = await openItem(ctx, {
      kind: 'ai_draft',
      subject: 'Gone',
      ref: 'action:shelf.gone',
      detail: {
        action: 'shelf.gone',
        dial: 'ask_first',
        input: { params: {}, query: {} },
        caller: { kind: 'agent', id: 'shelf.helper' },
      },
    });
    expect((await approve(id)).json()).toMatchObject({ code: 'action_unavailable' });
    expect((await draft(id)).json()).toMatchObject({ title: 'shelf.gone', audited: true });
    expect(await audits(id)).toEqual([
      expect.objectContaining({ action: 'automation.approve_draft' }),
      expect.objectContaining({ action: 'automation.get_draft' }),
    ]);
    expect((await draft(uuidv7())).statusCode).toBe(404);
  });

  it("records opening a draft through the inbox's own route too: its input can name a person", async () => {
    const ctx = t.app.ctx({ actor: ownerActor });
    const { id } = await openItem(ctx, {
      kind: 'ai_draft',
      subject: 'Lend a book',
      ref: 'action:shelf.lend_book',
      detail: { action: 'shelf.lend_book', dial: 'ask_first', input: { body: { to: 'Robin' } } },
    });
    const opened = await t.server.inject({
      method: 'GET',
      url: `/v1/admin/inbox/${id}`,
      headers: owner,
    });
    expect(opened.json()).toMatchObject({ audited: true });
    expect(await audits(id)).toEqual([expect.objectContaining({ action: 'inbox.get_item' })]);
  });
});
