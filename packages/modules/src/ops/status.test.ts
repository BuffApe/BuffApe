import { defineProduct } from '@buffcore/config';
import type { OpsStatus } from '@buffcore/contracts/ops';
import { uuidv7 } from '@buffcore/db';
import {
  BUFFCORE_VERSION,
  defineModule,
  HEARTBEAT_EXPIRES_MS,
  heartbeatKey,
  startHeartbeat,
} from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiCall, AiProfile } from '../ai/entities.ts';
import { closeAuth } from '../identity/auth.ts';
import { buffcoreModules } from '../index.ts';
import { Notification } from '../notifications/entities.ts';
import { OpsService } from './entities.ts';
import { opsStatus, rate } from './status.ts';

const OWNER_ID = '01928c6e-0000-7000-8000-00000000000a';
const as = (roles: string[]) => actAs({ kind: 'operator', id: OWNER_ID, roles });

/** A made-up push service beside notifications' email one (`resend`). */
const demo = defineModule({
  key: 'demo',
  description: 'A product module with a push service and a test actor.',
  services: {
    pushy: { channel: 'push', label: 'demo.pushy', fields: {}, test: async () => ({ ok: true }) },
  },
});

const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['ai'],
  processes: [
    { name: 'worker', entry: 'src/worker.ts' },
    { name: 'speech', entry: 'src/speech.ts' },
  ],
});
const core = buffcoreModules(product, { ai: { classes: {}, profiles: {} } });
const modules = [...core, demo];

describe('rate', () => {
  it('is unknown with nothing, degraded from 20% failed, down when all failed', () => {
    expect(rate(0, 0)).toBe('unknown');
    expect(rate(10, 0)).toBe('healthy');
    expect(rate(6, 1)).toBe('healthy');
    expect(rate(5, 1)).toBe('degraded');
    expect(rate(3, 3)).toBe('down');
  });
});

