// "AI purposes", the playground's check that answers a list: a line per notes purpose called in the
// last 15 minutes, its calls and failures as the value, its state from the share that failed.
import { AiCall } from '@buffcore/modules/ai';
import { closeAuth } from '@buffcore/modules/identity';
import { opsStatus } from '@buffcore/modules/ops';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';

const minute = 60_000;

describe('the notes module’s status line per AI purpose', () => {
  let t: TestApp;
  const lines = async () =>
    (await opsStatus({ app: t.app })).modules.find((m) => m.key === 'notes')?.lines;

  beforeAll(async () => {
    t = await createTestApp({ modules: playgroundModules(product), product });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('says off with no calls, then a line per purpose with its failures; the worst first', async () => {
    expect(await lines()).toEqual([{ key: 'notes.purposes', name: 'AI purposes', state: 'off' }]);

    const em = t.app.orm.em.fork();
    const call = (purpose: string, status: 'ok' | 'error' | 'killed', ago: number) =>
      em.create(AiCall, {
        at: new Date(Date.now() - ago),
        purpose,
        profileVersion: 1,
        runtime: 'call',
        provider: 'test',
        model: 'test-model',
        input: null,
        output: null,
        status,
        fallbackUsed: false,
        locale: 'en',
        tokensIn: 0,
        tokensOut: 0,
        costMicroUsd: 0,
        latencyMs: 1,
      });
    call('notes.title', 'ok', minute);
    call('notes.title', 'ok', 2 * minute);
    call('notes.title', 'error', 3 * minute);
    call('notes.title', 'killed', 4 * minute); // never reached a model: not counted
    call('notes.title', 'ok', 60 * minute); // outside the window
    call('notes.tips', 'ok', minute);
    call('other.purpose', 'error', minute); // not the notes module's
    await em.flush();

    const answer = await lines();
    expect(answer?.map((l) => [l.key, l.name, l.state, l.value])).toEqual([
      ['notes.purposes.notes.title', 'notes.title', 'degraded', '3 calls, 1 failed'],
      ['notes.purposes.notes.tips', 'notes.tips', 'healthy', '1 call, 0 failed'],
    ]);
    expect(answer?.[0]?.lastSeenAt).toEqual(expect.any(String));
  });
});
