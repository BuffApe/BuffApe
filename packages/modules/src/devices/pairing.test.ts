import type { TestApp } from '@buffcore/server/testing';
import { testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { PAIR_TRIES } from './pairing.ts';
import {
  device,
  devicesApp,
  OTHER,
  otherMember,
  setPin,
  signInMember,
  unconsented,
} from './testing.ts';

const ACCOUNT = MINIMAL.account.id;
const { first, second } = PROFILES;
/** The product's policy here: 8-digit codes that work for 10 minutes. */
const pairing = { digits: 8, minutes: 10 };

describe('pairing codes', () => {
  let t: TestApp;
  let mia: { cookie: string };
  let ip = 0;
  /** Each test pairs from its own address, so the per-IP limit is only met where it is tested. */
  let from = '';

  const makeCode = async (profileIds = [first.id], headers: object = mia) =>
    t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${ACCOUNT}/devices/pairing-code`,
      headers: headers as Record<string, string>,
      payload: { profileIds },
    });
  const code = async (profileIds?: string[]) => (await makeCode(profileIds)).json().code as string;
  const pair = (value: string, headers: Record<string, string> = {}, remoteAddress = from) =>
    t.server.inject({
      method: 'POST',
      url: '/v1/devices/pair',
      headers,
      remoteAddress,
      payload: { code: value, name: 'Living room tablet' },
    });

  beforeAll(async () => {
    t = await devicesApp({ pairing, gate: { digits: 4, tries: 3, waitSeconds: 30 } });
    mia = { cookie: await signInMember(t) };
    await setPin(t, mia.cookie, '2468'); // profile mode needs one first (gate.test.ts)
  });
  afterAll(async () => t?.close());
  beforeEach(() => {
    unconsented.clear();
    from = `192.0.2.${++ip}`;
  });

  it('makes random codes of the product’s length, working for its minutes', async () => {
    const res = await makeCode();
    const { code: value, expiresAt } = res.json();
    expect(value).toMatch(/^\d{8}$/);
    expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(9.9 * 60_000);
    expect(Date.parse(expiresAt) - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    const [key] = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}devices:code:*`);
    expect(await t.app.redis.ttl(key ?? '')).toBeGreaterThan(590);
    expect(await code()).not.toBe(value);
  });

  it('pairs a device with a code once, for the profiles the code names', async () => {
    const value = await code([first.id, second.id]);
    const res = await pair(value);
    expect(res.statusCode).toBe(200);
    const { secret, device: made } = res.json();
    expect(made).toMatchObject({ accountId: ACCOUNT, name: 'Living room tablet' });
    expect(made.profileIds).toEqual([first.id, second.id]);
    const me = await t.server.inject({ url: '/v1/device', headers: device(secret) });
    expect(me.json().profiles.map((p: { id: string }) => p.id)).toEqual([first.id, second.id]);
    const profile = await t.server.inject({ url: '/v1/me', headers: device(secret, first.id) });
    expect(profile.statusCode).toBe(403);

    const again = await pair(value);
    expect(again.statusCode).toBe(400);
    expect(again.json().code).toBe('pairing_code_invalid');
  });

  it('accepts a code typed with spaces or a dash', async () => {
    const value = await code();
    expect((await pair(`${value.slice(0, 4)} ${value.slice(4)}`)).statusCode).toBe(200);
    expect((await pair(' - ')).json().code).toBe('pairing_code_invalid');
  });

  it('refuses a code once its minutes are over', async () => {
    const value = await code();
    for (const key of await testRedisKeys(t.app.redis, `${t.app.keyPrefix}devices:code:*`))
      await t.app.redis.pexpire(key, 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await pair(value)).json().code).toBe('pairing_code_invalid');
  });

  it('keeps one live code per account: a new one replaces the last', async () => {
    const last = await code();
    const next = await code();
    expect((await pair(last)).json().code).toBe('pairing_code_invalid');
    expect((await pair(next)).statusCode).toBe(200);
  });

  it('stores codes only keyed with the server’s secret, never as typed', async () => {
    const value = await code();
    const keys = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`);
    expect(keys.some((k) => k.includes(value))).toBe(false);
    const values = await Promise.all(keys.map((k) => t.app.redis.get(k).catch(() => '')));
    expect(values.some((v) => v?.includes(value))).toBe(false);
  });

  it('limits the pair route per IP address', async () => {
    for (let i = 0; i < PAIR_TRIES; i++) expect((await pair('1')).statusCode).toBe(400);
    const limited = await pair('1');
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('rate_limited');
    // Even a good code waits; another address is not held up.
    const value = await code();
    expect((await pair(value)).statusCode).toBe(429);
    expect((await pair(value, {}, '198.51.100.1')).statusCode).toBe(200);
  });

  it('lets only the account’s members make codes, for its own profiles with their consents', async () => {
    expect((await makeCode([first.id], otherMember)).statusCode).toBe(403);
    expect((await makeCode([OTHER.profile])).statusCode).toBe(404);
    unconsented.add(second.id);
    expect((await makeCode([second.id])).json().code).toBe('consent_required');
    const value = await code([first.id]);
    const { secret } = (await pair(value)).json();
    expect((await makeCode([first.id], device(secret))).statusCode).toBe(403);
    expect((await makeCode([first.id], device(secret, first.id))).statusCode).toBe(403);
  });

  it('checks the profiles again when the code is used', async () => {
    const value = await code([first.id, second.id]);
    unconsented.add(second.id);
    const res = await pair(value);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({
      code: 'consent_required',
      details: { profileId: second.id },
    });
    unconsented.clear();
    expect((await pair(value)).json().code).toBe('pairing_code_invalid');
  });
});
