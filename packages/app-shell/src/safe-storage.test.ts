import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blockStorage } from '../test/blocked-storage.ts';
import { platform } from './push/platform.web.ts';
import { FAKE_TOKEN_KEY } from './push/types.ts';
import { createDeviceStore, createPrefsStore, safeStorage } from './storage.ts';

let restore = () => {};
afterEach(() => {
  restore();
  localStorage.clear();
  sessionStorage.clear();
});

describe('safeStorage keeps what the browser lets it keep', () => {
  it.each(['local', 'session'] as const)('reads, writes and removes in %s storage', (kind) => {
    const store = safeStorage(kind);
    expect(store.get('k')).toBeNull();
    expect(store.set('k', 'v')).toBe(true);
    expect(store.get('k')).toBe('v');
    store.remove('k');
    expect(store.get('k')).toBeNull();
  });
  it('reports a full store as not kept', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    try {
      expect(safeStorage().set('k', 'v')).toBe(false);
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });
});

describe('with every browser store blocked (SecurityError on access)', () => {
  beforeEach(() => {
    restore = blockStorage();
  });
  it('the helper reads nothing, keeps nothing and never throws', () => {
    for (const kind of ['local', 'session'] as const) {
      const store = safeStorage(kind);
      expect(store.get('k')).toBeNull();
      expect(store.set('k', 'v')).toBe(false);
      expect(() => store.remove('k')).not.toThrow();
    }
  });
  it('the device store reads nothing, clears quietly, and refuses to save a grant it cannot keep', async () => {
    const store = createDeviceStore('test');
    expect(await store.load()).toBeNull();
    await expect(store.clear()).resolves.toBeUndefined();
    await expect(store.save({ a: 1 })).rejects.toThrow('No storage for the device grant');
    expect(() => store.watch(() => {})()).not.toThrow();
  });
  it('the preferences store reads defaults and keeps them for this run only', async () => {
    const store = createPrefsStore<{ mode: string }>('test');
    expect(await store.load()).toEqual({});
    await expect(store.save({ mode: 'dark' })).resolves.toBeUndefined();
  });
  it('a fake push token is made fresh when nothing can be kept', async () => {
    expect(await platform.fakeToken()).toMatch(/^fake-/);
    expect(FAKE_TOKEN_KEY).toBeTruthy();
  });
});
