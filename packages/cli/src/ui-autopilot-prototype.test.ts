import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openPrototype } from '../../admin-shell/src/workbench/app/prototype.ts';
import * as versions from './commands/prototype/versions.ts';
import { readAutoChoices } from './commands/ui/autopilot-records.ts';
import * as approvals from './commands/ui/loop-approve.ts';
import * as studio from './commands/ui/studio-state.ts';
import * as worktrees from './commands/ui/worktrees.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { freshSnapshot, snapshotStudio } from './test/autopilot-snapshot.ts';
import { snapshotRunView as runView } from './test/snapshot-diagnostics.ts';

// S4: the approver turn is its own tests' (ai-approval.test.ts); here it approves.
vi.mock('./commands/ui/autopilot-ai-approve.ts', () => ({
  aiApprove: async () => ({
    agent: 'claude',
    ai: { model: 'sonnet-5.5', reason: 'Looks finished.' },
  }),
}));

const engines: ReturnType<typeof fixtureEngine>[] = [];
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
const studios: ReturnType<typeof snapshotStudio>[] = [];
function open(root = product(), snapshot?: Parameters<typeof snapshotStudio>[1]) {
  const f = fixtureEngine(root);
  const studio = snapshotStudio(root, snapshot);
  engines.push(f);
  studios.push(studio);
  return { ...f, ...studio, root };
}
function plan(root: string, count = 1) {
  for (let n = 1; n <= count; n++) {
    const id = `C-${String(n).padStart(3, '0')}`;
    put(
      root,
      `plan/changes/${id}-notes.md`,
      `---\nid: ${id}\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n`,
    );
  }
  commit(root);
}
function noApproval(root: string) {
  expect(versions.readVersions(root, 'C-001')).toEqual({ change: 'C-001', versions: [] });
  expect(existsSync(join(root, 'prototype/versions/C-001.json'))).toBe(false);
  expect(readAutoChoices(root)).toEqual([]);
}
function priorSnapshot(root: string) {
  freshSnapshot(root);
  commit(root);
}
afterEach(async () => {
  for (const f of engines.splice(0)) await f.engine.shutdown();
  for (const studio of studios.splice(0)) studio.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

it('approves only the page’s C-001 after recording a snapshot with a font hint', async () => {
  const order: string[] = [];
  const f = open(undefined, (root) => {
    order.push('snapshot');
    expect(git(root, 'show', 'HEAD:prototype/current.ts')).toContain('current source');
    expect(versions.readVersions(root, 'C-001').versions).toEqual([]);
    return freshSnapshot(root, undefined, [
      {
        scene: 'home',
        theme: 'neutral',
        mode: 'light',
        locale: 'en',
        detail: 'Hint to review: scene "home" renders "Notes" in "Arial" instead of "Inter".',
      },
    ]);
  });
  plan(f.root, 8);
  expect(openPrototype(await f.state())).toBe('C-001');
  const record = versions.recordVersion;
  vi.spyOn(versions, 'recordVersion').mockImplementation(async (...args) => {
    order.push('record');
    return record(...args);
  });
  const approve = approvals.prototypeApproval;
  vi.spyOn(approvals, 'prototypeApproval').mockImplementation(async (...args) => {
    order.push('approve');
    const result = await approve(...args);
    // The approval itself must save, before Autopilot's later save can hide a missing commit.
    const saved = JSON.parse(git(f.root, 'show', 'main:prototype/versions/C-001.json'));
    expect(saved).toEqual(versions.readVersions(f.root, 'C-001'));
    expect(saved.approved.approval.signatures[0]).toMatchObject({
      by: 'person@example.test',
      agent: 'claude',
    });
    expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'main')).toBe(
      'prototype/versions/C-001.json',
    );
    return result;
  });
  await f.turn({ work: 'design', page: 'prototype', change: 'C-002' }, () => {
    put(f.root, 'prototype/current.ts', '// current source\n');
  });
  expect(order).toEqual(['snapshot', 'record', 'approve']);
  expect(f.calls).toEqual([
    ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
  ]);
  expect(versions.readVersions(f.root, 'C-001').approved?.approval.signatures[0]).toMatchObject({
    by: 'person@example.test',
    agent: 'claude',
  });
  for (let n = 2; n <= 8; n++)
    expect(versions.readVersions(f.root, `C-${String(n).padStart(3, '0')}`).versions).toEqual([]);
  expect(readAutoChoices(f.root)?.at(-1)).toMatchObject({ change: 'C-001', screen: 'home' });
}, 30_000);

