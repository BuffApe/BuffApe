import { type ActionRule, APPROVAL } from '@buffcore/contracts/rules';
import { uuidv7 } from '@buffcore/db';
import { type Actor, AppError } from '@buffcore/server';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { deskApp, ownerActor, ran, SUPPORT } from '../automation/test/desk.ts';
import { closeAuth } from '../identity/auth.ts';
import { InboxItem } from '../inbox/entities.ts';
import { approve, reject, requestApproval } from './approvals.ts';
import { RuleEdit } from './entities.ts';
import { saveRules } from './store.ts';

const SENTINEL = 'FU61 private decision sentinel';
const supporter: Actor = { kind: 'operator', id: SUPPORT, roles: ['support'] };
const holdingRule: ActionRule = { who: ['people'], do: 'approve', approvers: ['support'] };
const actions = [
  'rules.approve_call',
  'rules.reject_call',
  'automation.approve_draft',
  'automation.reject_draft',
];

describe('decision notes stay out of holds and validation errors', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: ownerActor });
  const send = (
    path: string,
    actor = ownerActor,
    method: 'GET' | 'POST' | 'PUT' = 'GET',
    payload?: object,
  ) => t.server.inject({ method, url: `/v1/admin/${path}`, headers: actAs(actor), payload });
  const hold = async () =>
    (
      await requestApproval(t.app.ctx({ actor: supporter }), {
        action: 'desk.send_note',
        input: { params: { profileId: uuidv7() }, query: {}, body: { text: 'Original' } },
        approvers: ['owner'],
      })
    ).itemId;

  beforeAll(async () => {
    t = await deskApp();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });
  beforeEach(async () => {
    ran.length = 0;
    await t.app.orm.em.fork().nativeDelete(InboxItem, {});
    await t.app.orm.em.fork().nativeDelete(RuleEdit, {});
    // Clear this instance's rules cache through its normal edit path.
    await saveRules(ctx(), 'desk.send_note', null);
  });

  describe.each(['approvals', 'automation/drafts'])('%s', (family) => {
    describe.each(['approve', 'reject'] as const)('%s', (verb) => {
      it.each([false, true])(
        'saves only the item note with holding rules=%s',
        async (withRules) => {
          if (withRules) {
            // Include rows saved before decision actions were exempted from rules.
            const em = t.app.orm.em.fork();
            for (const action of actions) {
              em.create(RuleEdit, {
                action,
                rules: [holdingRule],
                changedAt: new Date(),
                changedBy: ownerActor.id,
              });
            }
            await em.flush();
            await saveRules(ctx(), 'desk.send_note', [holdingRule]);
            // Prove the rule really holds a person's ordinary action.
            const control = await send(`readers/${uuidv7()}/note`, supporter, 'POST', {
              text: 'Control',
            });
            expect(control.statusCode).toBe(202);
            const controlId = control.json().waiting.itemId;
            expect((await send(`automation/drafts/${controlId}`, supporter)).statusCode).toBe(200);
          }
          const id = await hold();
          const before = await t.app.orm.em.fork().count(InboxItem, { kind: APPROVAL });
          // Support cannot decide an Owner-only item, even through the rules routes.
          expect(
            (await send(`${family}/${id}/${verb}`, supporter, 'POST', { decisionNote: SENTINEL }))
              .statusCode,
          ).toBe(403);
          const response = await send(`${family}/${id}/${verb}`, ownerActor, 'POST', {
            decisionNote: SENTINEL,
          });
          const rows = await t.app.orm.em.fork().find(InboxItem, { kind: APPROVAL });
          // No second hold, no note in any held input or detail, including historic rows.
          expect(rows).toHaveLength(before);
          expect(JSON.stringify(rows.map((row) => row.detail))).not.toContain(SENTINEL);
          expect(response.statusCode).toBe(200);
          expect(response.json()).toEqual({
            resolution: verb === 'approve' ? 'approved' : 'rejected',
          });
          expect(rows.find((row) => row.id === id)).toMatchObject({
            status: 'resolved',
            decisionNote: SENTINEL,
          });
          const opened = await send(`automation/drafts/${id}`);
          expect(opened.statusCode).toBe(200);
          expect(opened.json().decisionNote).toBe(SENTINEL);
          const refused = await send(`automation/drafts/${id}`, supporter);
          expect(refused.statusCode).toBe(403);
          expect(refused.body).not.toContain(SENTINEL);
          for (const actor of [ownerActor, supporter]) {
            for (const status of ['open', 'resolved']) {
              const listed = await send(`automation/drafts?status=${status}`, actor);
              expect(listed.statusCode).toBe(200);
              expect(listed.body).not.toContain(SENTINEL);
              // Every open hold this approver can read is free of the decision note.
              if (status === 'open') {
                for (const row of listed.json().items) {
                  const read = await send(`automation/drafts/${row.id}`, actor);
                  expect(read.statusCode).toBe(200);
                  expect(read.body).not.toContain(SENTINEL);
                }
              }
            }
          }
          expect(ran).toEqual(verb === 'approve' ? [`note "Original" as operator:${SUPPORT}`] : []);
        },
      );
    });
  });

  it.each(actions)('%s cannot acquire new holding rules', async (action) => {
    const response = await send(`rules/${action}`, ownerActor, 'PUT', { rules: [holdingRule] });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('validation_failed');
    const listed = await send('rules');
    expect(listed.json().items.map((row: { action: string }) => row.action)).not.toContain(action);
  });

  describe.each([
    ['approve', approve],
    ['reject', reject],
  ] as const)('%s service', (_verb, decide) => {
    it.each([
      ['overlong', SENTINEL.repeat(40)],
      ['non-string', { private: SENTINEL }],
    ])('rejects a %s note as validation_failed without echoing it', async (_kind, decisionNote) => {
      const id = await hold();
      const error = await decide(ctx(), id, { decisionNote: decisionNote as never }).catch(
        (error: unknown) => error,
      );
      expect(error).not.toBeInstanceOf(ZodError);
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: 'validation_failed',
        status: 400,
        messageKey: 'core.errors.validationFailed',
        message: 'validation_failed',
      });
      expect(JSON.stringify(error)).not.toContain(SENTINEL);
      expect(await t.app.orm.em.fork().findOneOrFail(InboxItem, { id })).toMatchObject({
        status: 'open',
        decisionNote: null,
      });
      expect(ran).toEqual([]);
    });
  });
});
