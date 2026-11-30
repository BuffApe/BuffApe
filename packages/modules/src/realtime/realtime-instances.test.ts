// Realtime across two API instances on one database and one Redis, as a host runs several behind
// a load balancer: a message logged on either reaches the session's socket on the other, in the
// log's order, and a socket on one replaces or ends the session's socket on the other.
import type { AddressInfo } from 'node:net';
import { route, wsMessage, zId } from '@buffcore/contracts';
import { CLOSE_CODES, LiveSessionStart } from '@buffcore/contracts/realtime';
import { uuidv7 } from '@buffcore/db';
import { defineModule, handle } from '@buffcore/server';
import { actAs, anotherInstance, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { defineRealtime, type LiveSession } from './config.ts';
import { realtimeModule } from './manifest.ts';
import { startSession } from './sessions.ts';

type Message = Record<string, unknown> & { t: string; seq: number };

const later = wsMessage('note.later', { n: z.number() });
/** The session handles the product's `onOpen` got, on whichever instance opened the socket. */
const opened: { at: 'a' | 'b'; session: LiveSession }[] = [];
let opening: 'a' | 'b' = 'a';

const start = route({
  method: 'POST',
  path: '/v1/test/sessions',
  body: z.object({ profileId: zId.optional() }),
  response: LiveSessionStart,
  name: 'start_session',
});
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [handle(start, ({ body }, ctx) => startSession(ctx, body))],
});
const modules = [
  identity,
  audit,
  realtimeModule(
    defineRealtime({
      path: '/v1/test/live',
      messages: [],
      ticketSeconds: 60,
      onOpen: async (_ctx, session) => {
        opened.push({ at: opening, session });
      },
    }),
  ),
  testing,
];
const member = actAs({ kind: 'member', id: uuidv7(), accountIds: [] });

describe('realtime across two API instances', () => {
  const instances: Record<'a' | 'b', { t: TestApp; port: number }> = {} as never;

  const listen = async (t: TestApp) => {
    await t.server.listen({ port: 0, host: '127.0.0.1' });
    return { t, port: (t.server.server.address() as AddressInfo).port };
  };

  beforeAll(async () => {
    const a = await createTestApp({ modules });
    instances.a = await listen(a);
    instances.b = await listen(await anotherInstance(a, modules));
  });
  afterAll(async () => {
    for (const which of ['b', 'a'] as const) {
      await closeAuth(instances[which].t.app);
      await instances[which].t.close();
    }
  });

  /** A ticket from either instance, then the socket on `at`, with its `hello`. */
  async function open(sessionId: string, at: 'a' | 'b', lastServerSeq: number) {
    const { wsTicket } = (
      await instances.a.t.server.inject({
        method: 'POST',
        url: `/v1/realtime/sessions/${sessionId}/ticket`,
        headers: member,
      })
    ).json() as { wsTicket: string };
    const ws = new WebSocket(
      `ws://127.0.0.1:${instances[at].port}/v1/test/live?ticket=${wsTicket}`,
    );
    const inbox: Message[] = [];
    ws.addEventListener('message', (event) => inbox.push(JSON.parse(String(event.data))));
    const closed = new Promise<number>((resolve) =>
      ws.addEventListener('close', (event) => resolve(event.code)),
    );
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    opening = at;
    const hello = {
      t: 'hello',
      id: uuidv7(),
      seq: 1,
      sid: sessionId,
      at: new Date().toISOString(),
    };
    ws.send(JSON.stringify({ ...hello, lastServerSeq }));
    await vi.waitFor(() => expect(inbox.some((m) => m.t === 'welcome')).toBe(true));
    return { ws, inbox, closed };
  }

  const handle = (at: 'a' | 'b') =>
    (opened.findLast((o) => o.at === at) as { session: LiveSession }).session;
  const ns = (inbox: Message[]) => inbox.filter((m) => m.t === 'note.later').map((m) => m.n);

  it('sends a message logged on either instance to the socket on the other, in order', async () => {
    const { sessionId } = (
      await instances.a.t.server.inject({
        method: 'POST',
        url: '/v1/test/sessions',
        payload: {},
        headers: member,
      })
    ).json() as LiveSessionStart;
    const onA = await open(sessionId, 'a', 0);

    // The client comes back through the other instance: its socket there replaces the one here.
    const onB = await open(sessionId, 'b', Math.max(...onA.inbox.map((m) => m.seq)));
    expect(await onA.closed).toBe(CLOSE_CODES.replaced);

    // A reply still running on the first instance reaches the socket on the second.
    await handle('a').send(later, { n: 1 });
    await vi.waitFor(() => expect(ns(onB.inbox)).toEqual([1]));

    // Both instances talking at once: every message arrives once, in the log's order.
    await Promise.all([
      handle('a').send(later, { n: 2 }),
      handle('b').send(later, { n: 3 }),
      handle('a').send(later, { n: 4 }),
      handle('b').send(later, { n: 5 }),
    ]);
    await vi.waitFor(() => expect(ns(onB.inbox).sort()).toEqual([1, 2, 3, 4, 5]));
    const seqs = onB.inbox.map((m) => m.seq);
    expect([...seqs].sort((x, y) => x - y)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(seqs.length);

    // And the other way: the socket back on the first instance, a message from the second.
    const again = await open(sessionId, 'a', Math.max(...seqs));
    expect(await onB.closed).toBe(CLOSE_CODES.replaced);
    await handle('b').send(later, { n: 6 });
    await vi.waitFor(() => expect(ns(again.inbox)).toEqual([6]));

    // Ended where its socket isn't: the socket closes as ended.
    await handle('b').end('completed');
    expect(await again.closed).toBe(CLOSE_CODES.ended);
  });
});