it.each([true, false])(
  'names an untracked personal file that stops the record (file present: %s)',
  async (present) => {
    const f = open();
    plan(f.root);
    if (present) put(f.root, 'friction.md', '# My own notes\n');
    const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {});
    const text = chat?.messages.map((message) => message.text).join('\n') ?? '';
    if (present) {
      expect(text).toContain('needs your OK: Commit first');
      expect(text).toContain('friction.md');
      expect(text).not.toContain('could not be confirmed');
      noApproval(f.root);
      expect(git(f.root, 'status', '--porcelain')).toBe('?? friction.md');
      return;
    }
    expect(text).not.toContain('needs your OK');
    expect(versions.readVersions(f.root, 'C-001').approved?.approval.signatures[0]).toMatchObject({
      by: 'person@example.test',
      agent: 'claude',
    });
    expect(readAutoChoices(f.root)?.at(-1)).toMatchObject({ step: 'prototype', change: 'C-001' });
  },
  30_000,
);

it('uses the page’s saved prototype choice instead of the first unfinished plan change', async () => {
  const f = open();
  plan(f.root, 2);
  vi.spyOn(worktrees, 'workFacts').mockResolvedValue({
    worktrees: [],
    clashes: [],
    merging: null,
    autopilot: [
      {
        step: 'prototype',
        change: 'C-002',
        agent: 'claude',
        by: 'person@example.test',
        at: new Date().toISOString(),
        commit: git(f.root, 'rev-parse', 'HEAD'),
        version: 1,
      },
    ],
  });
  expect(openPrototype(await f.state())).toBe('C-002');
  await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(versions.readVersions(f.root, 'C-002').approved?.approval.signatures[0]?.agent).toBe(
    'claude',
  );
  expect(versions.readVersions(f.root, 'C-001').versions).toEqual([]);
}, 30_000);

it('asks when the page has no change, even if the chat supplies one', async () => {
  const f = open();
  const head = git(f.root, 'rev-parse', 'HEAD');
  expect(openPrototype(await f.state())).toBe('');
  const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {
    put(f.root, 'prototype/current.ts', '// unfinished prototype\n');
  });
  expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
  expect(f.calls).toEqual([]);
  expect(git(f.root, 'rev-parse', 'HEAD')).toBe(head);
  noApproval(f.root);
}, 20_000);

it('asks when the page’s change is absent from the plan instead of approving another change', async () => {
  const f = open();
  plan(f.root);
  git(f.root, 'branch', 'change/C-001-notes');
  put(f.root, 'prototype/versions/C-999.json', '{"change":"C-999","versions":[]}');
  freshSnapshot(f.root);
  commit(f.root);
  const started = await f.state();
  expect(started.plan?.changes[0]?.state).toBe('started');
  expect(openPrototype(started)).toBe('C-001');
  expect(await studio.prototypeChange(f.root)).toBe('C-001');
  git(f.root, 'checkout', 'change/C-001-notes');
  put(f.root, 'prototype/built.ts', '// The change has its own commit.\n');
  commit(f.root);
  git(f.root, 'checkout', 'main');
  git(f.root, 'merge', '--no-ff', '-m', 'Merge fixture change', 'change/C-001-notes');
  const merged = await f.state();
  expect(merged.plan?.changes[0]?.state).toBe('merged');
  expect(openPrototype(merged)).toBe('C-999');
  expect(await studio.prototypeChange(f.root)).toBeUndefined();
  const record = vi.spyOn(versions, 'recordVersion');
  const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
  expect(f.calls).toEqual([]);
  expect(record).not.toHaveBeenCalled();
  noApproval(f.root);
}, 20_000);

