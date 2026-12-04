// A person reopens an AI approval at any level (S4); only Autopilot's loop ever asks the approver.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readVersions, reopenVersion } from './commands/prototype/versions.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { reopenRoute } from './commands/ui/reopen-route.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

const COMMIT = 'a'.repeat(40);
const signature = {
  by: 'a@b.c',
  at: '2026-12-03T00:00:00.000Z',
  commit: COMMIT,
  fingerprint: 'r:d:h',
};
const record = (extra: object) => ({
  change: 'C-001',
  versions: [
    { version: 1, commit: COMMIT, report: 'r', data: 'd', design: 'h', why: 'w', at: signature.at },
  ],
  approved: {
    version: 1,
    approval: { kind: 'prototype', signatures: [{ ...signature, ...extra }] },
  },
});

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ai-reopen-'));
  mkdirSync(join(root, 'prototype', 'versions'), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const save = (value: object) =>
  writeFileSync(join(root, 'prototype', 'versions', 'C-001.json'), JSON.stringify(value));

it('a person reopens an AI approval: it is kept in superseded and the version waits', () => {
  save(record({ agent: 'claude', ai: { model: 'sonnet-5.5', reason: 'Looks finished.' } }));
  reopenVersion(root, 'C-001', 'person@example.test', new Date('2026-12-04T00:00:00.000Z'));
  const after = readVersions(root, 'C-001');
  expect(after.approved).toBeUndefined();
  expect(after.superseded?.[0]?.approval.signatures[0]?.ai?.model).toBe('sonnet-5.5');
  expect(after.superseded?.[0]?.reopened).toEqual({
    by: 'person@example.test',
    at: '2026-12-04T00:00:00.000Z',
  });
});

it("reopen never removes a person's approval", () => {
  save(record({}));
  expect(() => reopenVersion(root, 'C-001', 'p@example.test', new Date())).toThrow(
    /no AI approval/,
  );
  expect(readVersions(root, 'C-001').approved).toBeDefined();
});

it("only Autopilot's loop asks the approver: no other level's door imports it", () => {
  const ui = join(__dirname, 'commands', 'ui');
  const callers = readdirSync(ui, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .filter((file) => readFileSync(join(ui, file), 'utf8').includes('autopilot-ai-approve'));
  expect(callers).toEqual(['autopilot-loop.ts']);
});

describe('the studio route', () => {
  afterAll(clearProducts);
  const studio = (root: string) => {
    put(root, 'plan/changes/C-001.md', '# C-001\n');
    put(
      root,
      'prototype/versions/C-001.json',
      JSON.stringify(record({ agent: 'claude', ai: { reason: 'ok' } })),
    );
    commit(root);
    return (change: string) =>
      reopenRoute(root).handle({ body: async () => ({ change }), hosted: false } as never);
  };

  it('reopens an AI approval and saves the record in its own commit', async () => {
    const root = product();
    const reopen = studio(root);
    const result = await reopen('C-001');
    expect(result.status).toBe(200);
    const saved = JSON.parse(git(root, 'show', 'HEAD:prototype/versions/C-001.json'));
    expect(saved.approved).toBeUndefined();
    expect(saved.superseded).toHaveLength(1);
    expect(saved.superseded[0].reopened.by).toMatch(/@/);
  }, 60_000);

  it("refuses a person's approval, as the command does, and changes nothing", async () => {
    const root = product();
    const reopen = studio(root);
    put(root, 'prototype/versions/C-001.json', JSON.stringify(record({})));
    const head = commit(root);
    const result = await reopen('C-001');
    expect(result.status).toBe(409);
    expect(JSON.stringify(result.body)).toMatch(/no AI approval/);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  }, 60_000);

  const viewer = { name: 'P', email: 'p@example.test', role: 'owner', rights: 'all' as const };
  const hostedCall = (root: string, approval: HostApproval) =>
    reopenRoute(root).handle({
      body: async () => ({ change: 'C-001' }),
      hosted: true,
      identity: { viewer },
      approval,
    } as never);

  it("behind a host, a person's approval is refused before the host is asked", async () => {
    const root = product();
    studio(root);
    put(root, 'prototype/versions/C-001.json', JSON.stringify(record({})));
    commit(root);
    const host = vi.fn(async () => ({ allowed: true as const, approval: null }));
    const result = await hostedCall(root, host);
    expect(result.status).toBe(409);
    expect(host).not.toHaveBeenCalled();
    expect(readVersions(root, 'C-001').approved).toBeDefined();
  }, 60_000);
});
