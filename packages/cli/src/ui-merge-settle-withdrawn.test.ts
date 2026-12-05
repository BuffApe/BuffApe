import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { automaticMerge } from './commands/ui/autopilot-merge.ts';
import { readRecord, updateRecord } from './commands/ui/autopilot-records.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { levelRoute } from './commands/ui/level-route.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import { mergeHoldPath, writeMergeHold } from './commands/ui/merge-hold.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeEntries } from './commands/ui/merge-state.ts';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';
import { settleHostMerge } from './commands/ui/server.ts';
import { clearProducts, fixtureEngine, git } from './test/autopilot-fixture.ts';
import { mergeFixture } from './test/merge-authority-fixture.ts';

const fault = vi.hoisted(() => ({ record: false }));
vi.mock('./commands/ui/merge-record.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/merge-record.ts')>();
  return {
    ...actual,
    closeRecord: (...args: Parameters<typeof actual.closeRecord>) =>
      fault.record
        ? Promise.reject(new Error('autopilot_record_busy'))
        : actual.closeRecord(...args),
  };
});

afterAll(clearProducts);
afterEach(() => {
  vi.restoreAllMocks();
  fault.record = false;
});

/** Autopilot asked, the host answered `pending` and kept the claim. */
async function waiting() {
  const f = mergeFixture();
  const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
  expect(await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools)).toMatchObject({
    status: 'pending',
  });
  const claim = host.mock.calls[0]?.[0].claim;
  assert(claim);
  const settle = () =>
    settleHostMerge(f.root, { change: 'C-001', head: f.head, claim, outcome: 'merged' });
  const queueMerges = () => git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
  return { ...f, host, claim, settle, queueMerges };
}
const call = (route: UiRoute | undefined, body: unknown, extra: Partial<UiRequest> = {}) => {
  assert(route);
  return route.handle({
    req: {} as IncomingMessage,
    params: {},
    body: async () => body,
    ...extra,
  } as UiRequest);
};
const unknown = { status: 'refused', code: 'merge_settle_unknown' };

