import { describe, expect, it } from 'vitest';
import { checkBatch, checkEvent, MAX_BATCH, validValue } from './check.ts';
import { EVENTS } from './events.ts';
import { sampleEvents } from './sample.ts';

const at = '2026-12-12T10:00:00.000Z';
const merged = { name: 'change_merged', at, props: { surface: 'terminal', files: '5-20' } };

describe('checkEvent', () => {
  it('keeps an event the list holds', () => {
    expect(checkEvent(merged)).toEqual(merged);
    for (const event of sampleEvents({ at: new Date(at) }))
      expect(checkEvent(event)).toEqual(event);
  });

  it('drops an event the list does not hold, by any name', () => {
    for (const name of ['page_viewed', 'toString', '__proto__', 'constructor', ''])
      expect(checkEvent({ ...merged, name })).toBeNull();
    expect(Object.keys(EVENTS)).not.toContain('toString');
  });

  it('holds `at` to an ISO time in UTC that is a real date', () => {
    for (const bad of [
      'foo 1',
      'C:/Users/someone/app',
      '/home/someone/app',
      '2026-13-01T00:00:00Z',
      '2026-12-12',
      '2026-02-30T00:00:00Z',
      '2026-02-29T00:00:00.000Z',
      '2026-04-31T12:00:00Z',
      '2026-12-12T24:00:00Z',
      '2026-12-12T10:60:00Z',
    ])
      expect(checkEvent({ ...merged, at: bad }), bad).toBeNull();
    for (const good of [
      at,
      '2026-12-12T10:00:00Z',
      '2026-12-12T10:00:00.5Z',
      '2028-02-29T00:00:00Z',
    ])
      expect(checkEvent({ ...merged, at: good })).toEqual({ ...merged, at: good });
  });

  it('drops a malformed event', () => {
    for (const bad of [null, 'x', [merged], { ...merged, at: 'soon' }, { ...merged, at: 3 }])
      expect(checkEvent(bad)).toBeNull();
    expect(checkEvent({ ...merged, props: null })).toBeNull();
    expect(checkEvent({ ...merged, props: [] })).toBeNull();
  });

  it('drops an event with a missing or bad surface or property', () => {
    expect(checkEvent({ ...merged, props: { files: '5-20' } })).toBeNull();
    expect(checkEvent({ ...merged, props: { surface: 'phone', files: '5-20' } })).toBeNull();
    expect(checkEvent({ ...merged, props: { surface: 'agent' } })).toBeNull();
    expect(checkEvent({ ...merged, props: { surface: 'agent', files: 12 } })).toBeNull();
    expect(checkEvent({ ...merged, props: { surface: 'agent', files: 'src/app.ts' } })).toBeNull();
  });

  it('leaves out a property the list does not declare, and keeps the event', () => {
    const extra = { ...merged, props: { ...merged.props, path: '/home/me/app', ignored: true } };
    expect(checkEvent(extra)).toEqual(merged);
  });

  it('holds install_merged.from to an install ID', () => {
    const event = (from: unknown) => ({
      name: 'install_merged',
      at,
      props: { surface: 'studio', from },
    });
    expect(checkEvent(event('6f1c2b4e-0a1d-4c3b-9e2f-1a2b3c4d5e6f'))).not.toBeNull();
    expect(checkEvent(event('me@example.com'))).toBeNull();
  });
});

describe('validValue', () => {
  it('reads each kind', () => {
    expect(validValue({ kind: 'flag' }, true)).toBe(true);
    expect(validValue({ kind: 'flag' }, 'true')).toBe(false);
    expect(validValue({ kind: 'count' }, 24)).toBe(true);
    expect(validValue({ kind: 'count' }, -1)).toBe(false);
    expect(validValue({ kind: 'count' }, 1.5)).toBe(false);
    expect(validValue({ kind: 'version' }, '0.8.54')).toBe(true);
    expect(validValue({ kind: 'version' }, '0.8.54-stranger.20261212100000')).toBe(true);
    for (const text of [
      '0.0.0-users-bob-secret-project',
      '1.2.3-C.-Users-bob',
      '1.0.0-rc.1',
      '1.0.0-stranger.x',
    ])
      expect(validValue({ kind: 'version' }, text), text).toBe(false);
    expect(validValue({ kind: 'version' }, 'latest')).toBe(false);
    expect(validValue({ kind: 'version' }, 8)).toBe(false);
    expect(validValue({ kind: 'choice', values: ['a'] }, 'a')).toBe(true);
    expect(validValue({ kind: 'choice', values: ['a'] }, 'b')).toBe(false);
    expect(validValue({ kind: 'range', unit: 'files', bounds: [2] }, '2+')).toBe(true);
    expect(validValue({ kind: 'range', unit: 'files', bounds: [2] }, 2)).toBe(false);
    expect(validValue({ kind: 'install' }, 4)).toBe(false);
  });
});

describe('checkBatch', () => {
  it('counts what it accepted and dropped, never throwing', () => {
    const batch = [merged, { ...merged, name: 'unknown' }, null, merged];
    expect(checkBatch(batch)).toEqual({ events: [merged, merged], accepted: 2, dropped: 2 });
    expect(checkBatch('nope')).toEqual({ events: [], accepted: 0, dropped: 0 });
  });

  it(`takes at most ${MAX_BATCH} events and drops the rest`, () => {
    const result = checkBatch(Array.from({ length: 130 }, () => merged));
    expect(result.accepted).toBe(100);
    expect(result.dropped).toBe(30);
  });
});
