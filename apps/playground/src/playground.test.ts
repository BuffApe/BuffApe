import { marksFor } from '@buffcore/db';
import { AccountMember } from '@buffcore/modules/identity';
import {
  actAs,
  createProductTestApp,
  drainJobs,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import composition from './app.ts';
import { TIP } from './modules/notes/seeds.ts';
import { profiles } from './profiles.ts';

const support = { ...owner, roles: ['support'] };

/** The playground keeps working: the composition as a product composes it. */
describe('playground', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp(composition);
  });
  afterAll(async () => t?.close());

  it('marks profile settings with the playground sensitive kind', () => {
    expect(profiles.settingsKind).toBe('content');
    expect(marksFor('Profile').settings).toBe('content');
    expect(marksFor('ProfilesSql').settings).toBe('content');
  });

  it('writes a note with an AI title from the fixture, and lists it for the member', async () => {
    const created = await t.server.inject({
      method: 'POST',
      url: '/v1/notes',
      payload: { body: 'Water the basil.' },
      headers: actAs(member),
    });
    expect(created.json()).toMatchObject({ title: 'A first note', body: 'Water the basil.' });
    const list = await t.server.inject({ url: '/v1/notes', headers: actAs(member) });
    expect(list.json().items).toHaveLength(1);
    const [call] = await t.app.orm.em
      .fork()
      .execute<{ purpose: string; cost_micro_usd: string; person_ref: string | null }[]>(
        'select purpose, cost_micro_usd, person_ref from ai_calls',
      );
    // Under the member, as a pseudonymous reference, so deleting them re-keys it.
    expect(call?.person_ref).toMatch(/^[0-9a-f]{32}$/);
    // Claude Haiku 5.5 at the catalog's price: $0.10 in and $0.50 out per million tokens.
    const cost = String(Math.round(42 * 0.1 + 4 * 0.5));
    expect(call).toMatchObject({ purpose: 'notes.title', cost_micro_usd: cost });

    // Its event commits with it, as the member, about the note; its subscriber runs on the
    // worker and, for a member's note, tells nobody.
    const events = await t.app.orm.em
      .fork()
      .execute<{ actor_id: string; subject_type: string; subject_id: string; props: unknown }[]>(
        "select actor_id, subject_type, subject_id, props from events where name = 'note_created'",
      );
    expect(events).toEqual([
      {
        actor_id: MINIMAL.member.id,
        subject_type: 'note',
        subject_id: created.json().id,
        props: { titled: true },
      },
    ]);
    await drainJobs(t.app);
    expect(t.app.outbox.filter((m) => m.template === 'notes.ready')).toEqual([]);
  });

  it('keeps managed profiles in the account, with the playground’s settings', async () => {
    const url = `/v1/accounts/${MINIMAL.account.id}/profiles`;
    const seeded = await t.server.inject({ url, headers: actAs(member) });
    expect(seeded.json().items.map((p: { displayId: string }) => p.displayId)).toEqual([
      'L-SEED01',
      'L-SEED02',
    ]);
    const created = await t.server.inject({
      method: 'POST',
      url,
      payload: { displayName: 'Zoe', settings: { avatar: 'owl' } },
      headers: actAs(member),
    });
    expect(created.json()).toMatchObject({ displayName: 'Zoe', settings: { avatar: 'owl' } });
    const refused = await t.server.inject({
      method: 'POST',
      url,
      payload: { displayName: 'Nico', settings: { avatar: 'dragon' } },
      headers: actAs(member),
    });
    expect(refused.json()).toMatchObject({ code: 'validation_failed' });
  });

  it("audits support reading every account's notes", async () => {
    const res = await t.server.inject({ url: '/v1/admin/notes', headers: actAs(support) });
    expect(res.json().items[0]).toMatchObject({ accountId: MINIMAL.account.id });
    const [row] = await t.app.orm.em
      .fork()
      .execute<{ action: string; result: string }[]>(
        "select action, result from audit_log where action = 'notes.list_all_notes'",
      );
    expect(row).toEqual({ action: 'notes.list_all_notes', result: 'ok' });
  });

  it('shows the member, alone in their account, who can do what there: every right is theirs', async () => {
    const url = `/v1/accounts/${MINIMAL.account.id}/rights`;
    const listed = await t.server.inject({ url, headers: actAs(member) });
    expect(listed.json()).toMatchObject({
      roles: [
        { key: 'owner', preset: true },
        { key: 'viewer', actions: ['identity.list_rights'], preset: true, edited: false },
        {
          key: 'editor',
          actions: ['notes.create_note', 'notes.list_notes'],
          preset: true,
          edited: false,
        },
      ],
      people: [{ userId: MINIMAL.member.id, role: 'owner', rights: [] }],
    });
    // The console's Owner isn't in the account: an operator's roles give no right in one.
    expect((await t.server.inject({ url, headers: actAs(owner) })).statusCode).toBe(403);
  });

  it('gives one member the right to delete one note: they may, there only; another member may not', async () => {
    const account = MINIMAL.account.id;
    const [dee, sam] = [
      '01928c6e-0000-7000-8000-0000000000d1',
      '01928c6e-0000-7000-8000-0000000000d2',
    ];
    const as = (id: string) => actAs({ kind: 'member', id, accountIds: [account] });
    const em = t.app.orm.em.fork();
    for (const userId of [dee, sam])
      em.create(AccountMember, { accountId: account, userId, role: 'viewer' });
    await em.flush();
    const write = async (body: string) =>
      (
        await t.server.inject({
          method: 'POST',
          url: '/v1/notes',
          payload: { body },
          headers: actAs(member),
        })
      ).json().id as string;
    const [one, other] = [await write('Call the plumber.'), await write('Pay the rent.')];
    const remove = (id: string, who: string) =>
      t.server.inject({ method: 'DELETE', url: `/v1/notes/${id}`, headers: as(who) });

    // The account's Owner sees its notes as parts, and gives Dee the right on one.
    const listed = await t.server.inject({
      url: `/v1/accounts/${account}/rights`,
      headers: actAs(member),
    });
    expect(listed.json().parts).toEqual(
      expect.arrayContaining([{ type: 'note', id: one, title: 'A first note' }]),
    );
    const given = await t.server.inject({
      method: 'PUT',
      url: `/v1/accounts/${account}/members/${dee}/rights`,
      payload: {
        role: 'viewer',
        rights: [{ gives: 'notes.delete_note', part: { type: 'note', id: one } }],
      },
      headers: actAs(member),
    });
    expect(given.json()).toEqual({ ok: true });

    expect((await remove(other, dee)).json()).toMatchObject({
      details: { right: 'notes.delete_note' },
    });
    expect((await remove(one, sam)).statusCode).toBe(403);
    expect((await remove(one, dee)).json()).toEqual({ ok: true });
    // The Owner holds every right in the account: the other note too.
    expect((await remove(other, MINIMAL.member.id)).json()).toEqual({ ok: true });
    await em.nativeDelete(AccountMember, { accountId: account, userId: { $in: [dee, sam] } });
  });

  it("lists one account's notes for the People tab with accountId", async () => {
    const mine = await t.server.inject({
      url: `/v1/admin/notes?accountId=${MINIMAL.account.id}`,
      headers: actAs(support),
    });
    expect(mine.json().items.map((n: { accountId: string }) => n.accountId)).toEqual([
      MINIMAL.account.id,
    ]);
    const other = await t.server.inject({
      url: '/v1/admin/notes?accountId=01928c6e-0000-7000-8000-0000000000ff',
      headers: actAs(support),
    });
    expect(other.json().items).toEqual([]);
  });

  it('seeds the welcome tip, published, and checks tips against the notes kind', async () => {
    const tips = await t.server.inject({
      url: '/v1/admin/content/items?kind=tip',
      headers: actAs(owner),
    });
    expect(tips.json().items).toEqual([
      expect.objectContaining({ locale: 'es', sourceItemId: TIP.item, outdated: false }),
      expect.objectContaining({ key: 'welcome', locale: 'en', liveVersionId: TIP.version }),
    ]);
    const read = (language: string) =>
      t.server.inject({
        url: '/v1/content/tip/welcome',
        headers: { ...actAs(member), 'accept-language': language },
      });
    expect((await read('es-US')).json()).toMatchObject({
      locale: 'es',
      content: { text: /^Anota/ },
    });
    expect((await read('en')).json()).toMatchObject({ locale: 'en', content: { text: /^Write/ } });
    const set = await t.server.inject({
      url: `/v1/admin/content/sets/${TIP.set}`,
      headers: actAs(owner),
    });
    expect(set.json()).toMatchObject({
      displayId: 'CS-SEED01',
      state: 'published',
      versions: [{ key: 'welcome', state: 'published' }],
    });
    const empty = await t.server.inject({
      method: 'PUT',
      url: `/v1/admin/content/items/${TIP.item}/draft`,
      payload: { content: { text: ' ' } },
      headers: actAs(owner),
    });
    expect(empty.json()).toMatchObject({ code: 'validation_failed' });
    // A tip with a link still saves; its draft shows the failing check.
    const linked = await t.server.inject({
      method: 'PUT',
      url: `/v1/admin/content/items/${TIP.item}/draft`,
      payload: { content: { text: 'More at https://example.com' } },
      headers: actAs(owner),
    });
    expect(linked.json()).toMatchObject({ state: 'draft', checks: { no_links: 'has a link' } });
  });

  it('titles notes with the fallback while the Owner has notes.title switched off, and audits who', async () => {
    const flip = (to: 'off' | 'on') =>
      t.server.inject({
        method: 'POST',
        url: `/v1/admin/ops/switches/notes.title/${to}`,
        headers: actAs(owner),
      });
    expect((await flip('off')).json()).toMatchObject({ key: 'notes.title', off: true });
    const created = await t.server.inject({
      method: 'POST',
      url: '/v1/notes',
      payload: { body: 'Repot the mint.' },
      headers: actAs(member),
    });
    expect(created.json()).toMatchObject({ title: 'Note' });
    const em = t.app.orm.em.fork();
    const [call] = await em.execute<{ status: string; fallback_used: boolean }[]>(
      'select status, fallback_used from ai_calls order by id desc limit 1',
    );
    expect(call).toEqual({ status: 'killed', fallback_used: true });
    const [audited] = await em.execute<{ actor_id: string; object_id: string }[]>(
      "select actor_id, object_id from audit_log where action = 'ops.switch_off'",
    );
    expect(audited).toEqual({ actor_id: MINIMAL.owner.id, object_id: 'notes.title' });
    expect((await flip('on')).json()).toMatchObject({ off: false, changedBy: MINIMAL.owner.id });
  });

  it('redirects an affiliate’s link with its cookie, and starts silent (affiliates, BC-D34)', async () => {
    const admin = (url: string, payload?: object) =>
      t.server.inject({
        method: 'POST',
        url: `/v1/admin/ext/affiliates${url}`,
        payload,
        headers: actAs(owner),
      });
    expect((await admin('/terms/publish')).statusCode).toBe(200);
    const made = await admin('/affiliates', { email: 'seller@example.test' });
    const { code } = (
      await admin(`/affiliates/${made.json().id}/links`, { placement: 'web' })
    ).json();
    const clicked = await t.server.inject(`/v1/ext/affiliates/links/${code}`);
    expect(clicked.statusCode).toBe(302);
    expect(clicked.headers.location).toBe(`${t.app.env.APE_APP_URL}/`);
    expect(clicked.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Lax/);
    expect(t.app.composition.settings.get('affiliates')).toMatchObject({ silent: true });
  });

  it('shows payments’ lines on Operations › Status: off with no Stripe key', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    const status = await t.server.inject({ url: '/v1/admin/ops/status', headers: actAs(owner) });
    vi.unstubAllEnvs();
    const payments = status.json().modules.find((m: { key: string }) => m.key === 'payments');
    expect(payments).toEqual({
      key: 'payments',
      name: 'Payments',
      lines: [
        { key: 'payments.events', name: 'Stripe events', state: 'off', screen: '/ext/payments' },
        {
          key: 'payments.items',
          name: 'Subscription items',
          state: 'off',
          screen: '/ext/payments',
        },
      ],
    });
  });
});
