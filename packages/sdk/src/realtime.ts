import {
  readWsMessage,
  type WsMessage,
  type WsMessageDef,
  WsMessageError,
} from '@buffcore/contracts';
import { CLOSE_CODES, hello, renewTicket, welcome } from '@buffcore/contracts/realtime';
import { ApiCallError, uuidv7 } from './client.ts';
import { watchNetwork } from './network.ts';
import { storedOutbox } from './realtime-outbox.ts';
import type {
  LiveClosed,
  LiveOutbox,
  LiveOutboxMessage,
  LiveSession,
  LiveSessionOptions,
  LiveSocket,
  LiveSocketClass,
  LiveState,
} from './realtime-types.ts';

/**
 * A live session's client (REALTIME.md): starts the session, keeps its socket open
 * across drops, and moves the product's typed messages, each one once. Plain TypeScript, for the
 * browser and React Native; the app shell's `useLiveSession()` wraps it for React.
 */

/** The close codes after which the client stays closed (a bug, replaced, ended). */
const FINAL_CODES: readonly number[] = [
  CLOSE_CODES.refused,
  1009,
  CLOSE_CODES.replaced,
  CLOSE_CODES.ended,
];

/** How long to wait before reconnect `attempt` (from 0): 0.5 s doubling to 10 s, less up to half, so clients spread out. */
export function reconnectDelay(attempt: number, random = Math.random): number {
  return Math.min(10_000, 500 * 2 ** attempt) * (1 - random() / 2);
}

/** The server refused (a 4xx other than too many requests): asking again won't help. */
const refused = (error: unknown) =>
  error instanceof ApiCallError && error.status < 500 && error.status !== 429;

function globalSocket(): LiveSocketClass {
  const Socket = (globalThis as unknown as { WebSocket?: LiveSocketClass }).WebSocket;
  if (!Socket) throw new Error('startLiveSession needs a WebSocket: pass one in its options');
  return Socket;
}

/** A message as it travels, without its session id (added as it goes out). */
type Message = LiveOutboxMessage;

