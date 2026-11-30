import type { WsFields, WsMessage, WsMessageDef } from '@buffcore/contracts';
import { CLOSE_CODES, welcome } from '@buffcore/contracts/realtime';
import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import type { Heard } from './fanout.ts';
import { append, lastClientSeq, lastSeq, type Message, missed } from './log.ts';
import { markEnded } from './sessions.ts';

/**
 * A live socket as BuffCore uses it: the `ws` WebSocket `@fastify/websocket` hands a route's
 * handler. A product's own socket route (e.g. a media stream) types its socket with this.
 */
export interface Socket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  ping(): void;
  terminate(): void;
  on(event: 'message', listener: (data: Buffer, isBinary: boolean) => void): void;
  on(event: 'close' | 'pong', listener: () => void): void;
}

const OPEN = 1;
const isOpen = (socket: Socket) => socket.readyState === OPEN;

/**
 * Sockets the server closed (refused, replaced, ended, failed). Frames that were still on their
 * way are dropped, and the client sends again what wasn't logged. A client's own close isn't
 * here: what it sent before closing is still handled.
 */
const closedByServer = new WeakSet<Socket>();

export function closeSocket(socket: Socket, code: number, reason: string): void {
  closedByServer.add(socket);
  socket.close(code, reason);
}

export const serverClosed = (socket: Socket) => closedByServer.has(socket);

/** Runs jobs one at a time, in the order they were given. */
function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return {
    idle: () => pending === 0,
    run<T>(job: () => Promise<T>): Promise<T> {
      pending++;
      const result = tail.then(job).finally(() => {
        pending--;
      });
      tail = result.catch(() => undefined);
      return result;
    },
  };
}

/** A session's state on this API instance (one socket per session, on one instance). */
interface Live {
  /** The socket that answered `hello` last, while it is open. */
  socket: Socket | undefined;
  /** When it answered: a socket that answers later on another instance replaces it. */
  attachedAt: number;
  /** The log's last `seq`: read once, then counted here, read again when another instance wrote. */
  lastSeq: number | undefined;
  /** The last server `seq` sent on the socket. */
  sent: number;
  /** Another instance wrote to the log since: the socket gets the log's messages in order first. */
  behind: boolean;
  /** Log writes and sends, one at a time, so the log and the socket keep one order. */
  writes: ReturnType<typeof serial>;
  /** Client messages, handled one at a time, in order. */
  frames: ReturnType<typeof serial>;
}

export type Lives = ReturnType<typeof createLives>;

/**
 * The live sessions on this API instance. Everything that writes a session's log or its socket
 * goes through the session's `writes` queue, so a resend never races a new message: nothing is
 * sent twice or skipped. A session with no socket and nothing queued is forgotten. With several
 * instances, `tell` says to the others what happened to a session, and `hear` acts on what they
 * say about a session whose socket is here (`fanout.ts`).
 */
