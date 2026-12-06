// HS1: who can't use the host's path (docs/plans/hs1-table.md): another person, an ordinary
// machine key, the Owner through it, the host anywhere else; and a product without hostSettings
// has none of it. Made-up keys and values only.
import { createHash } from 'node:crypto';
import { coreEnvSchema, defineProduct, ProductConfigError } from '@buffcore/config';
import { HOST_KEY_HEADER, HOST_KIND } from '@buffcore/contracts/services';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { actAs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createKey } from '../connect/api-keys.ts';
import { createMachineKey, MACHINE_KEY_HEADER } from '../connect/index.ts';
import { actorKinds } from '../identity/index.ts';
import { InboxItem } from '../inbox/entities.ts';
import { buffcoreModules } from '../index.ts';
import { OpsService } from '../ops/entities.ts';
import { MINIMAL, member, owner } from '../testing.ts';
import { HOST_KEY, hostApp, REF, SMTP, supporter } from './test/host-app.ts';

describe("who the host's path refuses", () => {
  let h: Awaited<ReturnType<typeof hostApp>>;
  const nothingHeld = async () =>
    expect(await h.t.app.orm.em.fork().find(InboxItem, {})).toEqual([]);

  beforeAll(async () => {
    h = await hostApp();
  });
  afterAll(async () => {
    await h?.t.close();
  });

  it('refuses the Owner, another role and a member on the host routes', async () => {
    for (const who of [owner, supporter, member]) {
      expect((await h.read(actAs(who))).statusCode).toBe(403);
      expect((await h.propose({ host: 'mail.x.test' }, actAs(who))).statusCode).toBe(403);
    }
    await nothingHeld();
  });

  it('refuses ordinary machine keys: an API key with the Owner role and an account machine key', async () => {
    const api = await createKey(h.t.app.ctx({ actor: owner }), {
      kind: 'api',
      name: 'Made-up key',
      roles: ['owner'],
      expiresInDays: 30,
    });
    const machine = await createMachineKey(h.t.app.ctx({ actor: member }), {
      part: { type: 'account', id: MINIMAL.account.id },
      name: 'Made-up machine',
      expiresInDays: 30,
    });
    const keys: Record<string, string>[] = [
      { 'x-api-key': api.secret },
      { [MACHINE_KEY_HEADER]: machine.secret },
    ];
    for (const headers of keys) {
      expect((await h.read(headers)).statusCode).toBe(403);
      expect((await h.propose({ host: 'mail.x.test' }, headers)).statusCode).toBe(403);
      // And they stay refused on the owner-only routes.
      expect((await h.admin('GET', '', undefined, headers)).statusCode).toBe(403);
    }
    await nothingHeld();
  });

  it('keeps the host off owner-only routes, and refuses a wrong or missing key', async () => {
    expect((await h.admin('GET', '', undefined, h.host)).statusCode).toBe(403);
    expect((await h.admin('PATCH', '/smtp', { host: 'x' }, h.host)).statusCode).toBe(403);
    expect((await h.admin('PATCH', '/smtp', { password: REF }, h.host)).statusCode).toBe(403);
    const wrong = { [HOST_KEY_HEADER]: `${HOST_KEY}x` };
    expect((await h.read(wrong)).json().code).toBe('host_key_invalid');
    expect((await h.read({})).statusCode).toBe(401);
    // A key under 32 characters is refused even when its hash is the one in force.
    const env = h.t.app.env as { APE_HOST_KEY_SHA256?: string };
    const hash = env.APE_HOST_KEY_SHA256;
    const short = 'made-up-short-key';
    env.APE_HOST_KEY_SHA256 = createHash('sha256').update(short).digest('hex');
    try {
      expect((await h.read({ [HOST_KEY_HEADER]: short })).statusCode).toBe(401);
    } finally {
      env.APE_HOST_KEY_SHA256 = hash;
    }
    expect(await h.t.app.orm.em.fork().findOne(OpsService, { key: 'smtp' })).toBeNull();
  });
});

describe('a product without hostSettings', () => {
  it('has no host routes, kind or key, whatever the request sends', async () => {
    const h = await hostApp(null);
    try {
      expect(h.t.app.modules.map((m) => m.key)).not.toContain('host');
      expect(actorKinds.entries(h.t.app).has(HOST_KIND)).toBe(false);
      expect((await h.read()).statusCode).toBe(404);
      expect((await h.propose({ host: 'mail.x.test' })).statusCode).toBe(404);
      // The header signs nobody in: the owner-only route sees no one.
      expect((await h.admin('GET', '', undefined, h.host)).statusCode).toBe(401);
    } finally {
      await h.t.close();
    }
  });

  it('refuses a host list that needs automation, or names a field twice', () => {
    const base = {
      name: 'test',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web' as const],
      locales: ['en'],
    };
    expect(() => defineProduct({ ...base, features: [], hostSettings: SMTP })).toThrow(
      ProductConfigError,
    );
    expect(() =>
      defineProduct({
        ...base,
        features: ['ai', 'automation'],
        hostSettings: { service: 'smtp', fields: ['host', 'host'] },
      }),
    ).toThrow(/twice/);
    expect(() =>
      defineProduct({ ...base, features: ['ai', 'automation'], hostSettings: SMTP }),
    ).not.toThrow();
  });

  it('refuses the hash of an empty key in the settings', () => {
    const env = {
      DATABASE_URL: 'postgres://made-up@localhost/test',
      REDIS_URL: 'redis://localhost:6379',
      APE_AUTH_SECRET: 'made-up-test-only-secret-0123456789abcdef',
      APE_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    };
    const empty = createHash('sha256').update('').digest('hex');
    expect(coreEnvSchema.safeParse({ ...env, APE_HOST_KEY_SHA256: empty }).success).toBe(false);
    expect(coreEnvSchema.safeParse({ ...env, APE_HOST_KEY_SHA256: 'f'.repeat(64) }).success).toBe(
      true,
    );
  });

  it("refuses to start with a field its service doesn't have", async () => {
    await expect(hostApp({ service: 'smtp', fields: ['host', 'nonsense'] })).rejects.toThrow(
      /nonsense/,
    );
    await expect(hostApp({ service: 'nowhere', fields: ['host'] })).rejects.toThrow(/nowhere/);
  });
});

// `buffcoreModules` composes the package only for a product that asks for it.
it('composes the host package only with hostSettings', () => {
  const ai = { classes: {}, profiles: {} };
  const automation = { classes: {} };
  const product = (hostSettings?: typeof SMTP) =>
    defineProduct({
      name: 'test',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en'],
      features: ['ai', 'automation'],
      ...(hostSettings ? { hostSettings } : {}),
    });
  const keys = (p: ReturnType<typeof product>) =>
    buffcoreModules(p, { ai, automation } as never).map((m) => m.key);
  expect(keys(product())).not.toContain('host');
  expect(keys(product(SMTP))).toContain('host');
});
