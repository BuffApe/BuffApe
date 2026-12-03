import {
  type Attachment,
  type Chat,
  chatSchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useCallback, useRef, useState } from 'react';
import type { StudioAppProps } from './StudioApp.tsx';
import { endedChat } from './turn-fact.ts';
import { usePolling } from './usePolling.ts';

/** The studio must fail to answer this many reads in a row before the panel says so. */
export const MISSES = 3;

export { usePolling } from './usePolling.ts';

/** Keep a local echo until a different stored user message arrives, independent of history length. */
export function useEcho(
  chat: Chat,
  post: (
    text: string,
    waitForRefresh?: false,
    attachments?: readonly Attachment[],
  ) => Promise<boolean>,
) {
  const [echo, setEcho] = useState<{
    id: string;
    page: string;
    previous?: Chat['messages'][number];
    text: string;
    at: string;
  }>();
  const sending = useRef<{ id: string } | undefined>(undefined);
  const clear = useCallback((text: string) => {
    setEcho((current) => (current?.text === text ? undefined : current));
  }, []);
  const send = async (
    text: string,
    waitForRefresh?: false,
    attachments?: readonly Attachment[],
  ) => {
    if (chat.state === 'running' || sending.current?.id === chat.id || pending) return false;
    const request = { id: chat.id };
    sending.current = request;
    const next = {
      id: chat.id,
      page: chat.page,
      previous: chat.messages.findLast((message) => message.from === 'you'),
      text,
      at: new Date().toISOString(),
    };
    setEcho(next);
    try {
      const posted = attachments
        ? post(text, waitForRefresh, attachments)
        : waitForRefresh === false
          ? post(text, false)
          : post(text);
      if (await posted) return true;
    } catch {
      // A refused or interrupted send leaves the composer draft available for retry.
    } finally {
      if (sending.current === request) sending.current = undefined;
    }
    setEcho((current) => (current === next ? undefined : current));
    return false;
  };
  const last = chat.messages.findLast((message) => message.from === 'you');
  const pending =
    echo?.page === chat.page &&
    echo.id === chat.id &&
    last?.at === echo.previous?.at &&
    last?.text === echo.previous?.text;
  return {
    clear,
    send,
    sending: !!pending,
    chat: pending
      ? {
          ...chat,
          messages: [...chat.messages, { from: 'you' as const, text: echo.text, at: echo.at }],
        }
      : chat,
  };
}

export function useChatRead(props: StudioAppProps, id: string | null | undefined) {
  const [chat, setChat] = useState<Chat>();
  const [trouble, setTrouble] = useState(false);
  const misses = useRef(0);
  const fetch = props.fetch ?? globalThis.fetch;
  const read = useCallback(
    async (signal: AbortSignal) => {
      if (!id) return;
      try {
        const res = await fetch(`/api/chats/${id}`, {
          headers: { [workbenchApi.tokenHeader]: props.token },
          signal,
        });
        if (signal.aborted) return;
        if (!res.ok) throw new Error('Chat read failed');
        const next = chatSchema.parse(await res.json());
        if (!signal.aborted) {
          misses.current = 0;
          setChat(endedChat(next));
          setTrouble(false);
        }
      } catch {
        throw new Error('Chat read failed');
      }
    },
    [id, fetch, props.token],
  );
  const refresh = usePolling(
    read,
    props.every ?? (chat?.state === 'running' ? 1000 : 5000),
    () => {
      misses.current += 1;
      if (misses.current >= MISSES) setTrouble(true);
    },
    JSON.stringify([props.token, id]),
  );
  return {
    chat: chat?.id === id ? chat : undefined,
    trouble: !!id && trouble,
    refresh,
  };
}
