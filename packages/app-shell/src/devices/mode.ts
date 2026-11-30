import type { DeviceGrant } from '@buffcore/contracts/devices';
import type { QueryClient } from '@buffcore/sdk/react';
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { DeviceStore } from '../storage.ts';

/**
 * Which mode this device is in, kept for the whole app. A device in profile mode
 * holds a grant; the API client sends it on every call, with the profile picked, and never the
 * member's session. The grant is stored, so profile mode survives a restart; the profile picked
 * is not, so a restart opens on the picker.
 */

/** What the device keeps between starts. */
export type DeviceRecord =
  | {
      kind: 'grant';
      secret: string;
      deviceId: string;
      accountId: string;
      /** The member's own device (turned into profile mode, with their session still on it). */
      own: boolean;
    }
  /**
   * The member's own device was removed while in profile mode: the session stored on it must end
   * before anything else, and is never used again (a fresh sign-in follows).
   */
  | { kind: 'end-session' };

/** The profile a device acts as, as `GET /v1/device` lists it. */
export interface DeviceProfile {
  id: string;
  displayName: string;
  locale: string;
}

export interface DeviceState {
  /** False until the stored record is read: nothing is sent before then. */
  loaded: boolean;
  record: DeviceRecord | null;
  profile: DeviceProfile | null;
  /**
   * The profile picked last, refused because it is paused (`profile_paused`, v0.6): the app says
   * so until another one is chosen.
   */
  paused: DeviceProfile | null;
  /** Where a device that isn't set up opens: the welcome screen, or straight on sign-in. */
  start: 'welcome' | 'sign-in';
}

/** A stored record as this version writes it; anything else reads as nothing. */
const isRecord = (value: unknown): value is DeviceRecord => {
  const r = (value ?? {}) as Record<string, unknown>;
  if (r.kind === 'end-session') return true;
  return (
    r.kind === 'grant' &&
    typeof r.secret === 'string' &&
    typeof r.deviceId === 'string' &&
    typeof r.accountId === 'string' &&
    typeof r.own === 'boolean'
  );
};

/**
 * What the app reads of the product's devices settings: the same object as the server's
 * `buffcoreModules(product, { devices })` will do.
 */
export interface DevicesSettings {
  /** Pairing codes' digits. */
  pairing: { digits: number };
  /** The gate's PIN digits. */
  gate: { digits: number };
}

