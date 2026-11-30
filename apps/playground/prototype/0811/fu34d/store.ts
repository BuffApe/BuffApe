export type State = 'closed' | 'complete' | 'partial' | 'long';
export interface Store {
  state: State;
  changeOpen: boolean;
  journeyOpen: boolean;
}
export type Action = { type: 'change' | 'journey' } | { type: 'show'; state: State };
export const states: State[] = ['closed', 'complete', 'partial', 'long'];
export const seed = (state: State): Store => ({
  state,
  changeOpen: state !== 'closed',
  journeyOpen: state !== 'closed',
});
export function act(store: Store, action: Action): Store {
  if (action.type === 'show') return seed(action.state);
  if (action.type === 'change') return { ...store, changeOpen: !store.changeOpen };
  return { ...store, journeyOpen: !store.journeyOpen };
}
