import { uuidv7 } from '@buffcore/db';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import { deviceRecipient } from '../notifications/index.ts';
import { Profile } from '../profiles/entities.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { createGrant } from './grants.ts';
import { device, devicesApp, setPin, signInMember } from './testing.ts';

const accountId = MINIMAL.account.id;
const legacyId = uuidv7();

describe('devices exclude account-bound legacy test profiles', () => {
  let t: TestApp;
  let member: { cookie: string };
  beforeAll(async () => {
    t = await devicesApp({
      pairing: { digits: 6, minutes: 10 },
      gate: { digits: 4, tries: 3, waitSeconds: 30 },
    });
    member = { cookie: await signInMember(t) };
    await setPin(t, member.cookie, '2468');
    const em = t.app.orm.em.fork();
    em.create(Profile, {
      id: legacyId,
      accountId,
      displayId: 'T-LEGACY',
      displayName: 'Legacy test',
      locale: 'es',
      settings: {},
      isTest: true,
    });
    await em.flush();
  });
  afterAll(async () => t?.close());

  it.each(['devices', 'devices/pairing-code'])(
    'refuses a test in a member’s new %s',
    async (path) => {
      const res = await t.server.inject({
        method: 'POST',
        url: `/v1/accounts/${accountId}/${path}`,
        headers: member,
        payload: { ...(path === 'devices' ? { name: 'Tablet' } : {}), profileIds: [legacyId] },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ code: 'not_found', details: { profileIds: [legacyId] } });
    },
  );

  const grant = (profileIds: string[]) =>
    createGrant(t.app.ctx(), {
      accountId,
      profileIds,
      name: 'Old grant',
      createdBy: MINIMAL.member.id,
    });

  it('refuses adding a test to an existing device', async () => {
    const made = await grant([PROFILES.first.id]);
    const res = await t.server.inject({
      method: 'PATCH',
      url: `/v1/devices/${made.device.id}`,
      headers: member,
      payload: { profileIds: [legacyId] },
    });
    expect(res.statusCode).toBe(404);
    const listed = await t.server.inject({
      url: `/v1/accounts/${accountId}/devices`,
      headers: member,
    });
    expect(
      listed.json().items.find((d: { id: string }) => d.id === made.device.id).profileIds,
    ).toEqual([PROFILES.first.id]);
  });

  it('omits a test from an old grant’s profile picker', async () => {
    const made = await grant([PROFILES.first.id, legacyId]);
    const res = await t.server.inject({ url: '/v1/device', headers: device(made.secret) });
    expect(res.statusCode).toBe(200);
    expect(res.json().profiles.map((p: { id: string }) => p.id)).toEqual([PROFILES.first.id]);
  });

  it('omits a test from the member’s device list', async () => {
    const made = await grant([PROFILES.first.id, legacyId]);
    const res = await t.server.inject({
      url: `/v1/accounts/${accountId}/devices`,
      headers: member,
    });
    expect(res.statusCode).toBe(200);
    expect(
      res.json().items.find((d: { id: string }) => d.id === made.device.id).profileIds,
    ).toEqual([PROFILES.first.id]);
  });

  it('omits a test from a renamed device’s response', async () => {
    const made = await grant([PROFILES.first.id, legacyId]);
    const res = await t.server.inject({
      method: 'PATCH',
      url: `/v1/devices/${made.device.id}`,
      headers: member,
      payload: { name: 'Renamed tablet' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Renamed tablet', profileIds: [PROFILES.first.id] });
  });

  it('refuses acting as a test even when an old grant names it', async () => {
    const made = await grant([legacyId]);
    const res = await t.server.inject({
      url: '/v1/test/whoami',
      headers: device(made.secret, legacyId),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('profile_not_on_device');
  });

  it('does not read a test as an old device grant’s notification recipient', async () => {
    const made = await grant([legacyId]);
    expect(
      await deviceRecipient.call(t.app, t.app.ctx(), {
        deviceId: made.device.id,
        profileId: legacyId,
      }),
    ).toEqual({
      accountId,
      profileLocale: null,
    });
  });
});
