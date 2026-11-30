import { type AddressInfo, connect, createServer, type Socket as Tcp } from 'node:net';
import { route, wsMessage } from '@buffcore/contracts';
import { LiveSessionStart, renewTicket } from '@buffcore/contracts/realtime';
import { uuidv7 } from '@buffcore/db';
import {
  type Client,
  createClient,
  type LiveOutbox,
  type LiveSocketClass,
  type LiveState,
  startLiveSession,
} from '@buffcore/sdk';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { defineRealtime, type LiveSession } from './config.ts';
import { realtimeModule } from './manifest.ts';
import { startSession } from './sessions.ts';

/** A socket opens or closes in milliseconds alone, but a busy machine can take seconds. */
const waitFor: typeof vi.waitFor = (callback, options) =>
  vi.waitFor(callback, {
    timeout: 5000,
    ...(typeof options === 'number' ? { timeout: options } : options),
  });

/**
 * S2's client against S1's server, in process, over real sockets (Node's WebSocket): a drop in
 * the middle of a conversation, a socket gone silent, or a reload during an outage loses nothing
 * and doubles nothing.
 */

const say = wsMessage('note.say', { text: z.string() });
const echo = wsMessage('note.echo', { text: z.string() });
const later = wsMessage('note.later', { n: z.number() });

const handled: string[] = [];
const sessions = new Map<string, LiveSession>();
const realtime = defineRealtime({
  path: '/v1/test/live',
  messages: [say],
  ticketSeconds: 60,
  beatSeconds: 0.05, // a dead client is terminated after 0.15 s
  onOpen: async (_ctx, session) => {
    sessions.set(session.id, session);
  },
  onMessage: async (_ctx, session, message) => {
    handled.push(message.text);
    await session.send(echo, { text: message.text });
  },
});

const startRoute = route({
  method: 'POST',
  path: '/v1/test/sessions',
  body: z.object({}),
  response: LiveSessionStart,
  name: 'start_session',
});
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [handle(startRoute, (_input, ctx) => startSession(ctx))],
});

const member = actAs({ kind: 'member', id: uuidv7(), accountIds: [] });
const owner = actAs({ kind: 'operator', id: uuidv7(), roles: ['owner'] });

type Received = Record<string, unknown> & { t: string; id: string; seq: number };

/**
 * A TCP relay standing in for the network: `vanish()` makes the connections open now go silent
 * both ways without closing, as when Wi-Fi drops; new connections pass.
 */
async function createRelay(to: number) {
  const links: { client: Tcp; server: Tcp; gone: boolean }[] = [];
  const relay = createServer((client) => {
    const server = connect(to, '127.0.0.1');
    const link = { client, server, gone: false };
    links.push(link);
    const pass = (from: Tcp, onto: Tcp) => {
      from.on('data', (data) => {
        if (!link.gone) onto.write(data);
      });
      from.on('close', () => {
        if (!link.gone) onto.destroy();
      });
      from.on('error', () => undefined);
    };
    pass(client, server);
    pass(server, client);
  });
  await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
  return {
    port: (relay.address() as AddressInfo).port,
    vanish: () => {
      for (const link of links) link.gone = true;
    },
    close: async () => {
      for (const { client, server } of links) {
        client.destroy();
        server.destroy();
      }
      await new Promise((resolve) => relay.close(resolve));
    },
  };
}

