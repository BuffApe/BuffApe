import type { State, Store } from './store.ts';
export const states: State[] = ['default', 'long', 'disabled'];
export function seed(state: State): Store {
  return {
    state,
    selected: { prototype: 'app', agents: 'setup', phone: 'preview' },
    sort: 'name',
    ascending: true,
  };
}
