import { runSeeds, uuidv7 } from '@buffcore/db';
import { closeAuth, inviteLink, MINIMAL, removePartRights } from '@buffcore/modules/identity';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';
import { NoteEntity } from './entity.ts';
import { noteReadyJob } from './ready.ts';

/**
 * The playground invites someone to one note, everyone signed in for real: Mia (the account's
 * Owner) invites a person who signs up free; once they accept, they may delete that note and do
 * nothing else in Mia's account, while their own account stays theirs.
 */
describe('the playground invites someone to one note', () => {
  let t: TestApp;
  const account = MINIMAL.account.id;
  const password = 'synthetic-river-password-123';
  beforeAll(async () => {
    const acceptPage = defineModule({
      key: 'invite_page',
      description: 'Supply an acceptance URL for invitation tests.',
      contributes: [inviteLink.add(async (ctx) => `${ctx.app.env.APE_APP_URL}/invites`)],
    });
    t = await createTestApp({ modules: [...playgroundModules(product), acceptPage], product });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  /** A signed-in person's calls, with their session cookie. */
  const as =
    (cookie: string, accountId?: string) =>
    async (method: string, url: string, payload?: object) => {
      const res = await t.server.inject({
        method: method as 'GET',
        url,
        headers: {
          origin: t.app.env.APE_APP_URL,
          ...(cookie ? { cookie } : {}),
          ...(accountId ? { 'x-account-id': accountId } : {}),
        },
        ...(payload ? { payload } : {}),
      });
      const cookies = [res.headers['set-cookie'] ?? []].flat().map((c) => c.split(';')[0]);
      return { status: res.statusCode, json: res.body ? res.json() : null, cookies };
    };
  const signIn = async (email: string, secret: string) =>
    (await as('')('POST', '/v1/auth/sign-in/email', { email, password: secret })).cookies.join(
      '; ',
    );
  /** Sign up free with a new address, confirm it with the emailed code, then sign in. */
  const signUp = async (email: string) => {
    expect(
      (await as('')('POST', '/v1/sign-up', { name: 'Invited Person', email, password })).status,
    ).toBe(200);
    const otp = await vi.waitFor(() => {
      const code = t.app.outbox
        .findLast((m) => m.to === email && m.template === 'emails.signInCode')
        ?.text.match(/\b\d{6}\b/)?.[0];
      if (!code) throw new Error('Waiting for the confirmation email');
      return code;
    });
    expect((await as('')('POST', '/v1/auth/email-otp/verify-email', { email, otp })).status).toBe(
      200,
    );
    return signIn(email, password);
  };
  /** Mia invites `email` to delete one note, and the person accepts with the emailed token. */
  const invite = async (mia: ReturnType<typeof as>, email: string, noteId: string) => {
    const sent = await mia('POST', `/v1/accounts/${account}/invites`, {
      email,
      scope: { part: { type: 'note', id: noteId }, rights: ['notes.delete_note'] },
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(sent.status).toBe(200);
    const token = t.app.outbox.findLast((m) => m.to === email)?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
    if (!token) throw new Error('Expected the invitation in the fake email service');
    return token;
  };
  const notes = async (...titles: string[]) => {
    const em = t.app.orm.em.fork();
    const made = titles.map((title) =>
      em.create(NoteEntity, { accountId: account, title, body: 'Synthetic note' }),
    );
    await em.flush();
    return made;
  };

  it('shares, updates and resends an invitation through signed-in sessions', async () => {
    const [note] = await notes('Shared');
    if (!note) throw new Error('Expected a note');
    const owner = as(await signIn(MINIMAL.member.email, MINIMAL.member.password));
    const email = `${uuidv7()}@example.test`;
    const invited = as(await signUp(email));
    const invites = `/v1/accounts/${account}/invites`;
    const sent = await owner('POST', invites, {
      email,
      role: 'viewer',
      scope: { part: { type: 'note', id: note.id }, rights: ['notes.delete_note'] },
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      link: true,
    });
    expect(sent.status).toBe(200);
    const invitation = `${invites}/${sent.json.id}`;
    expect((await owner('POST', `${invitation}/change`, { role: null })).json.role).toBeNull();
    const resent = await owner('POST', `${invitation}/resend`, { link: true });
    expect(resent.status).toBe(200);
    expect(resent.json).toMatchObject({ id: sent.json.id, role: null, emailSent: true });
    const accept = (link: string) =>
      invited('POST', '/v1/account-invites/accept', { token: new URL(link).hash.slice(1) });
    expect((await accept(sent.json.link)).status).toBe(409);
    expect((await accept(resent.json.link)).json).toEqual({ ok: true });
    expect((await invited('GET', '/v1/me')).json.accounts).toContainEqual(
      expect.objectContaining({ id: account, role: '', isPrimary: false }),
    );
  });

  it.each(['viewer', 'editor', 'owner'])(
    'checks the invited %s role when writing notes',
    async (role) => {
      const mia = as(await signIn(MINIMAL.member.email, MINIMAL.member.password));
      const email = `${uuidv7()}@example.test`;
      const cookie = await signUp(email);
      const guest = as(cookie);
      const sent = await mia('POST', `/v1/accounts/${account}/invites`, {
        email,
        role,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
      expect(sent.status).toBe(200);
      const token = t.app.outbox
        .findLast((m) => m.to === email)
        ?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
      expect((await guest('POST', '/v1/account-invites/accept', { token })).status).toBe(200);

      const em = t.app.orm.em.fork();
      const defaultAccount = (await guest('GET', '/v1/me')).json.accounts.find(
        (entry: { isPrimary: boolean }) => entry.isPrimary,
      ).id;
      const acting = as(cookie, account);
      expect((await acting('GET', '/v1/me')).status).toBe(200);
      expect((await acting('GET', '/v1/notifications')).status).toBe(200);
      expect((await acting('GET', '/v1/maintenance')).status).toBe(200);
      for (const selection of ['invalid', uuidv7()]) {
        const denied = await as(cookie, selection)('GET', '/v1/me');
        expect(denied.status).toBe(403);
        expect(denied.json).toMatchObject({ code: 'forbidden' });
      }
      const written = await acting('POST', '/v1/notes', { body: 'A note for the invited account' });
      if (role === 'viewer') {
        expect(written.status).toBe(403);
        expect(written.json).toMatchObject({
          code: 'forbidden',
          details: { right: 'notes.create_note' },
        });
      } else {
        expect(written.status).toBe(200);
        const note = await em.findOneOrFail(NoteEntity, { id: written.json.id });
        expect(note.accountId).toBe(account);
        expect((await acting('GET', '/v1/notes')).json.items).toContainEqual(
          expect.objectContaining({ id: note.id }),
        );
        expect((await guest('GET', '/v1/notes')).json.items).toEqual([]);
        expect(
          await em.execute('select account_id from events where subject_id = ?', [note.id]),
        ).toEqual([{ account_id: account }]);
      }
      for (const writeAs of [guest, as(cookie, defaultAccount)]) {
        const own = await writeAs('POST', '/v1/notes', { body: 'A note for my own account' });
        expect(own.status).toBe(200);
        expect(await em.findOneOrFail(NoteEntity, { id: own.json.id })).toMatchObject({
          accountId: defaultAccount,
        });
      }
      expect((await guest('POST', `/v1/accounts/${account}/leave`)).status).toBe(200);
      expect((await acting('GET', '/v1/notes')).status).toBe(403);
    },
  );

  it('lets a part-only member delete the invited note and refuses the rest of the account', async () => {
    const [first, other] = await notes('First', 'Other');
    if (!first || !other) throw new Error('Expected two notes');
    const mia = as(await signIn(MINIMAL.member.email, MINIMAL.member.password));
    const email = `${uuidv7()}@example.test`;
    const guest = as(await signUp(email));
    const token = await invite(mia, email, first.id);
    expect((await guest('POST', '/v1/account-invites/accept', { token })).json).toEqual({
      ok: true,
    });

    const me = await guest('GET', '/v1/me');
    expect(me.json.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'owner', isPrimary: true }),
        expect.objectContaining({
          id: account,
          role: '',
          can: [],
          partRights: [{ part: { type: 'note', id: first.id }, can: ['notes.delete_note'] }],
        }),
      ]),
    );
    // Reads and writes act on their own account, never Mia's.
    const listed = await guest('GET', '/v1/notes');
    expect(listed.status).toBe(200);
    expect(listed.json.items.map((n: { id: string }) => n.id)).not.toContain(first.id);
    const written = await guest('POST', '/v1/notes', { body: 'A synthetic note of my own' });
    expect(written.status).toBe(200);
    const mine = await t.app.orm.em.fork().findOneOrFail(NoteEntity, { id: written.json.id });
    expect(mine.accountId).not.toBe(account);
    // Children's profiles, privacy requests, devices and consents of Mia's account: refused.
    for (const [method, path, body] of [
      ['GET', 'profiles'],
      ['POST', 'profiles', { displayName: 'Rio Example' }],
      ['POST', 'privacy/exports'],
      ['POST', 'privacy/deletions', {}],
      ['GET', 'privacy/requests'],
      ['GET', 'devices'],
      ['GET', 'consents'],
    ] as const) {
      const res = await guest(method, `/v1/accounts/${account}/${path}`, body);
      expect([path, res.status]).toEqual([path, 403]);
    }
    // Mia, who may, reads them.
    expect((await mia('GET', `/v1/accounts/${account}/profiles`)).status).toBe(200);
    // The right on the invited note still works, and only there.
    expect((await guest('DELETE', `/v1/notes/${other.id}`)).status).toBe(403);
    expect((await guest('DELETE', `/v1/notes/${first.id}`)).status).toBe(200);
    expect(await t.app.orm.em.fork().count(NoteEntity, { id: { $in: [first.id, other.id] } })).toBe(
      1,
    );
  });

  it("tells only the account's members, not a part's guest, of a note a profile wrote", async () => {
    const [shared] = await notes('Shared');
    if (!shared) throw new Error('Expected a note');
    const mia = as(await signIn(MINIMAL.member.email, MINIMAL.member.password));
    const email = `${uuidv7()}@example.test`;
    const guest = as(await signUp(email));
    await guest('POST', '/v1/account-invites/accept', {
      token: await invite(mia, email, shared.id),
    });
    const guestId = (await guest('GET', '/v1/me')).json.user.id as string;
    const em = t.app.orm.em.fork();
    const drawn = em.create(NoteEntity, {
      accountId: account,
      profileId: uuidv7(),
      title: 'Drawn',
      body: 'Synthetic note from a shared device',
    });
    await em.flush();
    const delivery = { subject: { type: 'note', id: drawn.id } };
    await noteReadyJob.run(delivery as never, t.app.ctx());
    const told = await t.app.orm.em
      .fork()
      .execute<{ recipient_id: string }[]>(
        "select distinct recipient_id from notifications where kind = 'notes.ready' and profile_id = ?",
        [drawn.profileId],
      );
    expect(told.map((r) => r.recipient_id)).toEqual([MINIMAL.member.id]);
    expect(told.map((r) => r.recipient_id)).not.toContain(guestId);
  });

  it('ends the right when the Owner removes it from the note', async () => {
    const [note] = await notes('Shared');
    if (!note) throw new Error('Expected a note');
    const mia = as(await signIn(MINIMAL.member.email, MINIMAL.member.password));
    const email = `${uuidv7()}@example.test`;
    const guest = as(await signUp(email));
    await guest('POST', '/v1/account-invites/accept', { token: await invite(mia, email, note.id) });
    const user = (await guest('GET', '/v1/me')).json.user.id as string;
    const owner = t.app.ctx({
      actor: { kind: 'member', id: MINIMAL.member.id, accountIds: [account] },
    });
    await removePartRights(owner, account, user, { type: 'note', id: note.id });
    expect((await guest('DELETE', `/v1/notes/${note.id}`)).status).toBe(403);
    expect((await guest('DELETE', `/v1/notes/${uuidv7()}`)).status).toBe(403);
    expect(await t.app.orm.em.fork().count(NoteEntity, { id: note.id })).toBe(1);
  });
});
