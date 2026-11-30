// A whole app keeps to its Redis prefix (APE_REDIS_PREFIX), so several apps can share one Redis,
// each held to its own keys and channels by an ACL (`~<prefix>* &<prefix>*`). Here the app signs in
// to Redis as such a user: Redis itself refuses any key or channel outside, and its ACL LOG names
// each refusal, a heartbeat's or a fan-out's that the app only logs included.
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { uuidv7 } from '@buffcore/db';
import {
  actAs,
  createProductTestApp,
  member,
  type TestApp,
  testEnv,
} from '@buffcore/modules/testing';
import { startHeartbeat } from '@buffcore/server';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import composition from './app.ts';
import { realtime } from './realtime.ts';

const id = randomBytes(4).toString('hex');
const PREFIX = `shared:${id}:`;
const USER = `ape-prefix-${id}`;
/** A throwaway Redis user's password, made here and deleted with the user. */
const PASSWORD = randomBytes(16).toString('hex');

async function closeRedisTest(t: Pick<TestApp, 'close'> | undefined, admin: Redis, user: string) {
  try {
    await t?.close();
  } finally {
    try {
      await admin.call('ACL', 'DELUSER', user);
    } finally {
      admin.disconnect();
    }
  }
}

it('removes its ACL user even if the playground test app fails to close', async () => {
  const error = new Error('close failed');
  const t = { close: vi.fn().mockRejectedValue(error) };
  const admin = { call: vi.fn(), disconnect: vi.fn() };
  await expect(closeRedisTest(t, admin as unknown as Redis, 'throwaway-user')).rejects.toBe(error);
  expect(admin.call).toHaveBeenCalledWith('ACL', 'DELUSER', 'throwaway-user');
  expect(admin.disconnect).toHaveBeenCalledOnce();
});

describe('a whole app on a Redis shared by several', () => {
  const admin = new Redis(testEnv().REDIS_URL);
  let t: TestApp;

  beforeAll(async () => {
    await admin.call(
      'ACL',
      'SETUSER',
      USER,
      'on',
      `>${PASSWORD}`,
      `~${PREFIX}*`,
      `&${PREFIX}*`,
      '+@all',
    );
    const url = new URL(testEnv().REDIS_URL);
    url.username = USER;
    url.password = PASSWORD;
    t = await createProductTestApp(composition, {
      env: { APE_REDIS_PREFIX: PREFIX, REDIS_URL: url.href },
    });
    await t.server.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await closeRedisTest(t, admin, USER);
  });

  /** From outside, through the proxy on this host: the sign-in limit counts it. */
  const post = (url: string, payload: object) =>
    t.server.inject({
      method: 'POST',
      url,
      payload,
      remoteAddress: '127.0.0.1',
      headers: { origin: 'http://localhost:4302', 'x-forwarded-for': '198.51.100.44' },
    });

  /** Starts a title session as the member, says hello, asks, and waits for the title. */
  async function askTitle() {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/notes/titles',
      headers: actAs(member),
    });
    const { sessionId, wsTicket } = res.json();
    const { port } = t.server.server.address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}${realtime.path}?ticket=${wsTicket}`);
    const done = new Promise<void>((resolve) =>
      ws.addEventListener('message', (event) => {
        if (JSON.parse(String(event.data)).t === 'title.done') resolve();
      }),
    );
    await new Promise((resolve) => ws.addEventListener('open', resolve));
    const envelope = { id: uuidv7(), seq: 1, sid: sessionId, at: new Date().toISOString() };
    ws.send(JSON.stringify({ t: 'hello', ...envelope, lastServerSeq: 0 }));
    ws.send(JSON.stringify({ t: 'title.ask', ...envelope, id: uuidv7(), text: 'Buy limes' }));
    await done;
    ws.close();
  }

  it('signs up and in, is limited, beats and talks live without a key or channel outside it', async () => {
    const { keyPrefix } = t.app;
    expect(keyPrefix).toMatch(new RegExp(`^${PREFIX}test:[a-f0-9]{8}:$`));
    const beat = startHeartbeat(t.app, 'api');
    await beat.stop();

    const email = `shared-${id}@example.test`;
    const password = 'a-long-password-for-sharing';
    const signedUp = await post('/v1/sign-up', { name: 'Sam Shared', email, password });
    expect(signedUp.json()).toEqual({ ok: true, next: 'verify-email' });
    const mail = await vi.waitFor(
      () => {
        const found = t.app.outbox.findLast((m) => m.to === email);
        if (!found) throw new Error('no code yet');
        return found;
      },
      { timeout: 10_000 },
    );
    const otp = mail.text.match(/\b\d{6}\b/)?.[0];
    expect((await post('/v1/auth/email-otp/verify-email', { email, otp })).statusCode).toBe(200);
    expect((await post('/v1/auth/sign-in/email', { email, password })).statusCode).toBe(200);
    // A wrong password counts toward the pause (password-lock.ts).
    const wrong = await post('/v1/auth/sign-in/email', { email, password: 'not-the-password' });
    expect(wrong.statusCode).toBe(401);

    await askTitle();

    // Redis refused nothing: no key or channel was tried outside the prefix.
    const log = (await admin.call('ACL', 'LOG')) as (string | number)[][];
    const refused = log
      .map((entry) =>
        Object.fromEntries(entry.flatMap((v, i) => (i % 2 ? [] : [[v, entry[i + 1]]]))),
      )
      .filter((entry) => entry.username === USER)
      .map(({ reason, object }) => `${reason} ${object}`);
    expect(refused).toEqual([]);

    // And the run did use it: what it kept is under the prefix, and its channel too.
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [next, found] = await admin.scan(cursor, 'MATCH', `${PREFIX}*`, 'COUNT', 1000);
      keys.push(...found);
      cursor = next;
    } while (cursor !== '0');
    expect(keys.every((key) => key.startsWith(keyPrefix))).toBe(true);
    const kinds = new Set(keys.map((k) => k.slice(keyPrefix.length).split(':')[0]));
    for (const kind of ['heartbeats', 'rl', 'limit', 'auth', 'password-tries'])
      expect(kinds).toContain(kind);
    expect(await admin.call('PUBSUB', 'CHANNELS', `${PREFIX}*`)).toEqual([`${keyPrefix}rt:fanout`]);
  }, 30_000);
});
