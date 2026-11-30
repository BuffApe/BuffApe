import type { AddressInfo } from 'node:net';
import { route, wsMessage, zId } from '@buffcore/contracts';
import { CLOSE_CODES, LiveSessionStart } from '@buffcore/contracts/realtime';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { previewSubject } from '../identity/index.ts';
import identity from '../identity/manifest.ts';
import { deviceOn, profileOn } from '../shared/test/kinds.ts';
import { defineRealtime, type LiveSession } from './config.ts';
import { realtimeModule } from './manifest.ts';
import { startSession } from './sessions.ts';

/** A socket opens or closes in milliseconds alone, but a busy machine can take seconds. */
const waitFor: typeof vi.waitFor = (callback, options) =>
  vi.waitFor(callback, {
    timeout: 5000,
    ...(typeof options === 'number' ? { timeout: options } : options),
  });

type Message = Record<string, unknown> & { t: string; id: string; seq: number };

// The product's side: two client types, two server types, and handlers that echo.
const say = wsMessage('note.say', { text: z.string().max(200) });
const boom = wsMessage('note.boom');
const echo = wsMessage('note.echo', { text: z.string() });
const later = wsMessage('note.later', { n: z.number() });

const handled: string[] = [];
const sessions = new Map<string, LiveSession>();
const errors: string[] = [];

const realtime = defineRealtime({
  path: '/v1/test/live',
  messages: [say, boom],
  ticketSeconds: 60,
  onOpen: async (_ctx, session) => {
    sessions.set(session.id, session);
  },
  onMessage: async (_ctx, session, message) => {
    handled.push(message.id);
    if (message.t === 'note.boom') throw new Error('the product failed');
    await session.send(echo, { text: message.text });
  },
});

const TEST_PROFILE = uuidv7();
const OTHER_TEST_PROFILE = uuidv7();
/**
 * The product's start route; the admin's embedded app may call it (`preview: true`), and so may a
 * device in profile mode (`actors`).
 */
const start = route({
  method: 'POST',
  path: '/v1/test/sessions',
  body: z.object({ profileId: zId.optional(), preview: z.boolean().optional() }),
  response: LiveSessionStart,
  preview: true,
  actors: ['device', 'profile'],
  name: 'start_session',
});

/** Test-only: the product's start route, an actor from a header, test profiles, and errors kept. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [handle(start, ({ body }, ctx) => startSession(ctx, body))],
  // As profiles answers: the test profiles a preview may show.
  contributes: [
    previewSubject.add(async (_ctx, { type, id }) =>
      type === 'profile' && [TEST_PROFILE, OTHER_TEST_PROFILE].includes(id)
        ? { id, displayName: 'Test', locale: 'en', settings: {} }
        : null,
    ),
  ],
  hooks: {
    'server.onError': async (error) => {
      errors.push((error as Error).message);
    },
  },
});

const member = actAs({ kind: 'member', id: uuidv7(), accountIds: [] });
const stranger = actAs({ kind: 'member', id: uuidv7(), accountIds: [] });
const OWNER_ID = uuidv7();
const owner = actAs({ kind: 'operator', id: OWNER_ID, roles: ['owner'] });
/** The Owner's preview token for the test profile: their own user, no accounts, no roles. */
const ownerPreview = actAs({
  kind: 'member',
  id: OWNER_ID,
  accountIds: [],
  preview: { subject: { type: 'profile', id: TEST_PROFILE } },
});

interface Client {
  ws: WebSocket;
  /** Server messages, in the order they arrived. */
  inbox: Message[];
  closed: Promise<{ code: number; reason: string }>;
}

