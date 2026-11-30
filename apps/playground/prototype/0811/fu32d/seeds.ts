import { act, hasQuestion, type Store } from './store.ts';

export const states = ['empty', 'choice', 'text', 'pending', 'delegated', 'failed'] as const;
export type State = (typeof states)[number];

export function seed(name: State, emptyProse = 'None at the moment.'): Store {
  const base: Store = {
    level: 'guide',
    requests: [],
    draft: '',
    questions: [
      { id: 'pilot', prompt: 'pilot', kind: 'choice', status: 'open' },
      { id: 'invite', prompt: 'invite', kind: 'choice', status: 'open' },
    ],
  };
  if (name === 'empty')
    return { ...base, questions: hasQuestion(emptyProse) ? base.questions : [] };
  if (name === 'text')
    return {
      ...base,
      questions: [{ id: 'success', prompt: 'success', kind: 'text', status: 'open' }],
    };
  if (name === 'choice') return base;
  const pending = act(base, { type: 'choose', id: 'pilot' });
  return name === 'pending'
    ? pending
    : act(pending, { type: 'settle', requestId: 'request-1', ok: name === 'delegated' });
}
