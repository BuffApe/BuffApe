import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, type MergeGit } from './commands/change-merge.ts';
import { mainCommitSync } from './commands/main-ref.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { readAutoChoices, readRecord } from './commands/ui/autopilot-records.ts';
import { codexFilesystem } from './commands/ui/chat/codex-permissions.ts';
import { claudeDenied, shimPermissionArgs } from './commands/ui/chat/permissions.ts';
import { buildEnv } from './commands/ui/chat/prompt.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { localIdentity } from './commands/ui/host.ts';
import type { HostMerge, HostMergeAnswer } from './commands/ui/merge-authority.ts';
import { mergeHeld, mergeHoldPath, writeMergeHold } from './commands/ui/merge-hold.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeEntries } from './commands/ui/merge-state.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture } from './test/merge-authority-fixture.ts';

// Real Git repositories and merges: the default 5 s is too short on a busy computer.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const lockFault = vi.hoisted(() => ({ removes: 0, remaining: 0, blocked: false }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const locked = (path: unknown) =>
    String(path).endsWith('/ape-autopilot-merge-hold.lock') ||
    String(path).endsWith('\\ape-autopilot-merge-hold.lock');
  const denied = () => Object.assign(new Error('Fixture permission error'), { code: 'EPERM' });
  return {
    ...fs,
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>) => {
      if (lockFault.blocked && locked(args[0])) throw denied();
      return fs.writeFileSync(...args);
    },
    rmSync: (...args: Parameters<typeof fs.rmSync>) => {
      if (locked(args[0])) {
        lockFault.removes++;
        if (lockFault.remaining > 0) {
          lockFault.remaining--;
          throw denied();
        }
      }
      return fs.rmSync(...args);
    },
  };
});
afterAll(clearProducts);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  Object.assign(lockFault, { removes: 0, remaining: 0, blocked: false });
});
const change = 'C-001';
const actor = { identity: localIdentity(), hosted: false };
const allow = () => true;
const read = (root: string, ...args: string[]) => hostGitSync(root, args).trim();
const main = (root: string) => mainCommitSync((args) => read(root, ...args));
function holdPath(root: string) {
  const file = mergeHoldPath(root);
  assert(file);
  return file;
}

it.each([
  ['en', 'Autopilot merges are held by a person.'],
  ['es', 'Una persona ha pausado las integraciones de Autopilot.'],
])('refuses before checks and leaves the change ready (%s)', async (locale, detail) => {
  vi.stubEnv('LC_ALL', locale);
  const f = mergeFixture();
  const file = holdPath(f.root);
  await writeMergeHold(file, true);
  expect(holdPath(f.tree)).toBe(file);
  const before = [
    read(f.root, 'count-objects', '-v'),
    read(f.root, 'worktree', 'list', '--porcelain'),
  ];
  expect(await automaticMerge(f.root, change, actor, allow, f.tools)).toMatchObject({
    ok: false,
    reason: 'held',
    code: 'autopilot_merge_held',
    detail,
  });
  expect(main(f.root)).toBe(f.base);
  expect(read(f.tree, 'rev-parse', 'HEAD')).toBe(f.head);
  expect(read(f.tree, 'status', '--porcelain')).toBe('');
  expect(f.check).not.toHaveBeenCalled();
  expect(readRecord(f.root)).toMatchObject({ choices: [], local: [], pending: [], outcomes: [] });
  expect([
    read(f.root, 'count-objects', '-v'),
    read(f.root, 'worktree', 'list', '--porcelain'),
  ]).toEqual(before);
  await writeMergeHold(file, false);
  expect(await automaticMerge(f.root, change, actor, allow, f.tools)).toMatchObject({ ok: true });
  expect(f.check).toHaveBeenCalledTimes(2);
  expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(f.head);
});