describe('the realtime client against the server', () => {
  let t: TestApp;
  let baseUrl: string;
  let relay: Awaited<ReturnType<typeof createRelay>>;
  /** While down, the client can't reach the API: no ticket, so no socket. */
  const network = { down: false };
  const open: { close(): void }[] = [];

  /** A client on a new session, or on the session `start` answers with. */
  function begin(
    options: {
      start?: (api: Client) => Promise<{ sessionId: string; wsTicket: string }>;
      WebSocket?: LiveSocketClass;
      silenceSeconds?: number;
      outbox?: LiveOutbox;
    } = {},
  ) {
    const { start = (api: Client) => api.call(startRoute, { body: {} }), ...rest } = options;
    const fetch: typeof globalThis.fetch = (url, init) =>
      network.down ? Promise.reject(new TypeError('fetch failed')) : globalThis.fetch(url, init);
    const api = createClient({ baseUrl, headers: member, fetch });
    const inbox: Received[] = [];
    const states: LiveState[] = [];
    const live = startLiveSession({
      api,
      start: () => start(api),
      path: '/v1/test/live',
      receives: [echo, later],
      onMessage: (message) => inbox.push(message as Received),
      onState: (state) => states.push(state),
      ...rest,
    });
    open.push(live);
    return { live, inbox, states };
  }

  const said = (inbox: Received[]) =>
    inbox.map((m) => (m.t === 'note.echo' ? `echo ${m.text}` : `later ${m.n}`));
  const dropEverySocket = () => {
    for (const socket of t.server.websocketServer.clients) socket.terminate();
  };
  const loggedBy = async (sessionId: string, sender: 'client' | 'server') => {
    const log = await t.server.inject({
      url: `/v1/admin/realtime/sessions/${sessionId}/log`,
      headers: owner,
    });
    const items = log.json().items as { sender: string; message: Received }[];
    return items.filter((e) => e.sender === sender).map((e) => e.message);
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [audit, realtimeModule(realtime), testing] });
    await t.server.listen({ port: 0, host: '127.0.0.1' });
    const port = (t.server.server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
    relay = await createRelay(port);
  });
  afterAll(async () => {
    // Close every socket cleanly before the server goes.
    for (const live of open) live.close();
    await waitFor(() => expect(t.server.websocketServer.clients.size).toBe(0));
    await relay?.close();
    await t?.close();
  });

  it('a drop mid-conversation: what each side sent while down arrives once', async () => {
    const { live, inbox, states } = begin();
    await waitFor(() => expect(live.state).toBe('open'));
    live.send(say, { text: 'a' });
    live.send(say, { text: 'b' });
    await waitFor(() => expect(said(inbox)).toEqual(['echo a', 'echo b']));

    // The network drops. The server goes on talking, and the child goes on answering.
    network.down = true;
    dropEverySocket();
    await waitFor(() => expect(live.state).toBe('reconnecting'));
    const session = sessions.get(live.sessionId as string) as LiveSession;
    await session.send(later, { n: 1 });
    await session.send(later, { n: 2 });
    live.send(say, { text: 'c' });
    live.send(say, { text: 'd' });

    network.down = false;
    await waitFor(() => expect(inbox).toHaveLength(6), { timeout: 5000 });
    expect(said(inbox)).toEqual(['echo a', 'echo b', 'later 1', 'later 2', 'echo c', 'echo d']);
    expect(states).toEqual(['open', 'reconnecting', 'open']);
    const seqs = inbox.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
    expect(new Set(inbox.map((m) => m.id)).size).toBe(6);

    // The server handled and logged each client message once, in order.
    const texts = (await loggedBy(session.id, 'client')).map((m) => m.text);
    expect(texts).toEqual(['a', 'b', 'c', 'd']);
    expect(handled.filter((text) => texts.includes(text))).toEqual(['a', 'b', 'c', 'd']);
    live.close();
  });

  it('a message sent as the socket drops is handled once, whichever side of the drop it lands on', async () => {
    const { live, inbox } = begin();
    await waitFor(() => expect(live.state).toBe('open'));
    live.send(say, { text: 'in flight' });
    dropEverySocket();
    live.send(say, { text: 'after' });
    await waitFor(() => expect(said(inbox)).toEqual(['echo in flight', 'echo after']), {
      timeout: 5000,
    });
    const logged = await loggedBy(live.sessionId as string, 'client');
    expect(logged.map((m) => m.text)).toEqual(['in flight', 'after']);
    expect(handled.filter((text) => text === 'in flight')).toHaveLength(1);
    live.close();
  });

  it('resumes a session from a new client (after a reload): all is resent, and it numbers on', async () => {
    const before = begin();
    await waitFor(() => expect(before.live.state).toBe('open'));
    before.live.send(say, { text: 'a' });
    before.live.send(say, { text: 'b' });
    await waitFor(() => expect(said(before.inbox)).toEqual(['echo a', 'echo b']));
    before.live.close();

    const sessionId = before.live.sessionId as string;
    const after = begin({
      start: async (api) => ({
        sessionId,
        ...(await api.call(renewTicket, { params: { sessionId } })),
      }),
    });
    after.live.send(say, { text: 'c' });
    await waitFor(() => expect(said(after.inbox)).toEqual(['echo a', 'echo b', 'echo c']));
    const logged = await loggedBy(sessionId, 'client');
    expect(logged.map((m) => [m.seq, m.text])).toEqual([
      [1, 'a'],
      [2, 'b'],
      [3, 'c'],
    ]);
    after.live.close();
  });

  it('a socket gone silent is noticed on both ends and resumed: nothing lost or doubled, no beat logged', async () => {
    // The socket goes through the relay; ticket requests go straight to the API.
    const port = new URL(baseUrl).port;
    class ThroughRelay extends WebSocket {
      constructor(url: string) {
        super(url.replace(`:${port}/`, `:${relay.port}/`));
      }
    }
    const { live, inbox, states } = begin({
      WebSocket: ThroughRelay as unknown as LiveSocketClass,
      silenceSeconds: 1,
    });
    await waitFor(() => expect(live.state).toBe('open'));
    live.send(say, { text: 'a' });
    await waitFor(() => expect(said(inbox)).toEqual(['echo a']));

    // While the network is there, beats keep the client listening and pongs keep the server.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(states).toEqual(['open']);

    // The network vanishes: no close on either end. Both sides still send into it.
    const [dead] = t.server.websocketServer.clients;
    relay.vanish();
    const session = sessions.get(live.sessionId as string) as LiveSession;
    await session.send(later, { n: 1 });
    live.send(say, { text: 'b' });

    // The server terminates the socket that stopped answering its pings (a socket replaced by a
    // new hello would wait in CLOSING for the vanished peer); the client, hearing no beat, gives
    // up on it and resumes on a new connection. Either may notice first.
    await waitFor(() => expect(dead?.readyState).toBe(dead?.CLOSED));
    await waitFor(() => expect(said(inbox)).toEqual(['echo a', 'later 1', 'echo b']), {
      timeout: 5000,
    });
    expect(states).toEqual(['open', 'reconnecting', 'open']);
    expect(new Set(inbox.map((m) => m.id)).size).toBe(3);

    const logged = await t.server.inject({
      url: `/v1/admin/realtime/sessions/${session.id}/log`,
      headers: owner,
    });
    const items = logged.json().items as { sender: string; message: Received }[];
    expect(items.map((e) => e.message.t)).not.toContain('beat');
    const client = items.filter((e) => e.sender === 'client').map((e) => e.message.text);
    expect(client).toEqual(['a', 'b']);
    live.close();
  });

  it('a reload during an outage: what the old page could not send reaches the log once, from the new page', async () => {
    // Storage that outlives the page, as localStorage does.
    const entries = new Map<string, string>();
    const storage: LiveOutbox = {
      load: (id) => JSON.parse(entries.get(id) ?? 'null'),
      save: (id, messages) => {
        if (messages.length) entries.set(id, JSON.stringify(messages));
        else entries.delete(id);
      },
    };
    const saved = (id: string) =>
      (JSON.parse(entries.get(id) ?? '[]') as Received[]).map((m) => m.text);

    const before = begin({ outbox: storage });
    await waitFor(() => expect(before.live.state).toBe('open'));
    const sessionId = before.live.sessionId as string;
    before.live.send(say, { text: 'online' });
    await waitFor(() => expect(said(before.inbox)).toEqual(['echo online']));

    // The network drops, the child answers twice, and the page reloads before it is back.
    network.down = true;
    dropEverySocket();
    await waitFor(() => expect(before.live.state).toBe('reconnecting'));
    before.live.send(say, { text: 'offline 1' });
    before.live.send(say, { text: 'offline 2' });
    await waitFor(() => expect(saved(sessionId)).toEqual(['online', 'offline 1', 'offline 2']));
    before.live.close(); // the old page is gone; like a reload, close() leaves the saved copy
    network.down = false;

    // The new page resumes the session, and the child answers again before it is back.
    const after = begin({
      outbox: storage,
      start: async (api) => ({
        sessionId,
        ...(await api.call(renewTicket, { params: { sessionId } })),
      }),
    });
    after.live.send(say, { text: 'reloaded' });
    const texts = ['online', 'offline 1', 'offline 2', 'reloaded'];
    await waitFor(() => expect(said(after.inbox)).toEqual(texts.map((text) => `echo ${text}`)));
    const logged = await loggedBy(sessionId, 'client');
    expect(logged.map((m) => [m.seq, m.text])).toEqual(texts.map((text, i) => [i + 1, text]));
    expect(handled.filter((text) => texts.includes(text))).toEqual(texts);

    // Sent but not yet covered by a welcome, they stay saved until the session ends.
    expect(saved(sessionId)).toEqual(['offline 1', 'offline 2', 'reloaded']);
    await sessions.get(sessionId)?.end('done');
    await waitFor(() => expect(after.live.state).toBe('closed'));
    await waitFor(() => expect(entries.size).toBe(0));
  });
});
