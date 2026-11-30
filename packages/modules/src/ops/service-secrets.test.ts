import { createI18n } from '@buffcore/i18n';
import type { App, ResolveSecret } from '@buffcore/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ops from './manifest.ts';
import { referenceFailure, resolveServiceFields, secretsOf, valuesOf } from './service-secrets.ts';

const i18n = createI18n({ catalogs: ops.catalog ? [ops.catalog] : [] });
const appWith = (resolveSecret?: ResolveSecret) => ({ i18n, resolveSecret }) as App;
const stored = { password: { ref: 'mail/password' }, host: 'smtp.example.test' };
const SENTINEL = 'arbitraryMarigoldValueNobodyRedacts';

afterEach(() => vi.useRealTimers());

describe('resolving stored service secrets', () => {
  it.each(['x'.repeat(65_537), 'é'.repeat(32_769)])(
    'refuses a resolver answer larger than 64 KB (%#)',
    async (answer) => {
      const ctx = { app: appWith(async () => answer) };
      await expect(resolveServiceFields(ctx, 'smtp', stored)).rejects.toMatchObject({
        code: 'service_secret_unavailable',
      });
    },
  );
  it.each(['x'.repeat(65_536), 'é'.repeat(32_768)])(
    'accepts a resolver answer at the 64 KB byte limit (%#)',
    async (answer) => {
      const fields = await resolveServiceFields(
        { app: appWith(async () => answer) },
        'smtp',
        stored,
      );
      expect(fields.password).toBe(answer);
    },
  );
  it('withholds a provider failure without claiming the resolved secret is unavailable', async () => {
    const ctx = { app: appWith(async () => SENTINEL) };
    const fields = await resolveServiceFields(ctx, 'smtp', stored);
    expect(referenceFailure(ctx, fields)).toMatchObject({
      code: 'service_provider_failed',
      message: 'smtp failed; its reason is withheld because smtp.password is held by the host.',
    });
    expect(
      i18n.forLocale('es')('ops.errors.providerReasonWithheld', {
        service: 'smtp',
        field: 'password',
      }),
    ).toContain('se oculta');
    await expect(
      resolveServiceFields({ app: appWith(async () => null) }, 'smtp', stored),
    ).rejects.toMatchObject({
      code: 'service_secret_unavailable',
      message: 'The secret for smtp.password is unavailable.',
    });
  });
  it.each([' opaque-password ', '', '   ', 'x'.repeat(10_001)])(
    'preserves a stored literal exactly, outside request validation (%#)',
    async (password) => {
      const resolver = vi.fn<ResolveSecret>();
      const row = { fields: {}, secrets: JSON.stringify({ password }) };
      const fields = await resolveServiceFields({ app: appWith(resolver) }, 'smtp', valuesOf(row));
      expect(fields.password).toBe(password);
      expect(resolver).not.toHaveBeenCalled();
    },
  );
  it('parses references without changing the stored representation', () => {
    const row = {
      fields: { host: 'smtp.example.test' },
      secrets: JSON.stringify({ password: stored.password }),
    };
    expect(secretsOf(null)).toEqual({});
    expect(valuesOf(row)).toEqual(stored);
    expect(Object.isFrozen(valuesOf(row))).toBe(true);
  });
  it('resolves once per field per action, with server purposes and fresh values', async () => {
    const resolveSecret = vi
      .fn<ResolveSecret>()
      .mockResolvedValueOnce('A')
      .mockResolvedValueOnce('B');
    const ctx = { app: appWith(resolveSecret) };
    const first = await resolveServiceFields(ctx, 'smtp', stored);
    const next = await resolveServiceFields(ctx, 'smtp', stored);
    expect(first).toEqual({ host: stored.host, password: 'A' });
    expect(next.password).toBe('B');
    expect(resolveSecret).toHaveBeenCalledTimes(2);
    expect(resolveSecret).toHaveBeenCalledWith('mail/password', {
      purpose: 'smtp.password',
      signal: expect.any(AbortSignal),
    });
    expect(referenceFailure(ctx, first)).toMatchObject({
      details: { service: 'smtp', field: 'password' },
    });
    expect(JSON.stringify(stored)).not.toContain('"A"');
  });
  it.each([null, '', '   ', 17, {}, undefined])(
    'fails closed on a malformed answer: %j',
    async (answer) => {
      const ctx = { app: appWith(vi.fn().mockResolvedValue(answer)) };
      await expect(resolveServiceFields(ctx, 'smtp', stored)).rejects.toMatchObject({
        code: 'service_secret_unavailable',
      });
    },
  );
  it.each(['throw', 'reject'])('discards a resolver %s and its raw reason', async (kind) => {
    const resolveSecret: ResolveSecret = () => {
      if (kind === 'throw') throw new Error(SENTINEL);
      return Promise.reject(new Error(SENTINEL));
    };
    const error = await resolveServiceFields({ app: appWith(resolveSecret) }, 'smtp', stored).catch(
      (e: Error) => e,
    );
    expect(String(error)).not.toContain(SENTINEL);
    expect(error).toMatchObject({ message: 'The secret for smtp.password is unavailable.' });
  });
  it('races a hang, aborts at five seconds, and discards late answers without retry', async () => {
    vi.useFakeTimers();
    let finish!: (value: string) => void;
    const resolver = vi.fn<ResolveSecret>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const ctx = { app: appWith(resolver) };
    const use = vi.fn();
    const action = resolveServiceFields(ctx, 'smtp', stored).then(use);
    const failed = expect(action).rejects.toMatchObject({
      code: 'service_secret_timed_out',
      message: 'The secret for smtp.password timed out.',
    });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(resolver.mock.calls[0]?.[1].signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(resolver.mock.calls[0]?.[1].signal.aborted).toBe(true);
    finish(SENTINEL);
    await vi.advanceTimersByTimeAsync(1);
    expect(use).not.toHaveBeenCalled();
    expect(resolver).toHaveBeenCalledTimes(1);
  });
  it('fails restored references without a resolver, and rejects malformed stored objects', async () => {
    const ctx = { app: appWith() };
    await expect(resolveServiceFields(ctx, 'smtp', stored)).rejects.toMatchObject({
      code: 'service_secret_unavailable',
    });
    await expect(
      resolveServiceFields(ctx, 'smtp', { password: { ref: '' } }),
    ).rejects.toMatchObject({ code: 'service_secret_unavailable' });
    const literal = await resolveServiceFields(ctx, 'smtp', { password: 'literal' });
    expect(referenceFailure(ctx, literal)).toBeUndefined();
  });
  it('keeps two Apps’ resolvers apart and never puts reference keys in safe errors', async () => {
    for (const value of ['first', 'second']) {
      const ctx = { app: appWith(async () => value) };
      const fields = await resolveServiceFields(ctx, 'smtp', stored);
      expect(fields.password).toBe(value);
      const error = referenceFailure(ctx, fields);
      expect(JSON.stringify(error)).not.toContain('mail/password');
      expect(error?.stack).not.toContain(value);
      expect(error?.cause).toBeUndefined();
    }
    expect(
      i18n.forLocale('es')('ops.errors.secretUnavailable', { service: 'smtp', field: 'password' }),
    ).toContain('no está disponible');
  });
});
