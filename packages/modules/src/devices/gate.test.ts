import { scryptSync } from 'node:crypto';
import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { drainJobs, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccountMember, User } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { deleteAccount } from '../shared/test/privacy.ts';
import { actAs, member } from '../testing.ts';
import { hashPin, pinMatches } from './gate.ts';
import { createGrant } from './grants.ts';
import { device, devicesApp, OTHER, otherMember, signInMember } from './testing.ts';

const ACCOUNT = MINIMAL.account.id;
const { first } = PROFILES;
/** The product's policy here: 6-digit PINs, 3 tries, then 30 seconds shut. */
const gate = { digits: 6, tries: 3, waitSeconds: 30 };
const PIN = '739502';
const WRONG = '111111';

/** Where the account's wrong tries are counted, and the lockout lives: shared by its devices. */
const lockKey = (t: TestApp, accountId = ACCOUNT) => `${t.app.keyPrefix}devices:gate:${accountId}`;

/** Move a session's sign-in back in time, in the database and the sign-in library's cache. */
async function backdate(t: TestApp, cookie: string, minutes: number) {
  const value = cookie.split('; ').find((c) => c.split('=')[0]?.endsWith('session_token'));
  const token = decodeURIComponent(value?.split('=')[1] ?? '').split('.')[0] ?? '';
  const createdAt = new Date(Date.now() - minutes * 60_000);
  await t.app.orm.em
    .fork()
    .execute('update auth_sessions set created_at = ? where token = ?', [createdAt, token]);
  const key = `${t.app.keyPrefix}auth:${token}`;
  const cached = JSON.parse((await t.app.redis.get(key)) ?? 'null');
  if (!cached) return;
  cached.session.createdAt = createdAt;
  await t.app.redis.set(key, JSON.stringify(cached), 'KEEPTTL');
}

/** Every log line the app writes, at every level, until `stop()`. */
function captureLogs(app: App) {
  const lines: string[] = [];
  const log = app.log as unknown as Record<symbol, unknown> & { level: string };
  let owner: object | null = log;
  let sym: symbol | undefined;
  while (owner && !sym) {
    sym = Object.getOwnPropertySymbols(owner).find((s) => s.description === 'pino.stream');
    if (!sym) owner = Object.getPrototypeOf(owner);
  }
  if (!sym || !owner) throw new Error('no pino stream to capture');
  const stream = (owner as Record<symbol, unknown>)[sym];
  const level = log.level;
  (owner as Record<symbol, unknown>)[sym] = { write: (line: string) => void lines.push(line) };
  log.level = 'trace';
  return {
    lines,
    stop() {
      (owner as Record<symbol, unknown>)[sym as symbol] = stream;
      log.level = level;
    },
  };
}

