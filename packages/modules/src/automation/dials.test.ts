// Dials: one per action machines and agents can reach, defaulting by risk; an always-human action's
// stops at Ask first; changing one is the Owner's, audited; records count what people did with each
// action's drafts. And the migration's way back. Made-up IDs and names only.
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { dialRecords } from './dials.ts';
import { deskApp, mcp, OWNER, owner, ownerActor, SUPPORT, withDesk } from './test/desk.ts';

const BOOK = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';

describe('dials', () => {
  let t: TestApp;

  const send = (url: string, payload?: object, headers = owner, app = t) =>
    app.server.inject({
      method: payload ? 'POST' : 'GET',
      url,
      headers,
      ...(payload ? { payload } : {}),
    });
  const dials = async (app = t) =>
    (await send('/v1/admin/automation/dials', undefined, owner, app)).json().items as {
      action: string;
    }[];
  const setDial = (action: string, dial: string, headers = owner) =>
    send(`/v1/admin/automation/dials/${action}`, { dial }, headers);

  beforeAll(async () => {
    t = await deskApp();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('lists every action machines and agents can reach, each with the dial its risk gives', async () => {
    const none = { approved: 0, edited: 0, rejected: 0 };
    expect(await dials()).toEqual([
      // Identity offers People's resend of the email check (always human, low risk).
      expect.objectContaining({
        action: 'identity.resend_email_check',
        alwaysHuman: true,
        dial: 'ask_first',
      }),
      // The inbox's reply to a report: offered, high risk, so a Draft by default.
      expect.objectContaining({
        action: 'inbox.reply_to_report',
        title: 'Reply to a report',
        risk: 'high',
        alwaysHuman: false,
        dial: 'draft',
      }),
      {
        action: 'desk.lend_book',
        title: 'Lend a book',
        risk: 'low',
        alwaysHuman: false,
        dial: 'ask_first',
        defaultDial: 'ask_first',
        dials: ['off', 'draft', 'ask_first'],
        changedAt: null,
        changedBy: null,
        records: none,
      },
      expect.objectContaining({ action: 'desk.send_note', risk: 'high', dial: 'draft' }),
      expect.objectContaining({
        action: 'desk.close_desk',
        title: 'desk.close_desk',
        alwaysHuman: true,
        dial: 'draft',
      }),
    ]);
    // Contact details let out: the action that carries them has a dial too.
    const open = await withDesk(['contact'], dials);
    expect(open.map((d) => d.action)).toContain('desk.copy_contacts');
    // An MCP client may read the dials.
    expect((await send('/v1/admin/automation/dials', undefined, mcp)).statusCode).toBe(200);
  });

  it("never takes an always-human action's dial past Ask first", async () => {
    const [close] = (await dials()).filter((d) => d.action === 'desk.close_desk');
    expect(close).toMatchObject({ dials: ['off', 'draft', 'ask_first'] });
    for (const past of ['act', 'act_and_report']) {
      const refused = await setDial('desk.close_desk', past);
      expect(refused.statusCode).toBe(400);
      expect(refused.json().code).toBe('validation_failed');
    }
    const asked = await setDial('desk.close_desk', 'ask_first');
    expect(asked.json()).toMatchObject({ dial: 'ask_first' });

    // Called through a door, it waits for a person and never runs.
    const call = await send('/v1/admin/desk/close', {}, mcp);
    expect(call.statusCode).toBe(202);
    const { itemId } = call.json().waiting;
    const page = await send(`/v1/admin/automation/drafts/${itemId}`);
    expect(page.json()).toMatchObject({ dial: 'ask_first', status: 'open' });
    expect(
      (await t.app.orm.em.fork().execute('select ref from inbox_items where id = ?', [itemId]))[0],
    ).toEqual({ ref: 'action:desk.close_desk' });
  });

  it('lets only the Owner change a dial, audited, and only for an action with one', async () => {
    const changed = await setDial('desk.send_note', 'ask_first');
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      action: 'desk.send_note',
      dial: 'ask_first',
      defaultDial: 'draft',
      changedBy: OWNER,
    });
    const [row] = await t.app.orm.em
      .fork()
      .execute(
        'select actor_id, action, object_type, object_id from audit_log where object_id = ? order by at desc limit 1',
        ['desk.send_note'],
      );
    expect(row).toEqual({
      actor_id: OWNER,
      action: 'automation.set_dial',
      object_type: 'action',
      object_id: 'desk.send_note',
    });
    // Not the Owner, not through a door, not an action without a dial.
    const supportOp = actAs({ kind: 'operator', id: SUPPORT, roles: ['support'] });
    expect((await setDial('desk.send_note', 'off', supportOp)).statusCode).toBe(403);
    expect((await setDial('desk.send_note', 'off', mcp)).json()).toMatchObject({
      details: { offered: false },
    });
    expect((await setDial('desk.burn_book', 'off')).statusCode).toBe(404);
    expect((await setDial('desk.copy_contacts', 'off')).statusCode).toBe(404);
    expect((await setDial('nowhere.at_all', 'off')).statusCode).toBe(404);
    await setDial('desk.send_note', 'draft');
  });

  it('counts what people did with each action’s drafts', async () => {
    const lend = async (to: string) =>
      (await send(`/v1/admin/books/${BOOK}/lend`, { to }, mcp)).json().waiting.itemId as string;
    const end = (itemId: string, how: 'approve' | 'reject', payload: object = {}) =>
      send(`/v1/admin/automation/drafts/${itemId}/${how}`, payload);
    await end(await lend('Ada'), 'approve');
    await end(await lend('Grace'), 'approve');
    await end(await lend('Lin'), 'reject');
    await lend('Ola');
    const reader = uuidv7();
    const note = await send(`/v1/admin/readers/${reader}/note`, { text: 'Hello.' }, mcp);
    await end(note.json().waiting.itemId, 'approve', { body: { text: 'Hello again.' } });

    const items = await dials();
    expect(items.find((d) => d.action === 'desk.lend_book')).toMatchObject({
      records: { approved: 2, edited: 0, rejected: 1 },
    });
    expect(items.find((d) => d.action === 'desk.send_note')).toMatchObject({
      records: { approved: 0, edited: 1, rejected: 0 },
    });
    // From a time: nothing since now.
    const later = await dialRecords(
      t.app.ctx({ actor: ownerActor }),
      new Date(Date.now() + 60_000),
    );
    expect(later.size).toBe(0);
  });

  it('round-trips its migrations, moving changed dials into rules and back', async () => {
    const em = t.app.orm.em.fork();
    const set = t.app.migrationSets();
    const table = async (name: string) =>
      (await em.execute('select to_regclass(?)::text as t', [name]))[0]?.t ?? null;
    const dialRows = () => em.execute('select action, dial from automation_dials order by action');
    const rulesOf = async (action: string) =>
      (await em.execute('select rules from rules where action = ?', [action]))[0]?.rules ?? null;
    const machines = ['machines', 'agents'];

    // Down: each dial comes back from its rule for machines and agents.
    expect(await migrateDown(em, set)).toBe('automation/0003-dials-to-rules');
    expect(await dialRows()).toEqual([
      { action: 'desk.close_desk', dial: 'ask_first' },
      { action: 'desk.send_note', dial: 'draft' },
    ]);
    // Up: each changed dial becomes that rule; an action the Owner already ruled keeps its rules.
    await em.execute(`insert into automation_dials values ('desk.lend_book', 'off', now(), ?)`, [
      OWNER,
    ]);
    await em.execute(`delete from rules where action = 'desk.send_note'`);
    expect(await migrateUp(em, set)).toEqual(['automation/0003-dials-to-rules']);
    expect(await table('automation_dials')).toBe(null);
    expect(await rulesOf('desk.lend_book')).toEqual([{ who: machines, do: 'refuse' }]);
    expect(await rulesOf('desk.send_note')).toEqual([{ who: machines, do: 'approve', edit: true }]);
    expect(await rulesOf('desk.close_desk')).toEqual([{ who: machines, do: 'approve' }]);

    expect(await migrateDown(em, set)).toBe('automation/0003-dials-to-rules');
    expect(await migrateDown(em, set)).toBe('automation/0002-summaries');
    expect(await table('automation_summaries')).toBe(null);
    expect(await migrateDown(em, set)).toBe('automation/0001-init');
    expect(await table('automation_dials')).toBe(null);
    expect(await migrateUp(em, set)).toEqual([
      'automation/0001-init',
      'automation/0002-summaries',
      'automation/0003-dials-to-rules',
    ]);
    expect(await table('automation_dials')).toBe(null);
    expect(await table('automation_summaries')).toBe('automation_summaries');
  });
});
