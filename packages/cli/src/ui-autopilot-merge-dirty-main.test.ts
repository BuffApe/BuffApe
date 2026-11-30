import assert from 'node:assert/strict';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, type MergeGit, mergeOne } from './commands/change-merge.ts';
import * as clean from './commands/change-merge-clean.ts';
import { MAIN_REF, mainCommitSync } from './commands/main-ref.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { agentsRoute } from './commands/ui/agents-route.ts';
import * as dirty from './commands/ui/autopilot-main-dirty.ts';
import * as merge from './commands/ui/autopilot-merge.ts';
import { readAutoChoices, readRecord } from './commands/ui/autopilot-records.ts';
import { HeldMerges } from './commands/ui/chat/held-merges.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { localIdentity } from './commands/ui/host.ts';
import { levelRoute } from './commands/ui/level-route.ts';
import * as hold from './commands/ui/merge-hold.ts';
import { studioSave } from './commands/ui/save-route.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { mergeFixture } from './test/merge-authority-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

const change = 'C-001';
const coding = { page: 'work', work: 'coding', change } as const;
const read = (root: string, ...args: string[]) => hostGitSync(root, args).trim();
const main = (root: string) => mainCommitSync((args) => hostGitSync(root, args));
const allow = () => true;
const draft = 'prototype/draft.ts';
const contents = 'private contents of the draft';
const generic = 'The checkout has uncommitted work. Commit or set it aside first.';
const waiting =
  'Main’s checkout has 1 unsaved file ("prototype/draft.ts"). The merge waits until it is saved.';
const timeout =
  'Autopilot needs your OK: main’s checkout still has 2 unsaved files after waiting to merge.';

it.each([
  [
    'en',
    'Main’s checkout has 5 unsaved files',
    ', and 2 more',
    'The merge waits until they are saved.',
  ],
  [
    'es',
    'La copia de trabajo de main tiene 5 archivos sin guardar',
    ' y 2 más',
    'La integración espera hasta que se guarden.',
  ],
])(
  'names up to three safe paths in the dirty main refusal (%s)',
  async (locale, start, more, end) => {
    vi.stubEnv('LC_ALL', locale);
    const secret = 'fixture-private-token';
    vi.stubEnv('F70_TEST_SECRET', secret);
    const f = mergeFixture();
    const paths = [
      'prototype/aa.ts',
      'prototype/bb.ts',
      `prototype/cc-${secret}.ts`,
      'prototype/dd.ts',
      'prototype/ee.ts',
    ];
    for (const path of paths) put(f.root, path, contents);
    git(f.root, 'add', '--', 'prototype/aa.ts');
    const index = join(f.root, '.git', 'index');
    const before = readFileSync(index);
    const objects = read(f.root, 'count-objects', '-v');

    const result = await automaticMerge(f.root, change, f.person(), allow, f.tools);
    expect(result).toMatchObject({ ok: false, reason: 'dirty' });
    assert(!result.ok);
    expect(result.detail).toBe(
      `${start} ("prototype/aa.ts", "prototype/bb.ts", "prototype/cc-[redacted].ts"${more}). ${end}`,
    );
    expect(result.detail).not.toMatch(/private|dd\.ts|ee\.ts|[\r\n]/);
    expect(main(f.root)).toBe(f.base);
    expect(read(f.tree, 'rev-parse', 'HEAD')).toBe(f.head);
    expect(read(f.tree, 'status', '--porcelain')).toBe('');
    expect(readFileSync(index)).toEqual(before);
    expect(read(f.root, 'count-objects', '-v')).toBe(objects);
    for (const path of paths) expect(readFileSync(join(f.root, path), 'utf8')).toBe(contents);
    expect(existsSync(join(f.root, 'feature.txt'))).toBe(false);
    expect(f.check).not.toHaveBeenCalled();
  },
);

