import { PASSWORD_TRIES } from '@buffcore/contracts/identity';
import { migrateDown, migrateUp, runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { hostOnly } from './new-device.ts';
import { identityPrivacy } from './privacy.ts';
import { MINIMAL } from './seeds.ts';
import { deviceFlows } from './test/device-flows.ts';
import { APP, passkeyFlows } from './test/passkey-flows.ts';
import { answerOf, jar, totp } from './testing.ts';

/** A member's new device is confirmed once (`signIn.newDevice: 'confirm'`), through the real routes. */

type Answer = (...args: unknown[]) => Promise<{ json?: Record<string, unknown> }>;

const owner = { ...MINIMAL.owner, totpURI: '', backupCodes: [] as string[] };

async function seeded(signIn?: object): Promise<TestApp> {
  const t = await createTestApp({ modules: [identity, audit], product: { signIn } });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  return t;
}

describe('a new device, confirmed', () => {
  let t: TestApp;
  const f = passkeyFlows(() => t, APP);
  const d = deviceFlows(() => t, f);
  beforeAll(async () => {
    t = await seeded({
      newDevice: 'confirm',
      methods: ['password', 'email-code'],
      members: { passkeys: 'offer' },
    });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('gives no session to a password from an unknown device until its code confirms it', async () => {
    const ana = await f.person('Ana');
    const browser = jar();
    const asked = await d.password(ana, browser);
    expect(asked.res.statusCode).toBe(403);
    expect(asked.res.json()).toMatchObject({
      code: 'confirm_device',
      details: { ways: ['email-code', 'passkey'], minutes: 10 },
    });
    expect(browser.sessionToken()).toBe('');
    expect(browser.header()).toBe('');
    expect((await f.get('/v1/me/sign-in', browser)).statusCode).toBe(401);

    const wrong = await d.confirm(asked.token, '000000', browser);
    expect(wrong.res.json().code).toBe('INVALID_OTP');
    expect(browser.sessionToken()).toBe('');

    const code = await d.code(ana.email);
    const right = await d.confirm(asked.token, code, browser);
    expect(right.res.statusCode).toBe(200);
    expect(browser.sessionToken()).not.toBe('');
    const mine = (await f.get('/v1/me/sign-in', browser)).json();
    expect(mine.devices).toEqual({
      policy: 'confirm',
      list: [
        {
          id: expect.any(String),
          browser: null,
          system: null,
          firstSeenAt: expect.any(String),
          lastSeenAt: expect.any(String),
        },
      ],
    });
    // Its session is bound to the device.
    expect(await d.sessionDevices(ana.id)).toEqual([mine.devices.list[0].id]);

    // Used once: the same code again, in this browser or another, is a wrong code.
    expect((await d.confirm(asked.token, code, browser)).res.json().code).toBe('INVALID_OTP');
    expect((await d.confirm(asked.token, code, jar())).res.json().code).toBe('INVALID_OTP');

    // The known device signs in with the password alone, and nothing is emailed.
    const mails = d.mails(ana.email).length;
    const again = await d.password(ana, d.deviceOnly(browser));
    expect(again.res.statusCode).toBe(200);
    expect(d.mails(ana.email)).toHaveLength(mails);
  });

  it('refuses an expired code, and one that ran out of tries', async () => {
    const bea = await f.person('Bea');
    const late = await d.password(bea, jar());
    const code = await d.code(bea.email);
    await d.expire(late.token);
    expect((await d.confirm(late.token, code)).res.json().code).toBe('INVALID_OTP');

    const tired = await d.password(bea, jar());
    const fresh = await d.code(bea.email);
    for (const wrong of ['111111', '222222', '333333']) await d.confirm(tired.token, wrong);
    const after = await d.confirm(tired.token, fresh);
    expect([400, 429]).toContain(after.res.statusCode);
    expect(after.cookies.sessionToken()).toBe('');
  });

  it('counts wrong, expired and used codes toward the pause, which holds the step too', async () => {
    const cy = await f.person('Cy');
    const first = await d.password(cy, jar());
    const code = await d.code(cy.email);
    expect((await d.confirm(first.token, code)).res.statusCode).toBe(200);
    // 1: used again. 2: expired. 3 and on: wrong.
    expect((await d.confirm(first.token, code)).res.json().code).toBe('INVALID_OTP');
    const late = await d.password(cy, jar());
    await d.expire(late.token);
    expect((await d.confirm(late.token, await d.code(cy.email))).res.json().code).toBe(
      'INVALID_OTP',
    );
    const asked = await d.password(cy, jar());
    const right = await d.code(cy.email);
    let last = await d.confirm(asked.token, '000000');
    for (let i = 3; i < PASSWORD_TRIES; i++) {
      expect(last.res.json().code).toBe('INVALID_OTP');
      const next = await d.password(cy, jar());
      last = await d.confirm(next.token, '000000');
    }
    expect(last.res.statusCode).toBe(429);
    expect(last.res.json().code).toBe('PASSWORD_LOCKED');
    // Paused: the right code waits, and so does the right password.
    expect((await d.confirm(asked.token, right)).res.json().code).toBe('PASSWORD_LOCKED');
    expect((await d.password(cy, jar())).res.json().code).toBe('PASSWORD_LOCKED');
  });

  it("doesn't count a forged cookie, another member's, or a cookie without the password", async () => {
    const dee = await f.person('Dee');
    const eve = await f.person('Eve');
    const evesBrowser = await d.confirmed(eve);
    const deesBrowser = await d.confirmed(dee);

    const forged = jar();
    forged.take(`${d.cookieName(deesBrowser)}=${'A'.repeat(43)}; Path=/`);
    expect((await d.password(dee, forged)).res.json().code).toBe('confirm_device');
    expect((await d.password(dee, d.deviceOnly(evesBrowser))).res.json().code).toBe(
      'confirm_device',
    );

    // A known device with a wrong password answers as any wrong password does.
    const wrong = { ...dee, password: 'not-the-password' };
    const withDevice = await d.password(wrong, d.deviceOnly(deesBrowser));
    const without = await d.password(wrong, jar());
    expect(withDevice.res.json().code).toBe('INVALID_EMAIL_OR_PASSWORD');
    expect(answerOf(withDevice.res)).toEqual(answerOf(without.res));
    expect(withDevice.cookies.sessionToken()).toBe('');
  });

  it('lets an emailed code and a passkey sign-in confirm their own device', async () => {
    const fay = await f.person('Fay');
    const byCode = await d.codeSignIn(fay.email);
    expect(byCode.cookies.sessionToken()).not.toBe('');
    expect((await d.password(fay, d.deviceOnly(byCode.cookies))).res.statusCode).toBe(200);

    // A passkey added from a confirmed sign-in, then used in a new browser.
    const { key } = await f.addPasskey(byCode.cookies, 'Phone');
    const viaPasskey = await f.passkeySignIn(key);
    expect(viaPasskey.res.statusCode).toBe(200);
    const known = await d.password(fay, d.deviceOnly(viaPasskey.cookies));
    expect(known.res.statusCode).toBe(200);
    expect(await d.listed(viaPasskey.cookies)).toBe(2);
  });

  it('counts wrong sign-in codes toward the pause', async () => {
    const lou = await f.person('Lou');
    await f.post('/v1/auth/email-otp/send-verification-otp', { email: lou.email, type: 'sign-in' });
    for (let i = 0; i < PASSWORD_TRIES; i++) {
      const wrong = await f.post('/v1/auth/sign-in/email-otp', { email: lou.email, otp: '000000' });
      expect(wrong.json().code).toBe('INVALID_OTP');
    }
    expect((await d.password(lou)).res.json().code).toBe('PASSWORD_LOCKED');
  });

  it('asks again for a removed device, and signs it out', async () => {
    const gus = await f.person('Gus');
    const laptop = await d.confirmed(gus);
    const phone = await d.confirmed(gus);
    const list = (await f.get('/v1/me/sign-in', phone)).json().devices.list as { id: string }[];
    expect(list).toHaveLength(2);
    const laptopId = (await d.sessionDevices(gus.id, laptop))[0] as string;

    // Another member can't remove it.
    const other = await d.confirmed(await f.person('Hal'));
    expect((await f.del(`/v1/me/sign-in-devices/${laptopId}`, other)).statusCode).toBe(404);

    expect((await f.del(`/v1/me/sign-in-devices/${laptopId}`, phone)).statusCode).toBe(200);
    expect((await f.get('/v1/me/sign-in', laptop)).statusCode).toBe(401);
    expect((await f.get('/v1/me/sign-in', phone)).statusCode).toBe(200);
    expect((await d.password(gus, d.deviceOnly(laptop))).res.json().code).toBe('confirm_device');
  });

  it('asks a member with two-step sign-in once both steps are right', async () => {
    const ivy = await f.person('Ivy');
    const signedIn = await d.confirmed(ivy);
    await f.turnOnTwoStep(ivy, signedIn);
    // A new browser: the password, then the two-step code, then the device.
    const res = await f.signIn(ivy);
    expect(res.res.json().code).toBe('confirm_device');
    expect(res.cookies.sessionToken()).toBe('');
    // The browser it was turned on in is known: both steps, no confirmation.
    const known = d.deviceOnly(signedIn);
    const first = await f.post(
      '/v1/auth/sign-in/email',
      { email: ivy.email, password: ivy.password },
      known,
    );
    expect(first.json().twoFactorRedirect).toBe(true);
  });

  it('binds a two-step trusted sign-in to its device, so removing the device ends it', async () => {
    const max = await f.person('Max');
    const browser = await d.confirmed(max);
    await f.turnOnTwoStep(max, browser);
    const first = await d.password(max, d.signedOut(browser));
    expect(first.res.json().twoFactorRedirect).toBe(true);
    const trusted = await f.post(
      '/v1/auth/two-factor/verify-totp',
      { code: totp(max.totpURI, Date.now() + 30_000), trustDevice: true },
      first.cookies,
    );
    expect(trusted.statusCode).toBe(200);
    // Signed out, the trusted browser skips the two-step code.
    const back = d.signedOut(first.cookies);
    const again = await d.password(max, back);
    expect(again.res.statusCode).toBe(200);
    expect(again.res.json().twoFactorRedirect ?? false).toBe(false);
    const [device] = await d.sessionDevices(max.id, back);
    expect(device).toEqual(expect.any(String));
    expect((await f.del(`/v1/me/sign-in-devices/${device}`, back)).statusCode).toBe(200);
    expect((await f.get('/v1/me/sign-in', back)).statusCode).toBe(401);
  });

  it("never makes a planted device ID, another member's, the member's own", async () => {
    const mallory = await f.person('Mallory');
    const malloryBrowser = await d.confirmed(mallory);
    const planted = d.deviceIdOf(malloryBrowser);
    expect(planted).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const plant = () => {
      const browser = jar();
      browser.take(`${d.cookieName(malloryBrowser)}=${planted}; Path=/`);
      return browser;
    };
    const nia = await f.person('Nia');
    // Nia confirms in a browser holding Mallory's ID, by code after her password, or by code.
    const byPassword = plant();
    const asked = await d.password(nia, byPassword);
    expect((await d.confirm(asked.token, await d.code(nia.email), byPassword)).res.statusCode).toBe(
      200,
    );
    expect(d.deviceIdOf(byPassword)).not.toBe(planted);
    const byCode = plant();
    expect((await d.codeSignIn(nia.email, byCode)).res.statusCode).toBe(200);
    expect(d.deviceIdOf(byCode)).not.toBe(planted);
    // Mallory, with her ID and Nia's password, is still asked.
    const tried = await d.password(nia, d.deviceOnly(malloryBrowser));
    expect(tried.res.json().code).toBe('confirm_device');
    expect(tried.cookies.sessionToken()).toBe('');
  });

  it('emails at most five new-device codes an hour, and answers alike past them', async () => {
    const oz = await f.person('Oz');
    const answers: { statusCode: number; json: () => { code: string; details: object } }[] = [];
    for (let i = 0; i < 6; i++) answers.push((await d.password(oz)).res);
    await vi.waitFor(() => expect(d.mails(oz.email)).toHaveLength(5), { timeout: 10_000 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(d.mails(oz.email)).toHaveLength(5);
    const shape = (i: number) => {
      const res = answers[i] as (typeof answers)[number];
      return {
        status: res.statusCode,
        code: res.json().code,
        ways: (res.json().details as { ways: string[] }).ways,
      };
    };
    expect(shape(5)).toEqual(shape(0));
  });

  it('asks a disabled operator, who signs in as a member, like any member', async () => {
    const pat = await f.person('Pat', ['support']);
    await t.app.orm.em
      .fork()
      .execute("update operators set status = 'disabled' where user_id = ?", [pat.id]);
    const asked = await d.password(pat);
    expect(asked.res.json().code).toBe('confirm_device');
    expect((await d.confirm(asked.token, await d.code(pat.email))).res.statusCode).toBe(200);
  });

  it("keeps a sign-in's rememberMe: false through the confirmation", async () => {
    const quinn = await f.person('Quinn');
    const sessionCookie = (res: { headers: Record<string, unknown> }) =>
      [res.headers['set-cookie'] ?? []]
        .flat()
        .map(String)
        .find((c) => c.includes('session_token=')) ?? '';
    const short = await d.password(quinn, jar(), { rememberMe: false });
    const brief = await d.confirm(short.token, await d.code(quinn.email));
    expect(brief.res.statusCode).toBe(200);
    expect(sessionCookie(brief.res)).not.toMatch(/Max-Age|Expires/i);
    const long = await d.password(quinn);
    const kept = await d.confirm(long.token, await d.code(quinn.email));
    expect(sessionCookie(kept.res)).toMatch(/Max-Age/i);
  });

  it('keeps a phone device in its own header, never a cookie', async () => {
    const jo = await f.person('Jo');
    const asked = await d.phone(
      '/v1/auth/sign-in/email',
      { email: jo.email, password: jo.password },
      'new',
    );
    expect(asked.statusCode).toBe(403);
    const token = asked.json().details.token as string;
    const confirmed = await d.phone(
      '/v1/auth/sign-in/confirm-device',
      { token, code: await d.code(jo.email) },
      'new',
    );
    expect(confirmed.statusCode).toBe(200);
    const device = confirmed.headers['x-ape-sign-in-device'] as string;
    expect(device).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(String(confirmed.headers['set-cookie'] ?? '')).not.toContain('sign_in_device');
    expect(confirmed.headers['set-auth-token']).toBeTruthy();
    const again = await d.phone(
      '/v1/auth/sign-in/email',
      { email: jo.email, password: jo.password },
      device,
    );
    expect(again.statusCode).toBe(200);
  });

  it('lists known devices in the export, and deletion removes them', async () => {
    const member = { ...MINIMAL.member, totpURI: '', backupCodes: [] as string[] };
    await d.confirmed(member);
    const answer = (to: string) =>
      (identityPrivacy.find((c) => c.to === to) as unknown as { answer: Answer }).answer;
    const account = { accountId: MINIMAL.account.id, userIds: [member.id] };
    const exported = await answer('privacy.onExportAccount')(t.app.ctx(), account);
    const devices = exported.json?.['identity/devices.json'] as Record<string, unknown>[];
    expect(devices).toEqual([
      {
        userId: member.id,
        browser: null,
        system: null,
        firstSeenAt: expect.anything(),
        lastSeenAt: expect.anything(),
      },
    ]);
    await answer('privacy.onDeleteAccount')(t.app.ctx(), { ...account, anonymousId: 'gone' });
    const left = await t.app.orm.em
      .fork()
      .execute('select 1 from sign_in_devices where user_id = ?', [member.id]);
    expect(left).toHaveLength(0);
  });

  it('leaves operators as they are', async () => {
    const staff = await f.signIn(owner);
    expect(staff.res.statusCode).toBe(200);
    expect(staff.res.json().twoFactorRedirect ?? false).toBe(false);
    expect(staff.cookies.sessionToken()).not.toBe('');
    expect(staff.cookies.header()).not.toContain('sign_in_device');
  });
});

describe("a new device with 'off'", () => {
  let t: TestApp;
  const f = passkeyFlows(() => t, APP);
  const d = deviceFlows(() => t, f);
  beforeAll(async () => {
    t = await seeded();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('signs in with the password alone, keeps no device, and has no confirmation step', async () => {
    const kim = await f.person('Kim');
    const browser = jar();
    const res = await d.password(kim, browser);
    expect(res.res.statusCode).toBe(200);
    expect(browser.header()).not.toContain('sign_in_device');
    expect((await f.get('/v1/me/sign-in', browser)).json().devices).toEqual({
      policy: 'off',
      list: [],
    });
    const step = await d.confirm('anything', '123456');
    expect(step.res.statusCode).toBe(404);
  });

  it('round-trips its migration, which only adds', async () => {
    const only = await createTestApp({ modules: [identity] });
    const em = only.app.orm.em.fork();
    const shape = () =>
      em.execute(
        `select table_name, column_name from information_schema.columns
          where table_name = 'sign_in_devices' or column_name = 'device_id' order by 1, 2`,
      );
    const before = await shape();
    expect(before).toHaveLength(8);
    const sets = only.app.migrationSets();
    expect(await migrateDown(em, sets)).toBe('identity/0009-sign-in-devices');
    expect(await shape()).toEqual([]);
    expect(await migrateUp(em, sets)).toEqual(['identity/0009-sign-in-devices']);
    expect(await shape()).toEqual(before);
    await closeAuth(only.app);
    await only.close();
  });
});

describe('the device cookie', () => {
  it('is __Host- where it is secure: no Domain, path /', () => {
    const attributes = { httpOnly: true, secure: true, sameSite: 'strict' as const, path: '/v1' };
    expect(
      hostOnly({
        name: '__Secure-Shop.sign_in_device',
        attributes: { ...attributes, domain: 'x.test' },
      }),
    ).toEqual({ name: '__Host-Shop.sign_in_device', attributes: { ...attributes, path: '/' } });
    const plain = { name: 'Shop.sign_in_device', attributes: { ...attributes, secure: false } };
    expect(hostOnly(plain)).toBe(plain);
  });
});
