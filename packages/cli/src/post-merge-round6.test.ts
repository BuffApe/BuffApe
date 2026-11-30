import { type ChildProcess, fork } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import type { MergeResult } from './commands/change-merge.ts';
import { releaseApproval } from './commands/ui/release-approval.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { runRoute } from './commands/ui/run-route.ts';
import { Runner, type Start } from './commands/ui/runner.ts';
import {
  readSnapshotEvidence,
  snapshotFiles,
  writeSnapshotEvidence,
} from './commands/ui/snapshot-evidence.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import { Stack } from './commands/ui/stack.ts';
import { child, clearProducts, git, product, put } from './test/change-environment-fixture.ts';

const script = new URL('./test/snapshot-validation-contender.mjs', import.meta.url);
const processes: { process: ChildProcess; closed: Promise<unknown> }[] = [];
type Message = { type: 'started' } | { type: 'result'; result: MergeResult };

async function stop(own: (typeof processes)[number]) {
  if (own.process.exitCode === null && own.process.signalCode === null) own.process.kill('SIGKILL');
  await own.closed;
}
afterEach(async () => {
  for (const own of processes.splice(0)) await stop(own);
  vi.unstubAllEnvs();
  clearProducts();
});

function contender(root: string, commit: string, mode: 'wait' | 'pass', locale = 'en') {
  const process = fork(script, [root, commit, mode], {
    execArgv: [],
    cwd: root,
    silent: true,
    env: { ...globalThis.process.env, LC_ALL: locale, LANG: locale },
    windowsHide: true,
  });
  const messages: Message[] = [];
  let stderr = '';
  process.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  process.on('message', (message) => messages.push(message as Message));
  const closed = new Promise((resolve) => process.once('close', resolve));
  processes.push({ process, closed });
  return {
    process,
    closed,
    messages,
    started: () =>
      vi.waitFor(() => expect(messages).toContainEqual({ type: 'started' }), { timeout: 10_000 }),
    result: async () => {
      await vi.waitFor(
        () =>
          expect(
            messages.some((message) => message.type === 'result'),
            stderr,
          ).toBe(true),
        { timeout: 10_000 },
      );
      const message = messages.find((message) => message.type === 'result');
      if (message?.type !== 'result') throw new Error('No contender result');
      await closed;
      return message.result;
    },
  };
}

async function owedProduct() {
  const own = product(true);
  const commit = git(own.root, 'rev-parse', 'HEAD');
  await writeSnapshotEvidence(own.root, { commit, result: 'failed', at: new Date().toISOString() });
  return { ...own, commit, lock: snapshotFiles(own.root).lock };
}

async function manual(root: string) {
  const start = vi.fn<Start>(() => child());
  const runner = new Runner(root, start);
  const result = await runRoute({
    token: 'fixture',
    product: 'Fixture',
    runner,
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  }).handle({ body: async () => ({ id: 'snapshot' }) } as UiRequest);
  expect(start).not.toHaveBeenCalled();
  return result;
}

it.each(['en', 'es'])(
  'refuses another studio process in %s without replacing the first validation',
  async (locale) => {
    const { root, tree, commit, lock } = await owedProduct();
    const first = contender(root, commit, 'wait');
    await first.started();
    const before = await readSnapshotEvidence(root);
    expect(before).toMatchObject({
      state: 'record',
      evidence: { commit, result: 'failed' },
    });
    const second = contender(tree, commit, 'pass', locale);
    const refused = await second.result();
    vi.stubEnv('LC_ALL', locale);
    const detail =
      locale === 'en'
        ? 'The action could not finish; check its lock and try again.'
        : 'La acci\u00f3n no pudo terminar; revisa su bloqueo y vuelve a intentarlo.';
    expect(mergeView(refused)).toEqual({ ok: false, reason: 'busy', detail });
    expect(second.messages).not.toContainEqual({ type: 'started' });
    expect(await readSnapshotEvidence(root)).toEqual(before);
    vi.stubEnv('LC_ALL', locale);
    expect(await manual(tree)).toEqual({ status: 409, body: { error: detail } });
    vi.stubEnv('LC_ALL', 'en');
    first.process.send('finish');
    expect(await first.result()).toMatchObject({ ok: false, reason: 'checks' });
    expect(await readSnapshotEvidence(root)).toMatchObject({
      state: 'record',
      evidence: { commit, result: 'failed' },
    });
    expect(releaseApproval(root).status).toBe(409);
    expect(existsSync(lock)).toBe(false);
    const retry = contender(root, commit, 'pass');
    expect(await retry.result()).toMatchObject({ ok: true });
    expect(await readSnapshotEvidence(root)).toEqual({
      state: 'record',
      evidence: { version: 1, commit, result: 'passed', at: expect.any(String) },
    });
    expect(releaseApproval(root).status).toBe(201);
    expect(existsSync(lock)).toBe(false);
  },
  30_000,
);

it('recovers a crashed process lock without losing its unpassed declaration', async () => {
  const { root, tree, commit, lock } = await owedProduct();
  const first = contender(root, commit, 'wait');
  await first.started();
  await stop(first);
  expect(existsSync(lock)).toBe(true);
  expect(await readSnapshotEvidence(root)).toMatchObject({
    state: 'record',
    evidence: { commit, result: 'failed' },
  });
  const retry = contender(tree, commit, 'pass');
  expect(await retry.result()).toMatchObject({ ok: true });
  expect(retry.messages).toContainEqual({ type: 'started' });
  expect(await readSnapshotEvidence(root)).toEqual({
    state: 'record',
    evidence: { version: 1, commit, result: 'passed', at: expect.any(String) },
  });
  expect(existsSync(lock)).toBe(false);
  expect(existsSync(`${lock}.claim`)).toBe(false);
}, 25_000);

it('leaves an unknown stale lock and the gate intact, naming the manual recovery', async () => {
  const { root, commit, lock } = await owedProduct();
  const before = await readSnapshotEvidence(root);
  put(root, '.git/ape-snapshot-validation.lock', '{}');
  const retry = contender(root, commit, 'pass');
  expect(mergeView(await retry.result())).toMatchObject({
    ok: false,
    reason: 'busy',
    detail: expect.stringContaining('check its lock'),
  });
  expect(retry.messages).not.toContainEqual({ type: 'started' });
  expect(readFileSync(lock, 'utf8')).toBe('{}');
  expect(await readSnapshotEvidence(root)).toEqual(before);
  expect(releaseApproval(root).status).toBe(409);
  unlinkSync(lock);
}, 15_000);
