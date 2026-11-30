export const controls = ['project', 'help', 'live', 'chats', 'validation', 'fallback'] as const;
export type Control = (typeof controls)[number];
export type Cause = 'setup' | 'rights' | 'unknown' | 'notBuilt' | 'external';
export type Store = { live: 'setup' | 'rights' | 'unknown'; reading: Control | null };
export type Action = { type: 'read'; control: Control } | { type: 'activate'; control: Control };
export function cause(store: Store, control: Control): Cause {
  if (control === 'live') return store.live;
  if (control === 'validation' || control === 'fallback') return 'external';
  return 'notBuilt';
}
export function act(store: Store, action: Action): Store {
  // An unavailable control has no mutation path, even in this drawing.
  return action.type === 'read' ? { ...store, reading: action.control } : store;
}
export const policies = { validation: true, fallback: true } as const;
