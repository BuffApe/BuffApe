import { readWsMessage, WsMessageError } from '@buffcore/contracts';
import { BEAT, CLOSE_CODES, hello } from '@buffcore/contracts/realtime';
import type { App, FastifyInstance } from '@buffcore/server';
import websocket from '@fastify/websocket';
import type { LiveSession, RealtimeConfig } from './config.ts';
import { RtSession } from './entities.ts';
import { type Fanout, startFanout } from './fanout.ts';
import { closeSocket, createLives, type Lives, type Socket, serverClosed } from './live.ts';
import type { Message } from './log.ts';
import { type Ticket, takeTicket } from './sessions.ts';

/** Messages are short text; a bigger frame closes the socket with 1009. */
const MAX_FRAME_BYTES = 64 * 1024;

interface Realtime {
  app: App;
  config: RealtimeConfig;
  lives: Lives;
}

interface Connection {
  sessionId: string;
  receive(frame: unknown): Promise<void>;
}

/**
 * The session socket (REALTIME.md) at the product's path: opened with a ticket, then
 * `hello`, then the product's messages, each checked by its type's schema before it is logged
 * and handled.
 */
export function socketPlugin(config: RealtimeConfig) {
  return async (fastify: FastifyInstance, app: App) => {
    // The other API instances hear what happens here, and this one what happens there.
    let fanout: Fanout | undefined;
    const lives = createLives(app, (sessionId, event) => fanout?.tell(sessionId, event));
    fanout = await startFanout(app, lives.hear);
    fastify.addHook('onClose', () => fanout?.close());
    const rt: Realtime = { app, config, lives };
    await fastify.register(websocket, { options: { maxPayload: MAX_FRAME_BYTES } });
    fastify.get(config.path, { websocket: true }, (socket: Socket, request) => {
      // Listen before any await, or frames that arrive meanwhile are lost.
      const opened = open(rt, socket, (request.query as { ticket?: unknown }).ticket);
      keepAlive(socket, (config.beatSeconds ?? 10) * 1000);
      socket.on('message', (data, isBinary) => {
        const frame = isBinary ? data : data.toString();
        void opened.then((connection) => connection?.receive(frame));
      });
      socket.on('close', () => {
        void opened.then(
          (connection) => connection && rt.lives.detach(connection.sessionId, socket),
        );
      });
    });
  };
}

/**
 * Every beat: `BEAT` for the client, which takes a quiet socket as dead, and a ping. A socket
 * that answered no ping for three beats is gone without a close (a network that vanished):
 * terminate it. Its session stays open for the client's reconnect.
 */
function keepAlive(socket: Socket, ms: number) {
  let unanswered = 0;
  socket.on('pong', () => {
    unanswered = 0;
  });
  const beat = setInterval(() => {
    if (unanswered === 2) return socket.terminate();
    unanswered++;
    socket.send(BEAT);
    socket.ping();
  }, ms);
  socket.on('close', () => clearInterval(beat));
}

/** Use the ticket and find its session; close the socket when either is missing. */
async function open(
  rt: Realtime,
  socket: Socket,
  ticket: unknown,
): Promise<Connection | undefined> {
  const { app, lives } = rt;
  try {
    const taken = await takeTicket(app, ticket);
    if (!taken) return void socket.close(CLOSE_CODES.ticket, 'ticket');
    const row = await app.orm.em.fork().findOne(RtSession, { id: taken.sessionId });
    if (!row || row.endedAt) return void socket.close(CLOSE_CODES.ended, 'ended');
    const session: LiveSession = {
      id: row.id,
      userId: row.userId,
      profileId: row.profileId ?? null,
      preview: row.preview,
      send: (def, fields) => lives.send(row.id, def, fields),
      end: (outcome) => lives.end(row.id, outcome),
    };
    return connect(rt, socket, session, taken);
  } catch (error) {
    report(app, error, 'open');
    socket.close(1011, 'error');
  }
}

/** The socket's frames, handled in order: `hello` first, then the product's messages. */
function connect(rt: Realtime, socket: Socket, session: LiveSession, ticket: Ticket): Connection {
  const { app, config, lives } = rt;
  let helloed = false;
  const ctx = () => app.ctx({ actor: ticket.actor });
  const guard = async (where: string, run: () => Promise<void> | undefined) => {
    try {
      await run();
    } catch (error) {
      report(app, error, where, ticket.actor.id);
    }
  };

  async function onFrame(frame: unknown) {
    if (serverClosed(socket)) return;
    const message = read(app, socket, session.id, frame, helloed ? config.messages : [hello]);
    if (!message) return;
    if (!helloed) {
      helloed = true;
      const lastServerSeq = message.lastServerSeq as number;
      await lives.attach(session.id, socket, lastServerSeq);
      return guard('onOpen', () => config.onOpen?.(ctx(), session, { lastServerSeq }));
    }
    if (await lives.receive(session.id, message))
      await guard(message.t, () => config.onMessage?.(ctx(), session, message as never));
  }

  return {
    sessionId: session.id,
    receive: (frame) =>
      lives
        .frame(session.id, () => onFrame(frame))
        .catch((error: unknown) => {
          report(app, error, 'frame', ticket.actor.id);
          closeSocket(socket, 1011, 'error');
        }),
  };
}

/** Read a frame, or close the socket with `refused` and say why (never what it held). */
function read(
  app: App,
  socket: Socket,
  sessionId: string,
  frame: unknown,
  types: RealtimeConfig['messages'],
): Message | undefined {
  try {
    const message = readWsMessage(types, frame) as Message;
    if (message.sid !== sessionId) throw new WsMessageError('invalid', message.t);
    return message;
  } catch (error) {
    if (!(error instanceof WsMessageError)) throw error;
    app.log.warn({ sessionId, reason: error.reason, t: error.t }, 'socket frame refused');
    closeSocket(socket, CLOSE_CODES.refused, error.reason);
    return undefined;
  }
}

/** A failure on a session socket goes to the errors module, like a failed request. */
export function report(app: App, error: unknown, where: string, actorId?: string) {
  app.log.error({ where, type: (error as Error)?.name }, 'live session failure');
  void app.hooks
    .call(
      'server.onError',
      error,
      {
        source: 'api',
        where: `realtime ${where}`,
        release: app.env.APE_RELEASE,
        ...(actorId ? { actorId } : {}),
      },
      app,
    )
    .catch(() => undefined);
}
