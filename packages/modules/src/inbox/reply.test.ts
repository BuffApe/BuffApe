// Replying to a report: a person's reply is emailed to whoever reported, in their language, and
// the report closes as replied, once. A member's report goes to that member; a profile's to the
// account's members, each in their language, naming the profile, and never to the profile. A
// report nobody can hear stays open; AI drafts still waiting about a report close with it; deleting
// a person deletes the drafts about their reports. Made-up people, IDs and words only.
import { defineProduct } from '@buffcore/config';
import { AI_DRAFT } from '@buffcore/contracts/automation';
import { uuidv7 } from '@buffcore/db';
import { findRoute } from '@buffcore/server';
import {
  actAs,
  createTestApp,
  drainJobs,
  type TestApp,
  testRedisKeys,
} from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember, Operator, User } from '../identity/entities.ts';
import { buffcoreModules } from '../index.ts';
import { notify } from '../notifications/notify.ts';
import { Profile } from '../profiles/entities.ts';
import { deviceKindsModule, profileOn } from '../shared/test/kinds.ts';
import { deleteAccount } from '../shared/test/privacy.ts';
import { InboxItem } from './entities.ts';
import { REPLY } from './reply.ts';
import { openItem } from './service.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles', 'safety'],
});

const OWNER = uuidv7();
/** Bo reports alone (Spanish); Cy and Dee share an account with the profile Sunny. */
const BO = { id: uuidv7(), email: 'bo@example.test', account: uuidv7() };
const CY = { id: uuidv7(), email: 'cy@example.test' };
const DEE = { id: uuidv7(), email: 'dee@example.test' };
/** Invited to one part of Cy's account only (no account role): never told about its profiles. */
const EVE = { id: uuidv7(), email: 'eve@example.test' };
const FAMILY = uuidv7();
const SUNNY = uuidv7();
/** A member with no account any more: nobody can be emailed about their report. */
const GONE = { id: uuidv7(), account: uuidv7() };

/** What a report says, which a reply's email never quotes. */
const WORDS = 'The plum-kettle note vanished after I saved it.';

