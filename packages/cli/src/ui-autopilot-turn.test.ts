import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { automaticMerge as mergeEndedTurn } from './commands/ui/autopilot-merge.ts';
import { ChatStore, message } from './commands/ui/chat/store.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { localIdentity } from './commands/ui/host.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';

const person = { identity: localIdentity(), hosted: false };
const body = { page: 'work', work: 'coding', change: 'C-001' } as const;
const changeFile = 'plan/changes/C-001-notes.md';
vi.setConfig({ testTimeout: 120_000 });

function change(title?: string) {
  const root = product();
  if (title !== undefined)
    put(
      root,
      changeFile,
      `---\nid: C-001\ntitle: ${JSON.stringify(title)}\ntype: feature\nmilestone: First\ntouches: {}\nnoScreens: true\ndoneWhen: [pnpm test]\n---\nNotes.\n`,
    );
  const main = title === undefined ? git(root, 'rev-parse', 'HEAD') : commit(root);
  const tree = join(root, '.ape', 'worktrees', 'C-001');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'first commit\n');
  commit(tree);
  return { root, tree, main };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

it('holds a running coding turn even with commits and an older turn end', async () => {
  const { root, tree, main } = change('Notes');
  const store = new ChatStore(root);
  const chat = store.create(body, 'claude');
  message(chat, 'system', 'An earlier turn ended.');
  const end = chat.messages.at(-1);
  if (end) end.end = { seconds: 1 };
  message(chat, 'you', 'Continue');
  chat.state = 'running';
  store.save(chat);
  const run: Active = {
    chat,
    tree,
    person,
    startedAt: Date.now(),
    contained: false,
    stopped: false,
    fallback: false,
    images: [],
  };
  const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  await finishAutopilot(root, run, store);
  await expect(
    mergeEndedTurn(root, body.change, person, () => true, undefined, undefined, undefined, chat.id),
  ).rejects.toThrow('turn has not finished');
  expect(git(root, 'rev-parse', 'main')).toBe(main);
  expect(check).not.toHaveBeenCalled();
});

it.each([false, true])(
  'records the coding turn end before merging and checks its latest tip (late commit: %s)',
  async (late) => {
    const { root, tree, main } = change('Notes');
    const { engine, turn } = fixtureEngine(root);
    const seen: { head: string; parent: string; ended: boolean }[] = [];
    const check = vi.spyOn(defaultMergeTools, 'check').mockImplementation(async (cwd) => {
      const chat = engine.store.all()[0];
      seen.push({
        head: git(cwd, 'rev-parse', 'HEAD'),
        parent: cwd.includes('ape-merge-') ? git(cwd, 'rev-parse', 'HEAD^2') : '',
        ended: Boolean(chat?.messages.some((entry) => entry.end && !entry.end.failed)),
      });
      return true;
    });
    const save = engine.store.save.bind(engine.store);
    let savedEnd = false;
    vi.spyOn(engine.store, 'save').mockImplementation((chat) => {
      save(chat);
      if (late && !savedEnd && chat.messages.some((entry) => entry.end)) {
        savedEnd = true;
        put(tree, 'fix.txt', 'commit after the end record\n');
        commit(tree);
      }
    });
    try {
      await turn(body, () => {
        expect(git(root, 'rev-parse', 'main')).toBe(main);
        expect(check).not.toHaveBeenCalled();
        expect(engine.store.all()[0]?.messages.some((entry) => entry.end)).toBe(false);
      });
      const merged = git(root, 'rev-parse', 'main');
      const tip = git(tree, 'rev-parse', 'HEAD');
      expect(seen).toEqual([
        { head: tip, parent: '', ended: true },
        { head: merged, parent: tip, ended: true },
      ]);
      if (late)
        expect(readFileSync(join(root, 'fix.txt'), 'utf8')).toBe('commit after the end record\n');
    } finally {
      await engine.shutdown();
    }
  },
);

it('a validation turn cannot merge while the coding chat still owns the change', async () => {
  const { root, tree, main } = change('Notes');
  const { engine, turn } = fixtureEngine(root);
  const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  try {
    await turn(body, async () => {
      await turn({ ...body, work: 'validation' }, () => {});
      expect(git(root, 'rev-parse', 'main')).toBe(main);
      expect(check).not.toHaveBeenCalled();
      put(tree, 'fix.txt', 'coding finished\n');
      commit(tree);
    });
    expect(git(root, 'rev-parse', 'main^2')).toBe(git(tree, 'rev-parse', 'HEAD'));
    expect(check).toHaveBeenCalledTimes(2);
  } finally {
    await engine.shutdown();
  }
});

it('keeps the next clean coding turn quiet once its branch is on main', async () => {
  const { root, tree } = change('Notes');
  git(root, 'merge', '--ff-only', 'change/C-001-notes');
  const tip = git(tree, 'rev-parse', 'HEAD');
  const { engine, turn } = fixtureEngine(root);
  try {
    const chat = await turn(body, () => {});
    expect(chat?.messages.filter((entry) => entry.from === 'system' && !entry.tool)).toEqual([
      expect.objectContaining({ end: expect.objectContaining({ seconds: expect.any(Number) }) }),
    ]);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(tip);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(tip);
  } finally {
    await engine.shutdown();
  }
});

