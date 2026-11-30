// The user door (CONNECT.md): a members' client signs a member in on the app, gets one grant per
// account and acts as that member there only; an operators' client never serves a member, nor a
// members' client an operator; a member's keys are shown once and kept as hashes; a call that waits
// by default waits for the member, who approves or declines it in the app, and the console's
// Approvals never lists it; a deleted account takes its grants and keys. Made-up people only.
import { migrateDown, migrateUp, runSeeds, uuidv7 } from '@buffcore/db';
import { runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import { automationModule } from '../automation/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { AccountMember } from '../identity/entities.ts';
import { identityModule } from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import type { Jar } from '../identity/testing.ts';
import { inboxModule } from '../inbox/manifest.ts';
import { notificationsModule } from '../notifications/manifest.ts';
import { onDeleteAccount } from '../privacy/index.ts';
import { privacyModule } from '../privacy/manifest.ts';
import rules from '../rules/manifest.ts';
import { connectModule } from './manifest.ts';
import { memberOfKey } from './member-keys.ts';
import { authenticateMcp } from './oauth-door.ts';
import { liveAccountsOf } from './oauth-members.ts';
import { desk, HOME, ran, seedHome } from './test/desk.ts';
import { type Client, MCP, oauthFlow, pkce, REDIRECT } from './test/oauth-flow.ts';

const ACCOUNT = MINIMAL.account.id;
const MEMBER = MINIMAL.member.id;

describe('the user door', () => {
  let t: TestApp;
  let flow: ReturnType<typeof oauthFlow>;
  let ownerJar: Jar;
  let memberJar: Jar;
  let members: Client;
  let operators: Client;
  let appPage: string;
  const ownerActor = { kind: 'operator' as const, id: MINIMAL.owner.id, roles: ['owner'] };
  const memberIn = (...accountIds: string[]) => actAs({ kind: 'member', id: MEMBER, accountIds });
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const sql = <T = Record<string, unknown>>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);

  /** Register a client as the Owner: its ID and secret. */
  async function register(audience: 'operators' | 'members', name: string): Promise<Client> {
    const res = await flow.post(
      '/v1/admin/mcp-clients',
      { name, redirectUris: [REDIRECT], audience },
      ownerJar,
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().client.audience).toBe(audience);
    return { id: res.json().client.id, secret: res.json().secret };
  }

  /** Authorize as the member; allow on the app's page in `account` when asked. */
  async function connect(client: Client, account?: string) {
    const { verifier, challenge } = pkce();
    const start = await flow.authorize(memberJar, flow.request(client, challenge));
    let back = String(start.headers.location ?? '');
    if (back.startsWith(appPage)) {
      const oauth_query = new URL(back).search.slice(1);
      const body = { accept: true, oauth_query, ...(account ? { account_id: account } : {}) };
      const allowed = await flow.post('/v1/auth/oauth2/consent', body, memberJar);
      if (allowed.statusCode !== 200) return { refused: allowed, page: back };
      back = allowed.json().url;
    }
    const code = flow.codeIn(back);
    if (!code) return { refused: start, page: back };
    const res = await flow.token(client, {
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      resource: MCP,
    });
    return { token: res.json().access_token as string, page: back };
  }

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({ roles: ['support'], accountRoles: { viewer: ['desk.read_shelf'] } }),
        audit,
        inboxModule(),
        rules,
        aiModule({ classes: { internal: { providers: ['anthropic'] } }, profiles: {} }),
        automationModule({
          classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
        }),
        notificationsModule(),
        privacyModule(),
        connectModule(),
        desk,
      ],
      product: {
        buffcore: '0.7.0',
        features: [
          'ai',
          'automation',
          'mcp-server',
          'api-keys',
          'in-app-notifications',
          'user-door',
        ] as never,
      },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await seedHome(t.app);
    flow = oauthFlow(t);
    appPage = `${t.app.env.APE_APP_URL.replace(/\/+$/, '')}/oauth/consent`;
    ({ cookies: ownerJar } = await flow.owner());
    memberJar = await flow.signIn(MINIMAL.member.email, MINIMAL.member.password);
    members = await register('members', 'Claude');
    operators = await register('operators', 'Console helper');
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(() => {
    ran.length = 0;
  });

  it("signs a member in on the app's page, asks which account, and acts in that one only", async () => {
    const got = await connect(members, ACCOUNT);
    expect(got.page.startsWith(appPage)).toBe(false);
    expect(got.token).toMatch(/^sk_oat_/);
    const token = got.token ?? '';
    const read = await t.server.inject({
      url: `/v1/accounts/${ACCOUNT}/desk`,
      headers: bearer(token),
    });
    expect(read.json()).toEqual({
      kind: 'member',
      id: MEMBER,
      accountIds: [ACCOUNT],
      via: 'mcp',
      credentialId: members.id,
      accountId: ACCOUNT,
    });
    // Their other account isn't this grant's.
    const other = await t.server.inject({
      url: `/v1/accounts/${HOME}/desk`,
      headers: bearer(token),
    });
    expect(other.statusCode).toBe(403);
    const mine = await t.server.inject({
      url: '/v1/desk',
      headers: { ...bearer(token), 'x-account-id': HOME },
    });
    expect(mine.json().accountId).toBe(ACCOUNT);
    // A route nobody offers, the member's own door included, stays closed to it.
    const keys = await t.server.inject({
      url: `/v1/accounts/${ACCOUNT}/keys`,
      headers: bearer(token),
    });
    expect(keys.statusCode).toBe(403);
    // Its MCP tools are the routes the member reaches: the desk's, not the console's.
    const listed = await t.server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...bearer(token), accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(listed.payload).toContain('desk_read_desk');
    expect(listed.payload).not.toContain('connect_lookup');
  });

  it("holds a member's rights on a part only in the account its grant or key is for", async () => {
    const peek = (account: string, headers: Record<string, string>) =>
      t.server.inject({ url: `/v1/accounts/${account}/desk/peek`, headers });
    const { token } = await connect(members, ACCOUNT);
    expect((await peek(ACCOUNT, bearer(token ?? ''))).statusCode).toBe(200);
    const elsewhere = await peek(HOME, bearer(token ?? ''));
    expect(elsewhere.statusCode).toBe(403);
    expect(elsewhere.json()).toMatchObject({ details: { right: 'desk.peek_desk' } });
    const made = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${ACCOUNT}/keys`,
      headers: memberIn(ACCOUNT, HOME),
      payload: { name: 'Peeker', expiresInDays: 30 },
    });
    const key = { 'x-api-key': made.json().secret as string, 'x-account-id': HOME };
    expect((await peek(ACCOUNT, key)).statusCode).toBe(200);
    expect((await peek(HOME, key)).statusCode).toBe(403);
    await t.server.inject({
      method: 'DELETE',
      url: `/v1/accounts/${ACCOUNT}/keys/${made.json().key.id}`,
      headers: memberIn(ACCOUNT, HOME),
    });
    // Their own session carries both accounts: the right holds in each.
    expect((await peek(ACCOUNT, memberIn(ACCOUNT, HOME))).statusCode).toBe(200);
    expect((await peek(HOME, memberIn(ACCOUNT, HOME))).statusCode).toBe(200);
  });

  it('never opens the door on an account where the member holds single rights only', async () => {
    const em = t.app.orm.em.fork();
    const where = { accountId: HOME, userId: MINIMAL.member.id };
    const sorted = async () => (await liveAccountsOf(t.app, MINIMAL.member.id)).sort();
    expect(await sorted()).toEqual([ACCOUNT, HOME].sort());
    await em.nativeUpdate(AccountMember, where, { role: '' });
    try {
      expect(await sorted()).toEqual([ACCOUNT]);
    } finally {
      await em.nativeUpdate(AccountMember, where, { role: 'owner' });
    }
  });

  it("sends a member who isn't signed in to the app, and refuses an answer without their account", async () => {
    const { challenge } = pkce();
    const out = await flow.authorize(undefined, flow.request(members, challenge));
    expect(String(out.headers.location).startsWith(`${appPage}?`)).toBe(true);
    // Two accounts and none chosen: the page must ask, and an answer naming no account is refused.
    const page = String(
      (await flow.authorize(memberJar, flow.request(members, challenge))).headers.location,
    );
    expect(page.startsWith(`${appPage}?`)).toBe(true);
    const oauth_query = new URL(page).search.slice(1);
    const none = await flow.post(
      '/v1/auth/oauth2/consent',
      { accept: true, oauth_query },
      memberJar,
    );
    expect(none.statusCode).toBe(403);
    expect(none.json().code).toBe('NOT_A_MEMBER');
    const notTheirs = await flow.post(
      '/v1/auth/oauth2/consent',
      { accept: true, oauth_query, account_id: uuidv7() },
      memberJar,
    );
    expect(notTheirs.json().code).toBe('NOT_A_MEMBER');
  });

  it("keeps each client to its audience: an operators' client never serves a member, nor the other way round", async () => {
    // The member, at an operators' client: the console's page, which refuses their answer.
    const asMember = await connect(operators);
    expect(asMember.token).toBeUndefined();
    // The Owner (no member of any account), at a members' client: the app's page refuses them.
    const { challenge } = pkce();
    const start = await flow.authorize(ownerJar, flow.request(members, challenge));
    const page = String(start.headers.location);
    expect(page.startsWith(`${appPage}?`)).toBe(true);
    const oauth_query = new URL(page).search.slice(1);
    const owner = await flow.post(
      '/v1/auth/oauth2/consent',
      { accept: true, oauth_query, account_id: ACCOUNT },
      ownerJar,
    );
    expect(owner.statusCode).toBe(403);
    expect(owner.json().code).toBe('NOT_A_MEMBER');
  });

  it('gives a client two grants in two accounts, each listed and revoked on its own', async () => {
    const home = await connect(members, HOME);
    const studio = await connect(members, ACCOUNT);
    const list = await t.server.inject({
      url: `/v1/accounts/${HOME}/ai-clients`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(list.json().items).toEqual([
      {
        id: members.id,
        name: 'Claude',
        accounts: expect.arrayContaining(['AC-HOME01']),
        connectedAt: expect.any(String),
        lastActedAt: expect.any(String),
      },
    ]);
    expect(list.json().items[0].accounts).toHaveLength(2);
    const off = await t.server.inject({
      method: 'DELETE',
      url: `/v1/accounts/${HOME}/ai-clients/${members.id}`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(off.json()).toEqual({ ok: true });
    const gone = await t.server.inject({ url: `/v1/desk`, headers: bearer(home.token ?? '') });
    expect(gone.statusCode).toBe(401);
    const kept = await t.server.inject({ url: `/v1/desk`, headers: bearer(studio.token ?? '') });
    expect(kept.json().accountId).toBe(ACCOUNT);
    // Only in an account of theirs.
    const elsewhere = await t.server.inject({
      url: `/v1/accounts/${HOME}/ai-clients`,
      headers: memberIn(ACCOUNT),
    });
    expect(elsewhere.statusCode).toBe(403);
  });

  it('shows a key once, keeps only its hash, signs in as the member there, and revokes it', async () => {
    const made = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${ACCOUNT}/keys`,
      headers: memberIn(ACCOUNT, HOME),
      payload: { name: 'Backup job', expiresInDays: 90 },
    });
    expect(made.statusCode).toBe(200);
    const { key, secret } = made.json();
    expect(secret).toMatch(/^sk_mb_[\w-]{43}$/);
    expect(key).toEqual({
      id: expect.any(String),
      name: 'Backup job',
      prefix: secret.slice(0, 12),
      expiresAt: expect.any(String),
      lastUsedAt: null,
    });
    const stored = JSON.stringify([
      await sql('select * from member_keys'),
      await sql('select * from audit_log'),
    ]);
    expect(stored).not.toContain(secret.slice(6));
    const seen = await t.server.inject({
      url: '/v1/desk',
      headers: { 'x-api-key': secret, 'x-account-id': HOME },
    });
    expect(seen.json()).toMatchObject({
      kind: 'member',
      id: MEMBER,
      via: 'api-key',
      accountId: ACCOUNT,
    });
    const listed = await t.server.inject({
      url: `/v1/accounts/${ACCOUNT}/keys`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(listed.json().items.map((k: { id: string }) => k.id)).toEqual([key.id]);
    expect(listed.json().items[0].lastUsedAt).not.toBeNull();
    const revoked = await t.server.inject({
      method: 'DELETE',
      url: `/v1/accounts/${ACCOUNT}/keys/${key.id}`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(revoked.json()).toEqual({ ok: true });
    const after = await t.server.inject({ url: '/v1/desk', headers: { 'x-api-key': secret } });
    expect(after.statusCode).toBe(401);
    const empty = await t.server.inject({
      url: `/v1/accounts/${ACCOUNT}/keys`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(empty.json().items).toEqual([]);
  });

  it('holds an unruled write and an always-human action for the member, who approves one and declines the other in the app', async () => {
    const owner = actAs(ownerActor);
    // A rule letting machines shred: an always-human action waits for a person all the same.
    const set = await t.server.inject({
      method: 'PUT',
      url: '/v1/admin/rules/desk.shred_desk',
      headers: owner,
      payload: { rules: [{ who: ['machines'], do: 'run' }] },
    });
    expect(set.statusCode).toBe(200);
    const { token } = await connect(members, ACCOUNT);
    const tidy = await t.server.inject({
      method: 'POST',
      url: '/v1/desk/tidy',
      headers: bearer(token ?? ''),
      payload: { shelf: 'top' },
    });
    expect(tidy.statusCode).toBe(202);
    const shred = await t.server.inject({
      method: 'POST',
      url: '/v1/desk/shred',
      headers: bearer(token ?? ''),
    });
    expect(shred.statusCode).toBe(202);
    expect(ran).toEqual([]);

    // Theirs to answer, in the app: listed for them, told in their notifications.
    const asks = await t.server.inject({ url: '/v1/me/asks', headers: memberIn(ACCOUNT, HOME) });
    const items = asks.json().items as { id: string; action: string; by: string; title: string }[];
    expect(items.map((a) => [a.action, a.by, a.title])).toEqual([
      ['desk.tidy_desk', 'Claude', 'Tidy the desk'],
      ['desk.shred_desk', 'Claude', 'Shred the desk'],
    ]);
    const told = await sql<{ kind: string; title: string }>(
      "select kind, title from notifications where recipient_id = ? and channel = 'in-app' order by created_at",
      [MEMBER],
    );
    expect(told.map((n) => n.kind)).toEqual(['notifications.ask', 'notifications.ask']);
    expect(told[0]?.title).toBe('Claude asks first');

    // The console's Approvals lists neither, and an Owner can't decide them there.
    const drafts = await t.server.inject({ url: '/v1/admin/automation/drafts', headers: owner });
    expect(drafts.json().items).toEqual([]);
    const [tidyAsk, shredAsk] = items;
    const byOwner = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/approvals/${tidyAsk?.id}/approve`,
      headers: owner,
      payload: {},
    });
    expect(byOwner.statusCode).toBe(404);
    // Nobody else's to answer: another member gets nothing.
    const stranger = await t.server.inject({
      method: 'POST',
      url: `/v1/me/asks/${tidyAsk?.id}/approve`,
      headers: actAs({ kind: 'member', id: uuidv7(), accountIds: [ACCOUNT] }),
    });
    expect(stranger.statusCode).toBe(404);

    const yes = await t.server.inject({
      method: 'POST',
      url: `/v1/me/asks/${tidyAsk?.id}/approve`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(yes.json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`tidy top as ${MEMBER} via mcp in ${ACCOUNT}`]);
    const [row] = await sql<{ actor_id: string; via: string; detail: { approvedBy: string } }>(
      "select actor_id, via, detail from audit_log where action = 'desk.tidy_desk' and detail ? 'approvedBy'",
    );
    expect(row).toMatchObject({ actor_id: MEMBER, via: `mcp:${members.id}` });
    expect(row?.detail.approvedBy).toBe(MEMBER);

    const no = await t.server.inject({
      method: 'POST',
      url: `/v1/me/asks/${shredAsk?.id}/decline`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(no.json()).toEqual({ resolution: 'rejected' });
    expect(ran).toHaveLength(1);
    const again = await t.server.inject({
      method: 'POST',
      url: `/v1/me/asks/${shredAsk?.id}/approve`,
      headers: memberIn(ACCOUNT, HOME),
    });
    expect(again.statusCode).toBe(409);
    expect(
      (await t.server.inject({ url: '/v1/me/asks', headers: memberIn(ACCOUNT) })).json().items,
    ).toEqual([]);
  });

  /** A member key for this account: its ID and the key. */
  async function memberKey(account: string, name: string) {
    const made = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${account}/keys`,
      headers: memberIn(ACCOUNT, HOME),
      payload: { name, expiresInDays: 30 },
    });
    return { id: made.json().key.id as string, headers: { 'x-api-key': made.json().secret } };
  }

  it('checks rights for member keys and MCP tools in a non-default account', async () => {
    const em = t.app.orm.em.fork();
    const home = { accountId: HOME, userId: MEMBER };
    const another = { accountId: HOME, userId: MINIMAL.owner.id };
    em.create(AccountMember, { ...another, role: 'owner' });
    await em.flush();
    await em.nativeUpdate(AccountMember, home, { role: 'viewer' });
    const key = await memberKey(HOME, 'Viewer script');
    try {
      const client = await connect(members, HOME);
      expect(client.token).toBeTruthy();
      const tool = async (name: string) => {
        const res = await t.server.inject({
          method: 'POST',
          url: '/mcp',
          headers: { ...bearer(client.token ?? ''), accept: 'application/json, text/event-stream' },
          payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } },
        });
        const result = res.json().result;
        return { ...result, body: JSON.parse(result.content[0].text) };
      };
      const refused = await t.server.inject({ url: '/v1/desk', headers: key.headers });
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({
        code: 'forbidden',
        details: { right: 'desk.my_desk' },
      });
      expect(
        (await t.server.inject({ url: '/v1/desk/shelf', headers: key.headers })).json(),
      ).toMatchObject({ accountId: HOME });
      expect(await tool('desk_my_desk')).toMatchObject({
        isError: true,
        body: { code: 'forbidden', details: { right: 'desk.my_desk' } },
      });
      expect((await tool('desk_read_shelf')).body).toMatchObject({ accountId: HOME });

      const write = await t.server.inject({
        method: 'POST',
        url: '/v1/desk/tidy',
        headers: key.headers,
        payload: { shelf: 'read only' },
      });
      expect(write.json()).toMatchObject({
        code: 'forbidden',
        details: { right: 'desk.tidy_desk' },
      });
      for (const actor of [
        await memberOfKey(t.app, key.headers['x-api-key']),
        await authenticateMcp({ headers: bearer(client.token ?? '') }, t.app),
      ]) {
        expect(actor?.accountIds).toEqual([HOME]);
        const ctx = t.app.ctx({ actor });
        await expect(runAction(ctx, 'desk.my_desk')).rejects.toMatchObject({
          code: 'forbidden',
          details: { right: 'desk.my_desk' },
        });
        await expect(runAction(ctx, 'desk.read_shelf')).resolves.toMatchObject({ accountId: HOME });
      }

      await em.nativeUpdate(AccountMember, home, { role: 'owner' });
      expect(
        (await t.server.inject({ url: '/v1/desk', headers: key.headers })).json(),
      ).toMatchObject({ accountId: HOME });
      await em.nativeUpdate(AccountMember, home, { role: 'viewer' });
      await em.nativeDelete(AccountMember, another);
      expect(
        (await t.server.inject({ url: '/v1/desk', headers: key.headers })).json(),
      ).toMatchObject({ accountId: HOME });
    } finally {
      await em.nativeDelete(AccountMember, another);
      await em.nativeUpdate(AccountMember, home, { role: 'owner' });
      await t.server.inject({
        method: 'DELETE',
        url: `/v1/accounts/${HOME}/keys/${key.id}`,
        headers: memberIn(ACCOUNT, HOME),
      });
    }
  });

  it('uses the current primary account exemption for a member key during runAction', async () => {
    const em = t.app.orm.em.fork();
    const main = { accountId: ACCOUNT, userId: MEMBER };
    const home = { accountId: HOME, userId: MEMBER };
    const another = { accountId: ACCOUNT, userId: MINIMAL.owner.id };
    const key = await memberKey(ACCOUNT, 'Primary script');
    em.create(AccountMember, { ...another, role: 'owner' });
    await em.flush();
    await em.nativeUpdate(AccountMember, main, { role: 'viewer' });
    try {
      expect(
        (await t.server.inject({ url: '/v1/desk', headers: key.headers })).json(),
      ).toMatchObject({ accountId: ACCOUNT });
      const actor = await memberOfKey(t.app, key.headers['x-api-key']);
      const ctx = t.app.ctx({ actor });
      await expect(runAction(ctx, 'desk.my_desk')).resolves.toMatchObject({ accountId: ACCOUNT });
      await em.nativeUpdate(AccountMember, main, { isPrimary: false });
      await em.nativeUpdate(AccountMember, home, { isPrimary: true });
      await expect(runAction(ctx, 'desk.my_desk')).rejects.toMatchObject({
        code: 'forbidden',
        details: { right: 'desk.my_desk' },
      });
    } finally {
      await em.nativeUpdate(AccountMember, home, { isPrimary: false });
      await em.nativeUpdate(AccountMember, main, { role: 'owner', isPrimary: true });
      await em.nativeDelete(AccountMember, another);
      await t.server.inject({
        method: 'DELETE',
        url: `/v1/accounts/${ACCOUNT}/keys/${key.id}`,
        headers: memberIn(ACCOUNT, HOME),
      });
    }
  });
  const tidyAs = (headers: Record<string, string>, shelf: string) =>
    t.server.inject({ method: 'POST', url: '/v1/desk/tidy', headers, payload: { shelf } });
  const answer = (itemId: string, how: 'approve' | 'decline') =>
    t.server.inject({
      method: 'POST',
      url: `/v1/me/asks/${itemId}/${how}`,
      headers: memberIn(ACCOUNT, HOME),
    });

  it("holds a member key's call for its member, naming the key, and runs it as them when approved", async () => {
    const key = await memberKey(ACCOUNT, 'Nightly export');
    const held = await tidyAs(key.headers, 'key');
    expect(held.statusCode).toBe(202);
    const itemId = held.json().waiting.itemId as string;
    const asks = await t.server.inject({ url: '/v1/me/asks', headers: memberIn(ACCOUNT, HOME) });
    expect(asks.json().items).toEqual([
      expect.objectContaining({
        id: itemId,
        by: 'Nightly export',
        via: 'api-key',
        accountId: ACCOUNT,
      }),
    ]);
    expect((await answer(itemId, 'approve')).json()).toEqual({ resolution: 'approved' });
    expect(ran).toEqual([`tidy key as ${MEMBER} via api-key in ${ACCOUNT}`]);
    const [row] = await sql<{ via: string }>(
      "select via from audit_log where action = 'desk.tidy_desk' and detail ? 'approvedBy' and via like 'api-key:%'",
    );
    expect(row?.via).toBe(`api-key:${key.id}`);
    await t.server.inject({
      method: 'DELETE',
      url: `/v1/accounts/${ACCOUNT}/keys/${key.id}`,
      headers: memberIn(ACCOUNT, HOME),
    });
  });

  it('refuses to run an ask whose key was revoked, or whose member left the account (requester_gone)', async () => {
    // The key asked, then went: its ask can't run as it any more.
    const key = await memberKey(ACCOUNT, 'Old script');
    const byKey = (await tidyAs(key.headers, 'revoked')).json().waiting.itemId as string;
    await t.server.inject({
      method: 'DELETE',
      url: `/v1/accounts/${ACCOUNT}/keys/${key.id}`,
      headers: memberIn(ACCOUNT, HOME),
    });
    const gone = await answer(byKey, 'approve');
    expect(gone.statusCode).toBe(409);
    expect(gone.json().code).toBe('requester_gone');

    // The member left the account the client asked in: its ask can't run there.
    const { token } = await connect(members, HOME);
    const byClient = (await tidyAs(bearer(token ?? ''), 'left')).json().waiting.itemId as string;
    await sql('delete from account_members where account_id = ? and user_id = ?', [HOME, MEMBER]);
    const left = await answer(byClient, 'approve');
    expect(left.statusCode).toBe(409);
    expect(left.json().code).toBe('requester_gone');
    expect(ran).toEqual([]);

    // Both stay open for the member to decline.
    expect((await answer(byKey, 'decline')).json()).toEqual({ resolution: 'rejected' });
    expect((await answer(byClient, 'decline')).json()).toEqual({ resolution: 'rejected' });
    const em = t.app.orm.em.fork();
    em.create(AccountMember, { accountId: HOME, userId: MEMBER, role: 'owner', isPrimary: false });
    await em.flush();
  });

  it('refuses an ask whose member now holds single rights only in its account (requester_gone)', async () => {
    const { token } = await connect(members, HOME);
    const asked = (await tidyAs(bearer(token ?? ''), 'demoted')).json().waiting.itemId as string;
    const where = { accountId: HOME, userId: MEMBER };
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(AccountMember, where, { role: '' });
    try {
      const demoted = await answer(asked, 'approve');
      expect(demoted.statusCode).toBe(409);
      expect(demoted.json().code).toBe('requester_gone');
      expect(ran).toEqual([]);
      expect((await answer(asked, 'decline')).json()).toEqual({ resolution: 'rejected' });
    } finally {
      await em.nativeUpdate(AccountMember, where, { role: 'owner' });
    }
  });

  it("keeps a rule's own approvers: a held call it names goes to the console as before", async () => {
    const owner = actAs(ownerActor);
    await t.server.inject({
      method: 'PUT',
      url: '/v1/admin/rules/desk.tidy_desk',
      headers: owner,
      payload: { rules: [{ who: ['machines'], do: 'approve', approvers: ['support'] }] },
    });
    const { token } = await connect(members, ACCOUNT);
    const tidy = await t.server.inject({
      method: 'POST',
      url: '/v1/desk/tidy',
      headers: bearer(token ?? ''),
      payload: { shelf: 'low' },
    });
    expect(tidy.statusCode).toBe(202);
    const drafts = await t.server.inject({ url: '/v1/admin/automation/drafts', headers: owner });
    expect(drafts.json().items.map((d: { action: string }) => d.action)).toEqual([
      'desk.tidy_desk',
    ]);
    expect(
      (await t.server.inject({ url: '/v1/me/asks', headers: memberIn(ACCOUNT) })).json().items,
    ).toEqual([]);
    await t.server.inject({
      method: 'PUT',
      url: '/v1/admin/rules/desk.tidy_desk',
      headers: owner,
      payload: { rules: null },
    });
  });

  it("deletes an account's grants and keys with it, and no other account's", async () => {
    await connect(members, HOME);
    await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${HOME}/keys`,
      headers: memberIn(ACCOUNT, HOME),
      payload: { name: 'Home script', expiresInDays: 30 },
    });
    const count = async (accountId: string) => [
      (await sql('select id from oauth_consents where reference_id = ?', [accountId])).length,
      (await sql('select id from oauth_access_tokens where reference_id = ?', [accountId])).length,
      (await sql('select id from member_keys where account_id = ?', [accountId])).length,
    ];
    const kept = await count(ACCOUNT);
    expect((await count(HOME)).every((n) => n > 0)).toBe(true);
    const forget = onDeleteAccount.answers(t.app).get('connect');
    await forget?.(t.app.ctx({ actor: null }), {
      accountId: HOME,
      userIds: [],
      subjects: {},
      anonymousId: uuidv7(),
    });
    expect(await count(HOME)).toEqual([0, 0, 0]);
    expect(await count(ACCOUNT)).toEqual(kept);
  });

  it('round-trips its migration: member_keys alone', async () => {
    const em = t.app.orm.em.fork();
    const columns = async () =>
      (
        await em.execute<{ name: string }[]>(
          "select column_name as name from information_schema.columns where table_name = 'member_keys'",
        )
      ).length;
    expect(await columns()).toBe(10);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0005-intake-webhooks');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0004-member-keys');
    expect(await columns()).toBe(0);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'connect/0004-member-keys',
      'connect/0005-intake-webhooks',
    ]);
    expect(await columns()).toBe(10);
  });
});

describe('the user door without an Automation screen', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({ roles: ['support'] }),
        audit,
        inboxModule(),
        rules,
        notificationsModule(),
        privacyModule(),
        connectModule(),
        desk,
      ],
      product: {
        buffcore: '0.7.0',
        features: ['mcp-server', 'api-keys', 'in-app-notifications', 'user-door'] as never,
      },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it("still holds a member's door call for that member: an own ask needs no console screen", async () => {
    const me = actAs({ kind: 'member', id: MEMBER, accountIds: [ACCOUNT] });
    const made = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${ACCOUNT}/keys`,
      headers: me,
      payload: { name: 'Script', expiresInDays: 30 },
    });
    const held = await t.server.inject({
      method: 'POST',
      url: '/v1/desk/tidy',
      headers: { 'x-api-key': made.json().secret },
      payload: { shelf: 'top' },
    });
    expect(held.statusCode).toBe(202);
    const asks = await t.server.inject({ url: '/v1/me/asks', headers: me });
    expect(asks.json().items.map((a: { id: string }) => a.id)).toEqual([
      held.json().waiting.itemId,
    ]);
  });
});
