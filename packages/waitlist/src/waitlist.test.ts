// @vitest-environment node
// The waitlist extension in a product's composition: people join from the public page (a bot's
// honeypot and a flood refused), confirm by the emailed link, move up by referrals, and the Owner
// invites the next batch, who are marked and emailed. Privacy exports and deletes by address.

import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import waitlist, { deleteWaitlist, exportWaitlist, isInvited } from './server.ts';

const product = defineProduct({
  name: 'Launchpad',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['api-keys'],
  extensions: { waitlist: { package: '@buffcore/waitlist', reads: ['contact'] } },
});
const machine = {
  kind: 'client',
  id: 'k1',
  roles: ['owner'],
  via: 'api-key',
  credentialId: 'k1',
} as const;

describe('waitlist', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp({ product, modules: [...buffcoreModules(product), waitlist] });
  });
  afterAll(() => t?.close());

  const join = (payload: Record<string, string>, headers: Record<string, string> = {}) =>
    t.server.inject({ method: 'POST', url: '/v1/ext/waitlist/join', payload, headers });
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  /** The status link emailed last to this address: its token. */
  const tokenOf = async (email: string) => {
    await drainJobs(t.app);
    const mail = t.app.outbox
      .filter((m) => m.to === email && m.template === 'waitlist.emails.joined')
      .at(-1);
    return /status=([\w.-]+)/.exec(mail?.text ?? '')?.[1] as string;
  };
  const status = (token: string) => t.server.inject({ url: `/v1/ext/waitlist/status/${token}` });
  const joinAndConfirm = async (email: string, ref?: string) => {
    expect((await join({ email, ...(ref ? { ref } : {}) })).statusCode).toBe(200);
    return (await status(await tokenOf(email))).json();
  };

  it('takes a sign-up, with its event, and emails the link to the person’s place', async () => {
    const res = await join({ email: '  Ada@Example.test ', src: 'Newsletter' });
    expect(res.statusCode).toBe(400);
    expect((await join({ email: 'Ada@Example.test', src: 'Newsletter' })).json()).toEqual({
      ok: true,
    });
    const [row] = await sql<{ email: string; source: string; confirmed_at: Date | null }>(
      'select email, source, confirmed_at from waitlist_entries',
    );
    expect(row).toEqual({ email: 'ada@example.test', source: 'newsletter', confirmed_at: null });
    const events = await sql<{ subject_type: string }>(
      "select subject_type from events where name = 'waitlist.joined'",
    );
    expect(events).toEqual([{ subject_type: 'waitlist_entry' }]);
    const token = await tokenOf('ada@example.test');
    const mail = t.app.outbox.find((m) => m.to === 'ada@example.test');
    expect(mail?.subject).toBe('You’re on the Launchpad waitlist');
    expect(token).toMatch(/^[0-9a-f-]{36}\.[\w-]{22}$/);
    // Opening the link confirms the address and shows the place.
    const mine = (await status(token)).json();
    expect(mine).toMatchObject({ place: 1, waiting: 1, invited: false });
    // The link to share is the launch page, on the app's address, with their code.
    expect(mine.referralLink).toBe(`${t.app.env.APE_APP_URL}/waitlist?ref=${mine.referralCode}`);
  });

  it('answers a second sign-up of the same address the same, and emails its link again', async () => {
    const before = t.app.outbox.length;
    expect((await join({ email: 'ada@example.test', src: 'hello world!' })).statusCode).toBe(200);
    await drainJobs(t.app);
    expect(t.app.outbox.length).toBe(before + 1);
    expect(await sql('select id from waitlist_entries')).toHaveLength(1);
  });

  it('refuses bots: the honeypot is answered and never kept, and a flood is limited', async () => {
    const res = await join({ email: 'bot@example.test', website: 'https://spam.test' });
    expect(res.json()).toEqual({ ok: true });
    expect(await sql("select id from waitlist_entries where email = 'bot@example.test'")).toEqual(
      [],
    );
    // Through the proxy, one client address: 10 sign-ups in ten minutes, then 429.
    const from = { 'x-forwarded-for': '198.51.100.30' };
    const codes = [];
    for (let n = 0; n < 11; n++)
      codes.push((await join({ email: `flood${n}@example.test` }, from)).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    expect(
      (await join({ email: 'other@example.test' }, { 'x-forwarded-for': '203.0.113.4' }))
        .statusCode,
    ).toBe(200);
    await sql(
      "delete from waitlist_entries where email like 'flood%' or email = 'other@example.test'",
    );
  });

  it('moves a referrer up once the friend who joined with their link confirms', async () => {
    await joinAndConfirm('ben@example.test');
    const cleo = await joinAndConfirm('cleo@example.test');
    expect(cleo).toMatchObject({ place: 3, waiting: 3, referrals: 0 });
    // Dan joins with Cleo's code: until he confirms, nothing moves.
    expect((await join({ email: 'dan@example.test', ref: cleo.referralCode })).statusCode).toBe(
      200,
    );
    const cleoToken = await tokenOf('cleo@example.test');
    expect((await status(cleoToken)).json()).toMatchObject({ place: 3, referrals: 0 });
    const dan = (await status(await tokenOf('dan@example.test'))).json();
    expect(dan).toMatchObject({ place: 4, waiting: 4 });
    expect((await status(cleoToken)).json()).toMatchObject({ place: 1, referrals: 1 });
    const joined = await sql<{ referred: boolean }>(
      "select (props->>'referred')::boolean as referred from events where name = 'waitlist.joined' order by at",
    );
    expect(joined.at(-1)).toEqual({ referred: true });
  });

  it('shows the Owner the list (an audited read) and sign-ups by source', async () => {
    const list = await t.server.inject({
      url: '/v1/admin/ext/waitlist/entries',
      headers: actAs(owner),
    });
    expect(list.json().items.map((e: { email: string }) => e.email)).toEqual([
      'dan@example.test',
      'cleo@example.test',
      'ben@example.test',
      'ada@example.test',
    ]);
    const audits = await sql("select id from audit_log where action = 'waitlist.list_entries'");
    expect(audits.length).toBeGreaterThan(0);
    const summary = await t.server.inject({
      url: '/v1/admin/ext/waitlist/summary',
      headers: actAs(owner),
    });
    expect(summary.json()).toEqual({
      waiting: 4,
      unconfirmed: 0,
      invited: 0,
      sources: [
        { source: null, joined: 3, invited: 0 },
        { source: 'newsletter', joined: 1, invited: 0 },
      ],
    });
  });

  it('invites the next batch in order for the Owner: marked, audited and emailed', async () => {
    const invite = (count: number, as: object = owner) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/admin/ext/waitlist/invites',
        payload: { count },
        headers: actAs(as as never),
      });
    // A machine's call never runs: inviting is always a person's.
    expect((await invite(2, machine)).statusCode).toBe(403);
    expect(await sql('select id from waitlist_entries where invited_at is not null')).toEqual([]);
    expect((await invite(2)).json()).toEqual({ invited: 2 });
    const invited = await sql<{ email: string }>(
      'select email from waitlist_entries where invited_at is not null order by email',
    );
    expect(invited).toEqual([{ email: 'ada@example.test' }, { email: 'cleo@example.test' }]);
    const audits = await sql("select id from audit_log where action = 'waitlist.invite_next'");
    expect(audits.length).toBeGreaterThan(0);
    const events = await sql("select id from events where name = 'waitlist.invited'");
    expect(events).toHaveLength(2);
    await drainJobs(t.app);
    const invitations = t.app.outbox.filter((m) => m.template === 'waitlist.emails.invited');
    expect(invitations.map((m) => m.to).sort()).toEqual(['ada@example.test', 'cleo@example.test']);
    expect(invitations[0]?.subject).toBe('Your invitation to Launchpad');
    expect(await isInvited(t.app.orm.em.fork(), 'Cleo@example.test')).toBe(true);
    expect(await isInvited(t.app.orm.em.fork(), 'ben@example.test')).toBe(false);
    // The invited see it on their page; the rest move up.
    expect((await status(await tokenOf('cleo@example.test'))).json()).toMatchObject({
      place: null,
      invited: true,
    });
    expect((await status(await tokenOf('ben@example.test'))).json()).toMatchObject({ place: 1 });
    // Only as many as wait are invited.
    expect((await invite(500)).json()).toEqual({ invited: 2 });
    expect((await invite(0)).statusCode).toBe(400);
  });

  it('lets a person leave from their link; a link that does not check is not found', async () => {
    const token = await tokenOf('dan@example.test');
    const tampered = `${token.slice(0, -1)}${token.endsWith('x') ? 'y' : 'x'}`;
    expect((await status(tampered)).statusCode).toBe(404);
    expect((await status('not-a-token')).statusCode).toBe(404);
    const left = await t.server.inject({
      method: 'DELETE',
      url: `/v1/ext/waitlist/status/${token}`,
    });
    expect(left.json()).toEqual({ ok: true });
    expect((await status(token)).statusCode).toBe(404);
  });

  it("exports and deletes a member's entry with their account, by their address", async () => {
    const email = MINIMAL.member.email;
    await join({ email });
    const ctx = t.app.ctx();
    const people = {
      accountId: MINIMAL.account.id,
      userIds: [MINIMAL.member.id],
      emails: [email],
      subjects: {},
    };
    const exported = await exportWaitlist(ctx, people);
    expect(exported.json['waitlist/entries.json']).toMatchObject([{ email }]);
    expect((await exportWaitlist(ctx, { ...people, emails: [] })).json).toEqual({
      'waitlist/entries.json': [],
    });
    await deleteWaitlist(ctx, { ...people, anonymousId: 'anon' });
    expect((await exportWaitlist(t.app.ctx(), people)).json['waitlist/entries.json']).toEqual([]);
  });
});