it('masks a token-shaped filename and secret paths in the notice', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = mergeFixture();
  const token = ['ghp', 'aB7'.repeat(12)].join('_');
  put(f.root, `prototype/${token}.ts`, contents);
  put(f.root, '.env', 'FIXTURE=example\n');
  put(f.root, 'certificate.pem', contents);
  const result = await automaticMerge(f.root, change, f.person(), allow, f.tools);
  expect(result).toMatchObject({
    ok: false,
    detail: expect.stringContaining('"[redacted]", "[redacted]", and "prototype/[redacted].ts"'),
  });
  expect(result.detail).not.toContain(token);
  expect(result.detail).not.toContain('.env');
  expect(result.detail).not.toContain('.pem');
});

it('names and counts a path once when Git reports a staged deletion and an untracked file', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = mergeFixture();
  const path = 'prototype/draft año.ts';
  put(f.root, path, contents);
  const before = commit(f.root);
  git(f.root, 'rm', '--cached', '--', path);
  expect(read(f.root, ...clean.statusArgs).split('\n')).toHaveLength(2);
  expect(await automaticMerge(f.root, change, f.person(), allow, f.tools)).toMatchObject({
    ok: false,
    reason: 'dirty',
    detail: `Main’s checkout has 1 unsaved file ("${path}"). The merge waits until it is saved.`,
  });
  expect(main(f.root)).toBe(before);
  expect(f.check).not.toHaveBeenCalled();
});

it('keeps an encoded filename literal and hides private values with linked main', async () => {
  vi.stubEnv('LC_ALL', 'en');
  vi.stubEnv('F70_TEST_SECRET', 'fixture-linked-private-token');
  const f = mergeFixture();
  const linked = join(f.root, '.ape', 'linked-main');
  git(f.root, 'switch', '--detach');
  git(f.root, 'worktree', 'add', linked, MAIN_REF.slice('refs/heads/'.length));
  put(linked, '%2Fetc%2Fpasswd', contents);
  put(linked, 'prototype/fixture-linked-private-token.ts', contents);
  const result = await automaticMerge(f.root, change, f.person(), allow, f.tools);
  expect(result).toMatchObject({ ok: false, reason: 'dirty' });
  assert(!result.ok);
  expect(result.detail).toContain('("%2Fetc%2Fpasswd" and "prototype/[redacted].ts")');
  expect(result.detail).not.toContain('/etc/passwd');
  expect(main(f.root)).toBe(f.base);
});

it.each(['checks', 'cleanup'])(
  'leaves non-overlapping edits made during %s alone',
  async (when) => {
    vi.stubEnv('LC_ALL', 'en');
    const f = mergeFixture();
    const edit = () => put(f.root, draft, contents);
    f.check.mockImplementation(async (cwd) => {
      if (when === 'checks' && cwd.includes('ape-merge-')) edit();
      return true;
    });
    const run: MergeGit = async (cwd, args, limit, input) => {
      const result = await defaultMergeTools.git(cwd, args, limit, input);
      if (when === 'cleanup' && args[0] === 'worktree' && args[1] === 'remove') edit();
      return result;
    };
    const gitCalls = vi.fn(run);
    expect(
      await automaticMerge(f.root, change, f.person(), allow, { ...f.tools, git: gitCalls }),
    ).toMatchObject({ ok: false, reason: 'dirty', detail: waiting });
    expect(f.check).toHaveBeenCalledTimes(2);
    expect(gitCalls.mock.calls.some(([, args]) => args[0] === 'update-ref')).toBe(false);
    expect(main(f.root)).toBe(f.base);
    expect(readFileSync(join(f.root, draft), 'utf8')).toBe(contents);
    expect(read(f.root, 'diff', '--cached', '--name-only')).toBe('');
    expect(existsSync(join(f.root, 'feature.txt'))).toBe(false);
  },
);

it('keeps the moved-main refusal when a ref-only move makes status look dirty', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = mergeFixture();
  const run: MergeGit = async (cwd, args, limit, input) => {
    const result = await defaultMergeTools.git(cwd, args, limit, input);
    if (args[0] === 'worktree' && args[1] === 'remove')
      git(f.root, 'update-ref', MAIN_REF, f.head, f.base);
    return result;
  };
  expect(
    await automaticMerge(f.root, change, f.person(), allow, { ...f.tools, git: run }),
  ).toMatchObject({
    ok: false,
    reason: 'busy',
    detail: expect.stringMatching(/main (?:moved|changed)/i),
  });
  expect(main(f.root)).toBe(f.head);
  expect(existsSync(join(f.root, 'feature.txt'))).toBe(false);
});

