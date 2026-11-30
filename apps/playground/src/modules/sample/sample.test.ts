import { fillPath } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { Event } from '@buffcore/modules/events';
import { InboxItem } from '@buffcore/modules/inbox';
import { actAs, createProductTestApp, drainJobs, member } from '@buffcore/modules/testing';
import {
  type Ctx,
  defineExtension,
  enqueue,
  runAsFlowMember,
  runAsFlowSystem,
} from '@buffcore/server';
import type { TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../app.ts';
import { readStatus, sendSignal } from './contract.ts';
import sample from './manifest.ts';

const accountId = member.accountIds?.[0] ?? '';
const params = { accountId };
let run: ((ctx: Ctx) => Promise<void>) | undefined;
const runner = defineExtension({
  key: 'runner',
  description: 'Calls the sample extension from a registered job in the test.',
  uses: ['sample.read_status', 'sample.send_signal'],
  jobs: [{ name: 'runner.run', run: async (_payload, ctx) => run?.(ctx) }],
});

describe('the account sample', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createProductTestApp({
      ...app,
      product: {
        ...app.product,
        extensions: {
          ...app.product.extensions,
          sample: { package: 'playground', reads: [], hosts: [] },
          runner: { package: '@test/runner', reads: [], hosts: [] },
        },
      },
      modules: [...app.modules, sample, runner],
    });
  });
  afterAll(async () => t?.close());

  it('checks the target account at the ordinary door', async () => {
    const headers = actAs(member);
    for (const route of [readStatus, sendSignal]) {
      const call = (id: string) =>
        t.server.inject({
          method: route.method,
          headers,
          url: fillPath(route.path, { accountId: id }),
        });
      expect((await call(uuidv7())).statusCode).toBe(403);
      expect((await call(accountId)).json()).toEqual({ ok: true });
    }
    expect(
      await t.app.orm.em.fork().count(Event, {
        name: 'sample.sent',
        subjectId: accountId,
      }),
    ).toBe(1);
  });

  it('lets a registered job read and holds a send for a person', async () => {
    const before = await t.app.orm.em.fork().count(Event, { name: 'sample.sent' });
    const snapshots = await t.app.orm.em.fork().count(InboxItem);
    const delegation = {
      accountId,
      memberId: member.id,
      flow: { id: uuidv7(), runId: uuidv7(), activationId: uuidv7(), name: 'Sample' },
      allowed: ['sample.read_status', 'sample.send_signal'],
    };
    const results: unknown[] = [];
    run = async (ctx) => {
      for (const [key, stepId] of [
        ['sample.read_status', 'read-status'],
        ['sample.send_signal', 'send-signal'],
      ] as const) {
        results.push(await runAsFlowMember(ctx, { ...delegation, stepId }, key, { params }));
      }
    };
    await enqueue(t.app.ctx(), 'runner.run');
    await drainJobs(t.app);
    expect(results).toEqual([{ ok: true }, { stopped: 'ask_first' }]);
    expect(await t.app.orm.em.fork().count(Event, { name: 'sample.sent' })).toBe(before);
    expect(await t.app.orm.em.fork().count(InboxItem)).toBe(snapshots);
  });

  it('lets the product read the sample account and holds its send for a person', async () => {
    const delegation = {
      accountId,
      flow: { id: 'sample', runId: uuidv7(), activationId: 'sample-v1', name: 'Sample' },
      allowed: ['sample.read_status', 'sample.send_signal'],
    };
    const results: unknown[] = [];
    run = async (ctx) => {
      results.push(
        await runAsFlowSystem(ctx, { ...delegation, stepId: 'status' }, 'sample.read_status', {
          params,
        }),
        await runAsFlowSystem(ctx, { ...delegation, stepId: 'signal' }, 'sample.send_signal', {
          params,
        }),
      );
    };
    await enqueue(t.app.ctx(), 'runner.run');
    await drainJobs(t.app);
    expect(results).toEqual([{ ok: true }, { stopped: 'ask_first' }]);
  }, 120_000);
});
