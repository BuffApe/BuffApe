import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { safeStorage } from './safe-storage.ts';

export { safeStorage };

const web = Platform.OS === 'web';

/**
 * The session token. Native apps keep it in the secure store and send it as a bearer token;
 * the web keeps no token at all: the API's httpOnly cookie carries the session.
 */
export function createTokenStore(product: string) {
  const key = `${product}.session`;
  let token: string | null | undefined = web ? null : undefined;
  return {
    async get(): Promise<string | null> {
      if (token === undefined) token = await SecureStore.getItemAsync(key);
      return token;
    },
    async set(value: string): Promise<void> {
      if (web) return;
      token = value;
      await SecureStore.setItemAsync(key, value);
    },
    async clear(): Promise<void> {
      if (web) return;
      token = null;
      await SecureStore.deleteItemAsync(key);
    },
  };
}

export type TokenStore = ReturnType<typeof createTokenStore>;

/**
 * A device in profile mode: its grant (the secret the API showed once) and how it was set up, as
 * JSON. Native apps keep it in the secure store, the web in the browser's storage, so profile mode
 * survives a restart. `save` throws when it can't keep it: profile mode that a restart would lose
 * is refused. Reading never throws; something unreadable reads as nothing.
 */
export function createDeviceStore(product: string) {
  const key = `${product}.device`;
  return {
    async load(): Promise<unknown> {
      try {
        const text = web ? safeStorage().get(key) : await SecureStore.getItemAsync(key);
        return text ? (JSON.parse(text) as unknown) : null;
      } catch {
        return null;
      }
    },
    async save(value: object): Promise<void> {
      const text = JSON.stringify(value);
      if (!web) return SecureStore.setItemAsync(key, text);
      if (!safeStorage().set(key, text)) throw new Error('No storage for the device grant');
    },
    async clear(): Promise<void> {
      if (web) safeStorage().remove(key);
      else await SecureStore.deleteItemAsync(key);
    },
    /**
     * The web: another tab of this browser changed it (profile mode on or off there), so this tab
     * follows. Native apps have one window. Returns a function that stops watching.
     */
    watch(changed: (value: unknown) => void): () => void {
      if (!web || typeof window === 'undefined') return () => undefined;
      const onStorage = (event: StorageEvent) => {
        if (event.key !== key && event.key !== null) return;
        try {
          changed(event.newValue ? (JSON.parse(event.newValue) as unknown) : null);
        } catch {
          changed(null);
        }
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
  };
}

export type DeviceStore = ReturnType<typeof createDeviceStore>;

/** Small per-device preferences (display mode, development theme), as JSON. */
export function createPrefsStore<T extends object>(product: string) {
  const key = `${product}.prefs`;
  return {
    async load(): Promise<Partial<T>> {
      try {
        const text = web ? safeStorage().get(key) : await SecureStore.getItemAsync(key);
        const saved: unknown = text ? JSON.parse(text) : null;
        return saved && typeof saved === 'object' && !Array.isArray(saved)
          ? (saved as Partial<T>)
          : {};
      } catch {
        return {};
      }
    },
    async save(value: T): Promise<void> {
      const text = JSON.stringify(value);
      try {
        if (web) safeStorage().set(key, text);
        else await SecureStore.setItemAsync(key, text);
      } catch {
        // A preference that can't be saved still applies until the app closes.
      }
    },
  };
}
