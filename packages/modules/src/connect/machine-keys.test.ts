// Machine keys (W15): an account holds a key for the machines of one of its parts, in a table of
// its own, shown once and kept as a hash, made and revoked with one audit row each. A request with
// it in x-machine-key is that account's `machine`, within that part, on routes that name the kind
// and nowhere else; revoked, expired, unknown and deleted-account keys get one 401; no other
// header takes one; and Admin › API keys sees operators' keys only. With the feature off, connect
// adds nothing of it, so a product may add its own `machine`; with it on, an action may name
// `machine`, and the rules read its calls as a machine's (`rules/added-kinds.test.ts`). Made-up
// IDs only.
import { createHash, randomBytes } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { ok, route, zId } from '@buffcore/contracts';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import {
  type Actor,
  createApp,
  createServer,
  defineModule,
  fakeHttp,
  handle,
  resolveComposition,
  type Subject,
} from '@buffcore/server';
import {
  actAs,
  createTestApp,
  type TestApp,
  testEnv,
  testRedisKeys,
} from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { actorKinds, authenticate, parts, setAccountDeleted } from '../identity/index.ts';
import { identityModule } from '../identity/manifest.ts';
import { buffcoreModules } from '../index.ts';
import { onDeleteAccount } from '../privacy/index.ts';
import { privacyModule } from '../privacy/manifest.ts';
import { createKey } from './api-keys.ts';
import { authenticateKey } from './key-auth.ts';
import {
  createMachineKey,
  listMachineKeys,
  MACHINE_KEY_HEADER,
  machineOf,
  requireMachinePart,
  revokeMachineKey,
  revokeMachineKeys,
} from './machine-keys.ts';
import { connectModule } from './manifest.ts';
import { bearer, OWNER, owner, rules, seedOperators, shelf, withKey } from './test/shelf.ts';

const [ACCOUNT, OTHER, GOING] = [uuidv7(), uuidv7(), uuidv7()];
/** Which account each project is in. */
const PROJECTS = new Map([ACCOUNT, ACCOUNT, OTHER, GOING, ACCOUNT].map((a) => [uuidv7(), a]));
const [PROJECT, SIBLING, THEIRS, DOOMED, CLOSING] = [...PROJECTS.keys()] as [
  string,
  string,
  string,
  string,
  string,
];
const project = (id: string): Subject => ({ type: 'project', id });
const member: Actor = { kind: 'member', id: uuidv7(), accountIds: [ACCOUNT] };
const ownerActor: Actor = { kind: 'operator', id: OWNER, roles: ['owner'] };

/** A product's route for its projects' machines: who the server says is calling. */
const myMachine = route({
  method: 'GET',
  path: '/v1/projects/:projectId/machine',
  params: z.object({ projectId: zId }),
  response: z.object({ keyId: z.string(), accountId: z.string(), part: z.unknown() }),
  actors: ['machine'],
  name: 'my_machine',
});
const boxes = defineModule({
  key: 'boxes',
  description: 'Projects with machines, for testing machine keys.',
  routes: [
    handle(myMachine, async ({ params }, ctx) => {
      await requireMachinePart(ctx, project(params.projectId));
      const machine = machineOf(ctx);
      if (!machine || machine.extension !== undefined)
        throw new Error('requireMachinePart let a non-part machine through');
      return machine;
    }),
  ],
  contributes: [
    parts.add({
      project: {
        description: 'A project',
        accountOf: async (_ctx, id) => PROJECTS.get(id) ?? null,
      },
    }),
  ],
});

/** An action a machine may call: the rules decide it as a machine's. */
const goLive = route({
  method: 'POST',
  path: '/v1/own/go-live',
  response: ok,
  actors: ['machine'],
  name: 'go_live',
  action: { risk: 'low' },
});
const acting = (key: string, ownKind: boolean) =>
  defineModule({
    key,
    description: 'An action that names machine, for testing machine keys.',
    routes: [handle(goLive, async () => ({ ok: true as const }))],
    // A product's own `machine` kind, as BuffApe's before machine keys.
    contributes: ownKind
      ? [actorKinds.add({ machine: { description: 'Its own machine', header: 'x-own-machine' } })]
      : [],
  });

