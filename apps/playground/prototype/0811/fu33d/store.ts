import { type State, seed } from './seeds.ts';
export type Store = ReturnType<typeof seed>;
export type Action = { type: 'show'; state: State };
export function act(_store: Store, action: Action): Store {
  return seed(action.state);
}