describe('realtime', () => {
  let t: TestApp;
  let port: number;

  const begin = async (body: Record<string, unknown> = {}, headers = member) =>
    (
      await t.server.inject({ method: 'POST', url: '/v1/test/sessions', payload: body, headers })
    ).json() as LiveSessionStart;
  const renew = (sessionId: string, headers = member) =>
    t.server.inject({
      method: 'POST',
      url: `/v1/realtime/sessions/${sessionId}/ticket`,
      headers,
    });
  const readLog = (sessionId: string, after = 0, headers = owner) =>
    t.server.inject({
      url: `/v1/admin/realtime/sessions/${sessionId}/log?after=${after}`,
      headers,
    });

  async function connect(ticket: string): Promise<Client> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/test/live?ticket=${ticket}`);
    const inbox: Message[] = [];
    ws.addEventListener('message', (event) => inbox.push(JSON.parse(String(event.data))));
    const closed = new Promise<{ code: number; reason: string }>((resolve) =>
      ws.addEventListener('close', (event) => resolve({ code: event.code, reason: event.reason })),
    );
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    return { ws, inbox, closed };
  }

  /** A client's messages for one session, numbered from 1 like S2's outbox. */
  function writer(sid: string) {
    let seq = 0;
    return (t: string, fields: Record<string, unknown> = {}): Message => ({
      t,
      id: uuidv7(),
      seq: ++seq,
      sid,
      at: new Date().toISOString(),
      ...fields,
    });
  }

  const send = (client: Client, message: object) => client.ws.send(JSON.stringify(message));
  const arrived = (client: Client, count: number) =>
    waitFor(() => expect(client.inbox.length).toBeGreaterThanOrEqual(count));

  /** Start a session, connect and say hello: the client, its writer and the session. */
  async function live(body: Record<string, unknown> = {}) {
    const started = await begin(body);
    const client = await connect(started.wsTicket);
    const write = writer(started.sessionId);
    send(client, write('hello', { lastServerSeq: 0 }));
    await arrived(client, 1);
    return { client, write, sessionId: started.sessionId };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, realtimeModule(realtime), testing] });
    await t.server.listen({ port: 0, host: '127.0.0.1' });
    port = (t.server.server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('survives a dropped socket with nothing lost or doubled', async () => {
    const { client: first, write, sessionId } = await live();
    expect(first.inbox[0]).toMatchObject({ t: 'welcome', lastClientSeq: 0, seq: 1 });
    const [a, b] = [write('note.say', { text: 'a' }), write('note.say', { text: 'b' })];
    send(first, a);
    send(first, b);
    await arrived(first, 3);

    // The network drops. Meanwhile the server goes on talking and the client queues a message.
    for (const socket of t.server.websocketServer.clients) socket.terminate();
    expect((await first.closed).code).toBe(1006);
    const session = sessions.get(sessionId) as LiveSession;
    await session.send(later, { n: 1 });
    await session.send(later, { n: 2 });
    const c = write('note.say', { text: 'c' });

    // Reconnect with a fresh ticket: the missed messages, then welcome with the last client seq.
    const { wsTicket } = (await renew(sessionId)).json() as { wsTicket: string };
    const second = await connect(wsTicket);
    const lastServerSeq = Math.max(...first.inbox.map((m) => m.seq));
    send(second, write('hello', { lastServerSeq }));
    await arrived(second, 3);
    expect(second.inbox.map((m) => m.t)).toEqual(['note.later', 'note.later', 'welcome']);
    expect(second.inbox[2]).toMatchObject({ lastClientSeq: b.seq });

    // The outbox sends what came after; b again, as a client unsure it arrived would.
    send(second, b);
    send(second, c);
    await arrived(second, 4);
    await waitFor(() => expect(handled).toContain(c.id));
    expect(handled.filter((id) => [a.id, b.id, c.id].includes(id))).toEqual([a.id, b.id, c.id]);

    const received = [...first.inbox, ...second.inbox];
    const seqs = received.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
    expect(new Set(received.map((m) => m.id)).size).toBe(received.length);
    expect(received.filter((m) => m.t === 'note.echo').map((m) => m.text)).toEqual(['a', 'b', 'c']);

    // The log holds each message once, in order, with the server's messages as they were sent.
    const log = (await readLog(sessionId)).json().items as {
      seq: number;
      sender: string;
      message: Message;
    }[];
    expect(log.map((e) => e.seq)).toEqual(log.map((_, i) => i + 1));
    expect(log.filter((e) => e.sender === 'client').map((e) => e.message.id)).toEqual([
      a.id,
      b.id,
      c.id,
    ]);
    expect(log.filter((e) => e.sender === 'server').map((e) => e.message)).toEqual(
      received.sort((x, y) => x.seq - y.seq),
    );
    second.ws.close();
  });

  it('handles what a client sent just before closing, and resends the answer', async () => {
    const { client, write, sessionId } = await live();
    const last = write('note.say', { text: 'bye' });
    send(client, last);
    client.ws.close();
    await client.closed;
    await waitFor(() => expect(handled).toContain(last.id));

    const { wsTicket } = (await renew(sessionId)).json() as { wsTicket: string };
    const again = await connect(wsTicket);
    const lastServerSeq = Math.max(...client.inbox.map((m) => m.seq));
    send(again, write('hello', { lastServerSeq }));
    await waitFor(() => expect(again.inbox.at(-1)?.t).toBe('welcome'));
    expect(again.inbox.at(-1)).toMatchObject({ lastClientSeq: last.seq });
    const echoes = [...client.inbox, ...again.inbox].filter((m) => m.t === 'note.echo');
    expect(echoes.map((m) => m.text)).toEqual(['bye']);
    again.ws.close();
  });

  it('opens a socket with a ticket only once', async () => {
    const started = await begin();
    const client = await connect(started.wsTicket);
    const reused = await connect(started.wsTicket);
    expect(await reused.closed).toEqual({ code: CLOSE_CODES.ticket, reason: 'ticket' });
    expect(await (await connect('made-up')).closed).toMatchObject({ code: CLOSE_CODES.ticket });
    client.ws.close();
  });

  it('gives a fresh ticket only to the person who started the session', async () => {
    const started = await begin();
    expect((await renew(started.sessionId, stranger)).statusCode).toBe(404);
    expect((await renew(uuidv7())).statusCode).toBe(404);
    expect((await renew(started.sessionId, {} as never)).statusCode).toBe(401);
    expect((await renew(started.sessionId)).json()).toEqual({ wsTicket: expect.any(String) });
  });

  it('refuses binary, unknown, invalid and other sessions’ frames, and anything before hello', async () => {
    const refusal = async (frames: (write: ReturnType<typeof writer>) => (string | Buffer)[]) => {
      const started = await begin();
      const client = await connect(started.wsTicket);
      const write = writer(started.sessionId);
      for (const frame of frames(write)) client.ws.send(frame);
      return client.closed;
    };
    const hi = (w: ReturnType<typeof writer>) => JSON.stringify(w('hello', { lastServerSeq: 0 }));
    expect(await refusal((w) => [JSON.stringify(w('note.say', { text: 'x' }))])).toEqual({
      code: CLOSE_CODES.refused,
      reason: 'unknown_type',
    });
    expect((await refusal((w) => [hi(w), Buffer.from('audio')])).reason).toBe('not_text');
    expect((await refusal((w) => [hi(w), '{nope'])).reason).toBe('not_json');
    expect((await refusal((w) => [hi(w), JSON.stringify(w('note.say', {}))])).reason).toBe(
      'invalid',
    );
    const elsewhere = (w: ReturnType<typeof writer>) =>
      JSON.stringify({ ...w('note.say', { text: 'x' }), sid: uuidv7() });
    expect((await refusal((w) => [hi(w), elsewhere(w)])).reason).toBe('invalid');
    expect((await refusal((w) => [hi(w), hi(w)])).reason).toBe('unknown_type');
  });

  it('keeps one socket per session: a new hello replaces the old socket', async () => {
    const { client, sessionId } = await live();
    const { wsTicket } = (await renew(sessionId)).json() as { wsTicket: string };
    const other = await connect(wsTicket);
    send(other, writer(sessionId)('hello', { lastServerSeq: 1 }));
    expect(await client.closed).toEqual({ code: CLOSE_CODES.replaced, reason: 'replaced' });
    await arrived(other, 1);
    other.ws.close();
  });

  it('only logs client messages when the product has no onMessage', async () => {
    const { client, write, sessionId } = await live();
    const { onMessage } = realtime;
    delete realtime.onMessage;
    try {
      const quiet = write('note.say', { text: 'just log it' });
      send(client, quiet);
      await waitFor(async () => expect((await readLog(sessionId)).json().items).toHaveLength(2));
      expect(handled).not.toContain(quiet.id);
    } finally {
      realtime.onMessage = onMessage;
    }
    client.ws.close();
  });

  it('reports a failing handler and keeps the socket open', async () => {
    const { client, write } = await live();
    send(client, write('note.boom'));
    await waitFor(() => expect(errors).toContain('the product failed'));
    send(client, write('note.say', { text: 'still here' }));
    await arrived(client, 2);
    expect(client.inbox[1]).toMatchObject({ t: 'note.echo', text: 'still here' });
    client.ws.close();
  });

  it('ends a session: its socket closes, and no ticket opens it again', async () => {
    const { client, sessionId } = await live();
    const { wsTicket } = (await renew(sessionId)).json() as { wsTicket: string };
    await (sessions.get(sessionId) as LiveSession).end('completed');
    expect(await client.closed).toEqual({ code: CLOSE_CODES.ended, reason: 'ended' });
    expect((await (await connect(wsTicket)).closed).code).toBe(CLOSE_CODES.ended);
    expect((await renew(sessionId)).json()).toMatchObject({ code: 'session_ended' });
    const { session } = (await readLog(sessionId)).json();
    expect(session).toMatchObject({ outcome: 'completed', endedAt: expect.any(String) });
  });

  it('checks what the server sends against its type', async () => {
    const { client, sessionId } = await live();
    const session = sessions.get(sessionId) as LiveSession;
    await expect(session.send(echo, { text: 5 } as never)).rejects.toThrow();
    expect((await session.send(echo, { text: 'ok' })).seq).toBe(2);
    client.ws.close();
  });

  it('starts a preview only for a test profile, and never audits reading it', async () => {
    const refused = await t.server.inject({
      method: 'POST',
      url: '/v1/test/sessions',
      payload: { profileId: uuidv7(), preview: true },
      headers: member,
    });
    expect(refused.json()).toMatchObject({ code: 'preview_profile' });
    const preview = await begin({ profileId: TEST_PROFILE, preview: true }, owner);
    const real = await begin({ profileId: uuidv7() });
    for (const id of [preview.sessionId, preview.sessionId, real.sessionId, real.sessionId])
      expect((await readLog(id)).statusCode).toBe(200);
    const audited = await t.app.orm.em
      .fork()
      .execute<{ object_id: string }[]>(
        "select object_id from audit_log where action = 'realtime.get_session_log'",
      );
    expect(audited.map((row) => row.object_id)).not.toContain(preview.sessionId);
    expect(audited.filter((row) => row.object_id === real.sessionId)).toHaveLength(1);
    expect((await readLog(preview.sessionId)).json().session).toMatchObject({
      preview: true,
      profileId: TEST_PROFILE,
    });
  });

  it('lets a preview token start and renew previews of its own test profile only', async () => {
    const post = (body: Record<string, unknown>) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/test/sessions',
        payload: body,
        headers: ownerPreview,
      });
    // The Owner's other sessions, as their own user: the token must not reach them.
    const real = await begin({ profileId: uuidv7() }, owner);
    const otherTest = await begin({ profileId: OTHER_TEST_PROFILE, preview: true }, owner);

    // Its own test profile: always a preview, even when the body doesn't say so.
    const started = await begin({ profileId: TEST_PROFILE }, ownerPreview);
    expect((await readLog(started.sessionId)).json().session).toMatchObject({
      userId: OWNER_ID,
      profileId: TEST_PROFILE,
      preview: true,
    });
    const { wsTicket } = (await renew(started.sessionId, ownerPreview)).json() as {
      wsTicket: string;
    };
    const client = await connect(wsTicket);
    send(client, writer(started.sessionId)('hello', { lastServerSeq: 0 }));
    await arrived(client, 1);
    expect(client.inbox[0]).toMatchObject({ t: 'welcome' });
    client.ws.close();

    // Any other learner is refused: a real one, another test profile, or none.
    for (const body of [{ profileId: uuidv7() }, { profileId: OTHER_TEST_PROFILE }, {}])
      expect((await post({ ...body, preview: true })).json()).toMatchObject({
        code: 'preview_profile',
      });
    for (const id of [real.sessionId, otherTest.sessionId])
      expect((await renew(id, ownerPreview)).statusCode).toBe(404);
    expect((await readLog(started.sessionId, 0, ownerPreview)).statusCode).toBe(403);
  });

  it('lets a device in profile mode start and renew sessions only for the profile it acts as', async () => {
    const [deviceId, accountId, profileId, sibling] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    const asProfile = (id: string) => actAs(profileOn(deviceId, accountId, id, 'es'));
    const post = (body: Record<string, unknown>, headers: Record<string, string>) =>
      t.server.inject({ method: 'POST', url: '/v1/test/sessions', payload: body, headers });

    // For itself, whether or not it names itself.
    for (const body of [{}, { profileId }]) {
      const started = await begin(body, asProfile(profileId));
      expect((await readLog(started.sessionId)).json().session).toMatchObject({
        userId: profileId,
        profileId,
        preview: false,
      });
      const renewed = await renew(started.sessionId, asProfile(profileId));
      expect(renewed.json()).toEqual({ wsTicket: expect.any(String) });
      expect((await renew(started.sessionId, asProfile(sibling))).statusCode).toBe(404);
    }

    // Never for another profile, nor as a preview; and not before a profile is picked.
    expect((await post({ profileId: sibling }, asProfile(profileId))).statusCode).toBe(403);
    const preview = await post({ profileId, preview: true }, asProfile(profileId));
    expect(preview.json()).toMatchObject({ code: 'preview_profile' });
    const device = actAs(deviceOn(deviceId, accountId, [profileId]));
    expect((await post({ profileId }, device)).statusCode).toBe(403);
    expect((await post({}, device)).statusCode).toBe(403);
  });

  it('reads a log after a sequence number, for owners only', async () => {
    const { client, write, sessionId } = await live();
    send(client, write('note.say', { text: 'one' }));
    await arrived(client, 2);
    const after = (await readLog(sessionId, 1)).json().items as { seq: number; sender: string }[];
    expect(after.map((e) => [e.seq, e.sender])).toEqual([
      [2, 'client'],
      [3, 'server'],
    ]);
    expect((await readLog(sessionId, 0, member)).statusCode).toBe(403);
    expect((await readLog(uuidv7())).statusCode).toBe(404);
    client.ws.close();
  });

  it('migrates up, down and up again', async () => {
    const em = t.app.orm.em.fork();
    const tables = async () =>
      (
        await em.execute<{ tablename: string }[]>(
          "select tablename from pg_tables where tablename in ('rt_sessions', 'session_log')",
        )
      ).map((r) => r.tablename);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('realtime/0001-init');
    expect(await tables()).toEqual([]);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual(['realtime/0001-init']);
    expect((await tables()).sort()).toEqual(['rt_sessions', 'session_log']);
  });
});
