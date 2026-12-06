import { runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import identity from './manifest.ts';
import { passkeyHostFits, warnPasskeyHost } from './passkeys.ts';
import { MINIMAL } from './seeds.ts';
import { ADMIN, APP, passkeyFlows } from './test/passkey-flows.ts';
import { jar } from './testing.ts';

/** Members' passkeys (`signIn.members.passkeys`), through the real routes. */

const member = { ...MINIMAL.member, totpURI: '', backupCodes: [] as string[] };
const owner = { ...MINIMAL.owner, totpURI: '', backupCodes: [] as string[] };

async function seeded(signIn?: object): Promise<TestApp> {
  const t = await createTestApp({ modules: [identity, audit], product: { signIn } });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  return t;
}

describe("members' passkeys, off by default", () => {
  let t: TestApp;
  const f = passkeyFlows(() => t, APP);
  beforeAll(async () => {
    t = await seeded();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('refuses adding one, and one written anyway signs nobody in', async () => {
    const { cookies } = await f.signIn(member);
    const added = await f.addPasskey(cookies, 'Phone');
    expect(added.res.statusCode).toBe(403);
    expect(added.res.json().code).toBe('PASSKEYS_ARE_FOR_STAFF');
    const theirs = f.newKey();
    await t.app.orm.em.fork().execute(
      `insert into auth_passkeys (id, name, public_key, user_id, credential_id, counter, device_type, backed_up, created_at)
       values (gen_random_uuid(), 'Mine', ?, ?, ?, 0, 'singleDevice', false, now())`,
      [theirs.publicKey, member.id, theirs.id],
    );
    const refused = await f.passkeySignIn(theirs);
    // Not even checked against the app: the library refuses its origin.
    expect(refused.res.statusCode).toBe(400);
    expect(refused.cookies.sessionToken()).toBe('');
    expect((await f.get('/v1/me/sign-in', cookies)).json().passkeys).toEqual({
      policy: 'off',
      list: [
        { id: expect.any(String), name: 'Mine', createdAt: expect.any(String), lastUsedAt: null },
      ],
    });
  });
});

describe("members' passkeys, offered", () => {
  let t: TestApp;
  const f = passkeyFlows(() => t, APP);
  const console = passkeyFlows(() => t, ADMIN);
  beforeAll(async () => {
    t = await seeded({ members: { passkeys: 'offer' } });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('adds one only while signed in and confirmed on the device, and signs in with it', async () => {
    const nobody = await f.addPasskey(jar(), 'x');
    // Without a session the library has nobody to add it to; the list below stays one.
    expect([400, 401]).toContain(nobody.res.statusCode);

    const { cookies } = await f.signIn(member);
    const lazy = await f.addPasskey(cookies, 'No PIN', f.newKey({ verified: false }));
    expect(lazy.res.json().code).toBe('CONFIRM_ON_DEVICE');
    const { res, key } = await f.addPasskey(cookies, 'Phone');
    expect(res.statusCode).toBe(200);

    const signedIn = await f.passkeySignIn(key);
    expect(signedIn.res.statusCode).toBe(200);
    expect(signedIn.cookies.sessionToken()).not.toBe('');
    const mine = (await f.get('/v1/me/sign-in', signedIn.cookies)).json();
    expect(mine.passkeys.policy).toBe('offer');
    expect(mine.passkeys.list).toEqual([
      expect.objectContaining({ name: 'Phone', lastUsedAt: expect.any(String) }),
    ]);
    const forger = f.newKey({ id: key.id, signWith: f.newKey().privateKey });
    const forged = await f.passkeySignIn(forger);
    expect(forged.res.statusCode).toBeGreaterThanOrEqual(400);
    expect(forged.cookies.sessionToken()).toBe('');
  });

  it("is used in the app only, and staff keep the console's rules", async () => {
    const { cookies } = await console.signIn(member);
    expect((await console.addPasskey(cookies, 'At the console')).res.json().code).toBe(
      'WRONG_ORIGIN',
    );
    const atApp = await f.signIn(member);
    const key = f.newKey();
    await f.addPasskey(atApp.cookies, 'Laptop', key);
    const elsewhere = await console.passkeySignIn(
      console.newKey({ id: key.id, signWith: key.privateKey }),
    );
    expect(elsewhere.res.json().code).toBe('WRONG_ORIGIN');
    expect(elsewhere.cookies.sessionToken()).toBe('');

    // An operator still turns on two-step sign-in first, and never uses "Your sign-in" here.
    const staff = await f.signIn(owner);
    expect((await f.addPasskey(staff.cookies, 'Mine')).res.json().code).toBe('TWO_STEP_FIRST');
    expect((await f.get('/v1/me/sign-in', staff.cookies)).statusCode).toBe(403);
  });

  it("removes only one's own passkey, and a removed one signs nobody in", async () => {
    const other = await f.person('Rita');
    const rita = await f.signIn(other);
    const { res, key } = await f.addPasskey(rita.cookies, 'Rita’s phone');
    const ritas = res.json().id as string;
    const { cookies } = await f.signIn(member);
    expect((await f.del(`/v1/me/passkeys/${ritas}`, cookies)).statusCode).toBe(404);
    expect((await f.del(`/v1/me/passkeys/${ritas}`, rita.cookies)).statusCode).toBe(200);
    expect((await f.get('/v1/me/sign-in', rita.cookies)).json().passkeys.list).toEqual([]);
    expect((await f.passkeySignIn(key)).cookies.sessionToken()).toBe('');
    const audited = await t.app.orm.em.fork().execute(
      `select action, actor_kind, object_type, detail from audit_log
          where actor_id = ? and action like '%passkey%' order by at`,
      [other.id],
    );
    expect(audited).toEqual([
      {
        action: 'identity.add_passkey',
        actor_kind: 'member',
        object_type: 'member',
        detail: { passkey: 'Rita’s phone' },
      },
      {
        action: 'identity.remove_your_passkey',
        actor_kind: 'member',
        object_type: 'member',
        detail: { passkey: 'Rita’s phone' },
      },
    ]);
  });
});

describe("members' passkeys' host", () => {
  it("fits the console's host or one under it, and warns otherwise", async () => {
    const admin = new URL('https://admin.example.com');
    expect(passkeyHostFits(admin, new URL('https://admin.example.com'))).toBe(true);
    expect(passkeyHostFits(admin, new URL('https://app.admin.example.com'))).toBe(true);
    expect(passkeyHostFits(admin, new URL('https://app.example.com'))).toBe(false);
    expect(passkeyHostFits(admin, new URL('https://evil-admin.example.com'))).toBe(false);

    const t = await createTestApp({
      modules: [identity, audit],
      product: { signIn: { members: { passkeys: 'offer' } } },
      env: { APE_APP_URL: 'http://app.test:4302' },
    });
    const warn = vi.spyOn(t.app.log, 'warn');
    try {
      warnPasskeyHost(t.app);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("the app's host (app.test)"));
    } finally {
      await closeAuth(t.app);
      await t.close();
    }
  });
});
