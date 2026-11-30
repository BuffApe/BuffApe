// Signing in with a key: an API key in x-api-key is a `client` with the roles it carries, through
// the door `api-key`; a gateway key reaches only the gateway's routes, as a bearer token; unknown,
// revoked and expired keys are refused everywhere; and no key reaches a log, an error report, the
// audit, a stored row or Redis. The app logs to a recorder at every level. Made-up IDs only.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { defineProduct } from '@buffcore/config';
import { migrateUp, runSeeds } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import {
  type App,
  createApp,
  createServer,
  type FastifyInstance,
  fakeHttp,
  redactText,
} from '@buffcore/server';
import { clearTestRedis, testEnv, testRedisKeys, trackTestRedis } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import errors from '../errors/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { createKey } from './api-keys.ts';
import { authenticateKey } from './key-auth.ts';
import { connectModule } from './manifest.ts';
import {
  bearer,
  ITEM,
  OWNER,
  owner,
  rules,
  SUPPORT,
  seedOperators,
  setOperator,
  shelf,
  support,
  withKey,
} from './test/shelf.ts';

/** A logger that keeps every line, at every level, as written. */
function recorder(lines: string[]) {
  const make = (bindings: object): Record<string, unknown> => {
    const at =
      (level: string) =>
      (...args: unknown[]) =>
        void lines.push(inspect([level, bindings, ...args], { depth: 10 }));
    return {
      level: 'trace',
      fatal: at('fatal'),
      error: at('error'),
      warn: at('warn'),
      info: at('info'),
      debug: at('debug'),
      trace: at('trace'),
      silent: () => undefined,
      child: (more: object) => make({ ...bindings, ...more }),
    };
  };
  return make({});
}

