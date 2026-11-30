import { getMaintenance, MAINTENANCE_ERROR } from '@buffcore/contracts/ops';
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { type Shell, useShell } from '../context.ts';
import { MaintenanceView } from './MaintenanceView.tsx';

/**
 * Maintenance mode in the app (the kill switch `apps` is off). The app asks nothing while the apps
 * are on: any call that meets 503 `maintenance` turns the notice on. While it shows, the notice asks
 * `GET /v1/maintenance` every 30 seconds (and on Try again), and the app comes back when it says
 * the apps are on.
 */

/** How often the notice asks whether the apps are back. */
export const MAINTENANCE_CHECK_MS = 30_000;

export interface MaintenanceState {
  on: boolean;
  backBy: string | null;
}

const OFF: MaintenanceState = { on: false, backBy: null };

/** Whether the app is showing the notice, and the Owner's "back by" time. */
export function createMaintenance() {
  let state = OFF;
  const listeners = new Set<() => void>();
  const set = (next: MaintenanceState) => {
    if (next.on === state.on && next.backBy === state.backBy) return;
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    set,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** `fetch`, watching for 503 `maintenance`: the notice goes on before the caller sees it. */
    watch(doFetch: typeof fetch): typeof fetch {
      return async (input, init) => {
        const res = await doFetch(input, init);
        if (res.status !== MAINTENANCE_ERROR.status) return res;
        const body = (await res
          .clone()
          .json()
          .catch(() => null)) as { code?: string; details?: { backBy?: unknown } } | null;
        if (body?.code === MAINTENANCE_ERROR.code) {
          const backBy = body.details?.backBy;
          set({ on: true, backBy: typeof backBy === 'string' ? backBy : null });
        }
        return res;
      };
    },
  };
}

export type MaintenanceStore = ReturnType<typeof createMaintenance>;

/** The notice in place of the app while the apps are in maintenance mode. */
export function MaintenanceGate({
  store,
  children,
}: {
  store: MaintenanceStore;
  children: ReactNode;
}) {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  return state.on ? <MaintenanceScreen store={store} backBy={state.backBy} /> : children;
}

/** Ask whether the apps are back; when they are, drop what failed meanwhile and show the app. */
async function checkMaintenance(
  shell: Pick<Shell, 'api' | 'queryClient'>,
  store: MaintenanceStore,
) {
  const now = await shell.api.call(getMaintenance, {});
  if (now.maintenance) return store.set({ on: true, backBy: now.backBy });
  shell.queryClient.removeQueries();
  store.set(OFF);
}

function MaintenanceScreen({ store, backBy }: { store: MaintenanceStore; backBy: string | null }) {
  const shell = useShell();
  const [busy, setBusy] = useState(false);
  const check = () => checkMaintenance(shell, store).catch(() => undefined);

  useEffect(() => {
    const timer = setInterval(
      () => void checkMaintenance(shell, store).catch(() => undefined),
      MAINTENANCE_CHECK_MS,
    );
    return () => clearInterval(timer);
  }, [shell, store]);

  return (
    <MaintenanceView
      backBy={backBy}
      busy={busy}
      onRetry={() => {
        setBusy(true);
        void check().finally(() => setBusy(false));
      }}
    />
  );
}
