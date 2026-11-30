import { defineProduct } from '@buffcore/config';
import { migrateDown, migrateUp, runSeeds, uuidv7 } from '@buffcore/db';
import { defineEmail } from '@buffcore/emails';
import type { T } from '@buffcore/i18n';
import {
  defineModule,
  type NotificationRecipient,
  type OutgoingMail,
  type OutgoingPush,
} from '@buffcore/server';
import {
  actAs,
  createTestApp,
  drainJobs,
  queuedJobs,
  type TestApp,
} from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember, Operator, User } from '../identity/entities.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { deviceOn } from '../shared/test/kinds.ts';
import { Notification, NotificationSettings } from './entities.ts';
import { notificationKinds } from './kinds.ts';
import { notificationsModule } from './manifest.ts';
import { notify } from './notify.ts';
import { deviceRecipient, sendPush } from './points.ts';
import { sendJob } from './send.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['in-app-notifications'],
});

/** Made-up people: Noa asks for a language the product lacks, so their account's is used. */
const NOA = { user: uuidv7(), account: uuidv7() };
const RETIRED = uuidv7();
const DEVICE = uuidv7();
const PROFILE = uuidv7();

const mia: NotificationRecipient = { kind: 'member', id: MINIMAL.member.id };
const noa: NotificationRecipient = { kind: 'member', id: NOA.user };
const olivia: NotificationRecipient = { kind: 'operator', id: MINIMAL.owner.id };
const tablet: NotificationRecipient = { kind: 'device', id: DEVICE };

const noteEmail = defineEmail<{ title: string }>({
  key: 'test.noteReady',
  subject: ({ title }, { t }) => t('test.note.title', { title }),
  Body: ({ ctx }) => ctx.t('test.note.body'),
});
const noteText = (data: { title: string }, t: T) => ({
  title: t('test.note.title', data),
  body: t('test.note.body'),
  link: '/notes',
});
/** Declared apart, as a product may, so it can carry a label (a translation key). */
const noteReady = {
  label: 'test.note.label',
  to: ['member', 'operator', 'device'],
  channels: ['email', 'push', 'in-app'],
  email: noteEmail,
  text: noteText,
} as const;

/** What the hooks a provider or the devices feature answers do in this run. */
const mailbox = { sent: [] as OutgoingMail[], answer: null as string | null, fail: false };
const push = { sent: [] as OutgoingPush[], on: true };

const testing = defineModule({
  key: 'testing',
  description: 'Test helpers: kinds, and providers that remember.',
  contributes: [
    notificationKinds.add({
      'test.note_ready': noteReady,
      'test.security': { to: ['member'], channels: ['email'], optional: false, email: noteEmail },
      'test.page': {
        to: ['operator'],
        channels: ['email', 'push'],
        optional: false,
        urgent: true,
        email: noteEmail,
        text: noteText,
      },
    }),
    sendPush.add(async (_ctx, message) => {
      if (!push.on) return null;
      push.sent.push(message);
      return { status: 'sent' };
    }),
    deviceRecipient.add(async (_ctx, { deviceId, profileId }) =>
      deviceId === DEVICE
        ? { accountId: MINIMAL.account.id, profileLocale: profileId === PROFILE ? 'en' : null }
        : null,
    ),
  ],
  catalog: {
    en: {
      'test.note.title': 'Your note {title} is ready',
      'test.note.body': 'Open it when you like.',
      'test.note.label': 'Notes ready',
    },
    es: {
      'test.note.title': 'Tu nota {title} está lista',
      'test.note.body': 'Ábrela cuando quieras.',
      'test.note.label': 'Notas listas',
    },
  },
  hooks: {
    'server.sendMail': async (_app, mail) => {
      if (mailbox.fail) throw new Error('Refused: the key for owner@example.test is wrong');
      if (mailbox.answer) mailbox.sent.push(mail);
      return mailbox.answer;
    },
  },
});

const miaEs = actAs({
  kind: 'member',
  id: MINIMAL.member.id,
  accountIds: [MINIMAL.account.id],
  locale: 'es',
});
const ownerEn = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });

