import { describe, expect, it } from 'vitest';
import { asInstall, type Install, type InstallStore, reset, settle } from './identity.ts';

const OLD: Install = {
  id: '11111111-1111-4111-8111-111111111111',
  since: '2026-01-01T00:00:00.000Z',
};
const NEW: Install = {
  id: '22222222-2222-4222-8222-222222222222',
  since: '2026-06-01T00:00:00.000Z',
};
const now = new Date('2026-12-12T10:00:00.000Z');

/** A store holding whatever it was given, counting its writes. */
function store(value: unknown = null) {
  const s = { value, writes: 0 } as { value: unknown; writes: number } & InstallStore;
  s.read = () => s.value as Install | null;
  s.write = (install) => {
    s.value = install;
    s.writes++;
  };
  return s;
}

describe('settle', () => {
  it('both the same: does nothing', () => {
    const [file, browser] = [store({ ...OLD }), store({ ...OLD })];
    expect(settle(file, browser, now)).toEqual({ install: OLD });
    expect(file.writes + browser.writes).toBe(0);
  });

  it('one missing: copies the other into it, either way round', () => {
    const [file, browser] = [store(OLD), store()];
    expect(settle(file, browser, now)).toEqual({ install: OLD });
    expect(browser.value).toEqual(OLD);
    expect(file.writes).toBe(0);
    const [file2, browser2] = [store(), store(NEW)];
    expect(settle(file2, browser2, now)).toEqual({ install: NEW });
    expect(file2.value).toEqual(NEW);
    expect(browser2.writes).toBe(0);
  });

  it('both, but different: the older wins in both, and names the replaced ID', () => {
    for (const [a, b] of [
      [OLD, NEW],
      [NEW, OLD],
    ]) {
      const [file, browser] = [store(a), store(b)];
      expect(settle(file, browser, now)).toEqual({ install: OLD, merged: NEW.id });
      expect(file.value).toEqual(OLD);
      expect(browser.value).toEqual(OLD);
    }
  });

  it('both dated alike: the smaller ID wins, whichever place holds it', () => {
    const twin = { ...NEW, since: OLD.since };
    expect(settle(store(twin), store(OLD), now)).toEqual({ install: OLD, merged: twin.id });
    expect(settle(store(OLD), store(twin), now)).toEqual({ install: OLD, merged: twin.id });
  });

  it('one ID with two dates: keeps the older date, with no merge', () => {
    const later = { ...OLD, since: NEW.since };
    const [file, browser] = [store(later), store(OLD)];
    expect(settle(file, browser, now)).toEqual({ install: OLD });
    expect(file.value).toEqual(OLD);
  });

  it('neither: makes a new random ID, dated now, in both', () => {
    const [file, browser] = [store(), store()];
    const { install, merged } = settle(file, browser, now);
    expect(merged).toBeUndefined();
    expect(asInstall(install)).toEqual(install);
    expect(install.since).toBe(now.toISOString());
    expect(file.value).toEqual(install);
    expect(browser.value).toEqual(install);
    expect(settle(store(), store()).install.id).not.toBe(install.id);
  });

  it('a malformed stored value counts as missing and is replaced', () => {
    for (const bad of [
      'x',
      42,
      {},
      { id: 'abc', since: OLD.since },
      { id: OLD.id, since: 'soon' },
      { id: OLD.id },
    ]) {
      const [file, browser] = [store(bad), store(NEW)];
      expect(settle(file, browser, now)).toEqual({ install: NEW });
      expect(file.value).toEqual(NEW);
    }
    const [file, browser] = [store('x'), store([])];
    const { install } = settle(file, browser, now);
    expect(install.since).toBe(now.toISOString());
    expect(browser.value).toEqual(install);
  });
});

describe('reset', () => {
  it('makes a new ID in both places, with no merge', () => {
    const [file, browser] = [store(OLD), store(OLD)];
    const install = reset(file, browser, now);
    expect(install.id).not.toBe(OLD.id);
    expect(install.since).toBe(now.toISOString());
    expect(file.value).toEqual(install);
    expect(browser.value).toEqual(install);
    expect(settle(file, browser, now)).toEqual({ install });
  });
});