it('asks when two plan entries are candidates for the page’s change', async () => {
  const f = open();
  plan(f.root);
  put(
    f.root,
    'plan/changes/C-001-other.md',
    '---\nid: C-001\ntitle: Other\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nOther.\n',
  );
  freshSnapshot(f.root);
  commit(f.root);
  expect(openPrototype(await f.state())).toBe('C-001');
  const record = vi.spyOn(versions, 'recordVersion');
  const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
  expect(f.calls).toEqual([]);
  expect(record).not.toHaveBeenCalled();
  noApproval(f.root);
}, 20_000);

it('asks to start Dev server when the snapshot finds servers down, without starting them or recording', async () => {
  const f = open(undefined, () => ({
    code: 2,
    json: {
      error:
        "The app isn't answering at http://192.0.2.1:5100. Start the development servers (pnpm dev), then snapshot again.",
    },
  }));
  plan(f.root);
  const start = vi.spyOn(f.stack, 'begin');
  const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain(
    'start the dev server from Dev server, then Autopilot goes on.',
  );
  expect(start).not.toHaveBeenCalled();
  expect(f.calls).toHaveLength(1);
  noApproval(f.root);
}, 20_000);

it('asks with the failed snapshot’s reason and never records or approves an old passing snapshot', async () => {
  vi.stubEnv('OUTER_JUNK', 'Home text contrast');
  const f = open(undefined, () => ({
    code: 1,
    stderr: 'Rendering home in light and dark mode...',
    json: {
      ok: false,
      problems: [
        {
          check: 'contrast',
          scene: 'home',
          detail: 'Home text contrast is 2:1; increase it to 4.5:1.',
        },
      ],
    },
  }));
  plan(f.root);
  freshSnapshot(f.root);
  commit(f.root);
  const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain(
    'Home text contrast is 2:1',
  );
  expect(chat?.messages.map((message) => message.text).join()).not.toContain(
    'Rendering home in light and dark mode...',
  );
  expect(f.calls).toEqual([
    ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
  ]);
  expect(f.runner.all().snapshot?.state).toBe('failed');
  expect(runView(f.runner.all().snapshot).problems?.[0]?.message).toContain(
    'Home text contrast is 2:1; increase it to 4.5:1.',
  );
  for (const key of ['OUTER_JUNK', 'TURBO_CONCURRENCY', 'CI', 'FOO', 'PORT'])
    expect(Object.keys(f.environments[0] ?? {})).not.toContain(key);
  noApproval(f.root);
}, 20_000);

it('refuses a passing run that did not refresh its older committed snapshot', async () => {
  const f = open(undefined, () => ({
    code: 0,
    json: {
      ok: true,
      scene: null,
      remade: false,
      problems: [],
    },
  }));
  plan(f.root);
  freshSnapshot(f.root);
  commit(f.root);
  const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
  expect(f.calls).toHaveLength(1);
  noApproval(f.root);
}, 20_000);

it.each(['approve:prototype', 'build'])(
  'keeps the sending person’s %s boundary',
  async (missing) => {
    const f = open();
    plan(f.root);
    const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {}, {
      hosted: true,
      identity: {
        viewer: {
          name: 'Sender',
          email: 'sender@example.test',
          role: 'reviewer',
          rights: missing === 'build' ? ['approve:prototype'] : ['build'],
        },
      },
    });
    expect(chat?.messages.map((message) => message.text).join()).toContain(missing);
    expect(f.calls).toEqual([]);
    noApproval(f.root);
  },
  20_000,
);

it('attributes the prototype approval and saves to the hosted sender and actual agent', async () => {
  const f = open();
  plan(f.root);
  await f.turn({ work: 'design', page: 'prototype' }, () => {}, {
    hosted: true,
    identity: {
      viewer: {
        name: 'Sender',
        email: 'sender@example.test',
        role: 'owner',
        rights: ['build', 'approve:prototype'],
      },
    },
  });
  expect(versions.readVersions(f.root, 'C-001').approved?.approval.signatures[0]).toMatchObject({
    by: 'sender@example.test',
    agent: 'claude',
  });
  expect(git(f.root, 'log', '-1', '--format=%ae')).toBe('sender@example.test');
}, 30_000);

