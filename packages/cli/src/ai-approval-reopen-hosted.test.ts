// Reopen behind a host (S4): the AI grant is read through the host (hostedVersions), never only the
// local record; a person's grant is refused, a host that cannot says so, and its answer is bounded.
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { REOPEN_HOST_MS, reopenRoute } from './commands/ui/reopen-route.ts';
import { clearProducts, commit, product, put } from './test/autopilot-fixture.ts';

const COMMIT = 'a'.repeat(40);
const signature = {
  by: 'a@b.c',
  at: '2026-12-03T00:00:00.000Z',
  commit: COMMIT,
  fingerprint: 'r:d:h',
};
const grant = vi.hoisted(() => ({ ai: true }));
vi.mock('./commands/ui/approval-artifact.ts', async (load) => ({
  ...(await load<object>()),
  hostedVersions: async (_root: string, record: { change: string; versions: unknown[] }) => ({
    ...record,
    approved: {
      version: 1,
      approval: {
        kind: 'prototype',
        signatures: [
          grant.ai ? { ...signature, agent: 'claude', ai: { reason: 'ok' } } : signature,
        ],
      },
    },
  }),
}));
afterEach(() => {
  vi.useRealTimers();
  grant.ai = true;
});
afterAll(clearProducts);

/** A product whose local record holds the version but no approval: the grant is only at the host. */
function hostOnly() {
  const root = product();
  put(root, 'plan/changes/C-001.md', '# C-001\n');
  const version = {
    version: 1,
    commit: COMMIT,
    report: 'r',
    data: 'd',
    design: 'h',
    why: 'w',
    at: signature.at,
  };
  put(
    root,
    'prototype/versions/C-001.json',
    JSON.stringify({ change: 'C-001', versions: [version] }),
  );
  commit(root);
  const viewer = { name: 'P', email: 'p@example.test', role: 'owner', rights: 'all' as const };
  return (approval: HostApproval) =>
    reopenRoute(root).handle({
      body: async () => ({ change: 'C-001' }),
      hosted: true,
      identity: { viewer },
      approval,
    } as never);
}

it('reopens an AI approval that exists only at the host', async () => {
  const reopen = hostOnly();
  const asked: unknown[] = [];
  const result = await reopen(async (input) => {
    asked.push(input.artifact);
    return { allowed: true, approval: null };
  });
  expect(result).toEqual({ status: 200, body: { reopened: true } });
  expect(asked).toEqual([
    {
      kind: 'prototype',
      version: { change: 'C-001', version: 1 },
      commit: COMMIT,
      fingerprint: 'r:d:h',
    },
  ]);
}, 60_000);

it("refuses a host's grant that is a person's, before asking to reopen", async () => {
  const reopen = hostOnly();
  grant.ai = false;
  const host = vi.fn(async () => ({ allowed: true as const, approval: null }));
  expect((await reopen(host)).status).toBe(409);
  expect(host).not.toHaveBeenCalled();
}, 60_000);

it('a host that cannot reopen says so plainly, without a 409', async () => {
  const reopen = hostOnly();
  const result = await reopen(async () => ({ allowed: false, code: 'unsupported' }));
  expect(result.status).toBe(200);
  expect(JSON.stringify(result.body)).toMatch(/cannot reopen an AI approval/);
}, 60_000);

it('a host that ignores the signal and never answers is bounded: the studio says it cannot', async () => {
  const reopen = hostOnly();
  vi.useFakeTimers();
  const pending = reopen(() => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(REOPEN_HOST_MS);
  const result = await pending;
  expect(result.status).toBe(200);
  expect(JSON.stringify(result.body)).toMatch(/cannot reopen/);
}, 60_000);