const owner = actAs({ kind: 'operator', id: OWNER, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
/** A member reporting in the app; Bo's app is in Spanish. */
const memberOf = (id: string, accountId: string) =>
  actAs({ kind: 'member', id, accountIds: [accountId], locale: id === BO.id ? 'es' : 'en' });
const sunny = actAs(profileOn(uuidv7(), FAMILY, SUNNY, 'es'));

describe('replying to a report', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const report = async (headers: Record<string, string>, category = 'problem') => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/reports',
      payload: { category, text: WORDS },
      headers,
    });
    expect(res.statusCode).toBe(200);
    const { id } = res.json() as { id: string };
    return t.app.orm.em.fork().findOneOrFail(InboxItem, { ref: `report:${id}` });
  };
  const reply = (itemId: string, text: string, headers = owner) =>
    t.server.inject({
      method: 'POST',
      url: `/v1/admin/inbox/${itemId}/reply`,
      payload: { text },
      headers,
    });
  const itemOf = (id: string) => t.app.orm.em.fork().findOneOrFail(InboxItem, { id });
  const emails = () =>
    t.app.outbox
      .map((m) => ({ to: m.to, subject: m.subject, text: m.text }))
      .sort((a, b) => a.to.localeCompare(b.to));

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        ...buffcoreModules(product, {
          profiles: { displayPrefix: 'P', settings: z.object({}) },
          inbox: { reports: { problem: { as: 'report' }, worry: { as: 'flag', severity: 'low' } } },
        }),
        deviceKindsModule,
      ],
      product,
    });
    const em = t.app.orm.em.fork();
    const now = new Date();
    const person = (id: string, name: string, email: string, locale: string) =>
      em.create(User, {
        id,
        name,
        email,
        emailVerified: true,
        locale,
        createdAt: now,
        updatedAt: now,
      });
    person(OWNER, 'Ari Made-up', 'ari@example.test', 'en');
    person(BO.id, 'Bo Made-up', BO.email, 'es');
    person(CY.id, 'Cy Made-up', CY.email, 'en');
    person(DEE.id, 'Dee Made-up', DEE.email, 'es');
    person(EVE.id, 'Eve Made-up', EVE.email, 'en');
    person(GONE.id, 'Gus Made-up', 'gus@example.test', 'en');
    em.create(Operator, { userId: OWNER, roles: ['owner'] });
    em.create(Account, { id: BO.account, displayId: 'A-BO0001', kind: 'default' });
    em.create(Account, { id: FAMILY, displayId: 'A-FAM001', kind: 'household' });
    em.create(AccountMember, {
      accountId: BO.account,
      userId: BO.id,
      role: 'owner',
      isPrimary: true,
    });
    em.create(AccountMember, { accountId: FAMILY, userId: CY.id, role: 'owner', isPrimary: true });
    em.create(AccountMember, {
      accountId: FAMILY,
      userId: DEE.id,
      role: 'member',
      isPrimary: true,
    });
    em.create(AccountMember, {
      accountId: FAMILY,
      userId: EVE.id,
      role: '',
      rights: [{ gives: 'builder', part: { type: 'project', id: uuidv7() } }],
    });
    em.create(Profile, {
      id: SUNNY,
      displayId: 'P-SUN001',
      accountId: FAMILY,
      displayName: 'Sunny',
      locale: 'es',
      settings: {},
    });
    await em.flush();
  });
  beforeAll(() => {
    vi.spyOn(t.app.redis, 'keys').mockRejectedValue(new Error('KEYS is refused'));
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await drainJobs(t.app);
    t.app.outbox.length = 0;
    // Each test starts a new hour of reports.
    const counted = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}inbox:reports:*`);
    if (counted.length > 0) await t.app.redis.del(...counted);
  });

  it('emails a member’s report’s reply to them in their language, and closes it as replied once', async () => {
    const item = await report(memberOf(BO.id, BO.account));
    const res = await reply(item.id, '  Hola:\n\nGracias por avisarnos.\nUn saludo  ');
    expect(res.statusCode).toBe(200);
    await drainJobs(t.app);
    expect(emails()).toEqual([
      {
        to: BO.email,
        subject: 'Respuesta a tu informe en test',
        text: expect.stringContaining('Gracias por informarnos de un problema en test.'),
      },
    ]);
    const [email] = t.app.outbox;
    expect(email?.text).toContain('Gracias por avisarnos.');
    expect(email?.text).not.toContain('plum-kettle');
    expect(await itemOf(item.id)).toMatchObject({
      status: 'resolved',
      resolution: 'replied',
      resolvedBy: OWNER,
    });
    // Audited as the Owner's write.
    const [audited] = await sql<{ actor_id: string; result: string }>(
      'select actor_id, result from audit_log where action = ? and object_id = ?',
      ['inbox.reply_to_report', item.id],
    );
    expect(audited).toEqual({ actor_id: OWNER, result: 'ok' });

    const again = await reply(item.id, 'A second reply');
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('report_closed');
    await drainJobs(t.app);
    expect(t.app.outbox).toHaveLength(1);
  });

  it('emails a profile’s report’s reply to the account’s members, each in their language, naming the profile; never the profile', async () => {
    const item = await report(sunny);
    expect((await reply(item.id, 'Gracias, Sunny.')).statusCode).toBe(200);
    await drainJobs(t.app);
    expect(emails().map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: CY.email, subject: 'A reply to Sunny’s report in test' },
      { to: DEE.email, subject: 'Respuesta al informe de Sunny en test' },
    ]);
    expect(emails()[0]?.text).toContain('Sunny reported a problem in test from a shared device.');
    const rows = await sql<{ recipient_kind: string; recipient_id: string; profile_id: string }>(
      `select recipient_kind, recipient_id, profile_id from notifications where kind = ?
       order by recipient_id`,
      [REPLY],
    );
    expect(rows.filter((r) => r.profile_id === SUNNY)).toEqual(
      [CY.id, DEE.id]
        .sort()
        .map((id) => ({ recipient_kind: 'member', recipient_id: id, profile_id: SUNNY })),
    );
    // The kind reaches members only: a device (a profile's) is refused before anything is sent.
    await expect(
      notify(t.app.ctx(), REPLY, { kind: 'device', id: uuidv7() }, { text: 'x' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it.each([null, FAMILY])(
    'keeps a test profile’s name in its report reply (account: %s)',
    async (accountId) => {
      const item = await report(sunny);
      const em = t.app.orm.em.fork();
      await em.nativeUpdate(Profile, { id: SUNNY }, { accountId, isTest: true });
      try {
        expect((await reply(item.id, 'Thanks for reporting.')).statusCode).toBe(200);
        await drainJobs(t.app);
        expect(emails().map(({ subject }) => subject)).toEqual([
          'A reply to Sunny’s report in test',
          'Respuesta al informe de Sunny en test',
        ]);
      } finally {
        await em.nativeUpdate(Profile, { id: SUNNY }, { accountId: FAMILY, isTest: false });
      }
    },
  );

  it('keeps a report open when nobody who would get the reply can be emailed', async () => {
    const item = await report(memberOf(GONE.id, GONE.account));
    const res = await reply(item.id, 'Thanks for telling us.');
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('reporter_unreachable');
    expect(await itemOf(item.id)).toMatchObject({ status: 'open', resolution: null });
  });

  it('answers only an open report in Support, for the Owner', async () => {
    const item = await report(memberOf(BO.id, BO.account));
    expect((await reply(item.id, 'Hola', support)).statusCode).toBe(403);
    expect((await reply(uuidv7(), 'Hola')).statusCode).toBe(404);
    const flag = await report(memberOf(BO.id, BO.account), 'worry');
    expect(flag.kind).toBe('flag');
    expect((await reply(flag.id, 'Hola')).statusCode).toBe(404);
    const closed = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/inbox/${item.id}/close`,
      payload: { note: 'Sorted out by phone.' },
      headers: owner,
    });
    expect(closed.statusCode).toBe(200);
    expect((await reply(item.id, 'Hola')).json().code).toBe('report_closed');
    expect((await reply(flag.id, ' ')).statusCode).toBe(400);
  });

  it('rejects the AI drafts still waiting about a report once it closes, replied or not', async () => {
    const ctx = t.app.ctx();
    const draftAbout = (itemId: string) =>
      openItem(ctx, { kind: AI_DRAFT, subject: 'Reply to a report', ref: `item:${itemId}` });
    const replied = await report(memberOf(BO.id, BO.account));
    const closed = await report(memberOf(BO.id, BO.account));
    const other = await report(memberOf(BO.id, BO.account));
    const drafts = await Promise.all([replied, closed, other].map((i) => draftAbout(i.id)));

    expect((await reply(replied.id, 'Hola')).statusCode).toBe(200);
    await t.server.inject({
      method: 'POST',
      url: `/v1/admin/inbox/${closed.id}/close`,
      payload: { note: 'A duplicate.' },
      headers: owner,
    });
    const states = await Promise.all(drafts.map((d) => itemOf(d.id)));
    expect(states.map((d) => [d.status, d.resolution, d.resolvedBy])).toEqual([
      ['resolved', 'rejected', OWNER],
      ['resolved', 'rejected', OWNER],
      ['open', null, null],
    ]);
  });

  it('says what sending changes, in the reader’s language, naming nobody', async () => {
    const found = findRoute(t.app, 'inbox.reply_to_report');
    const say = (itemId: string, locale: string) =>
      found?.describe?.({ params: { itemId }, body: { text: 'Hola' } } as never, {
        ...t.app.ctx({ locale }),
      });
    const bo = await report(memberOf(BO.id, BO.account));
    expect(await say(bo.id, 'en')).toEqual({
      effects: [
        'Emails the reply, in Spanish, to the member who sent the report.',
        `Closes report ${bo.displayId}.`,
      ],
      undo: null,
    });
    const child = await report(sunny);
    expect((await say(child.id, 'es'))?.effects).toEqual([
      'Envía la respuesta, en español, por correo a los miembros de la cuenta del perfil que envió el informe, nombrando el perfil.',
      `Cierra el informe ${child.displayId}.`,
    ]);
    expect(await say(uuidv7(), 'en')).toEqual({ effects: [], undo: null });
  });

  it('deletes the AI drafts about a person’s reports with them', async () => {
    const item = await report(memberOf(BO.id, BO.account));
    const ctx = t.app.ctx();
    const draft = await openItem(ctx, {
      kind: AI_DRAFT,
      subject: 'Reply to a report',
      ref: `item:${item.id}`,
      detail: { input: { body: { text: 'A drafted reply quoting the report' } } },
    });
    await ctx.em.transactional((em) =>
      deleteAccount(
        { ...ctx, em },
        { accountId: BO.account, userIds: [BO.id], anonymousId: uuidv7() },
      ),
    );
    const left = t.app.orm.em.fork();
    expect(await left.count(InboxItem, { id: { $in: [item.id, draft.id] } })).toBe(0);
  });
});
