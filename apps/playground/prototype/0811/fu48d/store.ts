export const groups = ['prototype', 'agents', 'phone'] as const;
export type Group = (typeof groups)[number];
export const tabs = {
  prototype: ['app', 'console', 'data'],
  agents: ['setup', 'chats', 'history'],
  phone: ['preview', 'comments'],
} as const;
export type State = 'default' | 'long' | 'disabled';
export type Store = {
  state: State;
  selected: Record<Group, string>;
  sort: 'name' | 'status';
  ascending: boolean;
};
export type Action =
  | { type: 'select'; group: Group; tab: string }
  | { type: 'sort'; column: Store['sort'] };
export function act(store: Store, action: Action): Store {
  if (action.type === 'select') {
    if (store.state === 'disabled' || action.tab === 'history') return store;
    if (!(tabs[action.group] as readonly string[]).includes(action.tab)) return store;
    return { ...store, selected: { ...store.selected, [action.group]: action.tab } };
  }
  return {
    ...store,
    sort: action.column,
    ascending: store.sort === action.column ? !store.ascending : true,
  };
}
export const rows = [
  { id: 'changes', name: 'changes', status: 'ready' },
  { id: 'brief', name: 'brief', status: 'draft' },
] as const;
export function sortedRows(store: Store, locale: string, label: (key: string) => string) {
  const compare = new Intl.Collator(locale);
  return [...rows].sort(
    (a, b) =>
      compare.compare(label(a[store.sort]), label(b[store.sort])) * (store.ascending ? 1 : -1),
  );
}
