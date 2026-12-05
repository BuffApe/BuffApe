import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { automaticMerge } from './commands/ui/autopilot-merge.ts';
import { readAutoChoices, readRecord } from './commands/ui/autopilot-records.ts';
import { composePrompt } from './commands/ui/chat/prompt.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { type HostMerge, mergeContext } from './commands/ui/merge-authority.ts';
import { delegatedTools } from './commands/ui/merge-delegation.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeStudio } from './commands/ui/merge-state.ts';
import { clearProducts, commit, git, put } from './test/autopilot-fixture.ts';
import { freshSnapshot, snapshotStudio } from './test/autopilot-snapshot.ts';
import {
  emptyStudio,
  fixtureHost,
  mergeFixture,
  studioRead,
} from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());
const writes = (args: string[]) =>
  ['update-ref', 'read-tree', 'reset', 'checkout', 'switch', 'push'].includes(args[0] ?? '');
const pendingHost = () => vi.fn<HostMerge>(async () => ({ status: 'pending' }));

describe('one final delegated merge', { timeout: 30000 }, () => {
  it.each([false, true])(
    'keeps host receipts in display notices and out of saved chat and agent prompts (snapshot failure: %s)',
    async (failure) => {
      const f = mergeFixture('feature.txt', failure);
      const snapshot = failure
        ? snapshotStudio(f.root, () => ({ code: 1, json: { ok: false } }))
        : undefined;
      vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
      const store = new ChatStore(f.root);
      const chat = store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
      try {
        await finishAutopilot(
          f.root,
          {
            chat,
            person: f.person(fixtureHost(f.root)),
            contained: false,
            tree: f.tree,
            stopped: false,
            fallback: false,
            images: [],
          },
          store,
        );
        expect(git(f.root, 'rev-parse', 'main')).not.toBe(f.base);
        expect(JSON.stringify(chat)).not.toContain('queue receipt');
        expect(composePrompt(chat, f.root)).not.toContain('queue receipt');
        const merges = (await mergeStudio(f.root, emptyStudio(), studioRead())).work?.merges;
        expect(merges).toMatchObject([{ change: 'C-001', kind: 'merged' }]);
        expect(merges?.[0]?.detail).toContain('queue receipt');
      } finally {
        snapshot?.close();
      }
    },
  );
  it.each(['conflict', 'link'] as const)(
    'the %s guard also prevents a configured host call',
    async (guard) => {
      const f = mergeFixture();
      const host = pendingHost();
      if (guard === 'conflict') {
        put(f.root, 'feature.txt', 'conflicting main');
        commit(f.root);
      } else {
        git(f.tree, 'config', 'core.symlinks', 'false');
        put(f.tree, 'alias.txt', 'protected.ts');
        const blob = git(f.tree, 'hash-object', '-w', 'alias.txt');
        git(f.tree, 'update-index', '--add', '--cacheinfo', '120000', blob, 'alias.txt');
        git(f.tree, 'commit', '-qm', 'link');
      }
      const before = git(f.root, 'rev-parse', 'main');
      await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools).catch(() => {});
      expect(host).not.toHaveBeenCalled();
      expect(git(f.root, 'rev-parse', 'main')).toBe(before);
    },
  );
  it.each(['failure', 'Stop', 'moved'] as const)(
    'an observed host merge fails the snapshot gate on %s',
    async (fault) => {
      const f = mergeFixture('feature.txt', true);
      const controller = new AbortController();
      const snapshot = snapshotStudio(f.root, (root, validationCommit) => {
        expect(git(root, 'rev-parse', 'HEAD')).toBe(validationCommit);
        if (fault === 'failure') return { code: 1, json: { ok: false } };
        if (fault === 'Stop') controller.abort();
        if (fault === 'moved') {
          put(root, 'moved.txt', 'new main');
          commit(root);
        }
        return freshSnapshot(root, validationCommit);
      });
      try {
        const result = await automaticMerge(
          f.root,
          'C-001',
          f.person(fixtureHost(f.root)),
          () => true,
          f.tools,
          'codex',
          controller.signal,
        );
        expect(result).toMatchObject({ ok: false, reason: 'checks', commit: expect.any(String) });
        expect(snapshot.calls).toHaveLength(1);
        expect((await snapshot.state()).runs['post-merge']?.state).toBe('failed');
        expect(readAutoChoices(f.root)).toEqual([]);
        expect(f.studioGit.mock.calls.filter(([, args]) => writes(args))).toEqual([]);
      } finally {
        snapshot.close();
      }
    },
  );
  it.each(['throw', 'Stop', 'level'] as const)(
    'keeps an already moved main visible after host %s without studio success',
    async (fault) => {
      const f = mergeFixture();
      const controller = new AbortController();
      let allowed = true;
      const merge = fixtureHost(f.root);
      const host: HostMerge = async (input) => {
        const answer = await merge(input);
        if (fault === 'throw') throw new Error('late failure');
        if (fault === 'Stop') controller.abort();
        if (fault === 'level') allowed = false;
        return answer;
      };
      const result = await automaticMerge(
        f.root,
        'C-001',
        f.person(host),
        () => allowed,
        f.tools,
        'codex',
        controller.signal,
      );
      expect(result).toMatchObject({
        ok: false,
        code: 'merge_authority_error',
        commit: git(f.root, 'rev-parse', 'main'),
      });
      expect(git(f.root, 'rev-parse', 'main')).not.toBe(f.base);
      expect(f.studioGit.mock.calls.filter(([, args]) => writes(args))).toEqual([]);
    },
  );
  it('delegates eligible Autopilot once with exact immutable heads and measured checks, without studio main writes', async () => {
    const f = mergeFixture();
    const host = vi.fn(fixtureHost(f.root));
    const result = await automaticMerge(
      f.root,
      'C-001',
      f.person(host),
      () => true,
      f.tools,
      'codex',
    );
    expect(result).toMatchObject({ ok: true, head: f.head, receipt: '<b>queue receipt</b>' });
    expect(host).toHaveBeenCalledOnce();
    const input = host.mock.calls[0]?.[0];
    assert(input);
    expect(input).toMatchObject({
      viewer: f.person().identity.viewer,
      head: f.head,
      base: f.base,
      agent: 'codex',
    });
    expect(input.candidate).toMatch(/^[a-f0-9]{40}$/);
    expect(input.checks.map((c) => c.head)).toEqual([f.head, input.candidate]);
    expect(
      input.checks.every((c) => c.results[0]?.ok && !c.results[1]?.ok && c.results[1]?.afterMerge),
    ).toBe(true);
    expect(JSON.stringify(input)).not.toContain('do not send');
    expect(JSON.stringify(input)).not.toContain('environment');
    expect(f.studioGit.mock.calls.filter(([, args]) => writes(args))).toEqual([]);
    expect(git(f.root, 'rev-parse', 'main^2')).toBe(f.head);
    expect(git(f.root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
  });
  it.each(['refusal', 'throw', 'reject', 'timeout'] as const)(
    '%s never falls back or retries',
    async (kind) => {
      const f = mergeFixture();
      const host = vi.fn<HostMerge>(() => {
        if (kind === 'throw') throw new Error('private');
        if (kind === 'reject') return Promise.reject(new Error('private'));
        if (kind === 'timeout') return new Promise(() => {});
        return Promise.resolve({ status: 'not_merged', code: 'host.right' });
      });
      const person = { ...f.person(host), mergeTimeoutMs: 1 };
      const result = await automaticMerge(f.root, 'C-001', person, () => true, f.tools);
      expect(result).toMatchObject({
        ok: false,
        code:
          kind === 'refusal'
            ? 'host.right'
            : kind === 'timeout'
              ? 'merge_authority_timeout'
              : 'merge_authority_error',
      });
      expect(host).toHaveBeenCalledOnce();
      expect(host.mock.calls[0]?.[0].signal.aborted).toBe(true);
      expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
      expect(f.studioGit.mock.calls.filter(([, args]) => writes(args))).toEqual([]);
    },
  );
  it.each(['unmoved', 'unrelated'] as const)(
    'refuses a claimed merge with %s main',
    async (kind) => {
      const f = mergeFixture();
      const host: HostMerge = (input) =>
        input.publish(() => {
          if (kind === 'unrelated') {
            put(f.root, 'other.txt', 'unrelated');
            commit(f.root);
          }
          return { status: 'merged', head: f.head, receipt: 'claim' };
        });
      expect(
        await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools),
      ).toMatchObject({ ok: false, code: 'merge_not_observed' });
      expect(f.studioGit.mock.calls.filter(([, args]) => writes(args))).toEqual([]);
    },
  );
  it.each([
    'identity',
    'right',
    'level',
    'Stop',
    'protected',
    'dirty',
    'busy',
    'failed',
    'unknown',
    'moved',
    'approval',
  ])('%s prevents delegation', async (guard) => {
    const f = mergeFixture(guard === 'protected' ? 'protected.ts' : 'feature.txt');
    const host = pendingHost();
    const person = f.person(host);
    if (guard === 'right') person.identity.viewer = { ...person.identity.viewer, rights: [] };
    if (guard === 'dirty') put(f.tree, 'dirty.txt', 'dirty');
    if (guard === 'busy') put(f.root, '.git/MERGE_HEAD', `${f.base}\n`);
    if (guard === 'level')
      put(f.root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: ask\n---\n');
    if (guard === 'failed') f.tools.check = async () => false;
    if (guard === 'unknown') f.tools.check = async () => true;
    if (guard === 'moved') {
      const check = f.tools.check;
      f.tools.check = async (...args) => {
        const ok = await check(...args);
        put(f.tree, 'new.txt', 'moved');
        commit(f.tree);
        return ok;
      };
    }
    const actor =
      guard === 'approval'
        ? { ...person, approval: async () => ({ allowed: false as const, code: 'denied' }) }
        : person;
    await automaticMerge(
      f.root,
      'C-001',
      guard === 'identity' ? undefined : actor,
      () => guard !== 'Stop',
      f.tools,
    ).catch(() => {});
    expect(host).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
  });
  it('checks the final guard without an update-ref and rechecks the head after its await', async () => {
    const f = mergeFixture();
    const host = pendingHost();
    const tools = delegatedTools(f.root, f.tools, mergeContext(f.person(host)));
    tools.beforeDelegate = async () => {
      put(f.tree, 'late.txt', 'late');
      commit(f.tree);
    };
    expect(await mergeOne(f.root, 'C-001', tools)).toMatchObject({
      ok: false,
      code: 'merge_artifact_changed',
    });
    expect(host).not.toHaveBeenCalled();
  });
  it('refuses a main checkout moved during the final judgment, even when its ref is unchanged', async () => {
    const f = mergeFixture();
    const host = pendingHost();
    const tools = delegatedTools(f.root, f.tools, mergeContext(f.person(host)));
    tools.beforeDelegate = async () => {
      git(f.root, 'switch', '-c', 'other');
      const main = join(f.root, '.ape/moved-main');
      git(f.root, 'worktree', 'add', main, 'main');
      put(main, 'dirty.txt', 'new checkout');
    };
    expect(await mergeOne(f.root, 'C-001', tools)).toMatchObject({
      ok: false,
      code: 'merge_artifact_changed',
    });
    expect(host).not.toHaveBeenCalled();
  });
});

describe('pending host merges: resolved by observation only', { timeout: 30000 }, () => {
  it('has no polling, timer or second ask: reads only observe', async () => {
    const f = mergeFixture();
    const host = pendingHost();
    expect(
      await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools),
    ).toMatchObject({
      status: 'pending',
    });
    const record = JSON.stringify(readRecord(f.root));
    const timer = vi.spyOn(globalThis, 'setTimeout');
    for (let n = 0; n < 3; n++) await mergeStudio(f.root, emptyStudio(), studioRead());
    put(f.root, 'other.txt', 'new main');
    commit(f.root);
    for (let n = 0; n < 3; n++) await mergeStudio(f.root, emptyStudio(), studioRead());
    expect(host).toHaveBeenCalledOnce();
    expect(timer).not.toHaveBeenCalled();
    expect(JSON.stringify(readRecord(f.root))).toBe(record);
  });
  it('has no double submit: the person and Autopilot stay held without checks, a choice or a ship ask', async () => {
    const f = mergeFixture();
    const host = pendingHost();
    const person = f.person(host);
    await automaticMerge(f.root, 'C-001', person, () => true, f.tools);
    const checks = f.check.mock.calls.length;
    expect(await automaticMerge(f.root, 'C-001', person, () => true, f.tools)).toMatchObject({
      status: 'pending',
    });
    const route = mergeRoutes(f.root)[0];
    assert(route);
    const response = await route.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change: 'C-001' }),
      ...person,
    });
    expect(response).toMatchObject({
      status: 202,
      body: { status: 'pending', detail: 'Waiting for the host to merge.' },
    });
    const store = new ChatStore(f.root);
    const chat = store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
    await finishAutopilot(
      f.root,
      { chat, person, contained: false, tree: f.tree, stopped: false, fallback: false, images: [] },
      store,
    );
    expect(chat.messages.at(-1)).toMatchObject({ text: 'Waiting for the host to merge.' });
    expect(readAutoChoices(f.root)).toEqual([]);
    expect(host).toHaveBeenCalledOnce();
    expect(f.check).toHaveBeenCalledTimes(checks);
  });
  it('survives a restart and hook removal, showing when it was asked, without merging locally', async () => {
    const f = mergeFixture();
    const host = pendingHost();
    await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools);
    const asked = readRecord(f.root)?.pending[0];
    expect(asked).toMatchObject({ change: 'C-001', head: f.head, main: f.base });
    const route = mergeRoutes(f.root)[0];
    assert(route);
    expect(
      await route.handle({
        req: {} as IncomingMessage,
        params: {},
        body: async () => ({ change: 'C-001' }),
      }),
    ).toMatchObject({ status: 202, body: { status: 'pending' } });
    const work = (await mergeStudio(f.root, emptyStudio(), studioRead())).work;
    // A wait is not the lock: it holds no other change.
    expect(work?.merging).toBeNull();
    expect(work?.merges).toEqual([
      {
        change: 'C-001',
        head: f.head,
        kind: 'waiting',
        automatic: true,
        at: asked?.askedAt,
        detail: expect.stringMatching(/^Waiting for the host to merge\. Asked .+\.$/),
      },
    ]);
    expect(host).toHaveBeenCalledOnce();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
  });
  it('hides a pending record for an old head and asks the new head once, never twice', async () => {
    const f = mergeFixture();
    const host = pendingHost();
    const person = f.person(host);
    await automaticMerge(f.root, 'C-001', person, () => true, f.tools);
    put(f.tree, 'next.txt', 'new head');
    const next = commit(f.tree);
    expect((await mergeStudio(f.root, emptyStudio(), studioRead())).work?.merges).toEqual([]);
    expect(host).toHaveBeenCalledOnce();
    expect(await automaticMerge(f.root, 'C-001', person, () => true, f.tools)).toMatchObject({
      status: 'pending',
    });
    expect(await automaticMerge(f.root, 'C-001', person, () => true, f.tools)).toMatchObject({
      status: 'pending',
    });
    await mergeStudio(f.root, emptyStudio(), studioRead());
    expect(host.mock.calls.map(([input]) => input.head)).toEqual([f.head, next]);
    expect(readRecord(f.root)?.pending).toMatchObject([{ change: 'C-001', head: next }]);
  });
  it('a merge the host completes later is recorded once and runs the exact-main Snapshot', async () => {
    const f = mergeFixture('feature.txt', true);
    const host = pendingHost();
    const snapshot = snapshotStudio(f.root);
    try {
      await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools);
      const request = host.mock.calls[0]?.[0];
      assert(request);
      expect(
        await request.publish(() => {
          git(f.root, 'merge', '--no-ff', '--no-edit', request.head);
          return { status: 'merged', head: request.head, receipt: 'queue completed' };
        }),
      ).toMatchObject({ status: 'merged' });
      const main = git(f.root, 'rev-parse', 'main');
      // A reader without the build right shows the merge Git holds, not a wait; it never records
      // or runs anything.
      const readOnly = (await mergeStudio(f.root, emptyStudio(), studioRead(true))).work;
      expect(readOnly?.merges).toMatchObject([
        { kind: 'merged', detail: `The host merged ${f.head.slice(0, 12)}.` },
      ]);
      expect(readOnly?.merging).toBeNull();
      expect(readRecord(f.root)?.pending).toHaveLength(1);
      expect(snapshot.calls).toHaveLength(0);
      await Promise.all([
        mergeStudio(f.root, emptyStudio(), studioRead()),
        mergeStudio(f.root, emptyStudio(), studioRead()),
      ]);
      await vi.waitFor(() => expect(snapshot.calls).toHaveLength(1), { timeout: 20_000 });
      await vi.waitFor(
        async () => expect((await snapshot.state()).runs['post-merge']?.state).toBe('passed'),
        { timeout: 20_000, interval: 250 },
      );
      expect(readRecord(f.root)).toMatchObject({
        pending: [],
        outcomes: [{ change: 'C-001', head: f.head, kind: 'merged', commit: main }],
      });
      const merges = (await mergeStudio(f.root, emptyStudio(), studioRead())).work?.merges;
      expect(merges).toMatchObject([
        { kind: 'merged', detail: `The host merged ${f.head.slice(0, 12)}.` },
      ]);
      expect(snapshot.calls).toHaveLength(1);
      expect(host).toHaveBeenCalledOnce();
    } finally {
      snapshot.close();
    }
  });

  it('does not record or snapshot an automatic queue entry published outside the guard', async () => {
    const f = mergeFixture('feature.txt', true);
    const host = pendingHost();
    const snapshot = snapshotStudio(f.root);
    try {
      expect(
        await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools),
      ).toMatchObject({ status: 'pending' });
      git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
      expect((await mergeStudio(f.root, emptyStudio(), studioRead())).work?.merges).toEqual([]);
      expect(readRecord(f.root)?.outcomes).toEqual([]);
      expect(snapshot.calls).toEqual([]);
    } finally {
      snapshot.close();
    }
  });
});
