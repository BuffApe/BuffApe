// Admin › API keys' MCP clients and how a client finds the sign-in: an Owner registers a client and
// sees its secret once (kept encrypted, never logged or replayed), lists and revokes clients; both
// metadata documents answer; the sign-in library's tables are what it expects. Made-up IDs only.
import { runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { getMigrations } from 'better-auth/db/migration';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth, getAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { connectModule } from './manifest.ts';
import { API, MCP, oauthFlow, REDIRECT } from './test/oauth-flow.ts';
import { OWNER, owner, rules, seedOperators, shelf, support } from './test/shelf.ts';

const modules = [
  identityModule({ roles: ['support', 'content'] }),
  audit,
  connectModule(),
  shelf,
  rules,
];
const v06 = (features: string[]) => ({ buffcore: '0.6.0', features: features as never });

describe('MCP clients', () => {
  let t: TestApp;
  const register = (payload: object, headers: Record<string, string> = owner) =>
    t.server.inject({ method: 'POST', url: '/v1/admin/mcp-clients', payload, headers });
  const list = async () =>
    (await t.server.inject({ url: '/v1/admin/mcp-clients', headers: owner })).json().items as {
      id: string;
      grants: number;
      revokedAt: string | null;
    }[];
  const revoke = (id: string, headers: Record<string, string> = owner) =>
    t.server.inject({ method: 'POST', url: `/v1/admin/mcp-clients/${id}/revoke`, headers });

  beforeAll(async () => {
    t = await createTestApp({ modules, product: v06(['mcp-server']) });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await seedOperators(t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('shows a secret once, keeps it encrypted, and never replays or logs it', async () => {
    const payload = { name: 'Claude', redirectUris: [REDIRECT, REDIRECT, 'https://claude.ai/cb'] };
    const res = await register(payload, { ...owner, 'idempotency-key': 'same-twice' });
    expect(res.statusCode).toBe(200);
    const { client, secret } = res.json();
    expect(secret).toMatch(/^sk_ocs_[\w-]{43}$/);
    expect(client).toEqual({
      id: expect.any(String),
      name: 'Claude',
      audience: 'operators',
      redirectUris: [REDIRECT, 'https://claude.ai/cb'],
      createdBy: OWNER,
      createdAt: expect.any(String),
      grants: 0,
      revokedAt: null,
    });
    const em = t.app.orm.em.fork();
    const [row] = await em.execute('select * from oauth_clients where id = ?', [client.id]);
    expect(row).toMatchObject({ client_id: client.id, require_pkce: true, disabled: false });
    expect(row?.client_secret).toMatch(/^v1\./);
    const raw = secret.slice('sk_ocs_'.length);
    expect(JSON.stringify(row)).not.toContain(raw);
    expect(JSON.stringify(await list())).not.toContain(raw);
    const logged = await em.execute(
      "select * from audit_log where action = 'connect.create_client'",
    );
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ actor_id: OWNER, result: 'ok' });
    expect(JSON.stringify(logged)).not.toContain(raw);

    const again = await register(payload, { ...owner, 'idempotency-key': 'same-twice' });
    expect(again.headers['idempotent-replay']).toBeUndefined();
    expect(again.json().secret).not.toBe(secret);
    for (const name of await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`)) {
      expect((await t.app.redis.get(name)) ?? '').not.toContain(raw);
    }
  });

  it('takes https redirect URLs, and http only on this computer', async () => {
    const ok = await register({
      name: 'Local',
      redirectUris: ['http://127.0.0.1:6274/oauth/callback'],
    });
    expect(ok.statusCode).toBe(200);
    for (const redirectUris of [
      ['http://claude.example/callback'],
      ['https://claude.ai/cb#fragment'],
      ['https://user:pass@claude.example/cb'],
      ['not a url'],
      [],
    ]) {
      expect((await register({ name: 'Bad', redirectUris })).statusCode).toBe(400);
    }
  });

  it('is an Owner’s: other operators can neither see nor register clients', async () => {
    expect(
      (await t.server.inject({ url: '/v1/admin/mcp-clients', headers: support })).statusCode,
    ).toBe(403);
    expect((await register({ name: 'Mine', redirectUris: [REDIRECT] }, support)).statusCode).toBe(
      403,
    );
  });

  it('revokes once, keeping the first time, and counts the people a client can act for', async () => {
    const flow = oauthFlow(t);
    const { cookies } = await flow.owner();
    const client = await flow.register(cookies);
    expect((await flow.connect(cookies, client)).tokens).toBeDefined();
    expect((await list()).find((c) => c.id === client.id)?.grants).toBe(1);

    const first = await revoke(client.id);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ id: client.id, grants: 0, revokedAt: expect.any(String) });
    const second = await revoke(client.id);
    expect(second.json().revokedAt).toBe(first.json().revokedAt);
    expect((await list()).find((c) => c.id === client.id)?.revokedAt).toBe(first.json().revokedAt);
    expect((await revoke('01928c6e-0000-7000-8000-00000000dead')).statusCode).toBe(404);
    const [{ count }] = (await t.app.orm.em
      .fork()
      .execute(
        "select count(*) from audit_log where action = 'connect.revoke_client' and object_id = ?",
        [client.id],
      )) as [{ count: string }];
    expect(Number(count)).toBe(2);
  });

  it('answers both metadata documents', async () => {
    const resource = await t.server.inject({ url: '/.well-known/oauth-protected-resource/mcp' });
    expect(resource.json()).toEqual({
      resource: MCP,
      authorization_servers: [`${API}/v1/auth`],
      scopes_supported: ['offline_access'],
      bearer_methods_supported: ['header'],
      resource_name: 'test',
    });
    const server = await t.server.inject({
      url: '/.well-known/oauth-authorization-server/v1/auth',
    });
    expect(server.statusCode).toBe(200);
    const metadata = server.json();
    expect(metadata).toMatchObject({
      issuer: `${API}/v1/auth`,
      authorization_endpoint: `${API}/v1/auth/oauth2/authorize`,
      token_endpoint: `${API}/v1/auth/oauth2/token`,
      revocation_endpoint: `${API}/v1/auth/oauth2/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['offline_access'],
    });
    expect(metadata.registration_endpoint).toBeUndefined();
    // The sign-in library answers it under its own path too.
    const own = await t.server.inject({ url: '/v1/auth/.well-known/oauth-authorization-server' });
    expect(own.json()).toEqual(metadata);
  });

  it('registers a client for members only with user-door on', async () => {
    const res = await register({ name: 'Claude', redirectUris: [REDIRECT], audience: 'members' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation_failed');
  });

  it('gives the sign-in library exactly the tables it expects', async () => {
    const plan = await getMigrations(getAuth(t.app).options as never, { throwOnUnsafe: false });
    expect(plan.toBeCreated.map((x) => x.table)).toEqual([]);
    expect(plan.toBeAdded.map((x) => `${x.table}:${Object.keys(x.fields)}`)).toEqual([]);
    expect(plan.toBeAddedIndexes.map((x) => x.name)).toEqual([]);
    expect(plan.schemaProblems).toEqual([]);
  });
});

describe('MCP clients with mcp-server off', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ modules, product: v06(['api-keys']) });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('serve nothing, and an access token opens nothing', async () => {
    expect(
      (await t.server.inject({ url: '/v1/admin/mcp-clients', headers: owner })).statusCode,
    ).toBe(404);
    expect(
      (await t.server.inject({ url: '/.well-known/oauth-protected-resource/mcp' })).statusCode,
    ).toBe(404);
    const token = await t.server.inject({
      url: '/v1/books/open',
      headers: { authorization: 'Bearer sk_oat_anything' },
    });
    expect(token.statusCode).toBe(401);
    expect(token.json().code).toBe('oauth_token_invalid');
  });
});
