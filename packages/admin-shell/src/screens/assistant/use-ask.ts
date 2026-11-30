import { type AssistantAsk, askAssistant, getAsk } from '@buffcore/contracts/automation';
import type { Client } from '@buffcore/sdk';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

export function useAsk(api: Client) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState('');
  const [asked, setAsked] = useState<AssistantAsk>();
  const send = useAction(api, askAssistant);
  const read = useRoute(
    api,
    getAsk,
    { params: { askId: asked?.id ?? '' } },
    {
      enabled: Boolean(asked),
      retry: false,
      refetchInterval: (query) =>
        query.state.data?.state === 'asking' || query.state.data?.plan?.stage === 'running'
          ? 1000
          : false,
    },
  );
  const update = (next: AssistantAsk) => {
    setAsked(next);
    cache.setQueryData(['GET', getAsk.path, { params: { askId: next.id } }, api.locale()], next);
  };
  const ask = async (question: string) => {
    if (send.isPending) return;
    try {
      setAsked(await send.mutateAsync({ body: { question } }));
    } catch {
      /* The mutation's error is rendered below. */
    }
  };
  const clear = () => {
    setAsked(undefined);
    setDraft('');
    send.reset();
  };
  return { draft, setDraft, asked, send, read, ask, clear, update };
}