it('names main dirt that arrives after the automatic host is called and withholds its write', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = mergeFixture();
  const write = vi.fn(() => ({ status: 'not_merged' as const, code: 'fixture' }));
  const result = await automaticMerge(
    f.root,
    change,
    f.person(async ({ publish }) => {
      put(f.root, draft, contents);
      return publish(write);
    }),
    allow,
    f.tools,
    'claude',
  );
  expect(result).toMatchObject({ ok: false, reason: 'dirty', detail: waiting });
  expect(write).not.toHaveBeenCalled();
  expect(readRecord(f.root)?.pending).toEqual([]);
  expect(main(f.root)).toBe(f.base);
});

it('keeps the dirty change refusal and the person’s merge door', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const f = mergeFixture();
  put(f.root, draft, contents);
  put(f.tree, 'change-draft.txt', contents);
  expect(await automaticMerge(f.root, change, f.person(), allow, f.tools)).toMatchObject({
    ok: false,
    reason: 'dirty',
    detail: generic,
  });
  unlinkSync(join(f.tree, 'change-draft.txt'));
  expect(await mergeOne(f.root, change, f.tools)).toEqual({
    ok: false,
    reason: 'dirty',
    detail: generic,
  });
  expect(main(f.root)).toBe(f.base);
  expect(f.check).not.toHaveBeenCalled();
  unlinkSync(join(f.root, draft));
  expect(await mergeOne(f.root, change, f.tools)).toMatchObject({ ok: true });
  expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(f.head);
});

function codingFixture() {
  vi.stubEnv('LC_ALL', 'en');
  const root = product();
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\nnoScreens: true\ndoneWhen: [node --version]\n---\nNotes.\n',
  );
  const base = commit(root);
  const tree = join(root, '.ape/worktrees', change);
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'ready\n');
  const head = commit(tree);
  const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  const attempt = vi.spyOn(merge, 'automaticMerge');
  return { root, base, head, check, attempt, ...fixtureEngine(root) };
}

type CodingFixture = ReturnType<typeof codingFixture>;

async function park(f: CodingFixture, path = draft) {
  put(f.root, path, contents);
  const chat = await f.turn(coding, () => {});
  assert(chat);
  expect(main(f.root)).toBe(f.base);
  expect(f.check).not.toHaveBeenCalled();
  expect(f.attempt).toHaveBeenCalledOnce();
  return chat;
}

const finishTurn = ({ turn }: CodingFixture) =>
  turn({ page: 'brief', work: 'loop' }, () => {}, undefined, true);

async function saveBrief(root: string, path: string) {
  const preview = await studioSave(root, { step: 'brief' });
  assert('fingerprint' in preview && typeof preview.fingerprint === 'string');
  expect(
    await studioSave(root, { step: 'brief', fingerprint: preview.fingerprint, files: [path] }),
  ).toMatchObject({
    ok: true,
    files: [path],
  });
}

it('parks a dirty merge without arming a timer or entering the hold poll', async () => {
  const f = mergeFixture();
  put(f.root, draft, contents);
  const store = new ChatStore(f.root);
  const chat = store.create(coding, 'claude');
  const queue = new HeldMerges(f.root, store, new Map());
  const poll = vi.spyOn(hold, 'waitForMergeHold');
  const probe = vi.spyOn(dirty, 'mainDirtyCount');
  const retry = vi.fn<() => Promise<void>>();
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
  try {
    queue.park(
      {
        chat,
        tree: f.tree,
        stopped: false,
        contained: false,
        fallback: false,
        images: [],
        install: new AbortController(),
      },
      retry,
      {
        checkout: { path: f.root, head: f.head, offset: '', paths: [draft] },
        until: Date.now() + dirty.mainDirtyWaitMs,
      },
    );
    expect(queue.byChat(chat.id)).toBeDefined();
    expect(await probe.mock.results[0]?.value).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(dirty.mainDirtyWaitMs);
    expect(probe).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
  } finally {
    queue.close();
  }
});