export function createLives(app: App, tell: (sessionId: string, event: Heard) => void) {
  const lives = new Map<string, Live>();

  /** Forget a session that has no socket here and nothing queued. */
  function forget(sessionId: string, live: Live) {
    if (lives.get(sessionId) === live && !live.socket && live.writes.idle() && live.frames.idle())
      lives.delete(sessionId);
  }

  function queue<T>(
    sessionId: string,
    which: 'writes' | 'frames',
    job: (live: Live) => Promise<T>,
  ) {
    let live = lives.get(sessionId);
    if (!live) {
      live = {
        socket: undefined,
        attachedAt: 0,
        lastSeq: undefined,
        sent: 0,
        behind: false,
        writes: serial(),
        frames: serial(),
      };
      lives.set(sessionId, live);
    }
    const it = live;
    return it[which].run(() => job(it)).finally(() => forget(sessionId, it));
  }

  /**
   * Log a message at the next `seq` (inside `writes`); `make` builds it from that `seq`. When
   * another instance took that `seq`, read the log's last again and take the next.
   */
  async function log(
    live: Live,
    sessionId: string,
    sender: 'client' | 'server',
    make: (seq: number) => Message,
  ) {
    const em = app.orm.em.fork();
    for (;;) {
      if (live.lastSeq === undefined) {
        live.lastSeq = await lastSeq(em, sessionId);
        live.behind = true;
      }
      const message = make(live.lastSeq + 1);
      const added = await append(em, { sessionId, seq: live.lastSeq + 1, sender, message });
      if (added === 'added') live.lastSeq += 1;
      if (added !== 'taken') return added === 'added' ? message : undefined;
      live.lastSeq = undefined;
    }
  }

  const serverMessage =
    <D extends WsMessageDef>(sessionId: string, def: D, fields: WsFields<D>) =>
    (seq: number) =>
      def.schema.parse({
        ...fields,
        t: def.t,
        id: uuidv7(),
        seq,
        sid: sessionId,
        at: new Date().toISOString(),
      }) as Message;

  const push = (socket: Socket | undefined, message: Message) => {
    if (socket && isOpen(socket)) socket.send(JSON.stringify(message));
  };

  /**
   * Send the socket what it hasn't had, in the log's order: `message` alone when nothing else was
   * written meanwhile, or every server message after the last it got when another instance wrote.
   */
  async function deliver(live: Live, sessionId: string, message?: Message) {
    const socket = live.socket;
    if (!socket || !isOpen(socket)) return;
    const next =
      message && !live.behind ? [message] : await missed(app.orm.em.fork(), sessionId, live.sent);
    for (const m of next.filter((m) => m.seq > live.sent)) {
      push(socket, m);
      live.sent = m.seq;
    }
    live.behind = false;
  }

  return {
    /** Log a server message and send it on the session's socket, here or on another instance. */
    send<D extends WsMessageDef>(sessionId: string, def: D, fields: WsFields<D>) {
      return queue(sessionId, 'writes', async (live) => {
        const message = await log(live, sessionId, 'server', serverMessage(sessionId, def, fields));
        if (live.socket) await deliver(live, sessionId, message);
        // The session's socket may be on another instance (a reconnect there, maybe just now).
        tell(sessionId, { e: 'sent' });
        return message as WsMessage<D>;
      });
    },

    /** Log a client message; false for a duplicate (its `id` is already logged). */
    receive(sessionId: string, message: Message) {
      return queue(sessionId, 'writes', async (live) =>
        Boolean(await log(live, sessionId, 'client', () => message)),
      );
    },

    /** Handle a client frame after the frames before it. */
    frame<T>(sessionId: string, job: () => Promise<T>) {
      return queue(sessionId, 'frames', job);
    },

    /**
     * Answer `hello` on a new socket: replace the session's old socket (here, or on another
     * instance), log `welcome` with the last client `seq` logged, and send what the client missed
     * with it, in the log's order (another instance may log on either side of the `welcome`).
     */
    attach(sessionId: string, socket: Socket, lastServerSeq: number) {
      return queue(sessionId, 'writes', async (live) => {
        if (live.socket && live.socket !== socket)
          closeSocket(live.socket, CLOSE_CODES.replaced, 'replaced');
        const em = app.orm.em.fork();
        const lastClient = await lastClientSeq(em, sessionId);
        const answer = (await log(
          live,
          sessionId,
          'server',
          serverMessage(sessionId, welcome, { lastClientSeq: lastClient }),
        )) as Message;
        const resend = await missed(em, sessionId, lastServerSeq);
        for (const m of resend.filter((m) => m.seq < answer.seq)) push(socket, m);
        push(socket, answer);
        for (const m of resend.filter((m) => m.seq > answer.seq)) push(socket, m);
        live.sent = Math.max(answer.seq, ...resend.map((m) => m.seq));
        live.behind = false;
        // A socket that closed meanwhile is never the session's: its `close` has come and gone.
        if (isOpen(socket)) {
          live.socket = socket;
          live.attachedAt = Date.now();
          tell(sessionId, { e: 'replaced', at: live.attachedAt });
        }
      });
    },

    /** A socket closed: the session has none on this instance until the next `hello`. */
    detach(sessionId: string, socket: Socket) {
      const live = lives.get(sessionId);
      if (live?.socket !== socket) return;
      live.socket = undefined;
      forget(sessionId, live);
    },

    /** End the session after what is queued: record the outcome and close its socket, wherever it is. */
    end(sessionId: string, outcome: string) {
      return queue(sessionId, 'writes', async (live) => {
        await markEnded(app, sessionId, outcome);
        if (live.socket) closeSocket(live.socket, CLOSE_CODES.ended, 'ended');
        tell(sessionId, { e: 'ended' });
        live.socket = undefined;
      });
    },

    /** What another instance said about a session whose socket is here. */
    hear(sessionId: string, event: Heard) {
      if (!lives.get(sessionId)?.socket) return;
      void queue(sessionId, 'writes', async (live) => {
        const socket = live.socket;
        if (!socket) return;
        if (event.e === 'sent') {
          live.lastSeq = undefined;
          live.behind = true;
          return deliver(live, sessionId);
        }
        if (event.e === 'replaced' && event.at <= live.attachedAt) return;
        if (event.e === 'ended') closeSocket(socket, CLOSE_CODES.ended, 'ended');
        else closeSocket(socket, CLOSE_CODES.replaced, 'replaced');
        live.socket = undefined;
      }).catch((error: unknown) =>
        app.log.warn({ sessionId, error: { message: String(error) } }, 'realtime fan-out'),
      );
    },
  };
}
