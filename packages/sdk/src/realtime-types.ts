import type { WsFields, WsMessage, WsMessageDef } from '@buffcore/contracts';
import type { LiveSessionStart } from '@buffcore/contracts/realtime';
import type { Client } from './client.ts';

/** What a product gives a live session and gets back (`startLiveSession`, in `realtime.ts`). */

/** `connecting` until the first `welcome`; `reconnecting` while a dropped socket comes back. */
export type LiveState = 'connecting' | 'open' | 'reconnecting' | 'closed';

/**
 * Why a session closed, unless the product closed it: the server's close code (4400 or 1009
 * refused, 4409 replaced, 4410 ended), or the error that stopped it (the start route failed, or a
 * ticket was refused, e.g. `session_ended`).
 */
export type LiveClosed = { code: number } | { error: unknown };

/** The WebSocket the client uses: the browser's, React Native's and Node's all fit. */
export interface LiveSocket {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export type LiveSocketClass = new (url: string) => LiveSocket;

/** A message as the outbox keeps it: the envelope without its session id, and the type's fields. */
export type LiveOutboxMessage = Record<string, unknown> & { t: string; id: string; seq: number };

/**
 * The product's storage for a session's outbox (e.g. localStorage, AsyncStorage), so messages no
 * `welcome` has covered outlive a reload. Either method may be async. A failure is logged and the
 * session goes on in memory.
 */
export interface LiveOutbox {
  /** The session's saved messages, oldest first; `[]` or `null` when there are none. */
  load(sessionId: string): LiveOutboxMessage[] | null | Promise<LiveOutboxMessage[] | null>;
  /** Replace the session's saved messages; `[]` means none wait (remove its entry). */
  save(sessionId: string, messages: LiveOutboxMessage[]): void | Promise<void>;
}

export interface LiveSessionOptions<S extends readonly WsMessageDef[]> {
  /** The API client: its base URL for the socket, and `renewTicket` before each reconnect. */
  api: Client;
  /**
   * Start the session with the product's start route: `() => api.call(startTutor, { body })`. To
   * resume one (after a reload), answer its id with a ticket from `renewTicket`: the server then
   * resends all its messages.
   */
  start: () => Promise<LiveSessionStart>;
  /** The socket's path, as in the product's `defineRealtime`, e.g. `/v1/tutor/ws`. */
  path: `/v1/${string}`;
  /** The server message types this client reads (`welcome` is BuffCore's, handled here). */
  receives: S;
  /** Each server message, once, in order. */
  onMessage?: (message: WsMessage<S[number]>) => void;
  /** The connection state changed. */
  onState?: (state: LiveState) => void;
  /**
   * Keep the outbox in the product's storage: what no `welcome` has covered outlives a reload and
   * goes out, first and in order, when the session resumes. Without it nothing is stored.
   */
  outbox?: LiveOutbox;
  /** Where `WebSocket` is not a global, and in tests. */
  WebSocket?: LiveSocketClass;
  /**
   * How long a socket may stay quiet before it is taken as dead and replaced, in seconds
   * (default 25; the server beats every 10). Tests shorten it.
   */
  silenceSeconds?: number;
}

export interface LiveSession {
  readonly state: LiveState;
  /** Known once the start route answers. */
  readonly sessionId: string | undefined;
  /** Why it closed, when the server or a failure closed it. */
  readonly reason: LiveClosed | undefined;
  /**
   * Send a message: numbered, checked by its type's schema (a bug throws here), and kept until a
   * `welcome` says the server logged it. While the socket is down it waits and goes out, once, on
   * reconnect. Ignored once the session has closed.
   */
  send<D extends WsMessageDef>(def: D, fields: WsFields<D>): void;
  /** Close for good: no reconnect. */
  close(): void;
}
