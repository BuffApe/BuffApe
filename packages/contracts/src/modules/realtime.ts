import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';
import { wsMessage } from '../ws.ts';

/**
 * Live sessions (the `realtime` feature, REALTIME.md): what the server and the client
 * agree on. A product's start route answers `LiveSessionStart`; the client opens the socket with
 * the ticket and sends `hello`; the server resends what the client missed and answers `welcome`;
 * every message after that is one of the product's types.
 */

/** What a product's start route answers (e.g. `POST /v1/tutor/sessions`): the session, and a single-use ticket for its socket. */
export const LiveSessionStart = z.object({ sessionId: zId, wsTicket: z.string().min(1) });
export type LiveSessionStart = z.infer<typeof LiveSessionStart>;

/** The client's first message on every socket: the last server `seq` it holds (0 on a first connect), so the server resends what came after it. */
export const hello = wsMessage('hello', { lastServerSeq: z.number().int().min(0) });

/**
 * The server's answer to `hello`, sent after the messages the client missed: the last client
 * `seq` the session logged (0 if none). The client drops what its outbox holds up to it and sends
 * the rest, in order. Like every server message it is logged with its own `seq`, but it is never
 * resent.
 */
export const welcome = wsMessage('welcome', { lastClientSeq: z.number().int().min(0) });

/**
 * The server's keep-alive, this exact text on every socket every 10 s: not logged, no `seq`, and
 * never handed to a product. A client that hears nothing for 25 s takes its socket as dead and
 * reconnects.
 */
export const BEAT = '{"t":"beat"}';

/**
 * Why the server closed a socket (WebSocket close codes). The client reconnects, with a fresh
 * ticket from `renewTicket`, after `ticket` and after any close not listed here (a dropped
 * network, a restarting server, a server error). After the others it stays closed.
 */
export const CLOSE_CODES = {
  /** A frame was refused (binary, not JSON, an unknown type, invalid, another session's, or a first message that isn't `hello`): a bug, so don't reconnect. A frame over 64 KB closes with 1009, also a refusal. */
  refused: 4400,
  /** The ticket was missing, used or expired: get a fresh one and connect again. */
  ticket: 4401,
  /** Another socket opened this session (one socket per session): this one is replaced. */
  replaced: 4409,
  /** The session has ended. */
  ended: 4410,
} as const;
export type CloseReason = keyof typeof CLOSE_CODES;

/** Every connect needs a fresh ticket, because a ticket works once: the client asks for one before each reconnect. */
export const renewTicket = route({
  method: 'POST',
  path: '/v1/realtime/sessions/:sessionId/ticket',
  params: z.object({ sessionId: zId }),
  response: z.object({ wsTicket: z.string().min(1) }),
  noReplay: true,
  preview: true,
  actors: ['device', 'profile'],
  name: 'renew_ticket',
  description:
    'A fresh single-use ticket to reconnect to a live session the signed-in person, or the profile a device acts as, started. Refused once the session has ended. A preview token gets one only for a preview of its own test profile.',
  closedBecause: "The app's interactive live session",
});

export const SESSION_SENDERS = ['client', 'server'] as const;

/** One message in a session's log, as it travelled; `seq` is its place in the log and `at` when the server logged it. */
export const SessionLogEntry = z.object({
  seq: z.number().int().min(1),
  sender: z.enum(SESSION_SENDERS),
  at: z.iso.datetime(),
  message: z.record(z.string(), z.unknown()),
});
export type SessionLogEntry = z.infer<typeof SessionLogEntry>;

/** A live session: who started it, for which profile, whether it is a preview, and how it ended. */
export const LiveSessionRow = z.object({
  id: zId,
  userId: zId,
  profileId: zId.nullable(),
  preview: z.boolean(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  outcome: z.string().nullable(),
});
export type LiveSessionRow = z.infer<typeof LiveSessionRow>;

/** At most this many log entries per read: ask again after the last one. */
export const LOG_PAGE = 200;

export const adminSessionLog = route({
  method: 'GET',
  path: '/v1/admin/realtime/sessions/:sessionId/log',
  params: z.object({ sessionId: zId }),
  query: z.object({ after: z.coerce.number().int().min(0).default(0) }),
  response: z.object({ session: LiveSessionRow, items: z.array(SessionLogEntry) }),
  roles: ['owner'],
  name: 'get_session_log',
  description: `A live session and its log after a sequence number (at most ${LOG_PAGE} entries), for the live trace and replay: poll with the last seq read. Reading a real person's session is audited once an hour per operator; a preview's is not.`,
  closedBecause: "An operator's console action",
});
