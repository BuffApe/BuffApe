// @vitest-environment node
// The feedback extension in a product's composition: a member sends feedback (its row and its
// event commit together), the Owner reads it (audited) and closes it, a machine closes it without
// asking (its default rule), and privacy exports and deletes it with the account.

import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import feedback, { deleteFeedback, exportFeedback } from './server.ts';

const grant = { package: '@buffcore/feedback', reads: ['content'] };
const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['api-keys'],
  extensions: { feedback: grant },
});
const machine = {
  kind: 'client',
  id: 'k1',
  roles: ['owner'],
  via: 'api-key',
  credentialId: 'k1',
} as const;

describe('feedback', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp({ product, modules: [...buffcoreModules(product), feedback] });
  });
  afterAll(() => t?.close());

  const send = (text: string, as = member) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/ext/feedback/items',
      payload: { text },
      headers: actAs(as),
    });
  const list = () =>
    t.server.inject({ url: '/v1/admin/ext/feedback/items', headers: actAs(owner) });
  const close = (id: string, as: object = owner) =>
    t.server.inject({
      method: 'POST',
      url: `/v1/admin/ext/feedback/items/${id}/close`,
      headers: actAs(as as never),
    });

  it('takes a member’s feedback, with its event, and only a member’s', async () => {
    const sent = await send('  The export button is hard to find.  ');
    expect(sent.statusCode).toBe(200);
    const { id } = sent.json();
    const [event] = await t.app.orm.em
      .fork()
      .execute<{ subject_type: string; subject_id: string; actor_id: string }[]>(
        "select subject_type, subject_id, actor_id from events where name = 'feedback.sent'",
      );
    expect(event).toEqual({
      subject_type: 'feedback',
      subject_id: id,
      actor_id: MINIMAL.member.id,
    });
    expect((await send('From the console', owner)).statusCode).toBe(403);
    expect((await send('   ')).statusCode).toBe(400);
  });

  it('shows the Owner every item, newest first, as an audited read', async () => {
    await send('Dark mode, please.');
    const res = await list();
    expect(res.statusCode).toBe(200);
    expect(res.json().items.map((i: { text: string }) => i.text)).toEqual([
      'Dark mode, please.',
      'The export button is hard to find.',
    ]);
    const audits = await t.app.orm.em
      .fork()
      .execute<{ action: string }[]>(
        "select action from audit_log where action = 'feedback.list_items'",
      );
    expect(audits.length).toBeGreaterThan(0);
    const support = { ...owner, roles: ['support'] };
    expect(
      (await t.server.inject({ url: '/v1/admin/ext/feedback/items', headers: actAs(support) }))
        .statusCode,
    ).toBe(403);
  });

  it('closes an item for the Owner, and for a machine without asking (its default rule)', async () => {
    const [newest, older] = (await list()).json().items as { id: string }[];
    expect((await close(newest?.id as string)).json()).toEqual({ ok: true });
    // Without the rule a machine's call would wait for a person (202); the rule runs it.
    const byMachine = await close(older?.id as string, machine);
    expect(byMachine.statusCode).toBe(200);
    expect((await close(older?.id as string, machine)).statusCode).toBe(200);
    const items = (await list()).json().items as { closedAt: string | null }[];
    expect(items.every((i) => i.closedAt)).toBe(true);
    expect((await close('01928c6e-0000-7000-8000-00000000ffff')).statusCode).toBe(404);
  });

  it("exports and deletes an account's feedback", async () => {
    const ctx = t.app.ctx();
    const people = { accountId: MINIMAL.account.id, userIds: [MINIMAL.member.id], subjects: {} };
    const exported = await exportFeedback(ctx, people);
    expect(exported.json['feedback/feedback.json']).toHaveLength(2);
    await deleteFeedback(ctx, { ...people, anonymousId: 'anon' });
    expect((await exportFeedback(t.app.ctx(), people)).json['feedback/feedback.json']).toEqual([]);
  });
});