/** Start a live session and keep it connected until it ends or `close()`. */
export function startLiveSession<const S extends readonly WsMessageDef[]>(
  options: LiveSessionOptions<S>,
): LiveSession {
  const { api, onMessage, onState } = options;
  const Socket = options.WebSocket ?? globalSocket();
  const types = [welcome, ...options.receives];
  const silenceMs = (options.silenceSeconds ?? 25) * 1000;
  let state: LiveState = 'connecting';
  let reason: LiveClosed | undefined;
  let sessionId: string | undefined;
  /** The socket in use; events from any other are ignored. */
  let socket: LiveSocket | undefined;
  /** This socket's `welcome` has come, so messages go straight out. */
  let ready = false;
  let opened = false;
  let attempt = 0;
  let ticketRefused = false;
  /** The wait before the next reconnect, while there is one. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Runs out when the socket in use has been quiet too long. */
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let lastServerSeq = 0;
  let lastClientSeq = 0;
  /** Sent or waiting, oldest first, until a `welcome` covers them. */
  let outbox: Message[] = [];
  /** This client's own messages are numbered after this (an earlier client's last, on a resume). */
  let numberedAfter = 0;
  /** The outbox's copy in the product's storage, once the saved one is loaded. */
  let stored: ReturnType<typeof storedOutbox> | undefined;

  function setState(next: LiveState) {
    if (state === next) return;
    state = next;
    onState?.(next);
  }

  const transmit = (message: Message) =>
    socket?.send(JSON.stringify({ ...message, sid: sessionId }));

  /** Stop for good: no socket, no timer, no reconnect. */
  function finish(why: LiveClosed | undefined) {
    if (state === 'closed') return;
    reason = why;
    clearTimeout(timer);
    clearTimeout(quiet);
    unwatch();
    socket?.close(1000);
    socket = undefined;
    ready = false;
    setState('closed');
  }

  function later(ms: number) {
    if (state === 'closed') return; // closed while a ticket was on its way
    setState(opened ? 'reconnecting' : 'connecting');
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void connect();
    }, ms);
  }

  /** Open a socket with the start's ticket, or a fresh one; a failure tries again later. */
  async function connect(ticket?: string) {
    try {
      const params = { sessionId: sessionId as string };
      const wsTicket = ticket ?? (await api.call(renewTicket, { params })).wsTicket;
      if (state === 'closed') return;
      const base = api.baseUrl.replace(/^http/, 'ws');
      listen(new Socket(`${base}${options.path}?ticket=${encodeURIComponent(wsTicket)}`));
    } catch (error) {
      if (refused(error)) finish({ error });
      else later(reconnectDelay(attempt++));
    }
  }

  function listen(ws: LiveSocket) {
    socket = ws;
    ready = false;
    // Any frame, the server's beat included, shows the socket is alive; silence means it isn't.
    const heard = () => {
      clearTimeout(quiet);
      quiet = setTimeout(abandon, silenceMs);
    };
    heard();
    ws.onopen = () => {
      if (ws !== socket) return;
      heard();
      // `hello` is never logged, so its `seq` only has to be valid.
      const at = new Date().toISOString();
      const first = { t: hello.t, id: uuidv7(), seq: 1, sid: sessionId, at, lastServerSeq };
      ws.send(JSON.stringify(first));
    };
    ws.onmessage = (event) => {
      if (ws !== socket) return;
      heard();
      receive(event.data);
    };
    ws.onclose = (event) => {
      if (ws === socket) dropped(event.code);
    };
  }

  function receive(frame: unknown) {
    let message: Message;
    try {
      message = readWsMessage(types, frame) as Message;
    } catch (error) {
      // The server's `BEAT`, or a type this app doesn't know (an older app on a newer API): skip it.
      if (error instanceof WsMessageError) return;
      throw error;
    }
    if (message.t === welcome.t) {
      lastServerSeq = Math.max(lastServerSeq, message.seq);
      return welcomed(message.lastClientSeq as number);
    }
    if (message.seq <= lastServerSeq) return; // delivered already
    lastServerSeq = message.seq;
    onMessage?.(message as WsMessage<S[number]>);
  }

  /** Number this client's own messages on after `seq`, where an earlier client got to. */
  function numberOnAfter(seq: number) {
    const by = seq - numberedAfter;
    if (by <= 0) return;
    for (const message of outbox) if (message.seq > numberedAfter) message.seq += by;
    lastClientSeq += by;
    numberedAfter = seq;
  }

  /**
   * Resuming after a reload: what the earlier page saved goes first, and this one numbers on. A
   * copy that can't be read is left as it is, never written over, and this one stays in memory.
   */
  async function restore(storage: LiveOutbox, id: string) {
    const kept = storedOutbox(storage, id, () => outbox);
    const saved = await kept.load();
    if (state === 'closed' || !saved) return;
    numberOnAfter(saved.at(-1)?.seq ?? 0);
    outbox = [...saved, ...outbox];
    stored = kept;
    stored.save();
  }

  /** The server logged up to `logged`: drop that, send the rest in order, then say it's open. */
  function welcomed(logged: number) {
    // Nothing went out before the first welcome: what the session logged came from an earlier
    // client (a session resumed after a reload), so this one numbers on after it.
    if (!opened) numberOnAfter(logged);
    outbox = outbox.filter((message) => message.seq > logged);
    stored?.save();
    ready = true;
    opened = true;
    attempt = 0;
    ticketRefused = false;
    for (const message of outbox) transmit(message);
    setState('open');
  }

  function dropped(code: number) {
    socket = undefined;
    ready = false;
    clearTimeout(quiet);
    if (FINAL_CODES.includes(code)) {
      // Ended, or a frame refused: what waits will never be logged, and a refused message must
      // not come back on a resume. A replaced socket's session goes on elsewhere: keep its copy.
      if (code !== CLOSE_CODES.replaced) {
        outbox = [];
        stored?.save();
      }
      return finish({ code });
    }
    // A refused ticket is renewed right away, once in a row; anything else waits its turn.
    const now = code === CLOSE_CODES.ticket && !ticketRefused;
    ticketRefused = code === CLOSE_CODES.ticket;
    later(now ? 0 : reconnectDelay(attempt++));
  }

  /** Give up on a socket that went quiet, or as the device goes offline, and reconnect. */
  function abandon() {
    if (!socket) return;
    socket.close();
    dropped(1006); // as a dropped network closes it
  }

  const unwatch = watchNetwork({
    offline: abandon,
    // Back online: a reconnect that is waiting goes now, from the shortest wait.
    online: () => {
      attempt = 0;
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      void connect();
    },
  });

  options.start().then(
    async (started) => {
      if (state === 'closed') return;
      sessionId = started.sessionId;
      if (options.outbox) await restore(options.outbox, started.sessionId);
      void connect(started.wsTicket);
    },
    (error: unknown) => finish({ error }),
  );

  return {
    get state() {
      return state;
    },
    get sessionId() {
      return sessionId;
    },
    get reason() {
      return reason;
    },
    send(def, fields) {
      if (state === 'closed') return;
      const at = new Date().toISOString();
      const message = { ...fields, t: def.t, id: uuidv7(), seq: lastClientSeq + 1, at };
      // Checked now, so a bug shows where it is made. Before the start answers, the session's
      // id is unknown: the message's own UUID stands in for the check.
      def.schema.parse({ ...message, sid: sessionId ?? message.id });
      lastClientSeq = message.seq;
      outbox.push(message);
      stored?.save();
      if (ready) transmit(message);
    },
    close: () => finish(undefined),
  };
}
