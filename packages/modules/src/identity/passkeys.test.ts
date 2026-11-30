import { migrateDown, migrateUp, runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { passkeyFlows } from './test/passkey-flows.ts';

/** Operators' passkeys: a software authenticator against the sign-in library, never a browser. */

const owner = { ...MINIMAL.owner, totpURI: '', backupCodes: [] as string[] };

async function auditRows(t: TestApp, action: string) {
  return t.app.orm.em
    .fork()
    .execute<{ actor_id: string; object_id: string; detail: unknown }[]>(
      "select actor_id, object_id, detail from audit_log where action = ? and result = 'ok' order by at",
      [action],
    );
}

describe('operators’ passkeys, offered beside the password', () => {
  let t: TestApp;
  const f = passkeyFlows(() => t);

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('adds a passkey only with two-step sign-in on, named, with an audit row', async () => {
    const { cookies } = await f.signIn(owner);
    const early = await f.addPasskey(cookies, 'Work laptop');
    expect(early.res.statusCode).toBe(403);
    expect(early.res.json().code).toBe('TWO_STEP_FIRST');

    expect((await f.turnOnTwoStep(owner, cookies)).statusCode).toBe(200);
    for (const name of ['', ' ', 'x'.repeat(61)]) {
      const { res } = await f.addPasskey(cookies, name);
      expect(res.json().code, name).toBe('PASSKEY_NAME');
    }
    const { res, key } = await f.addPasskey(cookies, ' Work laptop ');
    expect(res.statusCode).toBe(200);

    const mine = (await f.get('/v1/admin/me/sign-in', cookies)).json();
    expect(mine).toMatchObject({
      policy: 'offer',
      twoFactor: { enabled: true, backupCodesLeft: 10 },
      passkeys: [{ name: 'Work laptop', lastUsedAt: null }],
    });
    const rows = await auditRows(t, 'identity.add_passkey');
    expect(rows).toEqual([
      { actor_id: owner.id, object_id: owner.id, detail: { passkey: 'Work laptop' } },
    ]);
    expect(JSON.stringify(rows)).not.toContain(key.publicKey);
  });

  it('signs in with a passkey as two-step sign-in, and keeps its last use', async () => {
    const { cookies } = await f.signIn(owner);
    const { key } = await f.addPasskey(cookies, 'Phone');
    const { res, cookies: browser } = await f.passkeySignIn(key);
    expect(res.statusCode).toBe(200);
    expect((await f.get('/v1/admin/operators', browser)).statusCode).toBe(200);
    const me = (await f.get('/v1/me', browser)).json();
    expect(me.operator).toMatchObject({ needsTwoFactor: false });
    expect(me.operator.passkeyNeeded).toBeUndefined();
    const phone = (await f.get('/v1/admin/me/sign-in', browser))
      .json()
      .passkeys.find((p: { name: string }) => p.name === 'Phone');
    expect(phone.lastUsedAt).not.toBeNull();
  });

  it("refuses a forged signature, one not confirmed on the device, and a member's passkey", async () => {
    const { cookies } = await f.signIn(owner);
    const { key } = await f.addPasskey(cookies, 'Security key');
    const forger = f.newKey({ id: key.id, signWith: f.newKey().privateKey });
    const forged = await f.passkeySignIn(forger);
    expect(forged.res.statusCode).toBe(401);
    expect(forged.cookies.sessionToken()).toBe('');

    const lazy = f.newKey({ verified: false });
    const added = await f.addPasskey(cookies, 'No PIN', lazy);
    expect(added.res.json().code).toBe('CONFIRM_ON_DEVICE');

    // A member never adds one; one written for them anyway signs nobody in.
    const member = { ...MINIMAL.member, totpURI: '', backupCodes: [] as string[] };
    const signedIn = await f.signIn(member);
    expect((await f.addPasskey(signedIn.cookies, 'Mine')).res.statusCode).toBe(403);
    const theirs = f.newKey();
    await t.app.orm.em.fork().execute(
      `insert into auth_passkeys (id, name, public_key, user_id, credential_id, counter, device_type, backed_up, created_at)
       values (gen_random_uuid(), 'Mine', ?, ?, ?, 0, 'singleDevice', false, now())`,
      [theirs.publicKey, member.id, theirs.id],
    );
    const refused = await f.passkeySignIn(theirs);
    expect(refused.res.statusCode).toBe(403);
    expect(refused.res.json().code).toBe('PASSKEYS_ARE_FOR_STAFF');
    expect(refused.cookies.sessionToken()).toBe('');
    expect((await f.get('/v1/admin/me/sign-in', signedIn.cookies)).statusCode).toBe(403);
  });

  it("removes only one's own passkeys, with an audit row; the library's own list and delete are closed", async () => {
    const other = await f.person('Sam', ['support']);
    const { cookies: sam } = await f.signIn(other);
    await f.turnOnTwoStep(other, sam);
    const { res } = await f.addPasskey(sam, 'Sam’s laptop');
    const samsKey = res.json().id as string;

    const { cookies } = await f.signIn(owner);
    expect((await f.del(`/v1/admin/me/passkeys/${samsKey}`, cookies)).statusCode).toBe(404);
    for (const path of ['list-user-passkeys', 'delete-passkey', 'update-passkey']) {
      const library = await f.post(`/v1/auth/passkey/${path}`, { id: samsKey, name: 'x' }, cookies);
      expect(library.statusCode, path).toBe(404);
    }
    const removed = await f.del(`/v1/admin/me/passkeys/${samsKey}`, sam);
    expect(removed.statusCode).toBe(200);
    expect((await f.get('/v1/admin/me/sign-in', sam)).json().passkeys).toEqual([]);
    expect(await auditRows(t, 'identity.remove_your_passkey')).toEqual([
      { actor_id: other.id, object_id: other.id, detail: { passkey: 'Sam’s laptop' } },
    ]);
  });

  it('leaves password sign-in as it was, and keeps two-step sign-in while a passkey is held', async () => {
    const { cookies, res } = await f.signIn(owner);
    expect(res.statusCode).toBe(200);
    expect((await f.get('/v1/admin/operators', cookies)).statusCode).toBe(200);
    const list = (await f.get('/v1/admin/operators', cookies)).json();
    expect(list.passkeyCounts[owner.id]).toBe(3);
    const off = await f.post('/v1/auth/two-factor/disable', { password: owner.password }, cookies);
    expect(off.json().code).toBe('REMOVE_PASSKEYS_FIRST');
    const reset = await f.post(`/v1/admin/operators/${owner.id}/reset-sign-in`, {}, cookies);
    expect(reset.statusCode).toBe(404);
  });

  it('round-trips its migration', async () => {
    const only = await createTestApp({
      modules: [
        {
          ...identity,
          migrations: identity.migrations?.filter((m) => m.name <= '0004-passkeys'),
        },
      ],
    });
    const em = only.app.orm.em.fork();
    const shape = async () =>
      em.execute(
        `select table_name, column_name from information_schema.columns
          where table_name = 'auth_passkeys' or column_name = 'passkey_needed' order by 1, 2`,
      );
    const before = await shape();
    expect(before.length).toBe(13);
    const sets = only.app.migrationSets();
    expect(await migrateDown(em, sets)).toBe('identity/0004-passkeys');
    expect(await shape()).toEqual([]);
    expect(await migrateUp(em, sets)).toEqual(['identity/0004-passkeys']);
    expect(await shape()).toEqual(before);
    await closeAuth(only.app);
    await only.close();
  });
});

describe('operators’ passkeys, required', () => {
  let t: TestApp;
  const f = passkeyFlows(() => t);
  const boss = { ...MINIMAL.owner, totpURI: '', backupCodes: [] as string[] };

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit],
      product: { signIn: { operators: { passkeys: 'require' } } },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('holds a first sign-in on adding a passkey, every admin route waiting meanwhile', async () => {
    const { cookies } = await f.signIn(boss);
    expect((await f.get('/v1/me', cookies)).json().operator.needsTwoFactor).toBe(true);
    await f.turnOnTwoStep(boss, cookies);
    const me = (await f.get('/v1/me', cookies)).json();
    expect(me.operator).toMatchObject({ needsTwoFactor: false, passkeyNeeded: true });
    expect((await f.get('/v1/admin/operators', cookies)).json().code).toBe('two_factor_required');
    const mine = (await f.get('/v1/admin/me/sign-in', cookies)).json();
    expect(mine).toMatchObject({ policy: 'require', passkeys: [] });

    expect((await f.addPasskey(cookies, 'Laptop')).res.statusCode).toBe(200);
    expect((await f.get('/v1/me', cookies)).json().operator.passkeyNeeded).toBeUndefined();
    expect((await f.get('/v1/admin/operators', cookies)).statusCode).toBe(200);
  });

  it('takes the password route with a backup code only, then a new passkey', async () => {
    const totp = await f.signIn(boss);
    expect(totp.res.statusCode).toBe(403);
    expect(totp.res.json().code).toBe('USE_PASSKEY');

    const { cookies, res } = await f.signIn(boss, { backup: true });
    expect(res.statusCode).toBe(200);
    expect((await f.get('/v1/me', cookies)).json().operator.passkeyNeeded).toBe(true);
    expect((await f.get('/v1/admin/operators', cookies)).json().code).toBe('two_factor_required');
    await f.addPasskey(cookies, 'New laptop');
    expect((await f.get('/v1/admin/operators', cookies)).statusCode).toBe(200);
  });

  it('keeps the last passkey', async () => {
    const { key } = await f.addPasskey((await f.signIn(boss, { backup: true })).cookies, 'Spare');
    const { cookies } = await f.passkeySignIn(key);
    expect((await f.get('/v1/admin/operators', cookies)).statusCode).toBe(200);
    const all = (await f.get('/v1/admin/me/sign-in', cookies)).json().passkeys as { id: string }[];
    expect(all).toHaveLength(3);
    const [first, second, last] = all as [{ id: string }, { id: string }, { id: string }];
    for (const p of [first, second]) {
      expect((await f.del(`/v1/admin/me/passkeys/${p.id}`, cookies)).statusCode).toBe(200);
    }
    const kept = await f.del(`/v1/admin/me/passkeys/${last.id}`, cookies);
    expect(kept.statusCode).toBe(409);
    expect(kept.json().code).toBe('last_passkey');
  });

  it("lets an Owner reset another operator's sign-in, ending their sessions", async () => {
    const ana = await f.person('Ana', ['support']);
    const signedIn = await f.signIn(ana);
    await f.turnOnTwoStep(ana, signedIn.cookies);
    const { key } = await f.addPasskey(signedIn.cookies, 'Ana’s laptop');
    const anaKey = await f.passkeySignIn(key);
    expect((await f.get('/v1/me', anaKey.cookies)).statusCode).toBe(200);

    const { key: bossKey } = await f.addPasskey(
      (await f.signIn(boss, { backup: true })).cookies,
      'Desk',
    );
    const { cookies } = await f.passkeySignIn(bossKey);
    const own = await f.post(`/v1/admin/operators/${boss.id}/reset-sign-in`, {}, cookies);
    expect(own.json().code).toBe('own_sign_in');
    const reset = await f.post(`/v1/admin/operators/${ana.id}/reset-sign-in`, {}, cookies);
    expect(reset.statusCode).toBe(200);

    for (const browser of [signedIn.cookies, anaKey.cookies]) {
      expect((await f.get('/v1/me', browser)).statusCode).toBe(401);
    }
    const [left] = await t.app.orm.em.fork().execute(
      `select (select count(*)::int from auth_passkeys where user_id = u.id) as passkeys,
              (select count(*)::int from auth_two_factors where user_id = u.id) as two_factors,
              u.two_factor_enabled from users u where u.id = ?`,
      [ana.id],
    );
    expect(left).toEqual({ passkeys: 0, two_factors: 0, two_factor_enabled: false });
    expect((await f.passkeySignIn(key)).res.statusCode).toBe(401);
    expect(await auditRows(t, 'identity.reset_operator_sign_in')).toMatchObject([
      { actor_id: boss.id, object_id: ana.id },
    ]);
    // Next time, Ana signs in with her password and sets both up again.
    const again = await f.signIn(ana);
    expect((await f.get('/v1/me', again.cookies)).json().operator.needsTwoFactor).toBe(true);
  });
});