it('keeps an empty repeat quiet at the tip of a held automatic save', async () => {
  const { root, tree, main } = change('Notes');
  const { engine, turn } = fixtureEngine(root);
  const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(false);
  try {
    const first = await turn(body, () => put(tree, 'fix.txt', 'saved\n'));
    const tip = git(tree, 'rev-parse', 'HEAD');
    expect(git(tree, 'show', 'HEAD:fix.txt')).toBe('saved');
    expect(first?.messages.some((entry) => entry.text.startsWith('Autopilot needs your OK'))).toBe(
      true,
    );
    expect(check).toHaveBeenCalledTimes(1);
    const next = await turn(body, () => {});
    expect(next?.messages.filter((entry) => entry.from === 'system' && !entry.tool)).toEqual([
      expect.objectContaining({ end: expect.any(Object) }),
    ]);
    expect(check).toHaveBeenCalledTimes(1);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(tip);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(main);

    await turn(body, () => put(tree, 'fix.txt', 'new tip\n'));
    expect(git(tree, 'rev-parse', 'HEAD')).not.toBe(tip);
    expect(check).toHaveBeenCalledTimes(2);
  } finally {
    await engine.shutdown();
  }
});

it('never merges commits from a failed writer after a successful validation turn', async () => {
  const { root, tree, main } = change('Notes');
  const { engine, turn } = fixtureEngine(root);
  const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
  try {
    const failed = await turn(
      body,
      () => {
        put(tree, 'fix.txt', 'written before the coding turn failed\n');
        commit(tree);
      },
      person,
      true,
    );
    expect(failed?.messages.at(-1)?.end?.failed).toBe(true);
    const validated = await turn({ ...body, work: 'validation' }, () => {});
    expect(validated?.messages.findLast((entry) => entry.end)?.end?.failed).toBeUndefined();
    expect(git(root, 'rev-parse', 'main')).toBe(main);
    expect(check).not.toHaveBeenCalled();
  } finally {
    await engine.shutdown();
  }
});

it('holds the merge if the branch gets a newer commit during merged checks', async () => {
  const { root, tree, main } = change('Notes');
  const check = vi.fn(async (cwd: string) => {
    if (cwd.includes('ape-merge-')) {
      put(tree, 'fix.txt', 'newer than the checked candidate\n');
      commit(tree);
    }
    return true;
  });
  const result = await automaticMerge(root, 'C-001', person, () => true, {
    ...defaultMergeTools,
    check,
  });
  expect(check).toHaveBeenCalledTimes(2);
  expect(result).toMatchObject({
    ok: false,
    detail: 'The change branch moved during the merge checks. Try again.',
  });
  expect(git(root, 'rev-parse', 'main')).toBe(main);
});

it.each([
  ['en', 'The temporary merge checkout no longer points to the checked commit. Try again.'],
  [
    'es',
    'El árbol de trabajo temporal de integración ya no apunta al commit comprobado. Vuelve a intentarlo.',
  ],
] as const)(
  'holds the merge if the checked checkout moves at publication (%s)',
  async (locale, detail) => {
    vi.stubEnv('LC_ALL', locale);
    const { root, main } = change('Notes');
    let checkout: string | undefined;
    const check = vi.fn(async (cwd: string) => {
      if (cwd.includes('ape-merge-')) checkout = cwd;
      return true;
    });
    const result = await automaticMerge(root, 'C-001', person, () => true, {
      check,
      git: async (cwd, args, maxBuffer, input) => {
        if (args[0] === 'rev-parse' && args[1] === 'HEAD' && cwd === checkout) {
          const head = await defaultMergeTools.git(cwd, args, maxBuffer, input);
          // Return the final check's observation, but move HEAD before publication uses it.
          git(cwd, 'update-ref', 'HEAD', main, head);
          checkout = undefined;
          return head;
        }
        return defaultMergeTools.git(cwd, args, maxBuffer, input);
      },
    });
    expect(check).toHaveBeenCalledTimes(2);
    expect(git(root, 'rev-parse', 'main')).toBe(main);
    expect(result).toMatchObject({ ok: false, reason: 'busy', detail });
  },
);

it('does not claim an existing main commit if another merge lands before refs are pinned', async () => {
  const { root, tree } = change('Notes');
  const tip = git(tree, 'rev-parse', 'HEAD');
  let existing: string | undefined;
  const check = vi.fn(async () => true);
  const result = await automaticMerge(root, 'C-001', person, () => true, {
    check,
    git: async (cwd, args, maxBuffer, input) => {
      // The merge pins the refs in the root after Autopilot's read in the change worktree.
      if (
        !existing &&
        cwd === root &&
        args.join(' ') === 'show-ref --verify --hash refs/heads/main'
      ) {
        git(root, 'merge', '--no-ff', '-m', 'Person merged', tip);
        existing = git(root, 'rev-parse', 'main');
      }
      return defaultMergeTools.git(cwd, args, maxBuffer, input);
    },
  });
  expect(result).toMatchObject({ ok: false, detail: 'The change is already on main.' });
  expect(check).toHaveBeenCalledOnce();
  expect(git(root, 'rev-parse', 'main')).toBe(existing);
});

it.each([
  [
    'quotes',
    `A "quoted" title with a person's words`,
    `Merge C-001: A "quoted" title with a person's words`,
  ],
  ['a long multiline title', `Long\n${'x'.repeat(300)}`, `Merge C-001: Long ${'x'.repeat(94)}…`],
  ['no title', undefined, 'Merge C-001'],
] as const)('uses a plain automatic merge subject for %s', async (_case, title, expected) => {
  const { root } = change(title);
  git(root, 'config', 'merge.log', 'true');
  const check = vi.fn(async () => true);
  const result = await automaticMerge(root, 'C-001', person, () => true, {
    ...defaultMergeTools,
    check,
  });
  expect(result.ok).toBe(true);
  expect(git(root, 'show', '-s', '--format=%B', 'main')).toBe(expected);
});
