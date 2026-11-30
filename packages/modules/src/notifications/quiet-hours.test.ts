import { describe, expect, it } from 'vitest';
import { quietUntil } from './settings.ts';

const at = (iso: string) => new Date(iso);

describe('quiet hours', () => {
  it('are none when unset, or when they start and end at the same time', () => {
    expect(quietUntil(at('2026-01-15T12:00:00Z'), null)).toBeNull();
    const empty = { from: '09:00', to: '09:00', timeZone: 'UTC' };
    expect(quietUntil(at('2026-01-15T09:00:00Z'), empty)).toBeNull();
  });

  it('hold within the day until they end, to the second', () => {
    const day = { from: '09:00', to: '17:00', timeZone: 'UTC' };
    expect(quietUntil(at('2026-01-15T12:00:30.500Z'), day)).toEqual(at('2026-01-15T17:00:00Z'));
    expect(quietUntil(at('2026-01-15T09:00:00Z'), day)).toEqual(at('2026-01-15T17:00:00Z'));
    expect(quietUntil(at('2026-01-15T17:00:00Z'), day)).toBeNull();
    expect(quietUntil(at('2026-01-15T08:59:59Z'), day)).toBeNull();
  });

  it('run overnight in the person’s time zone', () => {
    const night = { from: '21:00', to: '07:00', timeZone: 'America/New_York' };
    // 22:30 and 05:00 in New York (UTC-5 in January) end at 07:00 there, 12:00 UTC.
    expect(quietUntil(at('2026-01-15T03:30:00Z'), night)).toEqual(at('2026-01-15T12:00:00Z'));
    expect(quietUntil(at('2026-01-15T10:00:00Z'), night)).toEqual(at('2026-01-15T12:00:00Z'));
    expect(quietUntil(at('2026-01-15T15:00:00Z'), night)).toBeNull();
    // The same instant is 12:30 in Tokyo: outside.
    expect(quietUntil(at('2026-01-15T03:30:00Z'), { ...night, timeZone: 'Asia/Tokyo' })).toBeNull();
  });

  it('read midnight as the start of the day', () => {
    const late = { from: '00:00', to: '06:00', timeZone: 'UTC' };
    expect(quietUntil(at('2026-01-15T00:00:00Z'), late)).toEqual(at('2026-01-15T06:00:00Z'));
    expect(quietUntil(at('2026-01-14T23:59:59Z'), late)).toBeNull();
  });
});
