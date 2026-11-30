import { randomUUID } from 'node:crypto';
import type { App } from '@buffcore/server';

/**
 * Realtime across several API instances (REALTIME.md): a session's socket is on one instance, but
 * any instance may write to its log (a handler's long reply still running where the socket was
 * before a reconnect). The instances tell each other through one Redis channel, naming only the
 * session: what was said stays in the log, which the socket's instance reads and sends in order.
 * - `sent`: a message for the session was logged; the instance with its socket sends what the
 *   log holds after the last it sent (an instance without it does nothing);
 * - `replaced`: a socket for it answered `hello` (`at`); an older one elsewhere closes (4409);
 * - `ended`: it ended; a socket for it elsewhere closes (4410).
 */
export type Heard = { e: 'sent' | 'ended' } | { e: 'replaced'; at: number };

export interface Fanout {
  tell(sessionId: string, event: Heard): void;
  close(): Promise<void>;
}

const channelOf = (app: App) => `${app.keyPrefix}rt:fanout`;

/**
 * Tell every instance, this one too, that a session ended outside its socket (a withdrawn
 * consent): the instance with its socket closes it (4410).
 */
export async function tellEnded(app: App, sessionId: string): Promise<void> {
  await app.redis.publish(channelOf(app), JSON.stringify({ s: sessionId, from: '', e: 'ended' }));
}

/** Listen on the app's channel for what the other instances tell, and tell them. */
export async function startFanout(
  app: App,
  hear: (sessionId: string, event: Heard) => void,
): Promise<Fanout> {
  const me = randomUUID();
  const channel = channelOf(app);
  const warn = (error: unknown) =>
    app.log.warn({ error: { message: String(error) } }, 'realtime fan-out');
  const listener = app.redis.duplicate();
  listener.on('error', warn);
  listener.on('message', (_channel: string, text: string) => {
    try {
      const { s, from, ...event } = JSON.parse(text) as Heard & { s: string; from: string };
      if (from !== me) hear(s, event as Heard);
    } catch (error) {
      warn(error);
    }
  });
  await listener.subscribe(channel);
  return {
    tell: (sessionId, event) =>
      void app.redis
        .publish(channel, JSON.stringify({ s: sessionId, from: me, ...event }))
        .catch(warn),
    close: async () => {
      await listener.quit().catch(() => undefined);
    },
  };
}
