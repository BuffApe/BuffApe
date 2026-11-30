import { uuidv7 } from '@buffcore/db';
import { type Actor, findRoute, redact } from '@buffcore/server';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deskApp, ownerActor, ran, SUPPORT } from '../automation/test/desk.ts';
import { closeAuth } from '../identity/auth.ts';
import { Operator } from '../identity/entities.ts';
import { InboxItem } from '../inbox/entities.ts';
import { reopenItem } from '../inbox/items.ts';
import { approve, reject, requestApproval } from './approvals.ts';

const SENTINEL = 'private decision sentinel <script>alert(1)</script> **text**';
const supporter: Actor = { kind: 'operator', id: SUPPORT, roles: ['support'] };

describe('approval decision notes through both route families', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: ownerActor });
  const item = (id: string) => t.app.orm.em.fork().findOneOrFail(InboxItem, { id });
  const send = (
    path: string,
    actor = ownerActor,
    payload?: object,
    method: 'POST' | 'GET' = 'POST',
  ) => t.server.inject({ method, url: `/v1/admin/${path}`, headers: actAs(actor), payload });
  const opened = (id: string, actor = ownerActor) =>
    send(`automation/drafts/${id}`, actor, undefined, 'GET');
  const hold = async (text = 'Original') => {
    const { itemId } = await requestApproval(t.app.ctx({ actor: supporter }), {
      action: 'desk.send_note',
      input: { params: { profileId: uuidv7() }, query: {}, body: { text } },
      approvers: ['support'],
      edit: true,
    });
    return itemId;
  };
  beforeAll(async () => {
    t = await deskApp();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });
  beforeEach(() => {
    ran.length = 0;
    vi.restoreAllMocks();
  });

  it.each(['approvals', 'automation/drafts'])(
    '%s approves/edits/rejects with private notes, and keeps old calls',
    async (family) => {
      for (const decision of ['approve', 'edit', 'reject', 'bodyless'] as const) {
        const id = await hold();
        const payload =
          decision === 'bodyless'
            ? undefined
            : {
                decisionNote: `  ${SENTINEL}  `,
                ...(decision === 'edit' ? { body: { text: 'Edited' } } : {}),
              };
        const verb = ['reject', 'bodyless'].includes(decision) ? 'reject' : 'approve';
        expect((await send(`${family}/${id}/${verb}`, ownerActor, payload)).statusCode).toBe(200);
        const expected = decision === 'bodyless' ? undefined : SENTINEL;
        expect((await opened(id)).json().decisionNote).toBe(expected);
        expect((await item(id)).detail).not.toHaveProperty('decisionNote');
        expect((await item(id)).detail).not.toHaveProperty('reason');
        if (decision === 'edit') {
          expect((await opened(id)).json()).toMatchObject({
            input: { body: { text: 'Original' } },
            edited: { text: 'Edited' },
          });
        }
      }
      expect(ran).toEqual([
        `note "Original" as operator:${SUPPORT}`,
        `note "Edited" as operator:${SUPPORT}`,
      ]);
      const list = (
        await send('automation/drafts?status=resolved', ownerActor, undefined, 'GET')
      ).json();
      expect(JSON.stringify(list)).not.toContain(SENTINEL);
      expect(list.items.every((r: object) => !('decisionNote' in r))).toBe(true);
    },
  );

  it.each(['approvals', 'automation/drafts'])(
    '%s restores the previous note after failure and retries without failed text',
    async (family) => {
      for (const prior of [null, 'Earlier note']) {
        const id = await hold();
        await t.app.orm.em.fork().nativeUpdate(InboxItem, { id }, { decisionNote: prior });
        const failed = await send(`${family}/${id}/approve`, ownerActor, {
          decisionNote: SENTINEL,
          body: { text: '' },
        });
        expect(failed.statusCode).toBe(400);
        expect(await item(id)).toMatchObject({
          status: 'open',
          decisionNote: prior,
          resolution: null,
        });
        expect((await opened(id)).json().decisionNote).toBe(prior ?? undefined);
        expect((await send(`${family}/${id}/approve`, ownerActor, {})).statusCode).toBe(200);
        expect((await opened(id)).json().decisionNote).toBe(prior ?? undefined);
      }
    },
  );

  it('restores a note after a handler failure too, preserving reopenItem callers without restoration', async () => {
    const id = await hold();
    const found = findRoute(t.app, 'desk.send_note');
    if (!found) throw new Error('Missing test action');
    const handler = vi
      .spyOn(found, 'handler')
      .mockRejectedValueOnce(new Error('Synthetic failure'));
    expect(
      (await send(`approvals/${id}/approve`, ownerActor, { decisionNote: SENTINEL })).statusCode,
    ).toBe(500);
    expect(await item(id)).toMatchObject({ status: 'open', decisionNote: null });
    handler.mockRestore();
    await reject(ctx(), id, { decisionNote: 'Keep for other callers' });
    await reopenItem(ctx(), id, (await item(id)).detail);
    expect((await item(id)).decisionNote).toBe('Keep for other callers');
  });

  it('normalizes and validates service calls, with owner or named approver and no required note', async () => {
    const id = await hold();
    await expect(approve(ctx(), id, { decisionNote: 'x'.repeat(1001) })).rejects.toThrow();
    await expect(reject(ctx(), id, { decisionNote: 123 as never })).rejects.toThrow();
    expect((await item(id)).status).toBe('open');
    await approve(t.app.ctx({ actor: supporter }), id, { decisionNote: '   Why  ' });
    expect((await opened(id, supporter)).json().decisionNote).toBe('Why');
    const blank = await hold();
    await reject(ctx(), blank, { decisionNote: ' \n ' });
    expect((await opened(blank)).json()).not.toHaveProperty('decisionNote');
  });

  it.each(['approvals', 'automation/drafts'])(
    '%s executes only once under concurrent and duplicate decisions',
    async (family) => {
      const id = await hold();
      const results = await Promise.all(
        ['First', 'Second'].map((decisionNote) =>
          send(`${family}/${id}/approve`, ownerActor, { decisionNote }),
        ),
      );
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(ran).toHaveLength(1);
      const winner = (await item(id)).decisionNote;
      expect(['First', 'Second']).toContain(winner);
      expect(
        (await send(`${family}/${id}/reject`, ownerActor, { decisionNote: 'Lost' })).statusCode,
      ).toBe(409);
      expect((await item(id)).decisionNote).toBe(winner);
    },
  );

  it.each(['approvals', 'automation/drafts'])(
    '%s refuses every unauthorized person/door and hides saved reasons',
    async (family) => {
      const id = await hold();
      const refused: Actor[] = [
        { kind: 'operator', id: uuidv7(), roles: ['unrelated'] },
        { kind: 'member', id: uuidv7(), accountIds: [] },
        { ...ownerActor, preview: {} },
        { ...ownerActor, needsTwoFactor: true },
        { ...ownerActor, via: 'api-key', credentialId: uuidv7() },
        { ...ownerActor, via: 'mcp', credentialId: uuidv7() },
        { kind: 'agent', id: 'desk.helper' },
      ];
      for (const actor of refused) {
        for (const verb of ['approve', 'reject']) {
          const res = await send(`${family}/${id}/${verb}`, actor, { decisionNote: SENTINEL });
          expect(res.statusCode).toBe(403);
        }
      }
      await reject(ctx(), id, { decisionNote: SENTINEL });
      for (const actor of refused) {
        const res = await opened(id, actor);
        expect(res.statusCode).toBe(403);
        expect(res.body).not.toContain(SENTINEL);
      }
      expect(ran).toEqual([]);
    },
  );

  it('revalidates the requester before saving the reason', async () => {
    const id = await hold();
    const em = t.app.orm.em.fork();
    await em.nativeDelete(Operator, { userId: SUPPORT });
    try {
      const res = await send(`approvals/${id}/approve`, ownerActor, { decisionNote: SENTINEL });
      expect(res.json().code).toBe('requester_gone');
      expect(await item(id)).toMatchObject({ status: 'open', decisionNote: null });
    } finally {
      em.create(Operator, { userId: SUPPORT, roles: ['support'] });
      await em.flush();
    }
  });

  it.each(['approvals', 'automation/drafts'])(
    '%s keeps reason out of action, audit, logs and outbound/AI payloads',
    async (family) => {
      const id = await hold();
      const found = findRoute(t.app, 'desk.send_note');
      if (!found) throw new Error('Missing test action');
      const action = vi.spyOn(found, 'handler');
      const logs = ['info', 'warn', 'error', 'debug', 'trace', 'fatal'].map((level) =>
        vi.spyOn(t.app.log, level as 'info'),
      );
      const http = vi.spyOn(t.app.http, 'request');
      expect(
        (await send(`${family}/${id}/approve`, ownerActor, { decisionNote: SENTINEL })).statusCode,
      ).toBe(200);
      expect(action).toHaveBeenCalledOnce();
      expect(JSON.stringify(action.mock.calls.map(([request]) => request))).not.toContain(SENTINEL);
      const audit = await t.app.orm.em.fork().execute('select detail from audit_log');
      expect(JSON.stringify(audit)).not.toContain(SENTINEL);
      expect(JSON.stringify(logs.flatMap((log) => log.mock.calls))).not.toContain(SENTINEL);
      expect(http).not.toHaveBeenCalled();
      expect(redact({ body: { decisionNote: SENTINEL } })).toEqual({
        body: { decisionNote: '[redacted]' },
      });
    },
  );
});