describe('a waiting Autopilot claim a person ended', { timeout: 60_000 }, () => {
  it('keeps only the claim hash in the record', async () => {
    const f = await waiting();
    const [pending] = readRecord(f.root)?.pending ?? [];
    expect(pending?.claimHash).toBe(createHash('sha256').update(f.claim).digest('hex'));
    expect(JSON.stringify(readRecord(f.root))).not.toContain(f.claim);
  });

  it('pending, hold on, host merges, hold off, settle: refused', async () => {
    const f = await waiting();
    const hold = mergeRoutes(f.root).find(({ path }) => path === '/api/merge/hold');
    expect(await call(hold, { held: true }, f.person())).toMatchObject({ status: 200 });
    expect(readRecord(f.root)?.pending).toEqual([]);
    f.queueMerges();
    expect(await call(hold, { held: false }, f.person())).toMatchObject({ status: 200 });
    expect(await f.settle()).toMatchObject(unknown);
    expect(readRecord(f.root)?.outcomes).toEqual([]);
  });

  it('a level change away from Autopilot withdraws the claim, and a settle refuses', async () => {
    const f = await waiting();
    const route = levelRoute(f.root);
    expect((await call(route, { level: 'guide' }, f.person())).status).toBeLessThan(500);
    expect(readRecord(f.root)?.pending).toEqual([]);
    f.queueMerges();
    expect(await f.settle()).toMatchObject(unknown);
  });

  it('after a restart with the level changed on disk, the claim on file does not settle', async () => {
    const f = await waiting();
    await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'guide' });
    f.queueMerges();
    expect(readRecord(f.root)?.pending).toHaveLength(1);
    expect(await f.settle()).toMatchObject(unknown);
    expect(readRecord(f.root)?.pending[0]?.published).toBeUndefined();
  });

  it('Stop on the change withdraws its waiting claim, and a settle refuses', async () => {
    const f = await waiting();
    const { engine } = fixtureEngine(f.root);
    const chat = engine.store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'claude');
    const stop = chatRoutes(engine).find(({ path }) => path === '/api/chats/:id/stop');
    await call(stop, {}, { params: { id: chat.id } });
    expect(readRecord(f.root)?.pending).toEqual([]);
    f.queueMerges();
    expect(await f.settle()).toMatchObject(unknown);
  });

  it('answers merge_record_failed, not merged, when the record cannot be written', async () => {
    const f = await waiting();
    f.queueMerges();
    fault.record = true;
    expect(await f.settle()).toMatchObject({ status: 'refused', code: 'merge_record_failed' });
    fault.record = false;
    expect(readRecord(f.root)?.pending[0]?.published).toBeUndefined();
    expect(await f.settle()).toEqual({ status: 'merged' });
  });

  it("leaves a person's own waiting merge alone", async () => {
    const f = await waiting();
    updateRecord(f.root, (record) => ({
      ...record,
      pending: record.pending.map(({ automatic: _, ...entry }) => entry),
    }));
    const withdraw = mergeRoutes(f.root).find(({ path }) => path === '/api/merge/withdraw');
    expect(await call(withdraw, { change: 'C-001' }, f.person())).toMatchObject({ status: 409 });
    expect(readRecord(f.root)?.pending).toHaveLength(1);
  });

  it('a level that left Autopilot on disk and came back ends the claim', async () => {
    const f = await waiting();
    await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'guide' });
    f.queueMerges();
    await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'auto' });
    expect(await f.settle()).toMatchObject(unknown);
    expect(readRecord(f.root)?.pending).toEqual([]);
  });

  it('turning the hold on through writeMergeHold itself withdraws the claim', async () => {
    const f = await waiting();
    const hold = mergeHoldPath(f.root);
    assert(hold);
    await writeMergeHold(hold, true);
    expect(readRecord(f.root)?.pending).toEqual([]);
    f.queueMerges();
    await writeMergeHold(hold, false);
    expect(await f.settle()).toMatchObject(unknown);
  });

  it('an edit of plan/agents.md at Autopilot ends the claim on a check, so Autopilot asks again', async () => {
    const f = await waiting();
    await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'auto' });
    expect(
      await settleHostMerge(f.root, {
        change: 'C-001',
        head: f.head,
        claim: f.claim,
        outcome: 'check',
      }),
    ).toMatchObject(unknown);
    expect(readRecord(f.root)?.pending).toEqual([]);
  });

  it('a not_merged settle of an ended claim withdraws it too', async () => {
    const f = await waiting();
    await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'auto' });
    expect(
      await settleHostMerge(f.root, {
        change: 'C-001',
        head: f.head,
        claim: f.claim,
        outcome: 'not_merged',
        code: 'queue_gave_up',
      }),
    ).toMatchObject(unknown);
    expect(readRecord(f.root)?.pending).toEqual([]);
  });

  it('answers merge_record_failed on not_merged when the record cannot be written', async () => {
    const f = await waiting();
    fault.record = true;
    const given = { change: 'C-001', head: f.head, claim: f.claim, outcome: 'not_merged' as const };
    expect(await settleHostMerge(f.root, { ...given, code: 'queue_gave_up' })).toMatchObject({
      status: 'refused',
      code: 'merge_record_failed',
    });
    fault.record = false;
    expect(await settleHostMerge(f.root, { ...given, code: 'queue_gave_up' })).toEqual({
      status: 'not_merged',
    });
  });

  it("marks only Autopilot's wait as one a person may withdraw", async () => {
    const f = await waiting();
    const record = readRecord(f.root);
    assert(record);
    expect(await mergeEntries(f.root, record)).toMatchObject([
      { kind: 'waiting', automatic: true },
    ]);
    updateRecord(f.root, (record) => ({
      ...record,
      pending: record.pending.map(({ automatic: _, ...entry }) => entry),
    }));
    const own = readRecord(f.root);
    assert(own);
    const [entry] = await mergeEntries(f.root, own);
    expect(entry).toMatchObject({ kind: 'waiting' });
    expect(entry).not.toHaveProperty('automatic');
  });

  it('a check answers whether a settle would pass now and writes nothing', async () => {
    const f = await waiting();
    const check = (claim = f.claim) =>
      settleHostMerge(f.root, { change: 'C-001', head: f.head, claim, outcome: 'check' });
    const before = JSON.stringify(readRecord(f.root));
    expect(await check()).toEqual({ status: 'ready' });
    expect(JSON.stringify(readRecord(f.root))).toBe(before);
    expect(await check('guessed')).toMatchObject(unknown);
    f.queueMerges();
    expect(await f.settle()).toEqual({ status: 'merged' });
    const withdrawn = await waiting();
    const route = mergeRoutes(withdrawn.root).find(({ path }) => path === '/api/merge/withdraw');
    await call(route, { change: 'C-001' }, withdrawn.person());
    expect(
      await settleHostMerge(withdrawn.root, {
        change: 'C-001',
        head: withdrawn.head,
        claim: withdrawn.claim,
        outcome: 'check',
      }),
    ).toMatchObject(unknown);
  });
});
