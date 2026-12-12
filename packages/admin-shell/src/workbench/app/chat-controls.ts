import type { Chat } from '@buffcore/contracts/workbench';
import { useEffect, useRef, useState } from 'react';
import type { TurnControls } from '../studio/frame/panelControls.ts';
import type { StudioActions } from './actions.ts';

export function useChatControls(
  chat: Chat,
  actions: StudioActions,
  refresh: () => Promise<void>,
  canSave = false,
): TurnControls {
  const [notice, setNotice] = useState<{
    id: string;
    at?: string;
    stuck?: string;
    cleared?: boolean;
  }>();
  const lastYou = chat.messages.findLast((m) => m.from === 'you')?.at;
  const seconds = useElapsed(chat.state === 'running', lastYou);
  useEffect(() => {
    setNotice((current) => {
      if (current?.id !== chat.id) return undefined;
      if (current.at === undefined) return { ...current, at: lastYou };
      return current.at === lastYou ? current : undefined;
    });
  }, [chat.id, lastYou]);
  const stop = useStopRequest(chat.id, async (confirm, signal) => {
    const result = await actions.stop(chat.id, confirm, signal);
    if (signal.aborted) return;
    if (result?.confirmation) setNotice({ id: chat.id, at: lastYou, stuck: result.confirmation });
    else if (result?.ok) {
      setNotice({ id: chat.id, at: lastYou, cleared: !!confirm });
      await refresh();
    }
  });
  const save = useSaveChange(chat, actions.save, refresh, canSave);
  return {
    ...(notice?.id === chat.id ? notice : {}),
    seconds,
    ...(chat.state === 'running' && chat.steps ? { steps: chat.steps } : {}),
    ...stop,
    ...save,
    onWait: () => setNotice(undefined),
  };
}

function useSaveChange(
  chat: Chat,
  save: StudioActions['save'],
  refresh: () => Promise<void>,
  canSave: boolean,
): Pick<TurnControls, 'save'> {
  const [result, setResult] = useState<{ key: string; count?: number }>();
  const [saving, setSaving] = useState<string>();
  const request = useRef<string | undefined>(undefined);
  const lastYou = chat.messages.findLastIndex((message) => message.from === 'you');
  const last = chat.messages.slice(lastYou + 1).findLast((message) => message.end);
  const { change } = chat;
  if (!change || !canSave || !last?.end?.unsaved || chat.state === 'running') return {};
  const key = `${chat.id}/${last.at}`;
  return {
    save: {
      saving: saving === key,
      ...(result?.key === key ? { result } : {}),
      onSave: async () => {
        if (request.current) return;
        request.current = key;
        setSaving(key);
        try {
          const answer = await save('build', undefined, undefined, change);
          setResult({ key, count: answer.ok ? 0 : (answer.count ?? last.end?.unsaved?.count) });
          await refresh();
        } finally {
          request.current = undefined;
          setSaving(undefined);
        }
      },
    },
  };
}

function useElapsed(running: boolean, at?: string) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return at ? Math.max(0, Math.floor((now - Date.parse(at)) / 1000)) : 0;
}

function useStopRequest(
  id: string,
  perform: (confirm: boolean | undefined, signal: AbortSignal) => Promise<void>,
) {
  const request = useRef<AbortController | undefined>(undefined);
  const active = useRef<string | undefined>(id);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    active.current = id;
    setStopping(false);
    return () => {
      active.current = undefined;
      request.current?.abort();
      request.current = undefined;
    };
  }, [id]);
  const onStop = async (confirm?: boolean) => {
    if (!id || active.current !== id || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStopping(true);
    try {
      await perform(confirm, controller.signal);
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setStopping(false);
      }
    }
  };
  return { stopping, onStop };
}