export function createDeviceMode(
  store: DeviceStore,
  queryClient: QueryClient,
  config: DevicesSettings,
) {
  let state: DeviceState = {
    loaded: false,
    record: null,
    profile: null,
    paused: null,
    start: 'welcome',
  };
  /** The grant being left through the gate: the server removes the device before it answers. */
  let leaving: string | null = null;
  const listeners = new Set<() => void>();

  const set = (next: Partial<DeviceState>) => {
    // Someone else acts now: nothing read for the last one may show to the next.
    queryClient.clear();
    // The paused notice lasts only until something else happens on the device.
    state = { ...state, paused: null, ...next };
    for (const listener of listeners) listener();
  };

  const ready = store.load().then((saved) => {
    state = { ...state, loaded: true, record: isRecord(saved) ? saved : null };
    for (const listener of listeners) listener();
  });
  // Another tab of this browser went into profile mode or out of it: this one follows.
  store.watch((saved) => {
    const record = isRecord(saved) ? saved : null;
    if (state.loaded && JSON.stringify(record) !== JSON.stringify(state.record))
      set({ record, profile: null });
  });

  /**
   * `device_unknown` for the grant held here: removed, or left first in another tab of this
   * browser (the server removes the device before it answers). The store says which. Something
   * else there: this one follows it, as a restart would. Still this grant: removed, so a paired
   * device goes back to welcome and the member's own device ends the session stored on it, never
   * using it. Until the store is read nothing changes: calls carry the grant, never the member.
   */
  async function unknown(record: Extract<DeviceRecord, { kind: 'grant' }>) {
    const saved = await store.load();
    // Changed meanwhile (left through the gate here, another tab followed, an earlier refusal).
    if (state.record !== record) return;
    if (!isRecord(saved) || saved.kind !== 'grant' || saved.secret !== record.secret) {
      set({ record: isRecord(saved) ? saved : null, profile: null });
    } else if (record.own) {
      const ending: DeviceRecord = { kind: 'end-session' };
      set({ record: ending, profile: null });
      await store.save(ending).catch(() => undefined);
    } else {
      set({ record: null, profile: null, start: 'welcome' });
      await store.clear().catch(() => undefined);
    }
  }

  return {
    config,
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** The API client's `getDevice`: waits for the stored grant, so no call goes out as the member first. */
    async headers() {
      await ready;
      const { record, profile } = state;
      if (record?.kind !== 'grant') return null;
      return { secret: record.secret, ...(profile ? { profileId: profile.id } : {}) };
    },

    /** A new grant: profile mode starts on the picker. Throws when the grant can't be stored. */
    async enter(grant: DeviceGrant, own: boolean) {
      const { device, secret } = grant;
      const record: DeviceRecord = {
        kind: 'grant',
        secret,
        deviceId: device.id,
        accountId: device.accountId,
        own,
      };
      await store.save(record);
      set({ record, profile: null });
    },

    pick(profile: DeviceProfile) {
      if (state.record?.kind === 'grant') set({ profile });
    },

    /** Back to the picker, from a profile or from the paused notice. */
    unpick() {
      if (state.profile || state.paused) set({ profile: null });
    },

    /**
     * Leave profile mode through the gate: `call` is `POST /v1/device/leave`. While it runs, a call
     * refused with this grant is the leave itself (the server removes the device first), never a
     * removal that ends the member's session. Then the member's own device returns to its session;
     * any other opens on `start`. A refused leave (a wrong PIN) throws and keeps the grant.
     */
    async leave(start: DeviceState['start'], call: () => Promise<unknown>) {
      leaving = state.record?.kind === 'grant' ? state.record.secret : null;
      try {
        await call();
        set({ record: null, profile: null, start });
      } finally {
        leaving = null;
      }
      await store.clear().catch(() => undefined);
    },

    /** The member's session that was on the removed device has ended: sign in afresh. */
    async sessionEnded() {
      set({ record: null, profile: null, start: 'sign-in' });
      await store.clear().catch(() => undefined);
    },

    /** The API client's `onDeviceRefused`: `sent` is the grant the refused call carried. */
    refused(code: string, sent: { secret: string; profileId?: string | undefined }) {
      const { record, profile } = state;
      // An answer to a grant this device no longer holds, or is leaving, changes nothing.
      if (record?.kind !== 'grant' || record.secret !== sent.secret || sent.secret === leaving)
        return;
      // Paused: the app says so, then the picker.
      if (code === 'profile_paused') {
        if (profile && profile.id === sent.profileId) set({ profile: null, paused: profile });
        return;
      }
      if (code !== 'device_unknown') {
        if (profile && profile.id === sent.profileId) set({ profile: null });
        return;
      }
      void unknown(record);
    },
  };
}

export type DeviceMode = ReturnType<typeof createDeviceMode>;

export const DeviceModeContext = createContext<DeviceMode | null>(null);

/** The device's mode, inside `<AppShell>` with `devices` configured. */
export function useDeviceMode(): DeviceMode {
  const mode = useContext(DeviceModeContext);
  if (!mode) throw new Error('Profile mode needs `devices` in createAppShell.');
  return mode;
}

const OFF: DeviceState = {
  loaded: true,
  record: null,
  profile: null,
  paused: null,
  start: 'welcome',
};
const off = { subscribe: () => () => undefined, get: () => OFF };

/** The device's state, re-rendering when it changes; always member mode without `devices`. */
export function useDeviceState(mode: DeviceMode | null): DeviceState {
  const source = mode ?? off;
  return useSyncExternalStore(source.subscribe, source.get, source.get);
}
