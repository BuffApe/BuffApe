import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { coreEnvSchema, defineEnv, EnvError, productionSetup } from './env.ts';
import { defineProduct, ProductConfigError, sessionHours, signInSettings } from './product.ts';

/** Made-up Turnstile keys, which production needs. */
const BOT_CHECK = { TURNSTILE_SITE_KEY: 'made-up-site', TURNSTILE_SECRET_KEY: 'made-up-secret' };

const goodEnv = {
  DATABASE_URL: 'postgres://u:p@localhost:4332/db',
  REDIS_URL: 'redis://localhost:4379',
  APE_AUTH_SECRET: 'x'.repeat(32),
  APE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('defineEnv', () => {
  it('parses and applies defaults', () => {
    const env = defineEnv(coreEnvSchema, goodEnv);
    expect(env.APE_ENV).toBe('development');
    expect(env.APE_AI_MODE).toBe('fixture');
    expect(env.APE_ALLOW_LIVE_AI).toBe(false);
    expect(env.APE_API_PORT).toBe(4300);
    expect(env.APE_HOST).toBe('127.0.0.1');
  });

  it('names every bad variable', () => {
    expect(() =>
      defineEnv(coreEnvSchema, { ...goodEnv, DATABASE_URL: 'nope', APE_ENCRYPTION_KEY: 'short' }),
    ).toThrow(/DATABASE_URL[\s\S]*APE_ENCRYPTION_KEY/);
    expect(() => defineEnv(z.object({ A: z.string() }), {})).toThrow(EnvError);
  });

  it('takes a Redis prefix an ACL can hold, saying what is allowed when refused', () => {
    const prefix = (APE_REDIS_PREFIX: string) =>
      defineEnv(coreEnvSchema, { ...goodEnv, APE_REDIS_PREFIX }).APE_REDIS_PREFIX;
    expect(prefix('acme:')).toBe('acme:');
    expect(prefix('box-7:acme_dev:')).toBe('box-7:acme_dev:');
    expect(defineEnv(coreEnvSchema, goodEnv).APE_REDIS_PREFIX).toBeUndefined();
    // No ending colon (acme would hold acme2's keys too), a glob character, too long.
    for (const bad of ['acme', 'acme*:', ':acme:', `${'a'.repeat(64)}:`]) {
      expect(() => prefix(bad)).toThrow(
        'APE_REDIS_PREFIX: must be letters, digits, _, - or :, start with a letter or digit, end with : and be at most 64 characters (for example acme:)',
      );
    }
  });

  it("refuses BuffCore's example secrets in production, naming only the keys", () => {
    // The playground's .env.example, the template's CI and its development database.
    const examples = {
      APE_AUTH_SECRET: 'development-only-auth-secret-change-me-0123456789',
      APE_ENCRYPTION_KEY: 'ZGV2ZWxvcG1lbnQtb25seS1lbmNyeXB0aW9uLWtleSE=',
      APE_BACKUP_KEY: 'ZGV2ZWxvcG1lbnQtb25seS1iYWNrdXAta2V5LTAwMDE=',
      APE_S3_SECRET_KEY: 'shop-dev-secret',
      DATABASE_URL: 'postgres://shop:shop-dev@localhost:4432/shop',
    };
    const production = { ...goodEnv, ...BOT_CHECK, APE_ENV: 'production' };
    const error = (() => {
      try {
        defineEnv(coreEnvSchema, { ...production, ...examples });
      } catch (e) {
        return String(e);
      }
    })();
    for (const key of Object.keys(examples)) expect(error).toContain(`${key}: `);
    expect(error).toContain('is an example value');
    for (const value of Object.values(examples)) expect(error).not.toContain(value);
    const ci = { APE_ENCRYPTION_KEY: 'Y2ktb25seS1lbmNyeXB0aW9uLWtleS0wMTIzNDU2Nzg=' };
    expect(() => defineEnv(coreEnvSchema, { ...production, ...ci })).toThrow(/APE_ENCRYPTION_KEY/);
    // Its own secrets pass; the same examples pass in development and tests.
    expect(defineEnv(coreEnvSchema, production).APE_ENV).toBe('production');
    expect(defineEnv(coreEnvSchema, { ...goodEnv, ...examples }).APE_ENV).toBe('development');
    expect(() => defineEnv(coreEnvSchema, { ...production, DATABASE_URL: 'nope' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('refuses production without sign-up’s bot check, naming its keys; staging may go without', () => {
    const production = { ...goodEnv, APE_ENV: 'production' };
    expect(() => defineEnv(coreEnvSchema, production)).toThrow(
      /TURNSTILE_SITE_KEY: is needed in production[\s\S]*TURNSTILE_SECRET_KEY: is needed/,
    );
    expect(() =>
      defineEnv(coreEnvSchema, { ...production, TURNSTILE_SITE_KEY: 'made-up-site' }),
    ).toThrow(/TURNSTILE_SECRET_KEY/);
    expect(defineEnv(coreEnvSchema, { ...production, ...BOT_CHECK }).APE_ENV).toBe('production');
    expect(defineEnv(coreEnvSchema, { ...goodEnv, APE_ENV: 'staging' }).APE_ENV).toBe('staging');
  });

  it('runs staging as production is set up, its example secrets refused too', () => {
    const staging = { ...goodEnv, APE_ENV: 'staging' };
    expect(defineEnv(coreEnvSchema, staging).APE_ENV).toBe('staging');
    const auth = { APE_AUTH_SECRET: 'development-only-auth-secret-change-me-0123456789' };
    expect(() => defineEnv(coreEnvSchema, { ...staging, ...auth })).toThrow(
      /APE_AUTH_SECRET: is an example value: staging needs its own/,
    );
    expect(['staging', 'production'].map(productionSetup)).toEqual([true, true]);
    expect(['development', 'test'].map(productionSetup)).toEqual([false, false]);
    expect(() => defineEnv(coreEnvSchema, { ...goodEnv, APE_ENV: 'preview' })).toThrow(/APE_ENV/);
  });
});

describe('defineProduct', () => {
  const base = { name: 'demo', buffcore: '0.6.0', platforms: ['web'], locales: ['en'] } as const;

  it('accepts features with their requirements', () => {
    expect(defineProduct({ ...base, features: ['ai', 'generation'] }).features).toContain(
      'generation',
    );
  });

  it('rejects a missing requirement, a future feature and an unknown one', () => {
    expect(() => defineProduct({ ...base, features: ['generation'] })).toThrow(/needs "ai"/);
    expect(() => defineProduct({ ...base, buffcore: '0.1.0', features: ['realtime'] })).toThrow(
      /arrives in BuffCore 0.3/,
    );
    // @ts-expect-error: not a feature
    expect(() => defineProduct({ ...base, features: ['teleport'] })).toThrow(ProductConfigError);
  });

  it('takes a desktop scene frame within screen sizes, whole pixels only', () => {
    const frame = { width: 1280, height: 800 };
    expect(defineProduct({ ...base, features: [], prototype: { frame } }).prototype).toEqual({
      frame,
    });
    for (const bad of [
      { width: 1440.5, height: 900 },
      { width: 200, height: 900 },
      { width: 1440, height: 5000 },
    ])
      expect(() => defineProduct({ ...base, features: [], prototype: { frame: bad } })).toThrow(
        /prototype\.frame needs a whole width from 320 to 3840/,
      );
  });

  it('needs "web" in the platforms, alone or with the phone apps', () => {
    expect(defineProduct({ ...base, platforms: ['web', 'ios'], features: [] }).platforms).toEqual([
      'web',
      'ios',
    ]);
    expect(() => defineProduct({ ...base, platforms: ['ios'], features: [] })).toThrow(
      /list "web"/,
    );
    expect(() => defineProduct({ ...base, platforms: [], features: [] })).toThrow(/list "web"/);
  });

  it('fills in sign-in defaults and checks the settings', () => {
    expect(signInSettings(defineProduct({ ...base, features: [] }))).toEqual({
      methods: ['password'],
      sessions: { members: 'until-sign-out', operators: { hours: 12 } },
      leakedPasswords: 'refuse',
      operators: { passkeys: 'offer' },
      members: { passkeys: 'off' },
      newDevice: 'off',
    });
    const custom = defineProduct({
      ...base,
      features: [],
      signIn: { methods: ['password', 'email-code'], sessions: { members: { days: 30 } } },
    });
    expect(sessionHours(signInSettings(custom).sessions.members)).toBe(720);
    expect(sessionHours('until-sign-out')).toBeNull();
    // Members may sign up and in with an emailed code alone; some way in is always listed.
    const codeOnly = defineProduct({ ...base, features: [], signIn: { methods: ['email-code'] } });
    expect(signInSettings(codeOnly).methods).toEqual(['email-code']);
    expect(() => defineProduct({ ...base, features: [], signIn: { methods: [] } })).toThrow(
      /list at least one sign-in method/,
    );
    expect(() =>
      defineProduct({ ...base, features: [], signIn: { sessions: { operators: { hours: 0 } } } }),
    ).toThrow(/operators sessions need a length above zero/);
    const warn = defineProduct({ ...base, features: [], signIn: { leakedPasswords: 'warn' } });
    expect(signInSettings(warn).leakedPasswords).toBe('warn');
    expect(() =>
      // @ts-expect-error: not a mode
      defineProduct({ ...base, features: [], signIn: { leakedPasswords: 'ask' } }),
    ).toThrow(/unknown signIn.leakedPasswords "ask": refuse, warn or off/);
  });

  it('reads whether operators’ passkeys are offered or required', () => {
    const required = defineProduct({
      ...base,
      features: [],
      signIn: { operators: { passkeys: 'require' } },
    });
    expect(signInSettings(required).operators).toEqual({ passkeys: 'require' });
    expect(signInSettings({ signIn: { operators: {} } }).operators).toEqual({ passkeys: 'offer' });
    expect(() =>
      // @ts-expect-error: not a choice
      defineProduct({ ...base, features: [], signIn: { operators: { passkeys: 'always' } } }),
    ).toThrow(/unknown signIn.operators.passkeys "always": offer or require/);
  });

  it('reads members’ passkeys and the new-device step, both off by default', () => {
    const on = defineProduct({
      ...base,
      features: [],
      signIn: { members: { passkeys: 'offer' }, newDevice: 'confirm' },
    });
    expect(signInSettings(on)).toMatchObject({
      members: { passkeys: 'offer' },
      newDevice: 'confirm',
    });
    expect(() =>
      // @ts-expect-error: members get no 'require'
      defineProduct({ ...base, features: [], signIn: { members: { passkeys: 'require' } } }),
    ).toThrow(/unknown signIn.members.passkeys "require": off or offer/);
    expect(() =>
      // @ts-expect-error: not a choice
      defineProduct({ ...base, features: [], signIn: { newDevice: 'always' } }),
    ).toThrow(/unknown signIn.newDevice "always": off or confirm/);
  });

  it('brings machine doors and the AI gateway in 0.6, and keeps what may leave through them', () => {
    for (const feature of ['api-keys', 'mcp-server'] as const) {
      expect(() => defineProduct({ ...base, buffcore: '0.5.0', features: [feature] })).toThrow(
        `"${feature}" arrives in BuffCore 0.6; this product pins 0.5.0`,
      );
    }
    expect(() => defineProduct({ ...base, features: ['ai-gateway'] })).toThrow(
      /"ai-gateway" needs "ai"[\s\S]*"ai-gateway" needs "api-keys"/,
    );
    const gateway = defineProduct({
      ...base,
      features: ['ai', 'api-keys', 'ai-gateway', 'mcp-server'],
      connect: { allowOut: ['contact'] },
    });
    expect(gateway.connect).toEqual({ allowOut: ['contact'] });
    expect(defineProduct({ ...base, features: [] }).connect).toBeUndefined();
  });

  it('accepts declared processes and names each bad one', () => {
    const processes = [{ name: 'jobs', entry: 'src/jobs.ts' }];
    expect(defineProduct({ ...base, features: [], processes }).processes).toEqual(processes);
    const bad =
      (name: string, entry = 'src/x.ts') =>
      () =>
        defineProduct({
          ...base,
          features: [],
          processes: [
            { name: 'jobs', entry: 'src/jobs.ts' },
            { name, entry },
          ],
        });
    expect(bad('Jobs')).toThrow(/process name "Jobs" must be lowercase/);
    expect(bad('api')).toThrow(/process name "api" is taken by ape dev/);
    expect(bad('jobs')).toThrow(/process "jobs" is declared twice/);
    for (const entry of ['src/x.js', '/src/x.ts', 'C:\\x.ts', '../x.ts', 'src\\..\\x.ts']) {
      expect(bad('worker', entry)).toThrow(/process "worker" entry .* must be a \.ts file inside/);
    }
  });

  it('keeps the extensions it grants, each naming its package', () => {
    const extensions = { feedback: { package: '@buffcore/feedback', reads: ['content'] } };
    expect(defineProduct({ ...base, features: [], extensions }).extensions).toEqual(extensions);
    const grant = (value: unknown) => () =>
      defineProduct({ ...base, features: [], extensions: { feedback: value as never } });
    expect(grant({ reads: [] })).toThrow(/extensions\.feedback needs its package/);
    expect(grant({ package: '@buffcore/feedback', hosts: 'api.example' })).toThrow(
      /extensions\.feedback: reads and hosts are lists of names/,
    );
    const placed = { feedback: { package: '@acme/feedback', places: ['api.sign.example'] } };
    expect(defineProduct({ ...base, features: [], extensions: placed }).extensions).toEqual(placed);
    expect(grant({ package: '@acme/feedback', places: 'api.sign.example' })).toThrow(
      /extensions\.feedback: places is a list of hosts/,
    );
  });

  it('names its own signed catalog with an https address and an Ed25519 public key', () => {
    const catalog = {
      url: 'https://catalog.example/extensions.json',
      key: `ed25519:${'A'.repeat(43)}`,
    };
    expect(defineProduct({ ...base, features: [], catalog }).catalog).toEqual(catalog);
    const named = (value: unknown) => () =>
      defineProduct({ ...base, features: [], catalog: value as never });
    expect(named({ ...catalog, url: 'http://catalog.example' })).toThrow(/catalog\.url is/);
    expect(named({ ...catalog, key: 'A'.repeat(43) })).toThrow(/catalog\.key is/);
    expect(named({ ...catalog, key: `ed25519:${'A'.repeat(44)}` })).toThrow(/catalog\.key is/);
  });

  it("keeps the limits for coding agents, and refuses an exception the code owners can't hold", () => {
    const agents = { hidden: ['.env', '!.env.example'], protected: ['/.github/'], owners: [] };
    expect(defineProduct({ ...base, features: [], agents }).agents).toEqual(agents);
    const limits = (value: unknown) => () =>
      defineProduct({ ...base, features: [], agents: value as never });
    expect(limits({ ...agents, hidden: '.env' })).toThrow(/agents\.hidden is a list/);
    expect(limits({ ...agents, owners: [''] })).toThrow(/agents\.owners is a list/);
    expect(limits({ hidden: [], owners: [] })).toThrow(/agents\.protected is a list/);
    expect(limits({ ...agents, protected: ['!/x'] })).toThrow(
      /agents\.protected takes no exceptions/,
    );
  });
});
