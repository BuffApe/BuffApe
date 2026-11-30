// Agents act through actions: each tool is the agent's call to an offered action, meeting the
// doors and the dial (it waits as an AI draft citing the playbook rule, or is refused), and only
// actions whose sensitive kinds the purpose's class receives. Made-up IDs and names only.
import type { Ctx } from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiCall } from '../ai/entities.ts';
import { run } from '../ai/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { InboxItem } from '../inbox/entities.ts';
import { actionTools, proposeAction } from './action-tools.ts';
import { readDraft } from './drafts.ts';
import { closeDesk, deskApp, OWNER, owner, ownerActor, ran, withDesk } from './test/desk.ts';

const BOOK = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';

describe('action tools', () => {
  let t: TestApp;
  let ctx: Ctx;

  const toolOutputs = async (callId: string) =>
    ((await t.app.orm.em.fork().findOneOrFail(AiCall, { id: callId })).steps ?? []).flatMap((s) =>
      s.toolCalls.map((c) => ({
        tool: c.tool,
        output: c.output,
        ...(c.error ? { error: c.error } : {}),
      })),
    );
  const refusal = (promise: Promise<unknown>) =>
    promise.then(
      () => 'waited',
      (error: Error & { code?: string; details?: unknown }) =>
        error.code ? { code: error.code, details: error.details } : error.message,
    );

  beforeAll(async () => {
    t = await deskApp();
    ctx = t.app.ctx();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(() => {
    ran.length = 0;
  });

  it('describes an offered action without a description by its method and path', () => {
    const tools = actionTools(ctx, { purpose: 'desk.helper', actions: ['desk.close_desk'] });
    expect(tools.desk_close_desk?.description).toBe(
      `${closeDesk.method} ${closeDesk.path} Its rule decides: it may wait for a person to approve it, run, or be refused; the answer says which.`,
    );
  });

  it("gives an agent its actions as tools that wait as AI drafts, citing the model's rule", async () => {
    const tools = actionTools(ctx, {
      purpose: 'desk.helper',
      actions: ['desk.lend_book', 'desk.close_desk'],
    });
    expect(Object.keys(tools)).toEqual(['desk_lend_book', 'desk_close_desk']);

    const result = await run(ctx, { purpose: 'desk.helper', input: { ask: 'lend' }, tools });
    expect(result).toMatchObject({ status: 'ok', output: 'A person will approve the loan.' });
    const [called] = await toolOutputs(result.callId);
    expect(called).toEqual({
      tool: 'desk_lend_book',
      output: { waiting: { displayId: expect.stringMatching(/^IN-/) } },
    });
    const { displayId } = (called as { output: { waiting: { displayId: string } } }).output.waiting;
    const [waiting] = await t.app.orm.em.fork().find(InboxItem, { displayId });
    const itemId = waiting?.id ?? '';
    expect(ran).toEqual([]);

    const draft = await readDraft(t.app.ctx({ actor: ownerActor }), itemId);
    expect(draft).toMatchObject({
      action: 'desk.lend_book',
      dial: 'ask_first',
      caller: { kind: 'agent', id: 'desk.helper' },
      rule: { playbook: 'Lending', text: 'Lend to members for two weeks.' },
      input: { params: { bookId: BOOK }, body: { to: 'Ada' } },
      effects: ['Lends the book to Ada.'],
    });
    const [waited] = await t.app.orm.em
      .fork()
      .execute('select actor_kind, actor_id, detail from audit_log where object_id = ?', [BOOK]);
    expect(waited).toEqual({
      actor_kind: 'agent',
      actor_id: 'desk.helper',
      detail: { waiting: itemId },
    });

    // A person approves it, and it runs as the agent that asked, the person named beside it.
    const approved = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/automation/drafts/${itemId}/approve`,
      headers: owner,
      payload: {},
    });
    expect(approved.json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual(['lend to Ada as agent:desk.helper']);
    const [, approvedRun] = await t.app.orm.em
      .fork()
      .execute(
        'select actor_kind, actor_id, detail from audit_log where object_id = ? order by at',
        [BOOK],
      );
    expect(approvedRun).toEqual({
      actor_kind: 'agent',
      actor_id: 'desk.helper',
      detail: { approval: itemId, approvedBy: OWNER },
    });
  });

  it('tells the model when the dial refuses the call', async () => {
    const admin = t.app.ctx({ actor: ownerActor });
    const { changeDial } = await import('./dials.ts');
    await changeDial(admin, 'desk.close_desk', 'off');
    const tools = actionTools(ctx, { purpose: 'desk.helper', actions: ['desk.close_desk'] });
    const result = await run(ctx, { purpose: 'desk.helper', input: { ask: 'close' }, tools });
    expect(await toolOutputs(result.callId)).toEqual([
      { tool: 'desk_close_desk', output: { refused: 'rule_refused' } },
    ]);
    expect(ran).toEqual([]);
    await changeDial(admin, 'desk.close_desk', 'draft');
  });

  it('tells the model when the doors refuse the call, with why', async () => {
    // Its class receives contact details, but the product doesn't let them out.
    const tools = actionTools(ctx, { purpose: 'desk.trusted', actions: ['desk.copy_contacts'] });
    const result = await run(ctx, { purpose: 'desk.trusted', input: { ask: 'copy' }, tools });
    // The log keeps the answer's first levels (the model got all of it: { carries: ['contact'] }).
    expect(await toolOutputs(result.callId)).toEqual([
      {
        tool: 'desk_copy_contacts',
        output: { refused: 'forbidden', details: { carries: expect.anything() } },
      },
    ]);
  });

  it('meets the same rules as any machine through proposeAction', async () => {
    const propose = (action: string, input: object = {}, purpose = 'desk.helper', on = ctx) =>
      refusal(proposeAction(on, { purpose, action, input }));
    // The route's own checks.
    expect(
      await propose('desk.lend_book', { params: { bookId: BOOK }, body: { to: 'A' } }),
    ).toEqual({
      code: 'validation_failed',
      details: { issues: [expect.objectContaining({ path: 'body/to' })] },
    });
    // Only offered actions.
    expect(await propose('desk.burn_book', { params: { bookId: BOOK } })).toBe(
      '"desk.burn_book" is not an action offered to machines and agents',
    );
    expect(await propose('nowhere.at_all')).toMatch(/not an action offered/);
    // Contact details: the class must receive them, and the product must let them out.
    await withDesk(['contact'], async (open) => {
      expect(await propose('desk.copy_contacts', {}, 'desk.helper', open.app.ctx())).toBe(
        '"desk.copy_contacts" carries contact, which "desk.helper" (class "authoring") may not receive',
      );
      expect(await propose('desk.copy_contacts', {}, 'desk.trusted', open.app.ctx())).toBe(
        'waited',
      );
    });
    expect(() =>
      actionTools(ctx, { purpose: 'desk.helper', actions: ['desk.copy_contacts'] }),
    ).toThrow(/may not receive/);
    expect(await propose('desk.copy_contacts', {}, 'desk.trusted')).toEqual({
      code: 'forbidden',
      details: { carries: ['contact'] },
    });
    expect(ran).toEqual([]);
  });
});
