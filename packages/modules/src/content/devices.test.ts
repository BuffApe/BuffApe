import { defineModule } from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { device, devicesApp, owner, setPin, signInMember } from '../devices/testing.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { Profile } from '../profiles/entities.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { contentKinds } from './kinds.ts';

/** Test-only: a module that declares the `tip` kind. */
const tips = defineModule({
  key: 'tips',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({ tip: { schema: z.object({ text: z.string().min(1).max(80) }) } }),
  ],
});

type Headers = Record<string, string>;
const { first, second } = PROFILES;

describe('content on a device in profile mode', () => {
  let t: TestApp;
  /** The grant of a device that may act as the first profile only. */
  let secret: string;

  type Method = 'GET' | 'POST' | 'PUT';
  const call = (method: Method, url: string, headers: Headers, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  /** An Owner call to the content admin that must succeed; returns its JSON. */
  const admin = async (method: Method, url: string, payload?: object) => {
    const res = await call(method, `/v1/admin/content${url}`, owner, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const read = (key: string, headers: Headers) => call('GET', `/v1/content/tip/${key}`, headers);
  const newItem = (key: string, text: string, locale = 'en') =>
    admin('POST', '/items', { kind: 'tip', key, locale, content: { text } });
  const inSet = async (versionIds: string[]) => {
    const set = await admin('POST', '/sets', { kind: 'tips', title: 'Tips' });
    for (const versionId of versionIds)
      await admin('POST', `/sets/${set.id}/versions`, { versionId });
    return set as { id: string };
  };
  const publish = async (versionIds: string[]) => {
    const set = await inSet(versionIds);
    await admin('POST', `/sets/${set.id}/submit`);
    await admin('POST', `/sets/${set.id}/publish`);
  };
  /** The profile on the device, asking in English: its own language wins. */
  const child = () => ({ ...device(secret, first.id), 'accept-language': 'en' });

  beforeAll(async () => {
    t = await devicesApp(
      { pairing: { digits: 6, minutes: 10 }, gate: { digits: 4, tries: 3, waitSeconds: 30 } },
      [tips],
    );
    const cookie = await signInMember(t);
    await setPin(t, cookie, '2468'); // profile mode needs one first (devices/gate.test.ts)
    const url = `/v1/accounts/${MINIMAL.account.id}/devices`;
    const res = await call('POST', url, { cookie }, { name: 'Tablet', profileIds: [first.id] });
    expect(res.statusCode, res.body).toBe(200);
    secret = res.json().secret;
    await t.app.orm.em.fork().nativeUpdate(Profile, { id: first.id }, { locale: 'es' });
  });
  afterAll(async () => t?.close());

  it('gives a profile on the device the published content in its language', async () => {
    const en = await newItem('lesson', 'Count to ten');
    await publish([en.draftVersionId]);
    const es = await admin('POST', `/items/${en.id}/variants`, { locale: 'es' });
    await admin('PUT', `/items/${es.id}/draft`, { content: { text: 'Cuenta hasta diez' } });
    await publish([es.draftVersionId]);

    const res = await read('lesson', child());
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      kind: 'tip',
      key: 'lesson',
      locale: 'es',
      versionNo: 1,
      content: { text: 'Cuenta hasta diez' },
    });
    // Before a profile is picked, the device reads in the language it asks for.
    const picker = await read('lesson', { ...device(secret), 'accept-language': 'en' });
    expect(picker.json()).toMatchObject({ locale: 'en', content: { text: 'Count to ten' } });
    expect((await read('nothing-here', child())).statusCode).toBe(404);
  });

  it("never gives a device a set's drafts: only a preview reads them", async () => {
    const item = await newItem('drafted', 'Live');
    await publish([item.draftVersionId]);
    const draft = await admin('PUT', `/items/${item.id}/draft`, { content: { text: 'Draft' } });
    const fresh = await newItem('drafted-new', 'Brand new');
    const set = await inSet([draft.id, fresh.draftVersionId]);
    const minted = await call('POST', '/v1/admin/preview-tokens', owner, { setId: set.id });
    const preview = { 'x-ape-preview': minted.json().token as string };
    expect((await read('drafted', preview)).json().content).toEqual({ text: 'Draft' });

    expect((await read('drafted', child())).json()).toMatchObject({
      versionNo: 1,
      content: { text: 'Live' },
    });
    expect((await read('drafted-new', child())).statusCode).toBe(404);
  });

  it('refuses a request no grant stands behind, and keeps the content admin closed', async () => {
    const unknown = await read('lesson', device('not-a-grant', first.id));
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json().code).toBe('device_unknown');
    const notOnDevice = await read('lesson', device(secret, second.id));
    expect(notOnDevice.statusCode).toBe(403);
    expect(notOnDevice.json().code).toBe('profile_not_on_device');
    expect((await read('lesson', {})).statusCode).toBe(401);

    for (const [method, url] of [
      ['GET', '/v1/admin/content/items'],
      ['GET', '/v1/admin/content/sets'],
      ['POST', '/v1/admin/preview-tokens'],
    ] as const) {
      const res = await call(method, url, child(), method === 'POST' ? {} : undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });
});