describe('service status', () => {
  let t: TestApp;
  const status = () => opsStatus({ app: t.app });
  const ago = (ms: number) => new Date(Date.now() - ms);
  const minutes = 60_000;

  beforeAll(async () => {
    t = await createTestApp({ modules, product });
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await t.app.redis.del(heartbeatKey(t.app));
    await t.app.orm.em
      .fork()
      .execute('truncate ai_calls, ai_profiles, notifications, ops_services');
  });

  /** A beat as a process writes it, `age` ms old. */
  const beat = (name: string, age: number) =>
    t.app.redis.hset(
      heartbeatKey(t.app),
      name,
      JSON.stringify({ at: ago(age).toISOString(), release: 'r1' }),
    );

  it('shows a process never seen as unknown, a fresh beat as healthy, an expired one as down', async () => {
    expect((await status()).processes).toEqual([
      { name: 'api', state: 'unknown', lastSeenAt: null, release: null },
      { name: 'worker', state: 'unknown', lastSeenAt: null, release: null },
      { name: 'speech', state: 'unknown', lastSeenAt: null, release: null },
    ]);
    await beat('api', HEARTBEAT_EXPIRES_MS - 5_000);
    await beat('worker', HEARTBEAT_EXPIRES_MS + 1_000);
    const [api, worker, speech] = (await status()).processes;
    expect(api).toMatchObject({ state: 'healthy', release: 'r1' });
    expect(worker).toMatchObject({ state: 'down', release: 'r1' });
    expect(worker?.lastSeenAt).not.toBeNull();
    expect(speech?.state).toBe('unknown');
  });

  it('beats as a running process, and shows Down at once when it stops', async () => {
    const heartbeat = startHeartbeat(t.app, 'worker');
    const worker = async () => (await status()).processes.find((p) => p.name === 'worker');
    await expect.poll(async () => (await worker())?.state, { timeout: 5_000 }).toBe('healthy');
    expect((await worker())?.release).toBe(t.app.env.APE_RELEASE);
    await heartbeat.stop();
    expect((await worker())?.state).toBe('down');
  });

  it('checks the database and Redis', async () => {
    expect((await status()).stores).toEqual([
      { key: 'database', state: 'healthy' },
      { key: 'redis', state: 'healthy' },
    ]);
  });

  /** `n` calls to `provider` with `status`, `age` ms ago. */
  async function calls(provider: string, status: string, n: number, age = minutes) {
    const em = t.app.orm.em.fork();
    for (let i = 0; i < n; i++) {
      await em.insert(AiCall, {
        id: uuidv7(),
        at: ago(age),
        purpose: 'demo.greet',
        profileVersion: 1,
        runtime: 'direct',
        provider,
        model: 'some-model',
        status: status as never,
        fallbackUsed: false,
        locale: 'en',
        tokensIn: 1,
        tokensOut: 1,
        costMicroUsd: 0,
        latencyMs: 10,
        input: null,
        output: null,
      });
    }
  }

  it('rates each AI provider from its calls in the last 15 minutes', async () => {
    await t.app.orm.em.fork().insert(AiProfile, {
      id: uuidv7(),
      createdAt: new Date(),
      purpose: 'demo.greet',
      versionNo: 1,
      state: 'published',
      runtime: 'direct',
      // A provider by a name BuffCore doesn't build: a profile names it, no call used it.
      candidates: [{ provider: 'quiet-ai', model: 'm' }] as never,
      choose: 'listed',
      instructions: 'v1',
      limits: { maxOutputTokens: 10, timeoutMs: 1000 } as never,
    });
    await calls('anthropic', 'ok', 8);
    await calls('anthropic', 'check_failed', 1);
    await calls('anthropic', 'error', 1);
    await calls('openai', 'ok', 3);
    await calls('openai', 'error', 1);
    await calls('openai', 'timeout', 1);
    await calls('google-vertex', 'error', 2);
    // Calls that never reached a model, and old ones, say nothing about a provider.
    await calls('google-vertex', 'killed', 5);
    await calls('google-vertex', 'refused', 5);
    await calls('old-ai', 'ok', 4, 16 * minutes);
    const ai = (await status()).ai;
    expect(ai.map((p) => [p.provider, p.state, p.calls, p.failed])).toEqual([
      ['anthropic', 'healthy', 10, 1],
      ['google-vertex', 'down', 2, 2],
      ['openai', 'degraded', 5, 2],
      ['quiet-ai', 'unknown', 0, 0],
    ]);
    expect(ai.find((p) => p.provider === 'quiet-ai')?.lastCallAt).toBeNull();
  });

  async function service(key: string, testOk: boolean | null, enabled = true) {
    await t.app.orm.em.fork().insert(OpsService, {
      key,
      enabled,
      fields: {},
      testedAt: testOk === null ? null : ago(minutes),
      testOk,
      changedAt: new Date(),
      changedBy: OWNER_ID,
    });
  }

  async function messages(channel: 'email' | 'push', status: string, n: number, reason?: string) {
    const em = t.app.orm.em.fork();
    for (let i = 0; i < n; i++) {
      await em.insert(Notification, {
        id: uuidv7(),
        kind: 'demo.note',
        channel,
        recipientKind: 'operator',
        recipientId: OWNER_ID,
        locale: 'en',
        status: status as never,
        reason: reason ?? null,
        createdAt: ago(minutes),
        updatedAt: ago(minutes),
      });
    }
  }

  const channel = async (name: string) => (await status()).channels.find((c) => c.channel === name);

  it('shows a channel with no service on as off, and one on with nothing sent as unknown', async () => {
    expect((await status()).channels.map((c) => [c.channel, c.state])).toEqual([
      ['email', 'off'],
      ['push', 'off'],
    ]);
    await service('resend', true);
    expect(await channel('email')).toEqual({
      channel: 'email',
      state: 'unknown',
      services: ['resend'],
      messages: 0,
      failed: 0,
      lastTest: { at: expect.any(String), ok: true },
    });
  });

  it('shows a channel down when nothing was sent and its last test failed', async () => {
    await service('pushy', false);
    expect((await channel('push'))?.state).toBe('down');
  });

  it('rates email and push from the delivery log', async () => {
    await service('resend', true);
    await service('pushy', null);
    await messages('email', 'delivered', 3);
    await messages('email', 'bounced', 1);
    await messages('email', 'failed', 1, 'provider said no');
    await messages('email', 'queued', 4);
    await messages('push', 'sent', 2);
    await messages('push', 'failed', 3, 'no_push_service');
    await messages('push', 'failed', 2, 'no_push_token');
    expect(await channel('email')).toMatchObject({ state: 'degraded', messages: 5, failed: 1 });
    expect(await channel('push')).toMatchObject({ state: 'healthy', messages: 2, failed: 0 });
  });

  it('never shows anything unknown as healthy', async () => {
    const s = await status();
    const lines = [...s.processes, ...s.ai, ...s.channels, ...s.backups];
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.state !== 'healthy')).toBe(true);
  });

  it('answers the Owner only', async () => {
    const get = (headers?: Record<string, string>) =>
      t.server.inject({
        method: 'GET',
        url: '/v1/admin/ops/status',
        ...(headers ? { headers } : {}),
      });
    const answer = await get(as(['owner']));
    expect(answer.statusCode).toBe(200);
    const body = answer.json<OpsStatus>();
    expect(body.windowMinutes).toBe(15);
    expect(body.processes.map((p) => p.name)).toEqual(['api', 'worker', 'speech']);
    expect(body.backups.map((b) => [b.kind, b.state])).toEqual([
      ['backup', 'unknown'],
      ['restore_test', 'unknown'],
    ]);
    expect((await get(as(['support']))).statusCode).toBe(403);
    expect((await get()).statusCode).toBe(401);
  });
});
