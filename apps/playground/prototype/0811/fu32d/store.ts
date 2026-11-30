// Synthetic state only. Nothing here grants an approval or starts an agent.
export type Question = {
  id: string;
  prompt: 'pilot' | 'invite' | 'success';
  kind: 'choice' | 'text';
  status: 'open' | 'pending' | 'delegated' | 'failed';
};
export type Store = {
  level: 'guide';
  questions: Question[];
  requests: { id: string; questionId: string }[];
  composer?: string;
  draft: string;
};
export type Action =
  | { type: 'answer'; id: string }
  | { type: 'choose'; id: string }
  | { type: 'settle'; requestId: string; ok: boolean }
  | { type: 'draft'; value: string };

/** Only the documented empty prose in this drawing; this is not the served parser. */
export function hasQuestion(text: string): boolean {
  return !['', 'none at the moment', 'ninguna por el momento'].includes(
    text.trim().replace(/[.!]$/, '').toLocaleLowerCase('en'),
  );
}

export function act(state: Store, action: Action): Store {
  if (action.type === 'draft') return { ...state, draft: action.value };
  if (action.type === 'settle') {
    const request = state.requests.find((r) => r.id === action.requestId);
    if (
      !request ||
      state.requests.findLast((r) => r.questionId === request.questionId)?.id !== request.id
    )
      return state;
    return {
      ...state,
      questions: state.questions.map((q) =>
        q.id === request.questionId && q.status === 'pending'
          ? { ...q, status: action.ok ? 'delegated' : 'failed' }
          : q,
      ),
    };
  }
  const question = state.questions.find((q) => q.id === action.id);
  if (!question || question.status === 'pending') return state;
  if (action.type === 'answer')
    return {
      ...state,
      composer: question.id,
      draft: state.composer === question.id ? state.draft : '',
    };
  if (question.kind !== 'choice' || !['open', 'failed'].includes(question.status)) return state;
  return {
    ...state,
    composer: undefined,
    requests: [
      ...state.requests,
      { id: `request-${state.requests.length + 1}`, questionId: question.id },
    ],
    questions: state.questions.map((q) => (q.id === question.id ? { ...q, status: 'pending' } : q)),
  };
}
