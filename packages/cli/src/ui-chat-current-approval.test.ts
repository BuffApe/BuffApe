import './test/without-studio-lock.ts';
import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { PrototypeVersions } from '@buffcore/contracts/approvals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { approveVersion } from './commands/prototype/versions.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { UiRoute } from './commands/ui/routes.ts';

let root: string;
let engine: ChatEngine;
let route: UiRoute;
let child: ChildProcess;
let onWorktree: () => Promise<void>;
const launch = vi.fn();
const sandbox = resolve('.ape/fu39-approval-tests');
const commit = 'a'.repeat(40);
const at = '2026-11-03T12:00:00.000Z';
const version = (number: number) => ({
  version: number,
  commit,
  at,
  report: `report-${number}`,
  data: 'data',
  design: 'design',
  why: 'Draft',
});
const saved = (): PrototypeVersions => ({ change: 'C-001', versions: [version(1)] });
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, windowsHide: true, stdio: 'pipe' });
async function record(value: PrototypeVersions) {
  await mkdir(join(root, 'prototype/versions'), { recursive: true });
  await writeFile(join(root, `prototype/versions/${value.change}.json`), JSON.stringify(value));
}

beforeEach(async () => {
  launch.mockReset();
  onWorktree = async () => {};
  await mkdir(sandbox, { recursive: true });
  root = await mkdtemp(join(sandbox, 'product-'));
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'owner@example.test');
  await mkdir(join(root, 'plan'), { recursive: true });
  await writeFile(
    join(root, 'plan/approvals.md'),
    '---\nprototype:\n  kind: one\n  of: [owner@example.test]\n---\n',
  );
  git('add', 'plan/approvals.md');
  git('commit', '-m', 'Fixture');
  await writeAgentsFile(root, { default: 'claude', work: {}, level: 'guide' });
  child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    pid: 123456789,
    exitCode: null,
    kill: vi.fn(),
  }) as unknown as ChildProcess;
  launch.mockImplementation(() => child);
  engine = new ChatEngine(root, {
    start: launch,
    stop: vi.fn(),
    detect: async () => [{ id: 'claude', state: 'ready' }],
    worktree: async (base, change) => {
      const path = join(base, '.ape/worktrees', change);
      await mkdir(path, { recursive: true });
      await onWorktree();
      return path;
    },
  });
  const send = chatRoutes(engine).find((entry) => entry.path.endsWith('/:id/send'));
  if (!send) throw new Error('route');
  route = send;
});
afterEach(async () => {
  child.emit('close', 0);
  await engine.shutdown();
  if (!root.startsWith(`${sandbox}${sep}`)) throw new Error('outside sandbox');
  await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
async function send() {
  const chat = await engine.create({ page: 'work', work: 'coding', change: 'C-001' });
  return route.handle({
    req: {} as IncomingMessage,
    params: { id: chat.id },
    body: async () => ({ text: 'Build C-001' }),
  });
}
function approve() {
  approveVersion(root, 'C-001', 1, 'owner@example.test', new Date(at));
}

it.each([
  'none',
  'older',
  'other-change',
  'fingerprint',
  'commit',
  'agent',
  'rule-changed',
  'during-startup',
])('refuses a direct coding send with %s approval and never launches', async (kind) => {
  await record(saved());
  if (kind !== 'none' && kind !== 'other-change') approve();
  const { readVersions } = await import('./commands/prototype/versions.ts');
  const value = readVersions(root, 'C-001');
  if (kind === 'older') value.versions.push(version(2));
  if (kind === 'during-startup')
    onWorktree = () => record({ ...value, versions: [...value.versions, version(2)] });
  if (kind === 'other-change') {
    await record({
      ...saved(),
      change: 'C-002',
      approved: {
        version: 1,
        approval: {
          kind: 'prototype',
          signatures: [
            { by: 'owner@example.test', at, commit, fingerprint: 'report-1:data:design' },
          ],
        },
      },
    });
  }
  const signature = value.approved?.approval.signatures[0];
  if (kind === 'fingerprint' && signature) signature.fingerprint = 'wrong:artifact:design';
  if (kind === 'commit' && signature) signature.commit = 'b'.repeat(40);
  if (kind === 'agent' && signature) {
    signature.agent = 'claude';
    delete value.approved?.approval.rule;
  }
  if (kind === 'rule-changed') {
    await writeFile(
      join(root, 'plan/approvals.md'),
      '---\nprototype:\n  kind: one\n  of: [another@example.test]\n---\n',
    );
    git('add', 'plan/approvals.md');
    git('commit', '-m', 'New approver');
  }
  await record(value);
  const response = await send();
  expect(response.status).toBe(409);
  expect(response.body).toEqual({ error: expect.any(String) });
  expect(launch).not.toHaveBeenCalled();
});
it.each(['en', 'es'])('launches only the approved current artifact (%s)', async (locale) => {
  vi.stubEnv('LANG', locale);
  await record(saved());
  approve();
  expect((await send()).status).toBe(202);
  expect(launch).toHaveBeenCalledTimes(1);
});
it.each(['en', 'es'])('localizes the direct refusal in %s', async (locale) => {
  vi.stubEnv('LANG', locale);
  const response = await send();
  expect(response.status).toBe(409);
  const { t } = await import('./commands/prototype/messages.ts');
  expect(response.body).toEqual({ error: t('prototype.noApproval', { change: 'C-001' }) });
  expect(launch).not.toHaveBeenCalled();
});
