import { uuidv7 } from '@buffcore/db';
import type { Actor } from '@buffcore/server';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deskApp, ownerActor, SUPPORT } from '../automation/test/desk.ts';
import { closeAuth } from '../identity/auth.ts';
import { Operator, User } from '../identity/entities.ts';
import { closeItem, InboxItem } from '../inbox/index.ts';
import { requestApproval } from './approvals.ts';
import { RuleEdit } from './entities.ts';
import { saveRules } from './store.ts';

const supporter: Actor = { kind: 'operator', id: SUPPORT, roles: ['support'] };
const unrelated: Actor = { kind: 'operator', id: uuidv7(), roles: ['unrelated'] };

describe('pending holds keep their recorded approvers in the console', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: ownerActor });
  const send = (actor: Actor, url: string, method: 'GET' | 'POST' = 'GET') =>
    t.server.inject({
      method,
      url: `/v1/${url}`,
      headers: actAs(actor),
      ...(method === 'POST' ? { payload: {} } : {}),
    });
  const me = async (actor: Actor) => {
    const response = await send(actor, 'me');
    expect(response.statusCode).toBe(200);
    return response.json().operator;
  };
  const listed = async (actor: Actor) => {
    const response = await send(actor, 'admin/automation/drafts');
    expect(response.statusCode).toBe(200);
    return response.json().items.map((row: { id: string }) => row.id);
  };
  const opened = (actor: Actor, id: string) => send(actor, `admin/automation/drafts/${id}`);

  beforeAll(async () => {
    t = await deskApp();
    const em = t.app.orm.em.fork();
    for (const actor of [supporter, unrelated]) {
      em.create(User, {
        id: actor.id,
        name: 'Approver',
        email: `${actor.id}@example.test`,
        emailVerified: true,
      });
    }
    em.create(Operator, { userId: unrelated.id, roles: ['unrelated'] });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });
  beforeEach(async () => {
    const em = t.app.orm.em.fork();
    await em.nativeDelete(InboxItem, {});
    await em.nativeDelete(RuleEdit, {});
    await saveRules(ctx(), 'desk.send_note', null);
  });

  describe.each(['automation.approve_draft', 'automation.reject_draft'])('%s', (action) => {
    it.each(['approve', 'reject', 'close'])(
      'keeps only the recorded role visible until the hold ends by %s',
      async (decision) => {
        expect(await me(supporter)).toMatchObject({ approves: false });
        expect(await me(unrelated)).toMatchObject({ approves: false });
        await t.app.orm.em.fork().upsert(RuleEdit, {
          action,
          rules: [{ who: ['people'], do: 'approve', approvers: ['support'] }],
          changedAt: new Date(),
          changedBy: ownerActor.id,
        });
        await saveRules(ctx(), 'desk.send_note', null);
        // The ignored rule alone must not restore visibility or create any new hold.
        expect(await me(supporter)).toMatchObject({ approves: false });
        const target = await requestApproval(t.app.ctx({ actor: supporter }), {
          action: 'desk.send_note',
          input: { params: { profileId: uuidv7() }, query: {}, body: { text: 'Original' } },
          approvers: ['owner'],
        });
        expect(await me(supporter)).toMatchObject({ approves: false });
        // Reproduce a decision call already held before FU61, as its Owner asked it.
        const held = await requestApproval(ctx(), {
          action,
          input: { params: { itemId: target.itemId }, query: {}, body: {} },
          approvers: ['support'],
        });
        expect(await me(supporter)).toMatchObject({ approves: true });
        expect(await me({ ...supporter, roles: ['unrelated', 'support'] })).toMatchObject({
          approves: true,
        });
        expect(await me({ ...supporter, roles: [] })).toMatchObject({ approves: false });
        expect(await listed(supporter)).toEqual([held.itemId]);
        expect((await opened(supporter, held.itemId)).statusCode).toBe(200);
        expect((await opened(supporter, target.itemId)).statusCode).toBe(403);
        expect(await me(unrelated)).toMatchObject({ approves: false });
        expect(await listed(unrelated)).toEqual([]);
        expect((await opened(unrelated, held.itemId)).statusCode).toBe(403);
        expect(
          (await send(unrelated, `admin/approvals/${held.itemId}/approve`, 'POST')).statusCode,
        ).toBe(403);

        if (decision === 'close') {
          expect(await closeItem(ctx(), held.itemId, { resolution: 'cancelled' })).toBe(true);
        } else {
          const response = await send(
            supporter,
            `admin/approvals/${held.itemId}/${decision}`,
            'POST',
          );
          expect(response.statusCode).toBe(200);
        }
        // No cache delay, no replacement hold, and the saved legacy rule remains ignored.
        expect(await t.app.orm.em.fork().count(InboxItem, {})).toBe(2);
        expect(await me(supporter)).toMatchObject({ approves: false });
        expect(await listed(supporter)).toEqual([]);
        expect(await me(unrelated)).toMatchObject({ approves: false });
        expect(
          await t.app.orm.em.fork().findOneOrFail(InboxItem, { id: target.itemId }),
        ).toMatchObject({
          status: decision === 'approve' ? 'resolved' : 'open',
        });
      },
    );
  });
});
