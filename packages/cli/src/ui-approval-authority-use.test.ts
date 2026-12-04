import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Approval } from '@buffcore/contracts/approvals';
import type { AutoChoice, Viewer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { openPrototype } from '../../admin-shell/src/workbench/app/prototype.ts';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import {
  approveVersion,
  pickVersion,
  readVersions,
  recordVersion,
  versionSnapshot,
} from './commands/prototype/versions.ts';
import {
  hostedVersions,
  hostMergeAuthority,
  prototypeArtifact,
} from './commands/ui/approval-artifact.ts';
import { en as authorityEn } from './commands/ui/approval-authority.en.ts';
import { es as authorityEs } from './commands/ui/approval-authority.es.ts';
import { type ApprovalArtifact, authorityFor, judge } from './commands/ui/approval-authority.ts';
import { readAutoChoices, recordAutoChoice } from './commands/ui/autopilot-records.ts';
import { checkAfterMerge } from './commands/ui/post-merge.ts';
import * as uiServer from './commands/ui/server.ts';
import {
  ChatEngine,
  chatRoutes,
  createUiServer,
  type HostApproval,
  listenLocal,
  Stack,
  studioRoutes,
  studioState,
} from './commands/ui/server.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { snapshotStudio } from './test/autopilot-snapshot.ts';
import { brandDesign } from './test/brand-fixture.ts';

// S4: Autopilot's prototype approval goes through a fresh critique and approver turn; its own
// tests are ai-approval*.test.ts and ui-autopilot-ai.test.ts. Here the approver approves.
vi.mock('./commands/ui/autopilot-ai-approve.ts', () => ({
  aiApprove: async () => ({
    agent: 'claude',
    ai: { model: 'sonnet-5.5', reason: 'Looks finished.' },
  }),
}));

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const servers: Server[] = [];
const engines: ChatEngine[] = [];
const snapshots: ReturnType<typeof snapshotStudio>[] = [];
const viewer = {
  name: 'Sending person',
  email: 'person@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
} satisfies Viewer;
const projection: HostApproval = async ({ artifact, viewer: who, agent }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
    signatures: [
      {
        by: who.email ?? who.name,
        at: '2026-11-07T12:00:00.000Z',
        commit: artifact.commit,
        fingerprint: artifact.fingerprint,
        ...(agent ? { agent } : {}),
      },
    ],
  },
});

