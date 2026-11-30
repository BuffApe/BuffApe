import { timingSafeEqual } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proves } from './inbound-source.ts';

// The comparison itself, watched: a secret compared with === passes every behaviour test, so this
// one fails when `proves` stops calling timingSafeEqual on equal-length digests.
vi.mock('node:crypto', async (original) => {
  const real = await original<typeof import('node:crypto')>();
  return { ...real, timingSafeEqual: vi.fn(real.timingSafeEqual) };
});

describe('comparing the shared secret', () => {
  beforeEach(() => {
    vi.mocked(timingSafeEqual).mockClear();
  });

  it('compares equal-length digests in constant time, whatever the lengths of the secrets', () => {
    for (const [given, secret] of [
      ['a', 'a-much-longer-shared-secret-0123456789'],
      ['a-much-longer-shared-secret-0123456789', 'a'],
      ['same-length-secret', 'same-length-secreT'],
    ] as const) {
      vi.mocked(timingSafeEqual).mockClear();
      expect(proves(given, secret)).toBe(false);
      expect(timingSafeEqual).toHaveBeenCalledTimes(1);
      const [a, b] = vi.mocked(timingSafeEqual).mock.calls[0] as [Buffer, Buffer];
      expect([a.length, b.length]).toEqual([32, 32]);
    }
    expect(proves('same', 'same')).toBe(true);
  });

  it('is not asked to compare anything that is not text', () => {
    expect(proves(undefined, 'secret')).toBe(false);
    expect(proves(['secret'], 'secret')).toBe(false);
    expect(timingSafeEqual).not.toHaveBeenCalled();
  });
});
