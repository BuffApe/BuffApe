import type { WsFields, WsMessageDef } from '@buffcore/contracts';
import {
  type LiveClosed,
  type LiveSession,
  type LiveSessionOptions,
  type LiveState,
  startLiveSession,
} from '@buffcore/sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShell } from './context.ts';

export type UseLiveSessionOptions<S extends readonly WsMessageDef[]> = Pick<
  LiveSessionOptions<S>,
  'start' | 'path' | 'receives' | 'onMessage' | 'outbox'
>;

export interface LiveSessionView {
  /** Show a notice while `reconnecting` (e.g. "Reconnecting… keep working."); the page stays usable. */
  state: LiveState;
  /** Set once the session is open. */
  sessionId: string | undefined;
  /** Why it closed, when the server or a failure closed it. */
  reason: LiveClosed | undefined;
  /** Send a message; it waits while the socket is down and goes out once. */
  send<D extends WsMessageDef>(def: D, fields: WsFields<D>): void;
}

type Pending = [WsMessageDef, Record<string, unknown>];

/**
 * A live session while the component is mounted (REALTIME.md): started on mount with
 * the product's start route, closed on unmount. `onMessage` gets each server message once (the
 * latest `onMessage` given). The options are read on mount: to start another session, remount
 * (give the component a new `key`). Inside `<AppShell>` only.
 */
export function useLiveSession<const S extends readonly WsMessageDef[]>(
  options: UseLiveSessionOptions<S>,
): LiveSessionView {
  const { api } = useShell();
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const live = useRef<LiveSession | undefined>(undefined);
  // Sends from children's mount effects, which run before this hook's: they go out first.
  const pending = useRef<Pending[]>([]);
  const [view, setView] = useState<Omit<LiveSessionView, 'send'>>({
    state: 'connecting',
    sessionId: undefined,
    reason: undefined,
  });

  useEffect(() => {
    const { start, path, receives, outbox } = latest.current;
    const session: LiveSession = startLiveSession({
      api,
      start,
      path,
      receives,
      outbox,
      onMessage: (message) => latest.current.onMessage?.(message),
      onState: (state) => {
        if (live.current !== session) return;
        setView({ state, sessionId: session.sessionId, reason: session.reason });
      },
    });
    live.current = session;
    for (const [def, fields] of pending.current.splice(0)) session.send(def, fields as never);
    return () => {
      live.current = undefined;
      session.close();
    };
  }, [api]);

  const send = useCallback<LiveSessionView['send']>((def, fields) => {
    if (live.current) live.current.send(def, fields);
    else pending.current.push([def, fields as Record<string, unknown>]);
  }, []);

  return { ...view, send };
}