async function fixture(approval: HostApproval, root = product()) {
  let child: ChildProcess;
  const engine = new ChatEngine(root, {
    detect: async () => [{ id: 'claude', state: 'ready' }],
    start: () => {
      child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      }) as unknown as ChildProcess;
      return child;
    },
  });
  engines.push(engine);
  const completed = new Map<string, () => void>();
  const checkpoint = engine.store.checkpoint.bind(engine.store);
  engine.store.checkpoint = (chat) => {
    checkpoint(chat);
    if (chat.state === 'running' || !chat.messages.some((entry) => entry.end)) return;
    completed.get(chat.id)?.();
    completed.delete(chat.id);
  };
  const snapshot = snapshotStudio(root);
  snapshots.push(snapshot);
  const options = {
    product: 'Fixture',
    script: async () => '',
    runner: snapshot.runner,
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    approval,
    signIn: async (req) => ({
      viewer:
        req.headers.authorization === 'other'
          ? { ...viewer, name: 'Other person', email: 'other@example.test' }
          : viewer,
    }),
    routes: [
      ...studioRoutes(
        root,
        studioState(root, options, async () => []),
      ),
      ...chatRoutes(engine),
    ],
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = async (path: string, body?: unknown, authorization = 'sender') => {
    const response = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      // No keep-alive: a pooled socket the server closed between calls reads as ECONNRESET under load.
      headers: {
        origin: url,
        authorization,
        'content-type': 'application/json',
        connection: 'close',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
  const finish = async (id: string) => {
    const finished = Promise.withResolvers<void>();
    completed.set(id, finished.resolve);
    child.stdout?.emit(
      'data',
      readFileSync(new URL('./fixtures/chat/claude.jsonl', import.meta.url), 'utf8'),
    );
    child.emit('close', 0);
    await finished.promise;
  };
  return { root, call, engine, finish, options };
}

async function prototype(root: string, change = 'C-001') {
  put(
    root,
    `plan/changes/${change}-notes.md`,
    `---\nid: ${change}\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n`,
  );
  const source = commit(root);
  put(
    root,
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: '1970-01-01T00:00:00.000Z',
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit(root);
  await recordVersion(root, change, 'Fixture version');
  commit(root);
}
/** Record C-001's v2 after a second snapshot that differs from the first. */
async function secondVersion(root: string) {
  put(
    root,
    `prototype/snapshots/${git(root, 'rev-parse', 'HEAD')}/report.json`,
    JSON.stringify({
      commit: git(root, 'rev-parse', 'HEAD'),
      createdAt: '1970-01-01T00:00:01.000Z',
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(
    root,
    `prototype/snapshots/${git(root, 'rev-parse', 'HEAD')}/data.json`,
    '{"records":[],"relationships":[]}',
  );
  commit(root);
  await recordVersion(root, 'C-001', 'Second version');
  commit(root);
}
/** A host grant of the artifact: one signature per entry, a person's or an agent's. */
const signedBy = (artifact: ApprovalArtifact, kinds: string[]): Approval => ({
  kind: 'prototype',
  signatures: kinds.map((kind, n) => ({
    by: kind === 'agent' ? (viewer.email ?? '') : `p${n}@example.test`,
    at: '2026-11-07T12:00:00.000Z',
    commit: artifact.commit,
    fingerprint: artifact.fingerprint,
    ...(kind === 'agent' ? { agent: 'claude' } : {}),
  })),
});
async function change(scenes = false) {
  const root = product('guide');
  // In the version's source commit: Record compares a report with the commit's scene list.
  if (scenes) put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  await prototype(root);
  approveVersion(root, 'C-001', 1, viewer.email ?? viewer.name, new Date());
  commit(root);
  const head = git(root, 'rev-parse', 'HEAD');
  const tree = join(root, '.ape/change');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'changed\n');
  commit(tree);
  return { root, tree, head };
}

afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.shutdown();
  for (const snapshot of snapshots.splice(0)) snapshot.close();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(clearProducts);

const refusalCases = [
  {
    locale: 'en',
    code: 'approval_elsewhere',
    message: "Approve this in the product's own console, then come back.",
  },
  {
    locale: 'es',
    code: 'approval_elsewhere',
    message: 'Aprueba esto en la consola del propio producto y luego vuelve.',
  },
  { locale: 'en', code: 'host_policy_refused', message: authorityEn['ui.authority.refused'] },
  { locale: 'es', code: 'host_policy_refused', message: authorityEs['ui.authority.refused'] },
] as const;

describe('host authority at use boundaries', () => {
  it.each(refusalCases)(
    'renders fixed approve copy for $code in $locale',
    async ({ locale, code, message }) => {
      vi.stubEnv('LC_ALL', locale);
      const approval = vi.fn<HostApproval>(async () => ({ allowed: false, code }));
      const f = await fixture(approval);
      expect(await f.call('/api/approve', { kind: 'release' })).toMatchObject({
        status: 409,
        body: { code, error: message },
      });
      expect(approval).toHaveBeenCalledOnce();
      expect(existsSync(join(f.root, '.git/ape-release-approval.json'))).toBe(false);
    },
  );

  it.each(refusalCases)(
    'renders fixed merge detail for $code in $locale',
    async ({ locale, code, message }) => {
      vi.stubEnv('LC_ALL', locale);
      const source = await change();
      const approval = vi.fn<HostApproval>(async () => ({ allowed: false, code }));
      const f = await fixture(approval, source.root);
      expect(await f.call('/api/merge', { change: 'C-001' })).toMatchObject({
        status: 409,
        body: { code, detail: message },
      });
      expect(approval).toHaveBeenCalledOnce();
      expect(git(source.root, 'rev-parse', 'main')).toBe(source.head);
    },
    30_000,
  );

  it.each(refusalCases)(
    'renders fixed deploy copy for $code in $locale',
    async ({ locale, code, message }) => {
      vi.stubEnv('LC_ALL', locale);
      const approval = vi.fn<HostApproval>(async () => ({ allowed: false, code }));
      const f = await fixture(approval);
      const run = vi.spyOn(f.options.runner, 'run');
      expect(
        await f.call('/api/run', {
          id: 'deploy:live',
          server: {
            destination: 'deploy@example.test',
            addressKind: 'domain',
            address: 'example.test',
          },
        }),
      ).toMatchObject({ status: 409, body: { code, error: message } });
      expect(approval).toHaveBeenCalledOnce();
      expect(run).not.toHaveBeenCalled();
    },
  );

  it.each(refusalCases.filter((item) => item.code === 'approval_elsewhere'))(
    'carries the fixed refusal into the studio Autopilot post in $locale',
    async ({ locale, code, message }) => {
      vi.stubEnv('LC_ALL', locale);
      const f = await fixture(async () => ({ allowed: false, code }));
      const chat = await f.engine.create({ work: 'loop', page: 'brand' });
      await f.call(`/api/chats/${chat.id}/send`, { text: 'Continue' });
      await f.finish(chat.id);
      const current = f.engine.get(chat.id);
      assert(current);
      const words = current.messages.map((entry) => ('text' in entry ? entry.text : '')).join('\n');
      expect(words).toContain(message);
      expect(words).not.toContain(code);
      expect(readAutoChoices(f.root)?.some((choice) => choice.step === 'brand')).not.toBe(true);
    },
    30_000,
  );

  it('treats approval_elsewhere as a clear refusal while discovering another effective version', async () => {
    const f = await fixture(async (input) =>
      input.artifact.version?.version === 2
        ? projection(input)
        : { allowed: false, code: 'approval_elsewhere' },
    );
    await prototype(f.root);
    const record = readVersions(f.root, 'C-001');
    record.versions.push({ ...pickVersion(record, 1), version: 2 });
    put(f.root, 'prototype/versions/C-001.json', JSON.stringify(record));
    commit(f.root);
    const state = (await f.call('/api/studio')).body;
    expect(state.versions[0]?.approved?.version).toBe(2);
  }, 30_000);

  it.each(['error', 'timeout', 'malformed'] as const)(
    'refuses discovery when V2 is unknown after V1 was allowed: %s',
    async (failure) => {
      const f = await change();
      const record = readVersions(f.tree, 'C-001');
      record.versions.push({ ...pickVersion(record, 1), version: 2 });
      put(f.tree, 'prototype/versions/C-001.json', JSON.stringify(record));
      commit(f.tree);
      const entered = Promise.withResolvers<void>();
      const approval = vi.fn<HostApproval>((input) => {
        if (input.artifact.version?.version === 1) return projection(input);
        entered.resolve();
        if (failure === 'error') throw new Error('authority unavailable');
        if (failure === 'timeout') return new Promise(() => {});
        return Promise.resolve(undefined as unknown as Awaited<ReturnType<HostApproval>>);
      });
      const context = authorityFor({ identity: { viewer }, approval });
      assert(context);
      const gate = hostMergeAuthority(context);
      if (failure === 'timeout') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const pending = gate.check(f.tree, 'C-001');
      await entered.promise;
      if (failure === 'timeout') await vi.advanceTimersByTimeAsync(5_000);
      expect(await pending).toBe(false);
      expect(gate.code).toBe(
        failure === 'error'
          ? 'approval_authority_error'
          : failure === 'timeout'
            ? 'approval_authority_timeout'
            : 'approval_authority_invalid',
      );
      expect(approval).toHaveBeenCalledTimes(2);
    },
    30_000,
  );

  it('keeps main still when a second prototype version has an authority error', async () => {
    const f = await change();
    const record = readVersions(f.tree, 'C-001');
    record.versions.push({ ...pickVersion(record, 1), version: 2 });
    put(f.tree, 'prototype/versions/C-001.json', JSON.stringify(record));
    commit(f.tree);
    vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    const server = await fixture(async (input) => {
      if (input.artifact.version?.version === 2) throw new Error('authority unavailable');
      return projection(input);
    }, f.root);
    expect((await server.call('/api/merge', { change: 'C-001' })).status).toBe(409);
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  }, 30_000);

  it('uses the page’s host-checked C-002 choice for Autopilot without local signatures', async () => {
    const approvals = new Map<string, Approval>();
    const authority = vi.fn<HostApproval>(async (input) => {
      const key = JSON.stringify(input.artifact);
      if (input.action === 'check') return { allowed: true, approval: approvals.get(key) ?? null };
      const answer = await projection(input);
      if (answer.allowed && answer.approval) approvals.set(key, answer.approval);
      return answer;
    });
    const f = await fixture(authority);
    await prototype(f.root, 'C-002');
    put(
      f.root,
      'plan/changes/C-001-first.md',
      '---\nid: C-001\ntitle: First\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nFirst.\n',
    );
    const commitAtChoice = commit(f.root);
    const artifact = prototypeArtifact(f.root, 'C-002', 1);
    const answer = await projection({
      viewer,
      artifact,
      agent: 'claude',
      action: 'approve',
      signal: new AbortController().signal,
    });
    assert(answer.allowed && answer.approval);
    approvals.set(JSON.stringify(artifact), answer.approval);
    recordAutoChoice(f.root, {
      step: 'prototype',
      change: 'C-002',
      version: 1,
      screen: 'home',
      agent: 'claude',
      by: viewer.email ?? viewer.name,
      at: new Date().toISOString(),
      commit: commitAtChoice,
    });
    expect(readVersions(f.root, 'C-002').approved).toBeUndefined();
    expect(openPrototype((await f.call('/api/studio')).body)).toBe('C-002');
    const chat = await f.engine.create({ work: 'loop', page: 'prototype' });
    await f.call(`/api/chats/${chat.id}/send`, { text: 'Continue' });
    await f.finish(chat.id);
    expect(readAutoChoices(f.root)?.findLast((choice) => choice.step === 'prototype')?.change).toBe(
      'C-002',
    );
    expect(readVersions(f.root, 'C-001').versions).toEqual([]);
  }, 120_000);

  it.each(['stop', 'level'] as const)(
    'withdraws an automatic merge after %s during its final host judgment',
    async (withdrawal) => {
      const f = await change();
      put(f.root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n');
      const head = commit(f.root);
      let entered!: () => void;
      const ready = new Promise<void>((done) => {
        entered = done;
      });
      let release!: () => void;
      const waiting = new Promise<void>((done) => {
        release = done;
      });
      let judgments = 0;
      let allowed = true;
      const approval: HostApproval = async (input) => {
        if (++judgments === 4) {
          entered();
          await waiting;
        }
        return projection(input);
      };
      const write = vi.fn(defaultMergeTools.git);
      const pending = automaticMerge(
        f.root,
        'C-001',
        { identity: { viewer }, hosted: true, approval },
        () => allowed,
        { git: write, check: async () => true },
        'claude',
      );
      await Promise.race([
        ready,
        pending.then(() => {
          throw new Error('merge finished before the pending judgment');
        }),
      ]);
      if (withdrawal === 'stop') allowed = false;
      else put(f.root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
      release();
      await expect(pending).rejects.toThrow();
      expect(judgments).toBe(4);
      expect(write.mock.calls.some(([, args]) => args[0] === 'update-ref')).toBe(false);
      expect(git(f.root, 'rev-parse', 'main')).toBe(head);
    },
    120_000,
  );

  it.each([{ effective: [1, 2, 3] }, { effective: [1] }, { effective: [3] }, { effective: [] }])(
    'progresses only when the newest saved version is effective: $effective',
    async ({ effective }) => {
      const authority = vi.fn<HostApproval>(async (input) =>
        input.action === 'check' && !effective.includes(input.artifact.version?.version ?? 0)
          ? { allowed: true, approval: null }
          : projection(input),
      );
      const f = await fixture(authority);
      await prototype(f.root);
      const record = readVersions(f.root, 'C-001');
      record.versions.push({ ...pickVersion(record, 1), version: 2 });
      put(f.root, 'prototype/versions/C-001.json', JSON.stringify(record));
      commit(f.root);
      const chat = await f.engine.create({ work: 'loop', page: 'prototype' });
      await f.call(`/api/chats/${chat.id}/send`, { text: 'Continue' });
      await f.finish(chat.id);
      const choice = readAutoChoices(f.root)?.find((item) => item.step === 'prototype');
      if (effective.includes(3)) expect(choice?.version).toBe(3);
      else expect(choice).toBeUndefined();
      const checked = authority.mock.calls
        .map(([input]) => input)
        .filter(
          (input) =>
            input.action === 'check' &&
            input.agent === 'claude' &&
            input.artifact.kind === 'prototype',
        )
        .map((input) => input.artifact.version?.version);
      expect(checked.slice(-3)).toEqual([1, 2, 3]);
    },
    90_000,
  );

  it('keeps Autopilot waiting when a newer snapshot arrives before loop progress', async () => {
    let root = '';
    let changed = false;
    const stored = new Map<string, Approval>();
    const f = await fixture(async (input) => {
      if (input.action === 'approve') {
        const answer = await projection(input);
        if (answer.allowed && answer.approval)
          stored.set(JSON.stringify(input.artifact), answer.approval);
        return answer;
      }
      if (input.agent === 'claude' && stored.has(JSON.stringify(input.artifact)) && !changed) {
        changed = true;
        const { report } = versionSnapshot(root, 'HEAD');
        const newer = git(root, 'rev-parse', 'HEAD');
        put(
          root,
          `prototype/snapshots/${newer}/report.json`,
          JSON.stringify({
            ...report,
            commit: newer,
            createdAt: new Date(Date.parse(report.createdAt) + 1_000).toISOString(),
            dirty: false,
            design: 'changed-design',
          }),
        );
        put(root, `prototype/snapshots/${newer}/data.json`, '{"records":[],"relationships":[]}');
        commit(root);
      }
      return { allowed: true, approval: stored.get(JSON.stringify(input.artifact)) ?? null };
    });
    root = f.root;
    await prototype(root);
    const chat = await f.engine.create({ work: 'loop', page: 'prototype' });
    await f.call(`/api/chats/${chat.id}/send`, { text: 'Continue' });
    await f.finish(chat.id);
    expect((await f.call('/api/studio')).body.work?.autopilot).toBeUndefined();
    expect(readVersions(root, 'C-001').approved).toBeUndefined();
  }, 120_000);
  it('refuses two host-approved versions of one snapshot as ambiguous, keeping both rows', async () => {
    const f = await fixture(projection);
    await prototype(f.root);
    const record = readVersions(f.root, 'C-001');
    record.versions.push({ ...pickVersion(record, 1), version: 2 });
    put(f.root, 'prototype/versions/C-001.json', JSON.stringify(record));
    const shown = (await f.call('/api/studio')).body;
    expect(shown.versions[0].versions).toHaveLength(2);
    expect(shown.versions[0].approved).toBeUndefined();
  }, 30_000);

  it.each([
    { host: [1, 2], shown: 2 },
    { host: [1], shown: 1 },
    { host: [2], shown: 2 },
  ])(
    'shows the newest host-approved version: $host shows v$shown',
    async ({ host, shown: want }) => {
      const f = await fixture(async (input) =>
        input.action === 'check' && !host.includes(input.artifact.version?.version ?? 0)
          ? { allowed: true, approval: null }
          : projection(input),
      );
      await prototype(f.root);
      await secondVersion(f.root);
      const shown = (await f.call('/api/studio')).body;
      expect(shown.versions[0].versions).toHaveLength(2);
      expect(shown.versions[0].approved.version).toBe(want);
    },
    90_000,
  );

  it.each([
    { v1: ['person', 'agent'], v2: ['agent'], shown: 1 },
    { v1: ['person', 'agent'], v2: ['person'], shown: 2 },
    { v1: ['agent'], v2: ['agent'], shown: 2 },
    { v1: ['person'], v2: ['person', 'agent'], shown: 1 },
  ])(
    "a person's grant gives way to people only: $v1, then $v2, shows v$shown, as locally",
    async ({ v1, v2, shown }) => {
      const root = product();
      await prototype(root);
      await secondVersion(root);
      const grants = [v1, v2].map((kinds, n) =>
        signedBy(prototypeArtifact(root, 'C-001', n + 1), kinds),
      );
      const context = authorityFor({
        identity: { viewer },
        approval: async ({ artifact }) => ({
          allowed: true,
          approval: grants[(artifact.version?.version ?? 0) - 1] ?? null,
        }),
      });
      assert(context);
      const hosted = await hostedVersions(root, readVersions(root, 'C-001'), context);
      expect(hosted.approved?.version).toBe(shown);
      // The local record answers alike for one signer: an agent never replaces a person's.
      if (v2.length > 1) return;
      const record = readVersions(root, 'C-001');
      record.approved = { version: 1, approval: grants[0] as Approval };
      put(root, 'prototype/versions/C-001.json', JSON.stringify(record));
      const agent = v2[0] === 'agent' ? 'claude' : undefined;
      const local = () =>
        approveVersion(root, 'C-001', 2, 'p9@example.test', new Date(), undefined, agent);
      if (shown === 1) expect(local).toThrow('Only a person can replace that approval.');
      else local();
      expect(readVersions(root, 'C-001').approved?.version).toBe(shown);
    },
    90_000,
  );

  it.each([false, true])(
    "never lets an agent's host grant replace a person's (v1 with an agent signature too: %s)",
    async (mixed) => {
      vi.stubEnv('LC_ALL', 'en');
      const stored = new Map<string, Approval>();
      const f = await fixture(async (input) => {
        if (input.action === 'check')
          return { allowed: true, approval: stored.get(JSON.stringify(input.artifact)) ?? null };
        const answer = await projection(input);
        if (answer.allowed && answer.approval)
          stored.set(JSON.stringify(input.artifact), answer.approval);
        return answer;
      });
      await prototype(f.root);
      const approve = (version: number) =>
        f.call('/api/approve', { kind: 'prototype', change: 'C-001', version });
      expect((await approve(1)).status).toBe(201);
      await secondVersion(f.root);
      // A person's v1 grant may carry an agent's signature beside it; it stays a person's.
      const first = prototypeArtifact(f.root, 'C-001', 1);
      if (mixed) stored.set(JSON.stringify(first), signedBy(first, ['person', 'agent']));
      // The host grants v2 with an agent's signature, as if Autopilot had asked.
      const second = prototypeArtifact(f.root, 'C-001', 2);
      stored.set(JSON.stringify(second), signedBy(second, ['agent']));
      const shown = async () => (await f.call('/api/studio')).body.versions[0].approved?.version;
      expect(await shown()).toBe(1);
      const chat = await f.engine.create({ work: 'loop', page: 'prototype' });
      await f.call(`/api/chats/${chat.id}/send`, { text: 'Continue' });
      await f.finish(chat.id);
      const current = f.engine.get(chat.id);
      assert(current);
      const words = current.messages.map((entry) => ('text' in entry ? entry.text : '')).join('\n');
      expect(words).toContain('C-001 is approved at v1. Only a person can replace that approval.');
      expect(
        readAutoChoices(f.root)?.find((choice) => choice.step === 'prototype'),
      ).toBeUndefined();
      expect(readVersions(f.root, 'C-001').versions).toHaveLength(2);
      expect(await shown()).toBe(1);
      expect((await approve(2)).status).toBe(201);
      expect(await shown()).toBe(2);
    },
    90_000,
  );

  it.each(['after-checks', 'promotion'] as const)(
    'refuses a newer full snapshot arriving at merge %s',
    async (boundary) => {
      const f = await change();
      vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
      let enter!: () => void;
      const ready = new Promise<void>((done) => {
        enter = done;
      });
      let release!: () => void;
      const wait = new Promise<void>((done) => {
        release = done;
      });
      let judgments = 0;
      const server = await fixture(async (input) => {
        if (++judgments === (boundary === 'after-checks' ? 2 : 3)) {
          enter();
          await wait;
        }
        return projection(input);
      }, f.root);
      const pending = server.call('/api/merge', { change: 'C-001' });
      await ready;
      const path = /^worktree (.*ape-merge-[^\r\n]*)$/m.exec(
        git(f.root, 'worktree', 'list', '--porcelain'),
      )?.[1];
      expect(path).toBeTruthy();
      const temporary = path as string;
      const report = JSON.parse(
        readFileSync(
          join(
            temporary,
            `prototype/snapshots/${git(f.root, 'ls-tree', '--name-only', 'HEAD:prototype/snapshots/').split('\n')[0]}/report.json`,
          ),
          'utf8',
        ),
      );
      const newer = git(temporary, 'rev-parse', 'HEAD');
      put(
        temporary,
        `prototype/snapshots/${newer}/report.json`,
        JSON.stringify({
          ...report,
          commit: newer,
          createdAt: new Date(Date.parse(report.createdAt) + 1_000).toISOString(),
          dirty: false,
          design: 'changed-design',
        }),
      );
      put(temporary, `prototype/snapshots/${newer}/data.json`, '{"records":[],"relationships":[]}');
      commit(temporary);
      release();
      expect((await pending).body.code).toBe('approval_artifact_changed');
      expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
    },
    30_000,
  );

  it('refuses a merge timeout at final promotion and consumes a late grant', async () => {
    const f = await change();
    vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    let enter!: () => void;
    const ready = new Promise<void>((done) => {
      enter = done;
    });
    let late!: () => void;
    let judgments = 0;
    const server = await fixture(async (input) => {
      if (++judgments === 3) {
        enter();
        await new Promise<void>((done) => {
          late = done;
        });
      }
      return projection(input);
    }, f.root);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = server.call('/api/merge', { change: 'C-001' });
    await ready;
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await pending).body.code).toBe('approval_authority_timeout');
    late();
    await Promise.resolve();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  }, 30_000);

  it('keeps two concurrent Autopilot turns attached to their own sending viewers', async () => {
    const authority = vi.fn(projection);
    const first = await fixture(authority);
    const second = await fixture(authority);
    put(second.root, 'different.txt', 'Different product');
    commit(second.root);
    const a = await first.engine.create({ work: 'design', page: 'brand' });
    const b = await second.engine.create({ work: 'design', page: 'brand' });
    await Promise.all([
      first.call(`/api/chats/${a.id}/send`, { text: 'Continue' }),
      second.call(`/api/chats/${b.id}/send`, { text: 'Continue' }, 'other'),
    ]);
    await Promise.all([first.finish(a.id), second.finish(b.id)]);
    const sent = authority.mock.calls
      .map(([input]) => input)
      .filter((input) => input.action === 'approve');
    expect(sent).toHaveLength(2);
    expect(
      sent.find((input) => input.artifact.commit === git(first.root, 'rev-parse', 'HEAD'))?.viewer
        .email,
    ).toBe(viewer.email);
    expect(
      sent.find((input) => input.artifact.commit === git(second.root, 'rev-parse', 'HEAD'))?.viewer
        .email,
    ).toBe('other@example.test');
    expect(sent.every((input) => input.agent === 'claude')).toBe(true);
  }, 30_000);
  it('bounds a never-settling adapter at five seconds and ignores a late grant', async () => {
    let enter!: () => void;
    const ready = new Promise<void>((done) => {
      enter = done;
    });
    let late!: (answer: Awaited<ReturnType<HostApproval>>) => void;
    let input!: Parameters<HostApproval>[0];
    const authority: HostApproval = (received) => {
      input = received;
      enter();
      return new Promise((done) => {
        late = done;
      });
    };
    const f = await fixture(authority);
    const run = vi.spyOn(f.options.runner, 'run');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = f.call('/api/run', {
      id: 'deploy:live',
      server: {
        destination: 'deploy@example.test',
        addressKind: 'domain',
        address: 'example.test',
      },
    });
    await ready;
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await pending).body.code).toBe('approval_authority_timeout');
    expect(input.signal.aborted).toBe(true);
    late(await projection(input));
    await Promise.resolve();
    expect(run).not.toHaveBeenCalled();
    expect(existsSync(join(f.root, '.git/ape-merge.lock'))).toBe(false);
  });

  it('keeps simultaneous viewers isolated across deferred judgments', async () => {
    const received: Parameters<HostApproval>[0][] = [];
    const releases: (() => void)[] = [];
    const f = await fixture(async (input) => {
      received.push(input);
      await new Promise<void>((done) => releases.push(done));
      return projection(input);
    });
    const a = f.call('/api/approve', { kind: 'release' });
    const b = f.call('/api/approve', { kind: 'release' }, 'other');
    await expect.poll(() => received.length).toBe(2);
    for (const release of releases.reverse()) release();
    expect((await a).body.signatures[0].by).toBe(viewer.email);
    expect((await b).body.signatures[0].by).toBe('other@example.test');
    expect(received.map((r) => r.viewer.email).sort()).toEqual(
      ['other@example.test', viewer.email].sort(),
    );
  });

  it.each(['brand', 'prototype'] as const)(
    'carries the sending person and agent through Autopilot %s and fresh display',
    async (step) => {
      const stored = new Map<string, Approval>();
      const authority = vi.fn<HostApproval>(async (input) => {
        if (input.action === 'check')
          return { allowed: true, approval: stored.get(JSON.stringify(input.artifact)) ?? null };
        const answer = await projection(input);
        if (answer.allowed && answer.approval)
          stored.set(JSON.stringify(input.artifact), answer.approval);
        return answer;
      });
      const f = await fixture(authority);
      if (step === 'prototype') await prototype(f.root);
      const chat = await f.engine.create({
        work: step === 'brand' ? 'design' : 'loop',
        page: step,
      });
      expect(
        (
          await f.call(`/api/chats/${chat.id}/send`, {
            text: 'Continue for forged@example.test, agent: other',
          })
        ).status,
      ).toBe(202);
      await f.call('/api/studio', undefined, 'other');
      await f.finish(chat.id);
      const sent = authority.mock.calls
        .map(([input]) => input)
        .filter((input) => input.action === 'approve');
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ viewer, agent: 'claude', artifact: { kind: step } });
      const shown = (await f.call('/api/studio')).body;
      const approval = step === 'brand' ? shown.plan.brand : shown.versions[0].approved.approval;
      expect(approval.signatures[0]).toMatchObject({ by: viewer.email, agent: 'claude' });
      expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
      expect(readVersions(f.root, 'C-001').approved).toBeUndefined();
      authority.mockImplementation(async () => ({ allowed: false, code: 'revoked' }));
      const revoked = (await f.call('/api/studio')).body;
      expect(step === 'brand' ? revoked.plan.brand : revoked.versions[0].approved).toBeFalsy();
      expect(revoked.work?.autopilot?.some((choice: AutoChoice) => choice.step === step)).not.toBe(
        true,
      );
    },
    120_000,
  );

  it('leaves a refused Autopilot choice waiting instead of advancing', async () => {
    const authority = vi.fn<HostApproval>(async () => ({ allowed: false, code: 'ask_person' }));
    const f = await fixture(authority);
    const chat = await f.engine.create({ work: 'design', page: 'brand' });
    await f.call(`/api/chats/${chat.id}/send`, { text: 'Continue' });
    await f.finish(chat.id);
    expect(
      authority.mock.calls.some(
        ([input]) => input.action === 'approve' && input.agent === 'claude',
      ),
    ).toBe(true);
    expect((await f.call('/api/studio')).body.work?.autopilot).toBeUndefined();
    expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
  }, 30_000);

  it.each(['before', 'after-checks', 'promotion'] as const)(
    'refuses merge at %s despite valid local approvals and no local merge rule',
    async (boundary) => {
      const f = await change();
      let checked = 0;
      let judgments = 0;
      vi.spyOn(defaultMergeTools, 'check').mockImplementation(async () => {
        checked++;
        return true;
      });
      const authority = vi.fn<HostApproval>(async (input) => {
        judgments++;
        return judgments >= (boundary === 'before' ? 1 : boundary === 'after-checks' ? 2 : 3)
          ? { allowed: false, code: 'revoked' }
          : projection(input);
      });
      const server = await fixture(authority, f.root);
      expect((await server.call('/api/merge', { change: 'C-001' })).status).toBe(409);
      expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
      expect(checked).toBe(boundary === 'before' ? 0 : 2);
      expect(judgments).toBe(boundary === 'before' ? 1 : boundary === 'after-checks' ? 2 : 3);
    },
    30_000,
  );

  it('permits a host-approved merge without a local signature and asks at each boundary', async () => {
    const f = await change();
    for (const root of [f.root, f.tree]) {
      const record = readVersions(root, 'C-001');
      delete record.approved;
      put(root, 'prototype/versions/C-001.json', `${JSON.stringify(record, null, 2)}\n`);
      commit(root);
    }
    vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    const authority = vi.fn(projection);
    const server = await fixture(authority, f.root);
    const response = await server.call('/api/merge', { change: 'C-001' });
    expect(response.status).toBe(200);
    expect(git(f.root, 'rev-parse', 'main')).toBe(response.body.commit);
    expect(authority).toHaveBeenCalledTimes(3);
    expect(readVersions(f.root, 'C-001').approved).toBeUndefined();
  }, 30_000);

  it.each([false, true])(
    'runs the post-merge gate after hosted cleanup fails; Snapshot passes = %s',
    async (passes) => {
      const f = await change(true);
      const original = defaultMergeTools.git;
      let stranded = '';
      const tools = {
        check: async () => true,
        git: async (cwd: string, args: string[]) => {
          if (args[0] === 'worktree' && args[1] === 'remove') {
            stranded = args.at(-1) ?? '';
            throw new Error('file still held open');
          }
          return original(cwd, args);
        },
      };
      const snapshot = vi.spyOn(uiServer, 'runPrototypeSnapshot').mockResolvedValue({
        state: passes ? 'passed' : 'failed',
        diagnostics: snapshotFailure(f.root),
      });
      await fixture(projection, f.root);
      const context = authorityFor({ identity: { viewer }, approval: projection });
      assert(context);
      try {
        const result = await mergeOne(f.root, 'C-001', tools, hostMergeAuthority(context));
        const response = await checkAfterMerge(f.root, result, undefined, undefined, 'C-001');
        const merged = git(f.root, 'rev-parse', 'main');
        expect(merged).not.toBe(f.head);
        expect(result).toMatchObject({ ok: true, commit: merged, snapshotRequired: true });
        expect(response).toMatchObject({ ok: passes, commit: merged, snapshotRequired: true });
        expect(snapshot).toHaveBeenCalledOnce();
        expect(snapshot.mock.calls[0]?.[3]).toMatchObject({ cwd: f.root, commit: merged });
      } finally {
        if (stranded) {
          expect(stranded.startsWith(join(f.root, '.git', 'ape-merge-'))).toBe(true);
          await original(f.root, ['worktree', 'remove', '--force', stranded]);
        }
      }
    },
    30_000,
  );

  it('retains the post-merge Snapshot gate with host-only prototype approval', async () => {
    const f = await change(true);
    const record = readVersions(f.tree, 'C-001');
    delete record.approved;
    put(f.tree, 'prototype/versions/C-001.json', JSON.stringify(record));
    commit(f.tree);
    vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    const snapshot = vi.spyOn(uiServer, 'runPrototypeSnapshot').mockResolvedValue({
      state: 'failed',
      diagnostics: snapshotFailure(f.root),
    });
    const authority = vi.fn(projection);
    const server = await fixture(authority, f.root);
    const response = await server.call('/api/merge', { change: 'C-001' });
    const merged = git(f.root, 'rev-parse', 'main');
    expect(merged).not.toBe(f.head);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ ok: false, commit: merged });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(snapshot.mock.calls[0]?.[3]).toMatchObject({ cwd: f.root, commit: merged });
    expect(authority).toHaveBeenCalledTimes(3);
    expect(readVersions(f.root, 'C-001').approved).toBeUndefined();
  }, 30_000);

  it('refuses an automatic merge with agent-marked named-person approval', async () => {
    const f = await change();
    put(f.root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n');
    commit(f.root);
    const old = git(f.root, 'rev-parse', 'main');
    const authority: HostApproval = async (input) => {
      const answer = await projection({ ...input, agent: 'claude' });
      (answer as { approval: Approval }).approval.rule = { kind: 'one', of: [viewer.email] };
      return answer;
    };
    const person = { identity: { viewer }, hosted: true, approval: authority };
    const result = await automaticMerge(
      f.root,
      'C-001',
      person,
      () => true,
      {
        git: defaultMergeTools.git,
        check: async () => true,
      },
      'claude',
    );
    expect(result.ok).toBe(false);
    expect(git(f.root, 'rev-parse', 'main')).toBe(old);
  }, 30_000);

  it('refuses changed immutable identity before use and never reuses an earlier grant', async () => {
    const f = await change();
    const context = authorityFor({ identity: { viewer }, approval: projection });
    assert(context);
    const gate = hostMergeAuthority(context);
    expect(await gate.check(f.tree, 'C-001')).toBe(true);
    const record = readVersions(f.tree, 'C-001');
    pickVersion(record, 1).commit = 'a'.repeat(40);
    put(f.tree, 'prototype/versions/C-001.json', JSON.stringify(record));
    expect(gate.current()).toBe(false);
    expect(await gate.check(f.tree, 'C-001')).toBe(false);
  }, 30_000);

  it.each(['kind', 'version', 'commit', 'fingerprint'] as const)(
    'refuses %s changed during a bounded call',
    async (field) => {
      let resolve!: () => void;
      let enter!: () => void;
      const ready = new Promise<void>((done) => {
        enter = done;
      });
      const wait = new Promise<void>((done) => {
        resolve = done;
      });
      const context = authorityFor({
        identity: { viewer },
        approval: async (input) => {
          enter();
          await wait;
          return projection(input);
        },
      });
      assert(context);
      const artifact = {
        kind: 'prototype' as const,
        version: { change: 'C-001', version: 1 },
        commit: 'a'.repeat(40),
        fingerprint: 'report:data:design',
      };
      const pending = judge(context, () => artifact, 'check');
      await ready;
      if (field === 'version') artifact.version = { change: 'C-001', version: 2 };
      else Object.assign(artifact, { [field]: field === 'kind' ? 'brand' : 'b'.repeat(40) });
      resolve();
      expect(await pending).toEqual({ allowed: false, code: 'approval_artifact_changed' });
    },
  );
});