interface Row {
  id: string;
  kind: string;
  channel: string;
  recipient_id: string;
  account_id: string | null;
  profile_id: string | null;
  locale: string;
  status: string;
  reason: string | null;
  message_id: string | null;
  data: unknown;
  title: string | null;
  body: string | null;
  link: string | null;
}

describe('notify', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const rows = (where = 'true', params: unknown[] = []) =>
    sql<Row>(`select * from notifications where ${where} order by recipient_id, channel`, params);
  /** The sender writes in English: each recipient still reads their own language. */
  const send = (...args: Parameters<typeof notify> extends [unknown, ...infer R] ? R : never) =>
    notify(t.app.ctx({ locale: 'en' }), ...args);

  beforeAll(async () => {
    t = await createTestApp({ modules: [...buffcoreModules(product), testing], product });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    await em.nativeUpdate(User, { id: MINIMAL.member.id }, { locale: 'es' });
    await em.nativeUpdate(Account, { id: MINIMAL.account.id }, { defaultLocale: 'es' });
    const now = new Date();
    em.create(User, {
      id: NOA.user,
      name: 'Noa Made-up',
      email: 'noa@example.test',
      emailVerified: true,
      locale: 'fr',
      createdAt: now,
      updatedAt: now,
    });
    em.create(Account, {
      id: NOA.account,
      displayId: 'T-NOA001',
      kind: 'default',
      defaultLocale: 'es',
    });
    em.create(AccountMember, {
      accountId: NOA.account,
      userId: NOA.user,
      role: 'owner',
      isPrimary: true,
    });
    em.create(User, {
      id: RETIRED,
      name: 'Rae Retired',
      email: 'rae@example.test',
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    em.create(Operator, { userId: RETIRED, roles: ['support'], status: 'disabled' });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from notifications');
    await sql('delete from notification_settings');
    t.app.outbox.length = 0;
    mailbox.sent.length = 0;
    mailbox.answer = null;
    mailbox.fail = false;
    push.sent.length = 0;
    push.on = true;
  });

  it('refuses a recipient the kind does not name, before sending anything', async () => {
    await expect(send('test.security', [mia, olivia])).rejects.toMatchObject({
      code: 'forbidden',
      details: { notificationKind: 'test.security', recipient: 'operator' },
    });
    await expect(send('test.page', mia)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(send('test.nothing', mia)).rejects.toThrow(/not declared/);
    await drainJobs(t.app);
    expect(await rows()).toEqual([]);
    expect(t.app.outbox).toEqual([]);
  });

  it("sends a member's email for the account on their row, and an operator's for none", async () => {
    await send('test.note_ready', [mia, olivia], { title: 'Plan' });
    await drainJobs(t.app);
    const mail = (to: string) => t.app.outbox.find((m) => m.to === to);
    // the account reaches sendMail, where Amazon SES gives it its own tenant
    expect(mail('member@example.test')?.account).toBe(MINIMAL.account.id);
    expect(mail('owner@example.test')).not.toHaveProperty('account');
  });

  it("writes each message in its recipient's language, whatever the sender's", async () => {
    await send('test.note_ready', [mia, noa, olivia], { title: 'Plan' });
    await drainJobs(t.app);
    const subjects = Object.fromEntries(t.app.outbox.map((m) => [m.to, m.subject]));
    expect(subjects).toEqual({
      'member@example.test': 'Tu nota Plan está lista',
      'noa@example.test': 'Tu nota Plan está lista',
      'owner@example.test': 'Your note Plan is ready',
    });
    expect(t.app.outbox.find((m) => m.to === 'member@example.test')?.text).toContain(
      'Ábrela cuando quieras.',
    );
    expect(push.sent.map((p) => [p.to.id, p.title])).toEqual(
      expect.arrayContaining([
        [MINIMAL.member.id, 'Tu nota Plan está lista'],
        [NOA.user, 'Tu nota Plan está lista'],
        [MINIMAL.owner.id, 'Your note Plan is ready'],
      ]),
    );
    const mine = await rows('recipient_id = ?', [MINIMAL.member.id]);
    expect(mine.map((r) => [r.channel, r.status, r.locale, r.account_id])).toEqual([
      ['email', 'sent', 'es', MINIMAL.account.id],
      ['in-app', 'sent', 'es', MINIMAL.account.id],
      ['push', 'sent', 'es', MINIMAL.account.id],
    ]);
    // In-app keeps what it said; email and push keep no body, and their data is gone once sent.
    expect(mine.map((r) => [r.channel, r.title, r.body, r.link, r.data])).toEqual([
      ['email', null, null, null, null],
      ['in-app', 'Tu nota Plan está lista', 'Ábrela cuando quieras.', '/notes', null],
      ['push', null, null, null, null],
    ]);
    const owners = await rows('recipient_id = ?', [MINIMAL.owner.id]);
    expect(owners.map((r) => [r.locale, r.account_id])).toEqual([
      ['en', null],
      ['en', null],
      ['en', null],
    ]);
  });

  it("gives a device its account's language, or that of the profile the message names", async () => {
    await send('test.note_ready', tablet, { title: 'Sol' });
    await send('test.note_ready', tablet, { title: 'Luna' }, { profileId: PROFILE });
    await drainJobs(t.app);
    expect(push.sent.map((p) => [p.to, p.title])).toEqual(
      expect.arrayContaining([
        [tablet, 'Tu nota Sol está lista'],
        [tablet, 'Your note Luna is ready'],
      ]),
    );
    const device = await rows('recipient_id = ?', [DEVICE]);
    // A device has no address: no email rows.
    expect(device.map((r) => [r.channel, r.locale, r.profile_id, r.account_id]).sort()).toEqual([
      ['in-app', 'en', PROFILE, MINIMAL.account.id],
      ['in-app', 'es', null, MINIMAL.account.id],
      ['push', 'en', PROFILE, MINIMAL.account.id],
      ['push', 'es', null, MINIMAL.account.id],
    ]);
  });

  it('sends nothing to a recipient that no longer exists', async () => {
    const gone = [
      { kind: 'member', id: uuidv7() },
      { kind: 'operator', id: RETIRED },
      { kind: 'device', id: uuidv7() },
    ] as const;
    expect(await send('test.note_ready', gone, { title: 'Gone' })).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("keeps the email provider's message ID, and a refusal as the row's reason", async () => {
    mailbox.answer = 'provider-message-1';
    await send('test.security', mia, { title: 'Sign-in' });
    await drainJobs(t.app);
    expect(mailbox.sent.map((m) => [m.to, m.template])).toEqual([
      ['member@example.test', 'test.noteReady'],
    ]);
    expect((await rows()).map((r) => [r.status, r.message_id])).toEqual([
      ['sent', 'provider-message-1'],
    ]);

    await sql('delete from notifications');
    mailbox.fail = true;
    await send('test.security', mia, { title: 'Sign-in' });
    await drainJobs(t.app);
    const [failed] = await rows();
    expect(failed).toMatchObject({ status: 'failed', message_id: null, data: null });
    expect(failed?.reason).toBe('Refused: the key for [email] is wrong');
  });

  it('fails a row, with why, when its address or its kind is gone by the time it is sent', async () => {
    const em = t.app.orm.em.fork();
    const queued = {
      channel: 'email',
      recipientKind: 'member',
      locale: 'en',
      status: 'queued',
    } as const;
    em.create(Notification, {
      id: uuidv7(),
      kind: 'test.security',
      recipientId: uuidv7(),
      renderData: {},
      ...queued,
    });
    em.create(Notification, {
      id: uuidv7(),
      kind: 'test.gone',
      recipientId: MINIMAL.member.id,
      renderData: {},
      ...queued,
    });
    await em.flush();
    for (const row of await rows()) await sendJob.run({ id: row.id }, t.app.ctx());
    expect((await rows()).map((r) => [r.kind, r.status, r.reason, r.data]).sort()).toEqual([
      ['test.gone', 'failed', 'unknown_kind', null],
      ['test.security', 'failed', 'no_address', null],
    ]);
  });

  it('marks a push failed, with why, when nothing sends push', async () => {
    push.on = false;
    await send('test.note_ready', olivia, { title: 'Plan' });
    await drainJobs(t.app);
    const [pushed] = await rows("channel = 'push'");
    expect(pushed).toMatchObject({ status: 'failed', reason: 'no_push_service', data: null });
  });

  it("doesn't send a channel a person turned off, unless the kind can't be turned off", async () => {
    const saved = await t.server.inject({
      method: 'PUT',
      url: '/v1/notifications/settings',
      headers: miaEs,
      payload: { off: { 'test.note_ready': ['email'] }, quietHours: null },
    });
    expect(saved.statusCode).toBe(200);
    await send('test.note_ready', mia, { title: 'Plan' });
    await drainJobs(t.app);
    expect(t.app.outbox).toEqual([]);
    expect((await rows()).map((r) => r.channel)).toEqual(['in-app', 'push']);

    // Saved while the kind could be turned off; the product has since made it required.
    await sql('delete from notifications');
    const em = t.app.orm.em.fork();
    await em.upsert(NotificationSettings, {
      userId: MINIMAL.member.id,
      off: { 'test.security': ['email'] },
      quietHours: null,
      updatedAt: new Date(),
    });
    await send('test.security', mia, { title: 'Sign-in' });
    await drainJobs(t.app);
    expect(t.app.outbox.map((m) => m.to)).toEqual(['member@example.test']);
  });

  /** Quiet hours that began an hour ago and end two hours from now, by the UTC clock. */
  const quietNow = () => {
    const hhmm = (offsetMinutes: number) =>
      new Date(Date.now() + offsetMinutes * 60_000).toISOString().slice(11, 16);
    return { from: hhmm(-60), to: hhmm(120), timeZone: 'UTC' };
  };
  const quiet = (userId: string) =>
    t.app.orm.em.fork().upsert(NotificationSettings, {
      userId,
      off: {},
      quietHours: quietNow(),
      updatedAt: new Date(),
    });

  it('holds push until quiet hours end; email and in-app are never held', async () => {
    await quiet(MINIMAL.member.id);
    await send('test.note_ready', mia, { title: 'Plan' });
    await drainJobs(t.app);
    const [email, inApp, held] = await rows();
    expect([email?.status, inApp?.status, held?.status]).toEqual(['sent', 'sent', 'held']);
    expect(push.sent).toEqual([]);
    expect(held?.data).toEqual({ title: 'Plan' });
    // The send job waits until the end: between 119 and 120 minutes from now.
    const [job] = (await queuedJobs(t.app, 'notifications.send')).filter((j) => j.key === held?.id);
    const delay = (job?.runAt.getTime() ?? 0) - Date.now();
    expect(delay).toBeGreaterThan(119 * 60_000 - 5_000);
    expect(delay).toBeLessThanOrEqual(120 * 60_000 + 5_000);

    // When they end, the worker runs the job: the push goes, in Mia's language.
    await sendJob.run({ id: held?.id }, t.app.ctx());
    expect(push.sent.map((p) => p.title)).toEqual(['Tu nota Plan está lista']);
    const [sent] = await rows("channel = 'push'");
    expect(sent).toMatchObject({ status: 'sent', data: null });
    await sendJob.run({ id: held?.id }, t.app.ctx());
    expect(push.sent).toHaveLength(1);
  });

  it('never holds an urgent kind', async () => {
    await quiet(MINIMAL.owner.id);
    await send('test.page', olivia, { title: 'Flag' });
    await drainJobs(t.app);
    expect((await rows()).map((r) => [r.channel, r.status])).toEqual([
      ['email', 'sent'],
      ['push', 'sent'],
    ]);
    expect(push.sent.map((p) => p.to)).toEqual([olivia]);
  });
});

describe('notification settings', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, notificationsModule(), testing], product });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('round-trips its migration', async () => {
    const em = t.app.orm.em.fork();
    const tables = async () =>
      (
        await em.execute<{ name: string }[]>(
          "select table_name as name from information_schema.tables where table_name like 'notification%' order by 1",
        )
      ).map((r) => r.name);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('notifications/0004-domain-claims');
    expect(await tables()).toEqual([
      'notification_inbound',
      'notification_incidents',
      'notification_settings',
      'notifications',
    ]);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('notifications/0003-inbound');
    expect(await tables()).toEqual([
      'notification_incidents',
      'notification_settings',
      'notifications',
    ]);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('notifications/0002-incidents');
    expect(await tables()).toEqual(['notification_settings', 'notifications']);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('notifications/0001-init');
    expect(await tables()).toEqual([]);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'notifications/0001-init',
      'notifications/0002-incidents',
      'notifications/0003-inbound',
      'notifications/0004-domain-claims',
    ]);
    expect(await tables()).toEqual([
      'notification_domain_claims',
      'notification_inbound',
      'notification_incidents',
      'notification_settings',
      'notifications',
    ]);
  });

  const settings = (headers: Record<string, string>, payload?: unknown) =>
    t.server.inject({
      method: payload ? 'PUT' : 'GET',
      url: '/v1/notifications/settings',
      headers,
      ...(payload ? { payload } : {}),
    });

  it('lists the kinds a person may turn off, named in their language', async () => {
    const member = await settings(miaEs);
    expect(member.json()).toEqual({
      kinds: [
        {
          key: 'test.note_ready',
          label: 'Notas listas',
          channels: ['email', 'push', 'in-app'],
          off: [],
        },
      ],
      quietHours: null,
    });
    const operator = await settings(ownerEn);
    expect(operator.json().kinds.map((k: { key: string }) => k.key)).toEqual(['test.note_ready']);
  });

  it('saves channels turned off and quiet hours, and reads them back', async () => {
    const quietHours = { from: '21:30', to: '07:00', timeZone: 'America/New_York' };
    const saved = await settings(miaEs, {
      off: { 'test.note_ready': ['push', 'push', 'email'] },
      quietHours,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().kinds[0].off).toEqual(['email', 'push']);
    const read = await settings(miaEs);
    expect(read.json()).toEqual(saved.json());
    expect(read.json().quietHours).toEqual(quietHours);
    // Nothing turned off clears the kind.
    const cleared = await settings(miaEs, { off: { 'test.note_ready': [] }, quietHours: null });
    expect(cleared.json()).toMatchObject({ kinds: [{ off: [] }], quietHours: null });
  });

  it("refuses a kind that can't be turned off, a channel it lacks, and bad quiet hours", async () => {
    const refused = [
      { off: { 'test.security': ['email'] }, quietHours: null },
      { off: { 'test.page': ['push'] }, quietHours: null },
      { off: { 'test.nothing': ['email'] }, quietHours: null },
    ];
    for (const payload of refused) {
      const res = await settings(miaEs, payload);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('bad_request');
    }
    const badZone = await settings(miaEs, {
      off: {},
      quietHours: { from: '21:00', to: '07:00', timeZone: 'Mars/Olympus' },
    });
    expect(badZone.json().code).toBe('validation_failed');
    const badTime = await settings(miaEs, {
      off: {},
      quietHours: { from: '25:00', to: '07:00', timeZone: 'UTC' },
    });
    expect(badTime.json().code).toBe('validation_failed');
  });

  it('keeps settings to people: a device or an agent is refused', async () => {
    const device = actAs(deviceOn(DEVICE, MINIMAL.account.id, [PROFILE]));
    expect((await settings(device)).statusCode).toBe(403);
    const agent = actAs({ kind: 'agent', id: 'agent-1' });
    expect((await settings(agent)).statusCode).toBe(403);
    expect(
      (await t.server.inject({ method: 'GET', url: '/v1/notifications/settings' })).statusCode,
    ).toBe(401);
  });
});