it('withdraws publication when the hold arrives inside the last checkout-removal await', async () => {
  const f = mergeFixture();
  const file = holdPath(f.root);
  let withdrawing = false;
  const run: MergeGit = async (cwd, args, limit, input) => {
    const value = await defaultMergeTools.git(cwd, args, limit, input);
    if (args[0] === 'worktree' && args[1] === 'remove') {
      withdrawing = true;
      await writeMergeHold(file, true);
    }
    return value;
  };
  const gitCalls = vi.fn(run);
  expect(
    await automaticMerge(f.root, change, actor, allow, { ...f.tools, git: gitCalls }),
  ).toMatchObject({
    ok: false,
    reason: 'held',
    code: 'autopilot_merge_held',
    head: f.head,
  });
  expect(withdrawing).toBe(true);
  expect(f.check).toHaveBeenCalledTimes(2);
  expect(gitCalls.mock.calls.some(([, args]) => args[0] === 'update-ref')).toBe(false);
  expect(main(f.root)).toBe(f.base);
  expect(read(f.root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
  expect(read(f.root, 'status', '--porcelain')).toBe('');
  expect(read(f.tree, 'status', '--porcelain')).toBe('');
  expect(readAutoChoices(f.root)).toEqual([]);
});

it('shares the final guard with a hosted automatic merge and withdraws its waiting record', async () => {
  const f = mergeFixture();
  const file = holdPath(f.root);
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const published = vi.fn((head: string, candidate: string) => {
    git(f.root, 'reset', '--hard', candidate);
    return { status: 'merged' as const, head, receipt: 'guarded publication' };
  });
  const host = vi.fn<HostMerge>(async (input) => {
    reached.resolve();
    await resume.promise;
    return input.publish(() => published(input.head, input.candidate));
  });
  const merging = automaticMerge(f.root, change, f.person(host), allow, f.tools);
  await reached.promise;
  await writeMergeHold(file, true);
  resume.resolve();
  expect(await merging).toMatchObject({ ok: false, code: 'autopilot_merge_held' });
  expect(published).not.toHaveBeenCalled();
  expect(main(f.root)).toBe(f.base);
  expect(readRecord(f.root)).toMatchObject({ choices: [], local: [], pending: [], outcomes: [] });
  await writeMergeHold(file, false);
  const late = vi.fn<() => HostMergeAnswer>();
  expect(await host.mock.calls[0]?.[0].publish(late)).toMatchObject({ status: 'not_merged' });
  expect(late).not.toHaveBeenCalled();
  expect(await automaticMerge(f.root, change, f.person(host), allow, f.tools)).toMatchObject({
    ok: true,
  });
  expect(published).toHaveBeenCalledOnce();
});

it('orders a concurrent switch write after a ref transaction that already started', async () => {
  const f = mergeFixture();
  const file = holdPath(f.root);
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const run: MergeGit = async (cwd, args, limit, input) => {
    if (args[0] === 'update-ref') {
      entered.resolve();
      await finish.promise;
    }
    return defaultMergeTools.git(cwd, args, limit, input);
  };
  const merging = automaticMerge(f.root, change, actor, allow, { ...f.tools, git: run });
  await entered.promise;
  const setting = writeMergeHold(file, true);
  try {
    expect(mergeHeld(file)).toBe(false);
    expect(main(f.root)).toBe(f.base);
  } finally {
    finish.resolve();
    await setting;
  }
  expect(await merging).toMatchObject({ ok: true });
  expect(mergeHeld(file)).toBe(true);
});

it.each(['hold', 'Stop'] as const)(
  'gates a queued hosted merge on %s after the host has answered',
  async (reason) => {
    const f = mergeFixture();
    const file = holdPath(f.root);
    const stop = new AbortController();
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    expect(
      await automaticMerge(f.root, change, f.person(host), allow, f.tools, 'claude', stop.signal),
    ).toMatchObject({ status: 'pending' });
    const queued = host.mock.calls[0]?.[0];
    assert(queued);
    const write = vi.fn<() => HostMergeAnswer>(() => {
      git(f.root, 'reset', '--hard', queued.candidate);
      return { status: 'merged', head: queued.head, receipt: 'queued merge' };
    });
    if (reason === 'hold') await writeMergeHold(file, true);
    else stop.abort();
    expect(await queued.publish(write)).toMatchObject({
      status: 'not_merged',
      code: reason === 'hold' ? 'autopilot_merge_held' : 'merge_artifact_changed',
    });
    expect(write).not.toHaveBeenCalled();
    if (reason === 'hold') expect(readRecord(f.root)?.pending).toEqual([]);
    expect(main(f.root)).toBe(f.base);
  },
);

it('lets a person merge immediately when an automatic host claim is held', async () => {
  const f = mergeFixture();
  const file = holdPath(f.root);
  const execute = fixtureHost(f.root);
  const host = vi.fn<HostMerge>((input) =>
    input.agent ? Promise.resolve({ status: 'pending' }) : execute(input),
  );
  const person = f.person(host);
  expect(await automaticMerge(f.root, change, person, allow, f.tools, 'claude')).toMatchObject({
    status: 'pending',
  });
  await writeMergeHold(file, true);
  const pending = readRecord(f.root);
  assert(pending);
  expect(await mergeEntries(f.root, pending)).toEqual([]);
  const route = mergeRoutes(f.root).find(({ path }) => path === '/api/merge');
  assert(route);
  vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
  expect(
    await route.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change }),
      ...person,
    }),
  ).toMatchObject({ status: 200, body: { ok: true } });
  expect(readRecord(f.root)?.pending).toEqual([]);
  expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(f.head);
  await writeMergeHold(file, false);
  const write = vi.fn<() => HostMergeAnswer>();
  expect(await host.mock.calls[0]?.[0].publish(write)).toMatchObject({ status: 'not_merged' });
  expect(write).not.toHaveBeenCalled();
});

