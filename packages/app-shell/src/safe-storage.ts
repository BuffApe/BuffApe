/**
 * The browser's local or session storage as a store that cannot crash the app. A blocked store
 * (the property itself throws a SecurityError, e.g. third-party storage blocked in a frame), a
 * full one (QuotaExceededError) or a missing one is "not available": `get` reads null, `set`
 * says false, `remove` does nothing. Every web touch of browser storage goes through here.
 */
export function safeStorage(kind: 'local' | 'session' = 'local') {
  const open = (): Storage | undefined => {
    try {
      return kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
    } catch {
      return undefined;
    }
  };
  return {
    get(key: string): string | null {
      try {
        return open()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set(key: string, value: string): boolean {
      try {
        const store = open();
        store?.setItem(key, value);
        return store !== undefined;
      } catch {
        return false;
      }
    },
    remove(key: string): void {
      try {
        open()?.removeItem(key);
      } catch {
        // Nothing was kept, so there is nothing to remove.
      }
    },
  };
}