describe('the profile gate', () => {
  let t: TestApp;
  let mia: { cookie: string };

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    headers = {},
    payload?: object,
  ) => t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const putPin = (pin: string, headers: object = mia) =>
    call('PUT', `/v1/accounts/${ACCOUNT}/pin`, headers, { pin });
  const newDevice = (headers: object = mia, profileIds = [first.id]) =>
    call('POST', `/v1/accounts/${ACCOUNT}/devices`, headers, { name: 'Tablet', profileIds });
  const newCode = (headers: object = mia, profileIds = [first.id]) =>
    call('POST', `/v1/accounts/${ACCOUNT}/devices/pairing-code`, headers, { profileIds });
  /** A device set up two ways: this device (a grant), or another one paired with a code. */
  const grant = async () =>
    (await newDevice()).json() as { secret: string; device: { id: string } };
  const paired = async () => {
    const { code } = (await newCode()).json();
    const res = await call('POST', '/v1/devices/pair', {}, { code, name: 'Hall tablet' });
    return res.json() as { secret: string; device: { id: string } };
  };
  const open = (headers: Record<string, string>, pin: string) =>
    call('POST', '/v1/device/gate', headers, { pin });
  const leave = (headers: Record<string, string>, pin: string) =>
    call('POST', '/v1/device/leave', headers, { pin });
  const whoami = (headers: Record<string, string>) => call('GET', '/v1/test/whoami', headers);

  beforeAll(async () => {
    t = await devicesApp({ pairing: { digits: 6, minutes: 10 }, gate });
    mia = { cookie: await signInMember(t) };
  });
  afterAll(async () => t?.close());

  it('keeps profile mode shut until the account has a PIN, which a member sets', async () => {
    expect((await call('GET', `/v1/accounts/${ACCOUNT}/pin`, mia)).json()).toEqual({ set: false });
    for (const res of [await newDevice(), await newCode()]) {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'pin_required' });
      expect(res.json().message).toBe('Set a PIN before you use profile mode.');
    }
    // The PIN comes before the profiles: even an unknown profile meets it first.
    const unknown = await newDevice(mia, [OTHER.profile]);
    expect(unknown.json().code).toBe('pin_required');
    // Another account's member learns nothing about this account's PIN.
    for (const res of [
      await newDevice(otherMember),
      await newCode(otherMember),
      await call('GET', `/v1/accounts/${ACCOUNT}/pin`, otherMember),
    ])
      expect(res.json().code).toBe('forbidden');

    expect((await putPin(PIN)).json()).toEqual({ ok: true });
    expect((await call('GET', `/v1/accounts/${ACCOUNT}/pin`, mia)).json()).toEqual({ set: true });
    expect((await newDevice()).statusCode).toBe(200);
    expect((await newCode()).statusCode).toBe(200);
  });

  it('takes a PIN of the product’s length only, from a member of the account', async () => {
    for (const pin of ['1234', '1234567']) {
      const res = await putPin(pin);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'pin_invalid', details: { digits: 6 } });
      expect(res.json().message).toBe('The PIN is 6 digits.');
    }
    expect((await putPin('12345a')).json().code).toBe('validation_failed');
    expect((await putPin(PIN, otherMember)).json().code).toBe('forbidden');
    const { secret } = await grant();
    for (const headers of [device(secret), device(secret, first.id)])
      expect((await putPin(PIN, headers)).json().code).toBe('forbidden');
    expect((await putPin(PIN, {})).statusCode).toBe(401);
    // None of these changed it.
    expect((await open(device(secret), PIN)).json()).toEqual({ ok: true });
  });

  it('needs a sign-in within the last 10 minutes to change the PIN', async () => {
    const recent = { cookie: await signInMember(t) };
    await backdate(t, recent.cookie, 9);
    expect((await putPin(PIN, recent)).statusCode).toBe(200);

    const stale = { cookie: await signInMember(t) };
    await backdate(t, stale.cookie, 11);
    const refused = await putPin('000000', stale);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'sign_in_again' });
    // A member made in code is no sign-in at all.
    const made = actAs(member);
    expect((await putPin('000000', made)).json().code).toBe('sign_in_again');
    // Still the old PIN.
    const { secret } = await grant();
    expect((await open(device(secret), PIN)).statusCode).toBe(200);
    // Signing in again is enough.
    expect((await putPin(PIN, { cookie: await signInMember(t) })).statusCode).toBe(200);
  });

  it('emails each member of the account that the PIN changed, in their language', async () => {
    const em = t.app.orm.em.fork();
    await em.execute("update users set locale = 'es' where id = ?", [MINIMAL.member.id]);
    // Someone invited to one part only (no account role) is not told about the account's PIN.
    const invited = uuidv7();
    em.create(User, {
      id: invited,
      name: 'Ivy Made-up',
      email: 'ivy@example.test',
      emailVerified: true,
    });
    em.create(AccountMember, {
      accountId: ACCOUNT,
      userId: invited,
      role: '',
      rights: [{ gives: 'builder', part: { type: 'project', id: uuidv7() } }],
    });
    await em.flush();
    try {
      await drainJobs(t.app); // the emails of the changes before this one
      t.app.outbox.length = 0;
      expect((await putPin(PIN)).statusCode).toBe(200);
      const [row] = await em.execute<{ kind: string; data: Record<string, unknown> }[]>(
        "select kind, data from notifications where status = 'queued'",
      );
      expect(row?.kind).toBe('devices.pin_changed');
      expect(Object.keys(row?.data ?? {}).sort()).toEqual(['changedAt', 'timeZone']);
      await drainJobs(t.app);
      expect(t.app.outbox).toHaveLength(1);
      const [mail] = t.app.outbox;
      expect(mail?.to).toBe(MINIMAL.member.email);
      expect(mail?.template).toBe('emails.pinChanged');
      expect(mail?.subject).toBe('Se cambió tu PIN de test');
      expect(mail?.html).toContain('lang="es"');
      expect(mail?.text).toContain('Si no lo cambiaste tú');
      expect(`${mail?.html}${mail?.text}`).not.toContain(PIN);
      // People › Messages names the kind, never its key.
      const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
      const log = await t.server.inject({
        method: 'GET',
        url: `/v1/admin/accounts/${ACCOUNT}/notifications`,
        headers: { ...owner, 'accept-language': 'en' },
      });
      expect(log.json().items[0]).toMatchObject({
        kind: 'devices.pin_changed',
        label: 'Profile PIN changed',
      });
    } finally {
      await em.execute("update users set locale = 'en' where id = ?", [MINIMAL.member.id]);
      await em.nativeDelete(AccountMember, { userId: invited });
      await em.nativeDelete(User, { id: invited });
    }
  });

  it('opens with the right PIN, signing nobody in, and only for a device', async () => {
    const { secret } = await grant();
    for (const headers of [device(secret), device(secret, first.id)]) {
      const res = await open(headers, PIN);
      expect(res.json()).toEqual({ ok: true });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect((await whoami(headers)).json().kind).not.toBe('member');
      expect((await call('GET', '/v1/me', headers)).statusCode).toBe(403);
    }
    expect((await open(mia as Record<string, string>, PIN)).json().code).toBe('forbidden');
    expect((await open({}, PIN)).statusCode).toBe(401);
    expect((await open(device('no-such-grant'), PIN)).json().code).toBe('device_unknown');
  });

  it('counts wrong PINs, and a right one starts the count again', async () => {
    const { secret } = await grant();
    const wrong = await open(device(secret), WRONG);
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toMatchObject({ code: 'pin_wrong', details: { triesLeft: 2 } });
    expect(wrong.json().message).toBe("That PIN isn't right. 2 tries left.");
    expect((await open(device(secret), WRONG)).json().details).toEqual({ triesLeft: 1 });
    expect((await open(device(secret), PIN)).statusCode).toBe(200);
    expect((await open(device(secret), WRONG)).json().details).toEqual({ triesLeft: 2 });
    expect((await open(device(secret), PIN)).statusCode).toBe(200);
  });

  it('locks for the product’s wait on every device of the account after its tries', async () => {
    const kitchen = await grant();
    const hall = await paired();
    expect((await open(device(kitchen.secret), WRONG)).json().details).toEqual({ triesLeft: 2 });
    // The count is the account's: another device carries on from it.
    expect((await open(device(hall.secret), WRONG)).json().details).toEqual({ triesLeft: 1 });
    const locking = await open(device(kitchen.secret, first.id), WRONG);
    expect(locking.statusCode).toBe(429);
    expect(locking.json()).toMatchObject({ code: 'gate_locked', details: { seconds: 30 } });
    expect(locking.json().message).toBe('Too many tries. Try again in 30 seconds.');

    // Shut everywhere, even to the right PIN, and leaving too; the device stays.
    const ttl = await t.app.redis.pttl(lockKey(t));
    expect(ttl).toBeGreaterThan(25_000);
    expect(ttl).toBeLessThanOrEqual(30_000);
    for (const res of [
      await open(device(hall.secret), PIN),
      await open(device(kitchen.secret), PIN),
      await leave(device(hall.secret), PIN),
    ]) {
      expect(res.json().code).toBe('gate_locked');
      expect(res.json().details.seconds).toBeGreaterThan(25);
      expect(res.json().details.seconds).toBeLessThanOrEqual(30);
    }
    expect((await whoami(device(hall.secret))).statusCode).toBe(200);
    // Trying while it is shut doesn't keep it shut longer.
    expect(await t.app.redis.pttl(lockKey(t))).toBeLessThanOrEqual(ttl);

    // Another account isn't shut out.
    const ctx = t.app.ctx();
    await t.app.orm.em
      .fork()
      .execute('insert into profile_gates (account_id, pin_hash) values (?, ?)', [
        OTHER.account,
        await hashPin(t.app, PIN),
      ]);
    const theirs = await createGrant(ctx, {
      accountId: OTHER.account,
      name: 'Theirs',
      profileIds: [OTHER.profile],
      createdBy: OTHER.member,
    });
    expect((await open(device(theirs.secret), PIN)).statusCode).toBe(200);

    // Once the wait is over, the right PIN opens it, with the tries counted afresh.
    await t.app.redis.pexpire(lockKey(t), 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await open(device(hall.secret), WRONG)).json().details).toEqual({ triesLeft: 2 });
    expect((await open(device(hall.secret), PIN)).statusCode).toBe(200);
  });

  it('counts tries sent at once, so none slip past the count', async () => {
    const one = await grant();
    const two = await paired();
    // How many PINs the server checks: each check reads the account's gate row.
    let checked = 0;
    t.app.orm.em.getEventManager().registerSubscriber({
      onLoad: ({ meta }) => {
        if (meta.className === 'ProfileGate') checked++;
      },
    });
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        open(device(i % 2 ? one.secret : two.secret), WRONG).then((r) => r.json().code),
      ),
    );
    expect(checked).toBe(gate.tries);
    expect(all.filter((c) => c === 'pin_wrong')).toHaveLength(gate.tries - 1);
    expect(all.filter((c) => c === 'gate_locked')).toHaveLength(10 - (gate.tries - 1));
    expect((await open(device(one.secret), PIN)).json().code).toBe('gate_locked');
    expect(checked).toBe(gate.tries);
    await t.app.redis.del(lockKey(t));
  });

  it('lets a member who signs in again set a new PIN, which ends a lockout', async () => {
    const { secret } = await grant();
    for (let i = 0; i < gate.tries; i++) await open(device(secret), WRONG);
    expect((await open(device(secret), PIN)).json().code).toBe('gate_locked');
    expect((await putPin('246802')).statusCode).toBe(200);
    expect((await open(device(secret), PIN)).json()).toMatchObject({ code: 'pin_wrong' });
    expect((await open(device(secret), '246802')).statusCode).toBe(200);
    expect((await putPin(PIN)).statusCode).toBe(200);
  });

  it('leaves through the gate: the PIN, then this device is removed', async () => {
    const kitchen = await grant();
    const hall = await paired();
    const wrong = await leave(device(kitchen.secret, first.id), WRONG);
    expect(wrong.json()).toMatchObject({ code: 'pin_wrong', details: { triesLeft: 2 } });
    expect((await whoami(device(kitchen.secret))).statusCode).toBe(200);
    expect((await leave(mia as Record<string, string>, PIN)).json().code).toBe('forbidden');

    expect((await leave(device(kitchen.secret, first.id), PIN)).json()).toEqual({ ok: true });
    for (const headers of [device(kitchen.secret), device(kitchen.secret, first.id)])
      expect((await whoami(headers)).json().code).toBe('device_unknown');
    const listed = (await call('GET', `/v1/accounts/${ACCOUNT}/devices`, mia)).json();
    const ids = listed.items.map((d: { id: string }) => d.id);
    expect(ids).not.toContain(kitchen.device.id);
    // Only this device: the other one stays.
    expect(ids).toContain(hall.device.id);
    expect((await whoami(device(hall.secret))).statusCode).toBe(200);
    expect((await leave(device(kitchen.secret), PIN)).json().code).toBe('device_unknown');
  });

  it('never keeps or logs the PIN in clear', async () => {
    const logs = captureLogs(t.app);
    try {
      await putPin(PIN);
      const { secret } = await grant();
      await open(device(secret), WRONG);
      await open(device(secret), PIN);
      await leave(device(secret), PIN);
      await drainJobs(t.app);
    } finally {
      logs.stop();
    }
    // The capture worked: each request left its line.
    expect(logs.lines.join('\n')).toContain('POST /v1/device/gate');
    expect(logs.lines.join('\n')).toContain('PUT /v1/accounts/');
    expect(logs.lines.some((line) => line.includes(PIN))).toBe(false);

    const em = t.app.orm.em.fork();
    const [row] = await em.execute<{ pin_hash: string }[]>(
      'select pin_hash from profile_gates where account_id = ?',
      [ACCOUNT],
    );
    const stored = row?.pin_hash ?? '';
    expect(stored).toMatch(/^[\w-]{22}:[\w-]{43}$/);
    expect(stored).not.toContain(PIN);
    expect(await pinMatches(t.app, PIN, stored)).toBe(true);
    expect(await pinMatches(t.app, WRONG, stored)).toBe(false);
    // Salted, and keyed with the server's secret: scrypt of the PIN alone isn't it.
    expect(await hashPin(t.app, PIN)).not.toBe(stored);
    const [salt = '', key = ''] = stored.split(':');
    expect(scryptSync(PIN, Buffer.from(salt, 'base64url'), 32).toString('base64url')).not.toBe(key);
    const dump = JSON.stringify(await em.execute('select * from notifications'));
    expect(dump).not.toContain(PIN);

    // Nowhere in Redis, whatever the kind of key.
    const { redis, keyPrefix } = t.app;
    const values: unknown[] = [];
    for (const k of await testRedisKeys(redis, `${keyPrefix}*`)) {
      const type = await redis.type(k);
      if (type === 'string') values.push(await redis.get(k));
      if (type === 'hash') values.push(await redis.hgetall(k));
      if (type === 'list') values.push(await redis.lrange(k, 0, -1));
      if (type === 'set') values.push(await redis.smembers(k));
      if (type === 'zset') values.push(await redis.zrange(k, '0', '-1'));
      values.push(k);
    }
    expect(values.length).toBeGreaterThan(0);
    expect(JSON.stringify(values)).not.toContain(PIN);
  });

  it('forgets the PIN with the account', async () => {
    const ctx = t.app.ctx();
    const em = t.app.orm.em.fork();
    await em.execute(
      'insert into profile_gates (account_id, pin_hash) values (?, ?) on conflict do nothing',
      [OTHER.account, await hashPin(t.app, PIN)],
    );
    const count = async () =>
      (await em.execute('select 1 from profile_gates where account_id = ?', [OTHER.account]))
        .length;
    expect(await count()).toBe(1);
    await deleteAccount(ctx, {
      accountId: OTHER.account,
      userIds: [OTHER.member],
      profileIds: [OTHER.profile],
      anonymousId: uuidv7(),
    });
    expect(await count()).toBe(0);
  });
});
