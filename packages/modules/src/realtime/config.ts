import type { WsFields, WsMessage, WsMessageDef } from '@buffcore/contracts';
import type { App, Ctx, ModuleManifest } from '@buffcore/server';

/** A live session as its handlers see it: who it is for, and how to talk on it. */
export interface LiveSession {
  readonly id: string;
  /** Who started it (the signed-in person whose tickets open its socket). */
  readonly userId: string;
  readonly profileId: string | null;
  /** A preview: a test profile only, isolated from real people's records. */
  readonly preview: boolean;
  /**
   * Log a server message and send it on the session's socket. With the socket down it is only
   * logged, and the client gets it on reconnect. Resolves to the message as sent.
   */
  send<D extends WsMessageDef>(def: D, fields: WsFields<D>): Promise<WsMessage<D>>;
  /** End the session with the product's outcome (e.g. `completed`): its socket closes and no new ticket is given. */
  end(outcome: string): Promise<void>;
}

/**
 * What a product sets about live sessions, passed where the app is composed:
 * `buffcoreModules(product, { realtime })`. Declare it with `defineRealtime` so `onMessage` knows
 * the message types.
 */
export interface RealtimeConfig<D extends readonly WsMessageDef[] = readonly WsMessageDef[]> {
  /** The socket's path, e.g. `/v1/tutor/ws`; the client opens it with `?ticket=…`. */
  path: `/v1/${string}`;
  /** The types a client may send (`wsMessage()` from `@buffcore/contracts`); every frame is checked against them. */
  messages: D;
  /** How long a ticket works, in seconds (e.g. a tutoring app: 60). */
  ticketSeconds: number;
  /**
   * How often the server beats on each socket, in seconds (default 10): a `BEAT` frame for the
   * client, and a ping; a socket that answers no ping for three beats is terminated. Tests
   * shorten it.
   */
  beatSeconds?: number;
  /** A socket is open: after `hello`, the resend and `welcome`. Rebuild state from `readLog` here. */
  onOpen?(ctx: Ctx, session: LiveSession, hello: { lastServerSeq: number }): Promise<void>;
  /**
   * A new client message, already logged; never called for a duplicate. Calls run one at a time
   * per session, in order, so start long work (a streamed AI turn) without awaiting it. Without
   * it, client messages are only logged.
   */
  onMessage?(ctx: Ctx, session: LiveSession, message: WsMessage<D[number]>): Promise<void>;
}

/** Declare a product's live sessions, keeping its message types for `onMessage`. */
export function defineRealtime<const D extends readonly WsMessageDef[]>(
  config: RealtimeConfig<D>,
): RealtimeConfig {
  return config as RealtimeConfig;
}

const configs = new WeakMap<ModuleManifest, RealtimeConfig>();

export function setRealtimeConfig(manifest: ModuleManifest, config: RealtimeConfig): void {
  configs.set(manifest, config);
}

export function realtimeConfig(app: App): RealtimeConfig {
  const manifest = app.modules.find((m) => m.key === 'realtime');
  const config = manifest && configs.get(manifest);
  if (!config) throw new Error('The realtime feature is not turned on');
  return config;
}