it('stops before a snapshot or a recorded version when a person already approved one', async () => {
  const f = open();
  plan(f.root);
  await f.turn({ work: 'design', page: 'prototype' }, () => {});
  // One person's signature beside Autopilot's makes the approval a person's.
  const record = versions.readVersions(f.root, 'C-001');
  const first = record.approved?.approval.signatures[0];
  if (!record.approved || !first) throw new Error('fixture');
  record.approved.approval.signatures.push({
    ...first,
    by: 'other@example.test',
    agent: undefined,
    ai: undefined,
  });
  put(f.root, 'prototype/versions/C-001.json', JSON.stringify(record));
  commit(f.root);
  const calls = f.calls.length;
  freshSnapshot(f.root);
  commit(f.root);
  const chat = await f.turn({ work: 'design', page: 'prototype' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain(
    'C-001 is approved at v1. Only a person can replace that approval.',
  );
  expect(f.calls).toHaveLength(calls);
  expect(versions.readVersions(f.root, 'C-001').versions).toHaveLength(1);
}, 60_000);

it('asks if source changes while its fresh snapshot runs', async () => {
  const f = open(undefined, (root) => {
    const result = freshSnapshot(root);
    put(root, 'prototype/newer.ts', '// source changed during snapshot\n');
    commit(root);
    return result;
  });
  plan(f.root);
  priorSnapshot(f.root);
  const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
  expect(f.calls).toEqual([
    ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
  ]);
  noApproval(f.root);
}, 20_000);

it('stops before record and approval when Autopilot is withdrawn during the snapshot', async () => {
  const f = open(undefined, (root) => {
    const result = freshSnapshot(root);
    put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
    return result;
  });
  plan(f.root);
  priorSnapshot(f.root);
  const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
  expect(f.calls).toEqual([
    ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
  ]);
  noApproval(f.root);
}, 20_000);

it.each([
  null,
  { ok: true, scene: null, remade: true, problems: [] },
  { ok: true, scene: 'home', remade: false, problems: [] },
  { ok: false, scene: null, remade: false, problems: [] },
])(
  'asks on an unknown or incomplete snapshot result %j',
  async (json) => {
    const f = open(undefined, (root) => {
      freshSnapshot(root);
      return { code: 0, json };
    });
    plan(f.root);
    priorSnapshot(f.root);
    const chat = await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
    expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
    expect(f.calls).toEqual([
      ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
    ]);
    noApproval(f.root);
  },
  20_000,
);

it('Stop kills a stalled snapshot and settles the turn without recording or approving', async () => {
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<ReturnType<typeof freshSnapshot>>();
  const f = open(undefined, () => {
    started.resolve();
    return response.promise;
  });
  plan(f.root);
  priorSnapshot(f.root);
  const turn = f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  try {
    await started.promise;
    const chat = f.engine.all()[0];
    await f.engine.stop(chat?.id ?? '');
    await expect.poll(() => f.stopped.length, { timeout: 15_000 }).toBe(1);
    await turn;
    expect(f.engine.get(chat?.id ?? '')?.state).toBe('idle');
    expect(f.runner.all().snapshot?.state).toBe('failed');
    noApproval(f.root);
  } finally {
    response.resolve(freshSnapshot(f.root));
    await turn;
  }
}, 20_000);

it('Stop during the awaited change lookup prevents recording as well as approval', async () => {
  const f = open();
  plan(f.root);
  priorSnapshot(f.root);
  const lookup = studio.prototypeChange;
  let lookups = 0;
  vi.spyOn(studio, 'prototypeChange').mockImplementation(async (root) => {
    const change = await lookup(root);
    if (++lookups === 2) await f.engine.stop(f.engine.all()[0]?.id ?? '');
    return change;
  });
  const record = vi.spyOn(versions, 'recordVersion');
  const approve = vi.spyOn(approvals, 'prototypeApproval');
  await f.turn({ work: 'design', page: 'prototype', change: 'C-001' }, () => {});
  expect(lookups).toBe(2);
  expect(f.calls).toEqual([
    ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
  ]);
  expect(record).not.toHaveBeenCalled();
  expect(approve).not.toHaveBeenCalled();
  noApproval(f.root);
}, 20_000);