const modules = (machineKeys: boolean) => [
  identityModule({ roles: ['support', 'content'] }),
  audit,
  privacyModule(),
  connectModule({ machineKeys }),
  shelf,
  rules,
  boxes,
];
const v07 = (features: string[]) => ({ buffcore: '0.7.0', features: features as never });
const sha256 = (key: string) => createHash('sha256').update(key).digest('hex');
const machine = (secret: string) => ({ [MACHINE_KEY_HEADER]: secret });

describe('machine keys', () => {
  let t: TestApp;
  const secrets: string[] = [];
  const sql = (query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(query, params);
  const ctx = () => t.app.ctx({ actor: member });
  const make = async (id = PROJECT) => {
    const made = await createMachineKey(ctx(), {
      part: project(id),
      name: 'Box',
      expiresInDays: 30,
    });
    secrets.push(made.secret);
    return made;
  };
  const get = (url: string, headers: Record<string, string>) => t.server.inject({ url, headers });
  const actions = async (keyId: string) =>
    (await sql('select action from audit_log where object_id = ? order by at, id', [keyId])).map(
      (r) => r.action,
    );

  beforeAll(async () => {
    t = await createTestApp({ modules: modules(true), product: v07(['api-keys', 'machine-keys']) });
    await seedOperators(t.app);
    const em = t.app.orm.em.fork();
    for (const [id, n] of [ACCOUNT, OTHER, GOING].map((a, i) => [a, i] as const)) {
      em.create(Account, { id, displayId: `T-MACH${n}`, kind: 'default' });
    }
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('makes a key once, keeps only its hash in its own table, and audits it without the key', async () => {
    const { key, secret } = await make();
    expect(secret).toMatch(/^sk_mc_[0-9a-f]{64}$/);
    expect(key).toEqual({
      id: expect.any(String),
      name: 'Box',
      prefix: secret.slice(0, 12),
      accountId: ACCOUNT,
      part: project(PROJECT),
      status: 'active',
      createdAt: expect.any(String),
      expiresAt: expect.any(String),
      lastUsedAt: null,
      revokedAt: null,
    });
    const [row] = await sql('select * from machine_keys where id = ?', [key.id]);
    expect(row).toMatchObject({
      account_id: ACCOUNT,
      part_type: 'project',
      part_id: PROJECT,
      key_hash: sha256(secret),
    });
    expect(await sql('select id from api_keys where id = ?', [key.id])).toEqual([]);
    expect(await listMachineKeys(ctx(), project(PROJECT))).toContainEqual(key);
    const rows = await sql('select * from audit_log where object_id = ?', [key.id]);
    expect(rows).toEqual([
      expect.objectContaining({
        actor_kind: 'member',
        action: 'connect.create_machine_key',
        object_type: 'machine_key',
        result: 'ok',
        detail: { part: project(PROJECT) },
      }),
    ]);
  });

  it('refuses a part whose account is not found or waits to be deleted, and a bad input', async () => {
    const input = { name: 'Box', expiresInDays: 30 };
    for (const part of [project(uuidv7()), { type: 'shelf', id: uuidv7() }, project('x')]) {
      await expect(createMachineKey(ctx(), { ...input, part })).rejects.toMatchObject({
        code: 'not_found',
      });
    }
    for (const bad of [{ name: ' ' }, { expiresInDays: 0 }, { expiresInDays: 366 }]) {
      await expect(
        createMachineKey(ctx(), { ...input, part: project(PROJECT), ...bad }),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    }
    await setAccountDeleted(t.app.orm.em.fork(), OTHER, new Date());
    await expect(
      createMachineKey(ctx(), { ...input, part: project(THEIRS) }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await setAccountDeleted(t.app.orm.em.fork(), OTHER, null);
  });

  it('signs a machine in on a route that names it, for its account, within its part', async () => {
    const { key, secret } = await make();
    const res = await get(`/v1/projects/${PROJECT}/machine`, machine(secret));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ keyId: key.id, accountId: ACCOUNT, part: project(PROJECT) });
    // Public routes take anyone; its rate limit counts per key.
    expect((await get('/v1/books/open', machine(secret))).json()).toEqual({
      kind: 'machine',
      id: key.id,
    });
    const limits = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}rl:*`);
    expect(limits.some((k) => k.endsWith(key.id))).toBe(true);
  });

  it("refuses it another part of its account, another account's, and every other route", async () => {
    const { secret } = await make();
    for (const id of [SIBLING, THEIRS]) {
      const res = await get(`/v1/projects/${id}/machine`, machine(secret));
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'forbidden' });
    }
    // An operator's routes, a member's, and offered ones: none names the kind.
    for (const url of ['/v1/admin/books', '/v1/admin/api-keys', '/v1/books/mine', '/v1/me']) {
      const res = await get(url, machine(secret));
      expect(res.statusCode, url).toBe(403);
    }
    // Nobody else passes as a machine: a member, an operator, nobody.
    for (const actor of [member, ownerActor, null]) {
      const as = t.app.ctx({ actor });
      expect(machineOf(as)).toBeNull();
      await expect(requireMachinePart(as, project(PROJECT))).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
    expect((await get(`/v1/projects/${PROJECT}/machine`, actAs(member))).statusCode).toBe(403);
  });

  it('revokes a key only through its own part, once, with one audit row', async () => {
    const { key } = await make();
    for (const [part, id] of [
      [project(SIBLING), key.id],
      [project(PROJECT), uuidv7()],
      [project(PROJECT), 'x'],
    ] as const) {
      await expect(revokeMachineKey(ctx(), part, id)).rejects.toMatchObject({ code: 'not_found' });
    }
    expect((await listMachineKeys(ctx(), project(PROJECT))).find((k) => k.id === key.id)).toEqual(
      key,
    );
    const once = await revokeMachineKey(ctx(), project(PROJECT), key.id);
    expect(once.status).toBe('revoked');
    expect((await revokeMachineKey(ctx(), project(PROJECT), key.id)).revokedAt).toBe(
      once.revokedAt,
    );
    expect(await actions(key.id)).toEqual([
      'connect.create_machine_key',
      'connect.revoke_machine_key',
    ]);
  });

  it("revokes every live key of a part as it goes, and no other part's", async () => {
    const [first, second, gone] = [await make(CLOSING), await make(CLOSING), await make(CLOSING)];
    const kept = await make(SIBLING);
    await revokeMachineKey(ctx(), project(CLOSING), gone.key.id);
    const revoked = await revokeMachineKeys(ctx(), project(CLOSING));
    expect(revoked.map((k) => k.id).sort()).toEqual([first.key.id, second.key.id].sort());
    expect(revoked.every((k) => k.status === 'revoked')).toBe(true);
    for (const { secret } of [first, second]) {
      expect((await get(`/v1/projects/${CLOSING}/machine`, machine(secret))).statusCode).toBe(401);
    }
    expect(await actions(first.key.id)).toEqual([
      'connect.create_machine_key',
      'connect.revoke_machine_key',
    ]);
    expect(await actions(gone.key.id)).toHaveLength(2);
    expect(await revokeMachineKeys(ctx(), project(CLOSING))).toEqual([]);
    expect((await get(`/v1/projects/${SIBLING}/machine`, machine(kept.secret))).statusCode).toBe(
      200,
    );
  });

  it('gives revoked, expired, unknown and deleted-account keys the same 401', async () => {
    const revoked = await make();
    const expired = await make();
    const going = await make(DOOMED);
    await revokeMachineKey(ctx(), project(PROJECT), revoked.key.id);
    await sql("update machine_keys set expires_at = now() - interval '1 second' where id = ?", [
      expired.key.id,
    ]);
    const live = async () =>
      (await get(`/v1/projects/${DOOMED}/machine`, machine(going.secret))).statusCode;
    expect(await live()).toBe(200);
    await setAccountDeleted(t.app.orm.em.fork(), GOING, new Date());
    const unknown = `sk_mc_${randomBytes(32).toString('hex')}`;
    for (const secret of [revoked.secret, expired.secret, going.secret, unknown, '']) {
      for (const url of [`/v1/projects/${PROJECT}/machine`, '/v1/books/open']) {
        const res = await get(url, machine(secret));
        expect(res.statusCode, url).toBe(401);
        expect(res.json()).toMatchObject({ code: 'api_key_invalid' });
      }
    }
    await setAccountDeleted(t.app.orm.em.fork(), GOING, null);
    expect(await live()).toBe(200);
  });

  it('takes a machine key only in its own header, and no other key there', async () => {
    const { secret } = await make();
    const api = await createKey(t.app.ctx({ actor: ownerActor }), {
      kind: 'api',
      name: 'Report',
      roles: ['support'],
      expiresInDays: 30,
    });
    const refused = [
      ['/v1/books/mine', withKey(secret)],
      ['/v1/books/mine', bearer(secret)],
      ['/v1/gateway/models', bearer(secret)],
      ['/v1/gateway/models', machine(secret)],
      [`/v1/projects/${PROJECT}/machine`, machine(api.secret)],
      [`/v1/projects/${PROJECT}/machine`, { ...machine(secret), ...withKey(api.secret) }],
      [`/v1/projects/${PROJECT}/machine`, machine(`sk_api_${secret.slice(6)}`)],
    ] as const;
    for (const [url, headers] of refused) {
      const res = await get(url, headers);
      expect(res.statusCode, `${url} ${Object.keys(headers)}`).toBe(401);
      expect(res.json()).toMatchObject({ code: 'api_key_invalid' });
    }
    const twice = { headers: { [MACHINE_KEY_HEADER]: [secret, secret] } };
    await expect(authenticateKey(twice, t.app, { machineKeys: true })).rejects.toMatchObject({
      code: 'api_key_invalid',
    });
    // A machine's request is the machine's, even with a session cookie: identity steps aside.
    expect(
      await authenticate({ headers: { ...machine(secret), cookie: 'session=x' } }, t.app),
    ).toBeNull();
  });

  it('marks a key used, at most once a minute', async () => {
    const { key, secret } = await make();
    const lastUsed = async () =>
      (await sql('select last_used_at::text as at from machine_keys where id = ?', [key.id]))[0]
        ?.at;
    await get(`/v1/projects/${PROJECT}/machine`, machine(secret));
    const first = await lastUsed();
    expect(first).toEqual(expect.any(String));
    await get(`/v1/projects/${PROJECT}/machine`, machine(secret));
    expect(await lastUsed()).toBe(first);
  });

  it("keeps Admin › API keys to operators' keys", async () => {
    const { key } = await make();
    const res = await get('/v1/admin/api-keys', owner);
    expect(res.statusCode).toBe(200);
    const items = res.json().items as { id: string; kind: string; operatorId: string }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((k) => k.kind === 'api' && k.operatorId === OWNER)).toBe(true);
    const revoke = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/api-keys/${key.id}/revoke`,
      headers: owner,
    });
    expect(revoke.statusCode).toBe(404);
    const [row] = await sql('select revoked_at from machine_keys where id = ?', [key.id]);
    expect(row?.revoked_at).toBeNull();
  });

  it("deletes an account's machine keys with it, and no one else's", async () => {
    await make(DOOMED);
    const count = async (accountId: string) =>
      (await sql('select id from machine_keys where account_id = ?', [accountId])).length;
    const kept = await count(ACCOUNT);
    expect(await count(GOING)).toBeGreaterThan(0);
    const forget = onDeleteAccount.answers(t.app).get('connect');
    expect(forget).toBeDefined();
    await forget?.(t.app.ctx({ actor: null }), {
      accountId: GOING,
      userIds: [],
      subjects: {},
      anonymousId: uuidv7(),
    });
    expect(await count(GOING)).toBe(0);
    expect(await count(ACCOUNT)).toBe(kept);
  });

  it('keeps every key out of logs, the audit, stored rows and Redis', async () => {
    // The kind names its header, so the server's log redaction covers it.
    expect(actorKinds.entries(t.app).get('machine')?.header).toBe(MACHINE_KEY_HEADER);
    const stored = JSON.stringify([
      await sql('select * from audit_log'),
      await sql('select * from machine_keys'),
    ]);
    const redis: string[] = [];
    for (const name of await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`)) {
      redis.push(name, (await t.app.redis.get(name).catch(() => '')) ?? '');
    }
    expect(secrets.length).toBeGreaterThan(5);
    for (const secret of secrets) {
      expect(stored).not.toContain(secret.slice(6));
      expect(redis.join(' ')).not.toContain(secret.slice(6));
    }
  });

  it('round-trips its migration: a table of its own, api_keys untouched', async () => {
    const em = t.app.orm.em.fork();
    const columns = async (table: string) =>
      (
        await em.execute<{ name: string }[]>(
          `select column_name as name from information_schema.columns
           where table_name = ? order by column_name`,
          [table],
        )
      ).map((r) => r.name);
    const [machines, apiKeys] = [await columns('machine_keys'), await columns('api_keys')];
    expect(machines).toHaveLength(12);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0005-intake-webhooks');
    // The user door's member keys, which `user-door.test.ts` checks, came after.
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0004-member-keys');
    expect(await columns('machine_keys')).toEqual(machines.filter((name) => name !== 'extension'));
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0003-machine-keys');
    expect(await columns('machine_keys')).toEqual([]);
    expect(await columns('api_keys')).toEqual(apiKeys);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'connect/0003-machine-keys',
      'connect/0004-member-keys',
      'connect/0005-intake-webhooks',
    ]);
    expect(await columns('machine_keys')).toEqual(machines);
  });
});

describe('machine keys with the feature off', () => {
  let t: TestApp;
  beforeAll(async () => {
    // A product's own `machine` kind, and an action that names it: connect lets both be.
    t = await createTestApp({
      modules: [...modules(false), acting('own', true)],
      product: v07(['api-keys']),
    });
    const em = t.app.orm.em.fork();
    em.create(Account, { id: ACCOUNT, displayId: 'T-MACH0', kind: 'default' });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it("composes with a product's own machine kind, and adds no kind of its own", async () => {
    expect(actorKinds.entries(t.app).get('machine')?.header).toBe('x-own-machine');
    const ctx = t.app.ctx({ actor: member });
    await expect(
      createMachineKey(ctx, { part: project(PROJECT), name: 'Box', expiresInDays: 30 }),
    ).rejects.toMatchObject({ code: 'not_found', details: { feature: 'machine-keys' } });
    await expect(listMachineKeys(ctx, project(PROJECT))).rejects.toMatchObject({
      code: 'not_found',
    });
    // A key in x-machine-key is nobody's: connect doesn't read the header.
    const key = `sk_mc_${randomBytes(32).toString('hex')}`;
    const res = await t.server.inject({ url: '/v1/books/open', headers: machine(key) });
    expect(res.json()).toEqual({ kind: 'none', id: '' });
  });

  it("with the feature on, the product's own machine kind stops the start", () => {
    expect(() => resolveComposition({ modules: [...modules(true), acting('own', true)] })).toThrow(
      '"machine" in "identity.actorKinds" is added by "connect" and "own"',
    );
  });
});

describe('machine keys and the composition', () => {
  const product = (features: string[]) =>
    defineProduct({
      name: 'machines',
      buffcore: '0.7.0',
      platforms: ['web'],
      locales: ['en'],
      features: features as never,
    });

  it('compose connect for machine-keys alone, without API keys', () => {
    const connect = buffcoreModules(product(['machine-keys'])).find((m) => m.key === 'connect');
    expect(connect?.contributes?.some((c) => c.to === 'identity.actorKinds')).toBe(true);
    const keys = buffcoreModules(product(['api-keys'])).find((m) => m.key === 'connect');
    expect(keys?.contributes?.some((c) => c.to === 'identity.actorKinds')).toBe(false);
    expect(buffcoreModules(product([])).some((m) => m.key === 'connect')).toBe(false);
  });

  it('start with an action whose route names machine: the rules decide its calls', async () => {
    const db = await createTestDatabase(testEnv().DATABASE_URL);
    const app = await createApp({
      product: product(['machine-keys']),
      env: testEnv({ DATABASE_URL: db.url, APE_REDIS_PREFIX: `test:${uuidv7()}:` }),
      modules: [...modules(true), acting('acting', false)],
      http: fakeHttp(),
    });
    try {
      const server = await createServer(app);
      await server.close();
    } finally {
      await closeAuth(app);
      await app.close();
      await db.drop();
    }
  });
});