it.each(['save', 'turn'])('resumes once on a later %s event', async (event) => {
  const f = codingFixture();
  const probe = vi.spyOn(dirty, 'mainDirtyCount');
  try {
    const path = event === 'save' ? 'plan/brief.md' : draft;
    const chat = await park(f, path);
    expect(
      chat.messages.some(({ text }) => text.includes('The merge waits until it is saved.')),
    ).toBe(true);
    expect(chat.messages.some(({ text }) => text.includes('Autopilot needs your OK'))).toBe(false);
    expect(await probe.mock.results[0]?.value).toBe(1);
    if (event === 'save') {
      await saveBrief(f.root, path);
    } else {
      // A terminal commit has no studio event of its own.
      const saved = commit(f.root);
      expect(main(f.root)).toBe(saved);
      expect(f.attempt).toHaveBeenCalledOnce();
      await finishTurn(f);
    }
    await vi.waitFor(
      () => expect(readAutoChoices(f.root)).toMatchObject([{ change, step: 'merge' }]),
      { timeout: 65_000 },
    );
    expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(f.head);
    await finishTurn(f);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(f.attempt).toHaveBeenCalledTimes(2);
    expect(f.check).toHaveBeenCalledTimes(2);
    expect(readAutoChoices(f.root)).toHaveLength(1);
  } finally {
    await f.engine.shutdown();
  }
});

it('resumes without a second event when a save finishes before dirty main is registered', async () => {
  const f = codingFixture();
  const path = 'plan/brief.md';
  const status = clean.dirtyStatus;
  const probe = vi.spyOn(dirty, 'mainDirtyCount');
  let saved = false;
  vi.spyOn(clean, 'dirtyStatus').mockImplementation(async (checkout, git, offset) => {
    const first = await status(checkout, git, offset);
    if (!saved && clean.same(checkout, f.root) && first.includes(path)) {
      saved = true;
      await saveBrief(f.root, path);
    }
    return first;
  });
  try {
    put(f.root, path, contents);
    const chat = await f.turn(coding, () => {});
    expect(saved).toBe(true);
    expect(probe).toHaveBeenCalledOnce();
    expect(chat?.messages.map(({ text }) => text)).toContain(
      'Main’s checkout has 1 unsaved file ("plan/brief.md"). The merge waits until it is saved.',
    );
    await vi.waitFor(
      () => expect(readAutoChoices(f.root)).toMatchObject([{ change, step: 'merge' }]),
      { timeout: 65_000 },
    );
    expect(f.attempt).toHaveBeenCalledTimes(2);
    expect(read(f.root, 'rev-parse', `${main(f.root)}^2`)).toBe(f.head);
  } finally {
    await f.engine.shutdown();
  }
});

it.each(['save', 'hold'])(
  'keeps the %s event received while the dirty notice is being prepared',
  async (event) => {
    const f = codingFixture();
    const probe = vi.spyOn(dirty, 'mainDirtyCount');
    const entered = Promise.withResolvers<void>();
    const finishNotice = Promise.withResolvers<void>();
    const show = dirty.mainDirtyNotice;
    vi.spyOn(dirty, 'mainDirtyNotice').mockImplementation(async (checkout) => {
      entered.resolve();
      await finishNotice.promise;
      return show(checkout);
    });
    const path = event === 'save' ? 'plan/brief.md' : draft;
    put(f.root, path, contents);
    const turn = f.turn(coding, () => {});
    try {
      await entered.promise;
      if (event === 'save') await saveBrief(f.root, path);
      else {
        const holdPath = hold.mergeHoldPath(f.root);
        assert(holdPath);
        await hold.writeMergeHold(holdPath, true);
        await hold.writeMergeHold(holdPath, false);
        unlinkSync(join(f.root, path));
      }
      finishNotice.resolve();
      const chat = await turn;
      assert(chat);
      if (event === 'save') {
        expect(probe).toHaveBeenCalledOnce();
        await vi.waitFor(
          () => expect(readAutoChoices(f.root)).toMatchObject([{ change, step: 'merge' }]),
          { timeout: 30_000 },
        );
      } else {
        await finishTurn(f);
        expect(probe).not.toHaveBeenCalled();
        expect(f.attempt).toHaveBeenCalledOnce();
        expect(main(f.root)).toBe(f.base);
        expect(f.check).not.toHaveBeenCalled();
      }
    } finally {
      finishNotice.resolve();
      await turn.catch(() => {});
      await f.engine.shutdown();
    }
  },
);