it('refuses an automatic host success that skipped the required publication function', async () => {
  const f = mergeFixture();
  const host = vi.fn<HostMerge>(async (input) => ({
    status: 'merged',
    head: input.head,
    receipt: 'unguarded',
  }));
  expect(await automaticMerge(f.root, change, f.person(host), allow, f.tools)).toMatchObject({
    ok: false,
    code: 'merge_authority_invalid',
  });
  const input = host.mock.calls[0]?.[0];
  expect(Object.keys(input ?? {})).toContain('publish');
  expect(main(f.root)).toBe(f.base);
});

it.each([1, 3])(
  'recovers the publication lock after %i injected EPERM deletions',
  async (failures) => {
    const file = holdPath(product());
    lockFault.remaining = failures;
    await writeMergeHold(file, true);
    expect(lockFault.removes).toBe(Math.min(failures + 1, 3));
    expect(existsSync(`${file}.lock`)).toBe(failures === 3);
    await writeMergeHold(file, false);
    expect(existsSync(`${file}.lock`)).toBe(false);
    expect(mergeHeld(file)).toBe(false);
  },
);

it('names a publication lock that cannot be acquired in the merge refusal', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = mergeFixture();
  lockFault.blocked = true;
  expect(await automaticMerge(f.root, change, actor, allow, f.tools)).toMatchObject({
    ok: false,
    detail: 'The Autopilot merge publication lock could not be cleared.',
  });
  expect(main(f.root)).toBe(f.base);
});

it('denies coding file tools the repository common-dir hold and its lock', () => {
  const { root, tree } = mergeFixture();
  for (const name of ['ape-autopilot-merge-hold', 'ape-autopilot-merge-hold.lock']) {
    const rule = `Edit(//**/${name})`;
    expect(claudeDenied('coding')).toContain(rule);
    expect(shimPermissionArgs(root, tree).has(rule)).toBe(true);
    expect(codexFilesystem('coding', tree, root).join()).toContain(
      `${JSON.stringify(join(holdPath(root), '..', name))}="deny"`,
    );
    const config = buildEnv('opencode', { work: 'coding', folder: tree, root });
    expect(JSON.parse(config?.OPENCODE_CONFIG_CONTENT ?? '{}').permission.edit[`*${name}`]).toBe(
      'deny',
    );
  }
});

it('lets a person merge from the studio while the hold is on', async () => {
  const f = mergeFixture();
  const file = holdPath(f.root);
  await writeMergeHold(file, true);
  vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
  const route = mergeRoutes(f.root).find(({ path }) => path === '/api/merge');
  assert(route);
  expect(
    await route.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change }),
      ...actor,
    }),
  ).toMatchObject({ status: 200, body: { ok: true } });
  expect(f.check).toHaveBeenCalledTimes(2);
  expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(f.head);
  expect(mergeHeld(file)).toBe(true);
});

const changeFile = 'plan/changes/C-001-notes.md';
const cliCheck = 'doneWhen: [node --version]';
it('runs the CLI merge command and its checks while the hold is on', async () => {
  const f = mergeFixture();
  const file = holdPath(f.root);
  await writeMergeHold(file, true);
  put(
    f.tree,
    changeFile,
    readFileSync(join(f.tree, changeFile), 'utf8').replace('doneWhen: [node test]', cliCheck),
  );
  put(f.tree, 'package.json', '{"type":"module"}\n');
  put(
    f.tree,
    'src/app.ts',
    'export default { product: { name: "Fixture", buffcore: "0.8.0", platforms: ["web"], locales: ["en"], features: [] }, modules: [] };\n',
  );
  const head = commit(f.tree);
  const bin = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url));
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [bin, 'change', 'merge', change, '--json'],
    {
      cwd: f.root,
      windowsHide: true,
    },
  ).catch((error: { stdout?: string }) => {
    throw new Error(error.stdout ?? String(error));
  });
  expect(JSON.parse(stdout)).toMatchObject({ ok: true });
  expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(head);
  expect(mergeHeld(file)).toBe(true);
});

