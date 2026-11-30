import type { App } from '@buffcore/server';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import * as auth from './auth.ts';
import { authHeaders, toHeaders } from './auth.ts';
import { authenticate } from './service.ts';

afterEach(() => vi.restoreAllMocks());

describe('the sign-in library receives the resolved client address', () => {
  it('replaces an unchecked chain with request.ip while keeping other headers', () => {
    const headers = authHeaders(
      {
        'x-forwarded-for': ['1.2.3.4', '203.0.113.7'],
        cookie: 'session=sample',
        ignored: undefined,
      },
      '203.0.113.7',
    );
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(headers.get('cookie')).toBe('session=sample');
    expect(headers.has('ignored')).toBe(false);
  });

  it('uses request.ip even when no forwarding header was sent', () => {
    expectTypeOf<Parameters<typeof authHeaders>>().toEqualTypeOf<
      [Record<string, string | string[] | undefined>, string]
    >();
    expect(authHeaders({}, '192.0.2.50').get('x-forwarded-for')).toBe('192.0.2.50');
  });

  it('keeps headers for callers that do not supply an address', () => {
    expect(toHeaders({ 'accept-language': 'es' }).get('accept-language')).toBe('es');
    expect(toHeaders({}).has('x-forwarded-for')).toBe(false);
  });

  it.each(['x-forwarded-for', 'X-Forwarded-For', 'X-FORWARDED-FOR'])(
    'drops a client-sent %s even when no resolved address is supplied',
    (name) => {
      const headers = toHeaders({ [name]: '1.2.3.4', cookie: 'session=sample' });
      expect(headers.has('x-forwarded-for')).toBe(false);
      expect(headers.get('cookie')).toBe('session=sample');
    },
  );

  it('refuses a missing request.ip before better-auth can store or rate-limit the raw header', async () => {
    const getSession = vi.fn();
    const getAuth = vi.spyOn(auth, 'getAuth').mockReturnValue({ api: { getSession } } as never);
    const app = {
      product: { features: [] },
      composition: { registries: new Map() },
    } as unknown as App;
    await expect(authenticate({ headers: { 'x-forwarded-for': '1.2.3.4' } }, app)).rejects.toThrow(
      'identity.authenticate requires request.ip',
    );
    expect(getAuth).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
  });
});