it('asks once after 30 seconds on an event that still sees dirty main', async () => {
  const f = codingFixture();
  const probe = vi.spyOn(dirty, 'mainDirtyCount');
  vi.useFakeTimers({ toFake: ['Date'] });
  const time = Date.now();
  try {
    const chat = await park(f);
    expect(chat.messages.map(({ text }) => text)).toContain(waiting);
    expect(await probe.mock.results[0]?.value).toBe(1);
    put(f.root, 'prototype/other.ts', contents);
    vi.setSystemTime(time + 29_999);
    await finishTurn(f);
    await vi.waitFor(() => expect(probe).toHaveBeenCalledTimes(2));
    expect(await probe.mock.results[1]?.value).toBe(2);
    expect(
      f.engine.get(chat.id)?.messages.some(({ text }) => text.includes('Autopilot needs your OK')),
    ).toBe(false);
    vi.setSystemTime(time + 30_000);
    await finishTurn(f);
    await vi.waitFor(
      () => expect(f.engine.get(chat.id)?.messages.map(({ text }) => text)).toContain(timeout),
      { timeout: 12_000 },
    );
    unlinkSync(join(f.root, draft));
    unlinkSync(join(f.root, 'prototype/other.ts'));
    await finishTurn(f);
    expect(f.engine.get(chat.id)?.messages.filter(({ text }) => text === timeout)).toHaveLength(1);
    expect(probe).toHaveBeenCalledTimes(3);
    expect(f.attempt).toHaveBeenCalledOnce();
    expect(f.check).not.toHaveBeenCalled();
    expect(main(f.root)).toBe(f.base);
  } finally {
    await f.engine.shutdown();
  }
});

it.each(['Stop', 'level change', 'agent settings', 'hold'])(
  '%s withdraws the dirty main wait permanently',
  async (action) => {
    const f = codingFixture();
    const probe = vi.spyOn(dirty, 'mainDirtyCount');
    try {
      const chat = await park(f);
      expect(await probe.mock.results[0]?.value).toBe(1);
      if (action === 'Stop') await f.engine.stop(chat.id);
      if (action === 'level change') {
        const setLevel = (level: 'guide' | 'auto') =>
          levelRoute(f.root).handle({
            req: {} as IncomingMessage,
            params: {},
            body: async () => ({ level }),
            identity: localIdentity(),
            hosted: false,
          });
        expect(await setLevel('guide')).toMatchObject({ status: 202 });
        expect(await setLevel('auto')).toMatchObject({ status: 202 });
      }
      if (action === 'agent settings') {
        const path = 'plan/agents.md';
        const before = readFileSync(join(f.root, path), 'utf8');
        put(f.root, path, before.replace('level: auto', 'level: guide'));
        expect(
          await agentsRoute(f.root).handle({
            req: {} as IncomingMessage,
            params: {},
            body: async () => ({ role: 'coding', agent: 'codex' }),
          }),
        ).toMatchObject({ status: 202 });
        put(f.root, path, before);
      }
      if (action === 'hold') {
        const path = hold.mergeHoldPath(f.root);
        assert(path);
        await hold.writeMergeHold(path, true);
        await hold.writeMergeHold(path, false);
      }
      unlinkSync(join(f.root, draft));
      const before = main(f.root);
      await finishTurn(f);
      expect(probe).toHaveBeenCalledOnce();
      expect(f.attempt).toHaveBeenCalledOnce();
      expect(f.check).not.toHaveBeenCalled();
      expect(main(f.root)).toBe(before);
      expect(readAutoChoices(f.root)).toEqual([]);
      expect(
        f.engine
          .get(chat.id)
          ?.messages.some(({ text }) => text.includes('Autopilot needs your OK')),
      ).toBe(false);
    } finally {
      await f.engine.shutdown();
    }
  },
);