it('treats corruption, unreadable storage and an unavailable repository as held', () => {
  const root = product();
  const file = holdPath(root);
  expect(mergeHeld(file)).toBe(false);
  writeFileSync(file, 'no!\n');
  expect(mergeHeld(file)).toBe(true);
  expect(mergeHeld(mergeHoldPath(join(root, 'missing')))).toBe(true);
  const other = product();
  const unreadable = holdPath(other);
  mkdirSync(unreadable);
  expect(mergeHeld(unreadable)).toBe(true);
});

it.each([false, true])(
  'resumes held coding only without a person comment (comment: %s)',
  async (comment) => {
    vi.stubEnv('LC_ALL', 'en');
    const root = product();
    put(
      root,
      changeFile,
      `---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\nnoScreens: true\n${cliCheck}\n---\nNotes.\n`,
    );
    const base = commit(root);
    const file = holdPath(root);
    await writeMergeHold(file, true);
    const tree = join(root, '.ape/worktrees/C-001');
    git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
    put(tree, 'feature.txt', 'ready\n');
    const head = commit(tree);
    const { engine, turn } = fixtureEngine(root);
    const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    try {
      const chat = await turn({ page: 'work', work: 'coding', change }, () => {});
      assert(chat);
      expect(chat.state).toBe('idle');
      expect(chat.messages.filter((m) => m.text.includes('held by a person'))).toHaveLength(1);
      expect(chat.messages.some((m) => m.text.includes('Autopilot needs your OK'))).toBe(false);
      expect(main(root)).toBe(base);
      expect(check).not.toHaveBeenCalled();
      if (comment) {
        const route = chatRoutes(engine).find(({ path }) => path.endsWith('/comments'));
        assert(route);
        expect(
          await route.handle({
            req: {} as IncomingMessage,
            params: { id: chat.id },
            body: async () => ({ text: 'Please wait for my review.' }),
            ...actor,
          }),
        ).toMatchObject({ status: 202 });
      }
      await writeMergeHold(holdPath(tree), false);
      if (comment) {
        await vi.waitFor(
          () =>
            expect(engine.get(chat.id)?.messages.at(-1)?.text).toContain(
              'coding turn has not finished',
            ),
          { timeout: 12_000 },
        );
        expect(main(root)).toBe(base);
        expect(check).not.toHaveBeenCalled();
        expect(readAutoChoices(root)).toEqual([]);
        return;
      }
      await vi.waitFor(
        () => expect(readAutoChoices(root)).toMatchObject([{ change, step: 'merge' }]),
        { timeout: 65_000 },
      );
      expect(check).toHaveBeenCalledTimes(2);
      expect(read(root, 'rev-parse', `${main(root)}^2`)).toBe(head);
      expect(
        engine.get(chat.id)?.messages.filter((m) => m.text.includes('held by a person')),
      ).toHaveLength(1);
    } finally {
      await engine.shutdown();
    }
  },
);

it('merges both held changes in order after one release and honors Stop on a third', async () => {
  const root = product();
  const changes = ['C-001', 'C-002', 'C-003'];
  for (const id of changes)
    put(
      root,
      `plan/changes/${id}-notes.md`,
      `---\nid: ${id}\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\nnoScreens: true\n${cliCheck}\n---\nNotes.\n`,
    );
  const base = commit(root);
  const file = holdPath(root);
  await writeMergeHold(file, true);
  const { engine, turn } = fixtureEngine(root);
  const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  try {
    for (const id of changes) {
      const chat = await turn({ page: 'work', work: 'coding', change: id }, () => {
        put(join(root, '.ape/worktrees', id), `${id}.txt`, 'ready\n');
      });
      expect(chat?.state).toBe('idle');
      expect(chat?.messages.some((m) => m.text.includes('held by a person'))).toBe(true);
      if (id === 'C-003' && chat) await engine.stop(chat.id);
    }
    expect(main(root)).toBe(base);
    expect(check).not.toHaveBeenCalled();
    await writeMergeHold(file, false);
    await vi.waitFor(
      () =>
        expect(
          readAutoChoices(root)
            ?.map((entry) => entry.change)
            .sort(),
        ).toEqual(changes.slice(0, 2)),
      { timeout: 65_000 },
    );
    expect(check).toHaveBeenCalledTimes(4);
    expect(read(root, 'rev-parse', `${main(root)}^1^1`)).toBe(base);
    expect(read(root, 'ls-tree', '--name-only', main(root), 'C-003.txt')).toBe('');
  } finally {
    await engine.shutdown();
  }
});
