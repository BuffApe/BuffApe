// Development's seed sets up Sign in with Apple and Google from the `.env`, off, asking for what the
// `.env` leaves empty; nothing outside development, and never over the Owner's own settings.
import audit from '@buffcore/modules/audit';
import identity from '@buffcore/modules/identity';
import ops, { OpsService } from '@buffcore/modules/ops';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { signInServices } from './sign-in-seeds.ts';

/** Made-up settings: nothing here is a real key or ID. */
const ENV = {
  PLAYGROUND_APPLE_TEAM_ID: 'TEAM000000',
  PLAYGROUND_APPLE_KEY_ID: 'KEY0000000',
  PLAYGROUND_APPLE_PRIVATE_KEY: 'made-up-key',
  PLAYGROUND_GOOGLE_CLIENT_ID: 'made-up.apps.example.test',
  PLAYGROUND_GOOGLE_CLIENT_SECRET: 'made-up-secret',
};

describe('development’s sign-in services', () => {
  const apps: TestApp[] = [];
  const start = async (APE_ENV: string) => {
    const t = await createTestApp({ modules: [identity, audit, ops], env: { APE_ENV } });
    apps.push(t);
    return t;
  };
  /** What is stored, by service: its fields, its secrets' names, and whether it is on. */
  const rows = async (t: TestApp) =>
    Object.fromEntries(
      (await t.app.orm.em.fork().find(OpsService, {})).map((r) => [
        r.key,
        { on: r.enabled, fields: r.fields, secrets: Object.keys(JSON.parse(r.secrets ?? '{}')) },
      ]),
    );
  afterEach(() => {
    for (const name of Object.keys(ENV)) delete process.env[name];
  });
  afterAll(async () => {
    for (const t of apps) await t.close();
  });

  it('sets up both from the .env, off, asking for Apple’s Services ID', async () => {
    Object.assign(process.env, ENV);
    const t = await start('development');
    await signInServices(t.app.orm.em.fork(), t.app);
    expect(await rows(t)).toEqual({
      apple: {
        on: false,
        fields: { teamId: 'TEAM000000', keyId: 'KEY0000000' },
        secrets: ['privateKey'],
      },
      google: {
        on: false,
        fields: { clientId: 'made-up.apps.example.test' },
        secrets: ['clientSecret'],
      },
    });

    // The Owner's own settings stay.
    process.env.PLAYGROUND_GOOGLE_CLIENT_ID = 'another.apps.example.test';
    await signInServices(t.app.orm.em.fork(), t.app);
    expect((await rows(t)).google?.fields).toEqual({ clientId: 'made-up.apps.example.test' });
  });

  it('does nothing outside development', async () => {
    Object.assign(process.env, ENV);
    const t = await start('test');
    await signInServices(t.app.orm.em.fork(), t.app);
    expect(await rows(t)).toEqual({});
  });
});
