export type ConsoleState =
  | { kind: 'missing' }
  | { kind: 'loading' | 'unreachable' | 'ready'; scene: string };
export type Store = {
  focus: 'app' | 'console';
  appScreen: 'welcome' | 'details';
  console: ConsoleState;
  viewer: boolean;
};
export type Action =
  | { type: 'focus'; focus: Store['focus'] }
  | { type: 'screen'; screen: Store['appScreen'] }
  | { type: 'retry' }
  | { type: 'result'; ok: boolean }
  | { type: 'viewer'; open: boolean };

/** In-memory results only: no URL resolution, requests or other product's fallback scene. */
export function act(store: Store, action: Action): Store {
  switch (action.type) {
    case 'focus':
      return { ...store, focus: action.focus, viewer: false };
    case 'screen':
      return { ...store, appScreen: action.screen };
    case 'retry':
      return store.console.kind === 'unreachable'
        ? { ...store, console: { ...store.console, kind: 'loading' }, viewer: false }
        : store;
    case 'result':
      return store.console.kind === 'loading'
        ? { ...store, console: { ...store.console, kind: action.ok ? 'ready' : 'unreachable' } }
        : store;
    case 'viewer':
      return store.console.kind === 'ready' ? { ...store, viewer: action.open } : store;
  }
}