describe('signing in with a key', () => {
  const lines: string[] = [];
  /** Every key made here: none may show up anywhere but in the answer that made it. */
  const secrets: string[] = [];
  let app: App;
  let server: FastifyInstance;
  let dropDb: () => Promise<void>;

  const get = (url: string, headers: Record<string, string>) => server.inject({ url, headers });
  const make = async (
    input: { kind: 'api'; roles: string[] } | { kind: 'gateway' },
    maker = { id: OWNER, roles: ['owner'] },
  ) => {
    const ctx = app.ctx({ actor: { kind: 'operator', ...maker } });
    const made = await createKey(ctx, { name: 'Made in a test', expiresInDays: 30, ...input });
    secrets.push(made.secret);
    return { id: made.key.id, secret: made.secret };
  };
  const sql = (query: string, params: unknown[] = []) =>
    app.orm.em.fork().execute<Record<string, unknown>[]>(query, params);

  beforeAll(async () => {
    const db = await createTestDatabase(process.env.DATABASE_URL);
    dropDb = db.drop;
    app = await createApp({
      product: defineProduct({
        name: 'test',
        buffcore: '0.6.0',
        platforms: ['web'],
        locales: ['en', 'es'],
        features: ['ai', 'api-keys', 'ai-gateway'],
      }),
      env: testEnv({ DATABASE_URL: db.url }),
      modules: [
        identityModule({ roles: ['support', 'content'] }),
        audit,
        errors,
        connectModule(),
        shelf,
        rules,
      ],
      http: fakeHttp(),
      logger: recorder(lines) as never,
      keyPrefix: `test:${randomBytes(4).toString('hex')}:`,
    });
    trackTestRedis(app.redis, app.keyPrefix);
    await migrateUp(app.orm.em.fork(), app.migrationSets());
    server = await createServer(app);
    await server.ready();
    await seedOperators(app);
    await runSeeds(app.orm.em.fork(), 'minimal', app.seedSets(), app);
  });
  afterAll(async () => {
    await server?.close();
    if (app) {
      await clearTestRedis(app.redis);
      await closeAuth(app);
      await app.close();
    }
    await dropDb?.();
  });

  it('signs a request in as a client with its roles, through the door api-key', async () => {
    const key = await make({ kind: 'api', roles: ['support'] });
    const books = await get('/v1/admin/books', withKey(key.secret));
    expect(books.statusCode).toBe(200);
    expect(books.json()).toEqual({
      kind: 'client',
      id: key.id,
      roles: ['support'],
      via: 'api-key',
      credentialId: key.id,
    });
    expect((await get('/v1/books/mine', withKey(key.secret))).json().id).toBe(key.id);
    // Its roles, and the door rules, apply as to any client.
    const shelves = await get('/v1/admin/shelves', withKey(key.secret));
    expect(shelves.json()).toMatchObject({ code: 'forbidden', details: { needs: ['content'] } });
    const operators = await get('/v1/admin/operators', withKey(key.secret));
    expect(operators.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    // Without a key, nothing changes: the person behind the request is who it was.
    expect((await get('/v1/admin/books', support)).json()).toMatchObject({ kind: 'operator' });
  });

  it('reads the key, not the session, when a request carries both', async () => {
    const signIn = await server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
      headers: { origin: 'http://localhost:4301' },
    });
    expect(signIn.statusCode).toBe(200);
    const cookie = [signIn.headers['set-cookie'] ?? []]
      .flat()
      .map((c) => c.split(';')[0])
      .join('; ');
    const session = { cookie };
    expect((await get('/v1/books/mine', session)).json()).toMatchObject({
      kind: 'member',
      id: MINIMAL.member.id,
    });
    const live = await make({ kind: 'api', roles: ['support'] });
    expect(
      (await get('/v1/books/mine', { ...session, ...withKey(live.secret) })).json(),
    ).toMatchObject({
      kind: 'client',
      id: live.id,
    });
    const revoked = await make({ kind: 'api', roles: ['support'] });
    await sql('update api_keys set revoked_at = now() where id = ?', [revoked.id]);
    const both = await get('/v1/books/mine', { ...session, ...withKey(revoked.secret) });
    expect(both.statusCode).toBe(401);
    expect(both.json()).toMatchObject({ code: 'api_key_invalid' });
  });

  it('audits a write through a key under the key, naming the door', async () => {
    const key = await make({ kind: 'api', roles: ['support'] });
    const res = await server.inject({
      method: 'POST',
      url: `/v1/admin/books/${OWNER}/lend`,
      headers: withKey(key.secret),
    });
    expect(res.statusCode).toBe(202);
    const [row] = await sql('select * from audit_log where actor_id = ?', [key.id]);
    expect(row).toMatchObject({
      actor_kind: 'client',
      via: `api-key:${key.id}`,
      action: 'shelf.lend_book',
      result: 'ok',
      detail: { waiting: ITEM },
    });
  });

  it('refuses an unknown, a revoked and an expired key on every route, open ones too', async () => {
    const revoked = await make({ kind: 'api', roles: ['support'] });
    const expired = await make({ kind: 'api', roles: ['support'] });
    await sql('update api_keys set revoked_at = now() where id = ?', [revoked.id]);
    await sql("update api_keys set expires_at = now() - interval '1 second' where id = ?", [
      expired.id,
    ]);
    const unknown = `sk_api_${randomBytes(32).toString('hex')}`;
    for (const key of [unknown, revoked.secret, expired.secret, '', 'x'.repeat(201)]) {
      for (const url of ['/v1/admin/books', '/v1/books/mine', '/v1/books/open']) {
        const res = await get(url, withKey(key));
        expect(res.statusCode, `${url} with ${key.slice(0, 10)}`).toBe(401);
        expect(res.json()).toMatchObject({ code: 'api_key_invalid' });
      }
    }
    // The answer is in the caller's language… as far as it can be before anyone is known.
    expect((await get('/v1/books/open', withKey(unknown))).json().message).toMatch(/key/);
    // Two keys at once are none.
    await expect(
      authenticateKey({ headers: { 'x-api-key': [revoked.secret, unknown] } }, app),
    ).rejects.toMatchObject({ code: 'api_key_invalid' });
  });

  it('stops a key whose operator is disabled, and carries only the roles they still hold', async () => {
    const both = await make(
      { kind: 'api', roles: ['support', 'content'] },
      { id: SUPPORT, roles: ['owner'] },
    );
    await setOperator(app, SUPPORT, { roles: ['support', 'content'] });
    const roles = async () => (await get('/v1/books/mine', withKey(both.secret))).json().roles;
    expect(await roles()).toEqual(['support', 'content']);
    await setOperator(app, SUPPORT, { roles: ['support'] });
    expect(await roles()).toEqual(['support']);
    expect((await get('/v1/admin/shelves', withKey(both.secret))).statusCode).toBe(403);
    await setOperator(app, SUPPORT, { roles: ['owner'] });
    expect(await roles()).toEqual(['support', 'content']);
    await setOperator(app, SUPPORT, { roles: ['analyst'] });
    expect((await get('/v1/books/mine', withKey(both.secret))).statusCode).toBe(401);
    await setOperator(app, SUPPORT, { roles: ['support'], status: 'disabled' });
    expect((await get('/v1/books/mine', withKey(both.secret))).statusCode).toBe(401);
    await setOperator(app, SUPPORT, { status: 'active' });
    expect((await get('/v1/books/mine', withKey(both.secret))).statusCode).toBe(200);
  });

  it('marks a key used, at most once a minute', async () => {
    const key = await make({ kind: 'api', roles: ['support'] });
    const lastUsed = async () =>
      (await sql('select last_used_at::text as at from api_keys where id = ?', [key.id]))[0]?.at;
    expect(await lastUsed()).toBeNull();
    await get('/v1/books/mine', withKey(key.secret));
    const first = await lastUsed();
    expect(first).toEqual(expect.any(String));
    await get('/v1/books/mine', withKey(key.secret));
    expect(await lastUsed()).toBe(first);
    await sql("update api_keys set last_used_at = now() - interval '2 minutes' where id = ?", [
      key.id,
    ]);
    const backdated = String(await lastUsed());
    await get('/v1/books/mine', withKey(key.secret));
    expect(new Date(String(await lastUsed())).getTime()).toBeGreaterThan(
      new Date(backdated).getTime() + 60_000,
    );
  });

  it('lets a gateway key reach only the gateway’s routes, and an API key never', async () => {
    const gateway = await make({ kind: 'gateway' });
    const api = await make({ kind: 'api', roles: ['owner'] });
    const models = await get('/v1/gateway/models', bearer(gateway.secret));
    expect(models.statusCode).toBe(200);
    expect(models.json()).toEqual({ key: gateway.id });
    expect(
      (await get('/v1/gateway/models', { authorization: `bearer ${gateway.secret}` })).statusCode,
    ).toBe(200);

    // Anywhere else, a gateway key is refused, in either header.
    for (const url of ['/v1/admin/books', '/v1/books/mine', '/v1/books/open']) {
      for (const headers of [bearer(gateway.secret), withKey(gateway.secret)]) {
        const res = await get(url, headers);
        expect(res.statusCode, url).toBe(401);
        expect(res.json()).toMatchObject({ code: 'api_key_invalid' });
      }
    }
    // An API key never reaches the gateway, in either header; nor does a person.
    for (const headers of [withKey(api.secret), bearer(api.secret)]) {
      expect((await get('/v1/gateway/models', headers)).json()).toMatchObject({
        code: 'api_key_invalid',
      });
    }
    expect((await get('/v1/gateway/models', owner)).json()).toEqual({
      error: { code: 'invalid_api_key' },
    });
    expect((await get('/v1/gateway/models', {})).statusCode).toBe(401);
  });

  it('refuses a revoked or expired gateway key, or one whose Owner is one no more', async () => {
    const revoked = await make({ kind: 'gateway' });
    const expired = await make({ kind: 'gateway' });
    await sql('update api_keys set revoked_at = now() where id = ?', [revoked.id]);
    await sql("update api_keys set expires_at = now() - interval '1 second' where id = ?", [
      expired.id,
    ]);
    for (const key of [revoked.secret, expired.secret]) {
      const res = await get('/v1/gateway/models', bearer(key));
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'api_key_invalid' });
    }
    const theirs = await make({ kind: 'gateway' }, { id: SUPPORT, roles: ['owner'] });
    await setOperator(app, SUPPORT, { roles: ['owner'] });
    expect((await get('/v1/gateway/models', bearer(theirs.secret))).statusCode).toBe(200);
    await setOperator(app, SUPPORT, { roles: ['support'] });
    expect((await get('/v1/gateway/models', bearer(theirs.secret))).json()).toMatchObject({
      code: 'api_key_invalid',
    });
  });

  it('keeps every key out of logs, error reports, the audit, stored rows and Redis', async () => {
    const api = await make({ kind: 'api', roles: ['support'] });
    const gateway = await make({ kind: 'gateway' });
    // Code that puts a key in an error message: the report and the log line are scrubbed.
    expect((await get('/v1/books/boom', withKey(api.secret))).statusCode).toBe(500);
    expect((await get('/v1/gateway/boom', bearer(gateway.secret))).statusCode).toBe(500);
    const reports = await sql('select * from error_events');
    expect(reports.length).toBeGreaterThanOrEqual(2);
    expect(redactText(`refused ${api.secret} and ${gateway.secret}`)).toBe(
      'refused [key] and [key]',
    );

    expect(secrets.length).toBeGreaterThanOrEqual(2);
    expect(lines.some((line) => line.includes('refused [key]'))).toBe(true);
    const stored = JSON.stringify([
      lines,
      reports,
      await sql('select * from error_groups'),
      await sql('select * from audit_log'),
      await sql('select * from api_keys'),
    ]);
    const redis: string[] = [];
    for (const name of await testRedisKeys(app.redis, `${app.keyPrefix}*`)) {
      redis.push(name, (await app.redis.get(name).catch(() => '')) ?? '');
    }
    for (const secret of secrets) {
      // The random part: the prefix alone is no key, and is shown on purpose.
      const random = secret.replace(/^sk_(api|gw)_/, '');
      expect(stored).not.toContain(random);
      expect(redis.join(' ')).not.toContain(random);
    }
  });
});
