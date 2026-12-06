import { describe, expect, it } from 'vitest';
import { coreEnvSchema, defineEnv, EnvError } from './env.ts';
import { hostSettingsProblems } from './host-settings.ts';
import { isEnabled } from './product.ts';
import { signInProblems } from './sign-in.ts';

const goodEnv = {
  DATABASE_URL: 'postgres://u:p@localhost:4332/db',
  REDIS_URL: 'redis://localhost:4379',
  APE_AUTH_SECRET: 'x'.repeat(32),
  APE_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('hostSettings (HS1)', () => {
  it('accepts one service with its fields when automation is on', () => {
    expect(hostSettingsProblems(undefined, [])).toEqual([]);
    expect(
      hostSettingsProblems({ service: 'smtp', fields: ['host', 'password'] }, ['automation']),
    ).toEqual([]);
  });

  it('names each problem', () => {
    expect(hostSettingsProblems({ service: '1 bad', fields: [] }, [])).toEqual([
      "hostSettings.service is a service's key (e.g. smtp)",
      'hostSettings.fields lists at least one of its field keys',
      'hostSettings needs "automation": an Owner approves each change in Approvals',
    ]);
    expect(
      hostSettingsProblems({ service: 'smtp', fields: ['host', 'host'] }, ['automation']),
    ).toEqual(['hostSettings.fields lists a field twice']);
    const odd = { service: 'smtp', fields: 'host' } as unknown as { service: string; fields: [] };
    expect(hostSettingsProblems(odd, ['automation'])).toEqual([
      'hostSettings.fields lists at least one of its field keys',
    ]);
  });

  it("takes the host key's SHA-256, never an empty key's", () => {
    const hash = 'a'.repeat(64);
    expect(
      defineEnv(coreEnvSchema, { ...goodEnv, APE_HOST_KEY_SHA256: hash }).APE_HOST_KEY_SHA256,
    ).toBe(hash);
    const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    expect(() => defineEnv(coreEnvSchema, { ...goodEnv, APE_HOST_KEY_SHA256: empty })).toThrow(
      EnvError,
    );
    expect(() => defineEnv(coreEnvSchema, { ...goodEnv, APE_HOST_KEY_SHA256: 'ABC' })).toThrow(
      EnvError,
    );
  });
});

describe('small config helpers', () => {
  it('isEnabled reads the feature list', () => {
    const config = { features: ['automation'] } as unknown as Parameters<typeof isEnabled>[0];
    expect(isEnabled(config, 'automation')).toBe(true);
    expect(isEnabled(config, 'payments' as never)).toBe(false);
  });

  it('signInProblems names an unknown method', () => {
    const signIn = { methods: ['password', 'pigeon'] } as unknown as Parameters<
      typeof signInProblems
    >[0]['signIn'];
    expect(signInProblems({ signIn })).toContain('unknown sign-in method "pigeon"');
  });
});
