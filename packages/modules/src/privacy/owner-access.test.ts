import { actAs, drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptInvite, inviteMember } from '../identity/account-invites.ts';
import { AccountMember } from '../identity/entities.ts';
import { saveRole } from '../identity/rights-edit.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { actors, OTHER, type PrivacyTest, setUp, signIn } from './test/setup.ts';

const accountId = MINIMAL.account.id;
const base = `/v1/accounts/${accountId}/privacy`;

describe('whole-account privacy belongs to its Owner', () => {
  let p: PrivacyTest;
  let session: Awaited<ReturnType<typeof signIn>>;
  let exportId: string;
  const role = (value: string) =>
    p.t.app.orm.em.fork().nativeUpdate(
      AccountMember,
      { accountId, userId: MINIMAL.member.id },
      {
        role: value,
        rights: [
          { gives: 'identity.list_rights', part: { type: 'profile', id: PROFILES.first.id } },
        ],
      },
    );
  const post = (url: string, headers: Record<string, string> = session.headers(), payload = {}) =>
    p.t.server.inject({ method: 'POST', url, headers, payload });
  beforeAll(async () => {
    p = await setUp();
    session = await signIn(p.t);
    const exported = await post(`${base}/exports`);
    expect(exported.statusCode).toBe(200);
    exportId = exported.json().id;
    await drainJobs(p.t.app);
  });
  afterAll(async () => {
    await p?.close();
  });

  it('refuses an invited viewer after acceptance, even though they own their original account', async () => {
    await saveRole(p.t.app.ctx(), accountId, 'viewer', []);
    await inviteMember(
      p.t.app.ctx({
        actor: {
          kind: 'member',
          id: MINIMAL.member.id,
          accountIds: [accountId],
        },
      }),
      accountId,
      {
        email: OTHER.user.email,
        role: 'viewer',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    );
    const token = p.t.app.outbox
      .findLast((mail) => mail.template === 'emails.accountInvite')
      ?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
    expect(token).toBeDefined();
    const actor = {
      kind: 'member' as const,
      id: OTHER.user.id,
      accountIds: [OTHER.account.id, accountId],
    };
    await acceptInvite(p.t.app.ctx({ actor }), token ?? '');
    for (const suffix of ['exports', 'deletions']) {
      const response = await post(`${base}/${suffix}`, actAs(actor));
      expect(response.statusCode).toBe(403);
      expect(response.json().code).toBe('forbidden');
    }
    expect(
      (
        await p.t.server.inject({
          url: `/v1/privacy/requests/${exportId}/download`,
          headers: actAs(actor),
        })
      ).statusCode,
    ).toBe(403);
  });

  it.each(['viewer', 'admin', ''])(
    'refuses a member with role %j at the app door',
    async (value) => {
      await role(value);
      for (const suffix of ['exports', 'deletions']) {
        const response = await post(`${base}/${suffix}`);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({
          code: 'forbidden',
          message: p.t.app.i18n.forLocale('en')('core.errors.forbidden'),
        });
      }
      const download = await p.t.server.inject({
        url: `/v1/privacy/requests/${exportId}/download`,
        headers: session.headers(),
      });
      // A part-only member isn’t in the account at all, so its export isn’t there for them.
      expect(download.statusCode).toBe(value === '' ? 404 : 403);
    },
  );

  it('lets no key or MCP token download the export, for this account or another', async () => {
    const url = `/v1/privacy/requests/${exportId}/download`;
    const download = (actor: Parameters<typeof actAs>[0], at = url) =>
      p.t.server.inject({ url: at, headers: actAs(actor) });
    // The member is the account's Owner again, so each refusal below can only be the door's.
    await role('owner');
    const owner = { kind: 'member' as const, id: MINIMAL.member.id };
    expect((await download({ ...owner, accountIds: [accountId] })).statusCode).toBe(200);
    const admin = `/v1/admin/privacy/requests/${exportId}/download`;
    const mcpOwner = { kind: 'operator' as const, id: MINIMAL.owner.id, roles: ['owner'] };
    expect((await download(mcpOwner, admin)).statusCode).toBe(200);
    expect((await download({ ...mcpOwner, via: 'mcp' }, admin)).statusCode).toBe(403);
    for (const actor of [
      { ...owner, accountIds: [accountId], via: 'api-key' as const },
      { ...owner, accountIds: [OTHER.account.id], via: 'api-key' as const },
      { ...owner, accountIds: [], via: 'api-key' as const },
      { kind: 'operator' as const, id: MINIMAL.owner.id, roles: ['owner'], via: 'mcp' as const },
    ]) {
      expect((await download(actor)).statusCode).toBe(403);
    }
  });

  it('keeps export, download and deletion open to the console Owner without account membership', async () => {
    expect(
      await p.t.app.orm.em.fork().count(AccountMember, { accountId, userId: MINIMAL.owner.id }),
    ).toBe(0);
    const exported = await post(`/v1/admin/accounts/${accountId}/privacy/exports`, actors.owner);
    expect(exported.statusCode).toBe(200);
    await drainJobs(p.t.app);
    const download = await p.t.server.inject({
      url: `/v1/admin/privacy/requests/${exported.json().id}/download`,
      headers: actors.owner,
    });
    expect(download.statusCode).toBe(200);
    const deleted = await post(`/v1/admin/accounts/${accountId}/privacy/deletions`, actors.owner);
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toMatchObject({ profileId: null, askedByKind: 'operator' });
    expect(
      (await post(`/v1/admin/privacy/requests/${deleted.json().id}/cancel`, actors.owner))
        .statusCode,
    ).toBe(200);
  });

  it('allows the live account Owner, and still lets a viewer delete a profile', async () => {
    await role('viewer');
    const profile = await post(`${base}/deletions`, session.headers(), {
      profileId: PROFILES.first.id,
    });
    expect(profile.statusCode).toBe(200);
    await role('owner');
    expect((await post(`${base}/exports`)).statusCode).toBe(200);
    expect(
      (
        await p.t.server.inject({
          url: `/v1/privacy/requests/${exportId}/download`,
          headers: session.headers(),
        })
      ).statusCode,
    ).toBe(200);
    const account = await post(`${base}/deletions`);
    expect(account.statusCode).toBe(200);
    expect(account.json().profileId).toBeNull();
  });
});
