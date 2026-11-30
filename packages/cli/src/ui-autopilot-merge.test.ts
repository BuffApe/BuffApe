import { readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workView } from '../../admin-shell/src/workbench/app/work.ts';
import { defaultMergeTools, type MergeTools } from './commands/change-merge.ts';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { autoProtection, literalProtection } from './commands/ui/autopilot-protection.ts';
import { readAutoChoices, recordAutoChoice } from './commands/ui/autopilot-records.ts';
import * as processIdentity from './commands/ui/chat/process-facts.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { localIdentity } from './commands/ui/host.ts';
import * as server from './commands/ui/server.ts';
import { snapshotFiles } from './commands/ui/snapshot-evidence.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { mergeText } from './commands/ui/snapshot-view.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  finishAutopilot,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import {
  done as finishSnapshot,
  child as snapshotChild,
} from './test/change-environment-fixture.ts';
import { assertTransportKeys } from './test/snapshot-boundary-keys.ts';
import { SnapshotRunner as Runner } from './test/snapshot-runner.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

afterAll(clearProducts);
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => vi.unstubAllEnvs());
const person = { identity: localIdentity(), hosted: false };
const branch = 'change/C-001-notes';
const exactMain = ['show-ref', '--verify', '--hash', 'refs/heads/main'];

function expectNoLooseMain(commands: string[][]) {
  const comparisons = commands.filter(
    ([command]) => command === 'diff' || command === 'merge-base',
  );
  expect(comparisons.flat()).not.toEqual(
    expect.arrayContaining([expect.stringContaining('refs/heads/main')]),
  );
}

function checkout(root: string) {
  const tree = join(root, '.ape/change');
  git(root, 'worktree', 'add', '-qb', branch, tree);
  return tree;
}

function change(file = 'feature.txt') {
  const root = product();
  put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  commit(root);
  const head = git(root, 'rev-parse', 'HEAD');
  const tree = checkout(root);
  put(tree, file, 'changed\n');
  put(
    tree,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: [node -e "process.exit(0)"]\n---\nNotes.\n',
  );
  commit(tree);
  return { root, tree, head };
}

describe('Autopilot adds holds to the same checked merge', () => {
  it('after a coding turn, a failed snapshot on merged main records no successful automatic choice or ship ask', async () => {
    const f = change();
    const child = snapshotChild();
    const start = vi.fn(() => {
      expect(git(f.root, 'branch', '--show-current')).toBe('main');
      expect(git(f.root, 'rev-parse', 'HEAD')).not.toBe(f.head);
      expect(git(f.root, 'rev-parse', 'HEAD^2')).toBe(git(f.tree, 'rev-parse', 'HEAD'));
      return child;
    });
    const runner = new Runner(f.root, start);
    const options = {
      product: 'Fixture',
      runner,
      stack: new Stack(f.root, { app: '', admin: '', api: '' }),
      script: async () => '',
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    };
    const http = server.createUiServer({ ...options, token: 'fixture' });
    await server.listenLocal(http, 0);
    const checks = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    try {
      const store = new ChatStore(f.root);
      const chat = store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
      const active: Active = {
        chat,
        person,
        tree: f.tree,
        contained: false,
        stopped: false,
        fallback: false,
        images: [],
      };
      const ended = finishAutopilot(f.root, active, store);
      // The merge and its checks take about 10 s on a loaded Windows machine.
      await vi.waitFor(() => expect(start).toHaveBeenCalledOnce(), { timeout: 45_000 });
      const merged = git(f.root, 'rev-parse', 'HEAD');
      expect(start.mock.calls[0]).toMatchObject([
        { cwd: f.root, validationCommit: merged },
        f.root,
      ]);
      finishSnapshot(
        child,
        {
          ok: false,
          remade: false,
          scene: null,
          problems: [
            { scene: 'checkout-1', detail: 'text clipped' },
            { scene: 'checkout-1', detail: 'FS1R_RAW_MARKER C:\\private\\tool.js at fn x.js:1:2' },
          ],
        },
        1,
      );
      await ended;
      const words = chat.messages.map((entry) => ('text' in entry ? entry.text : '')).join('\n');
      expect(words).toContain('prototype/scenes.ts:1  text clipped');
      expect(JSON.stringify(store.get(chat.id))).not.toContain('FS1R_RAW_MARKER');
      expect(JSON.stringify(store.get(chat.id))).not.toContain('C:\\private');
      expect(words).toContain(merged);
      expect(words).toContain('Fix or revert the change');
      expect(readAutoChoices(f.root)?.some((choice) => choice.step === 'merge')).toBe(false);
      const state = await studioState(f.root, options, async () => [])();
      expect(state.runs['post-merge']?.state).toBe('failed');
      expect(state.work?.autopilot?.some((choice) => choice.step === 'merge')).not.toBe(true);
      expect(workView(state).waiting).toEqual([]);
    } finally {
      checks.mockRestore();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    }
  }, 60_000);

  it('preserves the merge function’s rollback even if Stop arrives after the ref move', async () => {
    const f = change();
    let allowed = true;
    const tools: MergeTools = {
      check: async () => true,
      git: async (cwd, args, maxBuffer, input) => {
        if (resolve(cwd) === resolve(f.root) && args[0] === 'read-tree') {
          allowed = false;
          throw new Error('checkout refused');
        }
        return defaultMergeTools.git(cwd, args, maxBuffer, input);
      },
    };
    expect(await automaticMerge(f.root, 'C-001', person, () => allowed, tools)).toMatchObject({
      ok: false,
      reason: 'dirty',
    });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });

  it('does not invent a new merge or revert command for a change already on main', async () => {
    const f = change();
    const tools = { ...defaultMergeTools, check: async () => true };
    const snapshot = vi
      .spyOn(server, 'runPrototypeSnapshot')
      .mockResolvedValueOnce({ state: 'passed', diagnostics: snapshotFailure(f.root) });
    expect((await automaticMerge(f.root, 'C-001', person, () => true, tools)).ok).toBe(true);
    expect(snapshot).toHaveBeenCalledOnce();
    snapshot.mockRestore();
    const head = git(f.root, 'rev-parse', 'main');
    await expect(automaticMerge(f.root, 'C-001', person, () => true, tools)).rejects.toThrow(
      'this change is already on main; no new merge was made.',
    );
    expect(git(f.root, 'rev-parse', 'main')).toBe(head);
  }, 20_000);

  it.each([
    ['en', '3 files are not saved in this change, so nothing was merged. Save them first.'],
    [
      'es',
      '3 archivos están sin guardar en este cambio, así que no se integró nada. Guárdalos primero.',
    ],
  ])(
    'names three unsaved paths without writing refs or either index (%s)',
    async (locale, words) => {
      vi.stubEnv('LC_ALL', locale);
      const root = product();
      const tree = checkout(root);
      put(tree, 'staged.txt', 'staged');
      git(tree, 'add', 'staged.txt');
      put(tree, 'staged.txt', 'also edited after staging');
      put(tree, 'plan/agents.md', 'edited');
      // The first status is unstaged. Losing its first space would collide with this path.
      put(tree, 'lan/agents.md', 'untracked');
      // Plain status would refresh this tracked file's cached stat without reporting an edit.
      const older = new Date('2000-01-01T00:00:00Z');
      utimesSync(join(tree, 'buffcore.config.ts'), older, older);
      const refs = () => git(root, 'for-each-ref', '--format=%(objectname) %(refname)');
      const index = (cwd: string) => {
        const path = git(cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'index');
        return { bytes: readFileSync(path), mtime: statSync(path).mtimeMs };
      };
      const before = [refs(), index(root), index(tree)];
      const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
      try {
        await expect(automaticMerge(root, 'C-001', person, () => true)).rejects.toMatchObject({
          message: words,
        });
        expect([refs(), index(root), index(tree)]).toEqual(before);
        expect(check).not.toHaveBeenCalled();
        expect(readFileSync(join(tree, 'lan/agents.md'), 'utf8')).toBe('untracked');
      } finally {
        check.mockRestore();
      }
    },
  );

  it.each([false, true])(
    'recognizes saved work integrated through a fast-forward from another branch (catch-up: %s)',
    async (caughtUp) => {
      const root = product();
      const tree = checkout(root);
      const topic = join(root, '.ape/topic');
      git(root, 'worktree', 'add', '-qb', 'topic', topic);
      put(topic, 'saved.txt', 'saved on topic');
      const tip = commit(topic);
      git(tree, 'merge', '--ff-only', tip);
      git(root, 'merge', '--no-ff', '--no-edit', tip);
      if (caughtUp) git(tree, 'merge', '--ff-only', git(root, 'rev-parse', 'HEAD'));
      await expect(automaticMerge(root, 'C-001', person, () => true)).rejects.toThrow(
        'this change is already on main; no new merge was made.',
      );
    },
  );

  it.each(['recorded', 'caught up'])('says there is no saved work (%s base)', async (base) => {
    const root = product();
    const tree = checkout(root);
    put(root, 'main.txt', 'main advanced');
    const main = commit(root);
    if (base === 'caught up') git(tree, 'merge', '--ff-only', main);
    const check = vi.fn(async () => true);
    await expect(
      automaticMerge(root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
    ).rejects.toThrow('nothing to merge: this change has no saved work.');
    expect(check).not.toHaveBeenCalled();
    expect(git(root, 'rev-parse', 'HEAD')).toBe(main);
  });

  it.each([
    [
      'en',
      false,
      'this change has nothing new to merge: its saved work, if any, is already on main.',
    ],
    [
      'en',
      true,
      'this change has nothing new to merge: its saved work, if any, is already on main.',
    ],
    [
      'es',
      true,
      'este cambio no tiene nada nuevo que integrar: si hay trabajo guardado, ya está en main.',
    ],
  ])(
    'uses neutral words with no branch creation record (%s, merged: %s)',
    async (locale, merged, words) => {
      vi.stubEnv('LC_ALL', locale);
      const saved = merged ? change() : undefined;
      const root = saved?.root ?? product();
      const tree = saved?.tree ?? checkout(root);
      if (saved) git(root, 'merge', '--no-ff', '--no-edit', git(tree, 'rev-parse', 'HEAD'));
      git(tree, 'reflog', 'expire', '--expire=all', `refs/heads/${branch}`);
      await expect(automaticMerge(root, 'C-001', person, () => true)).rejects.toMatchObject({
        message: words,
      });
    },
  );

  it('omits ignored files and Studio bookkeeping from the unsaved path count', async () => {
    const root = product();
    put(root, '.gitignore', 'ignored/\n');
    commit(root);
    const tree = checkout(root);
    put(tree, 'ignored/untracked.txt', 'ignored');
    put(tree, '.ape/studio.txt', 'bookkeeping');
    put(tree, 'work.txt', 'unsaved');
    await expect(automaticMerge(root, 'C-001', person, () => true)).rejects.toThrow(
      '1 file is not saved in this change, so nothing was merged. Save it first.',
    );
  });

  it('omits old untracked snapshot leftovers when the change is already on main', async () => {
    const { root, tree } = change();
    const tip = git(tree, 'rev-parse', 'HEAD');
    git(root, 'merge', '--no-ff', '--no-edit', tip);
    put(tree, `prototype/snapshots/${tip.slice(0, 7)}/data.json`, '{}\n');
    await expect(automaticMerge(root, 'C-001', person, () => true)).rejects.toThrow(
      'this change is already on main; no new merge was made.',
    );
  });

  it('retains the shared dirty refusal when saved commits still need merging', async () => {
    const f = change();
    put(f.tree, 'unsaved.txt', 'unsaved');
    const check = vi.fn(async () => true);
    expect(
      await automaticMerge(f.root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
    ).toMatchObject({ ok: false, reason: 'dirty' });
    expect(check).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });

  it.each(['status', 'reflog', 'rev-list', 'merge-base'])(
    'refuses with the generic sentence when Git cannot read %s',
    async (command) => {
      const root = product();
      const tree = checkout(root);
      if (command === 'rev-list') {
        put(root, 'main.txt', 'main advanced');
        git(tree, 'merge', '--ff-only', commit(root));
      }
      const check = vi.fn(async () => true);
      const head = git(root, 'rev-parse', 'HEAD');
      const tools: MergeTools = {
        check,
        git: (cwd, args, maxBuffer, input) => {
          if (args[0] === command)
            throw Object.assign(new Error('private Git error'), { code: 128 });
          return defaultMergeTools.git(cwd, args, maxBuffer, input);
        },
      };
      await expect(automaticMerge(root, 'C-001', person, () => true, tools)).rejects.toThrow(
        'the action could not be confirmed. Check its result before continuing.',
      );
      expect(check).not.toHaveBeenCalled();
      expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    },
  );

  it('resolves exact local main in the change worktree before comparing commits', async () => {
    const root = product();
    const tree = checkout(root);
    const main = git(root, 'rev-parse', 'HEAD');
    const run = vi.fn(defaultMergeTools.git);
    await expect(
      automaticMerge(root, 'C-001', person, () => true, { ...defaultMergeTools, git: run }),
    ).rejects.toThrow('nothing to merge: this change has no saved work.');
    const commands = run.mock.calls
      .filter(([cwd]) => resolve(cwd) === tree)
      .map(([, args]) => args);
    expect(commands).toContainEqual(exactMain);
    expect(commands).toContainEqual(['rev-parse', '--verify', `${main}^{commit}`]);
    expect(commands).toContainEqual(['merge-base', main, main]);
    expectNoLooseMain(commands);
  });

  it('resolves exact local main at check time and holds a newly touched protected path', async () => {
    const { root, tree, head } = change();
    const check = vi.fn(async () => true);
    const run = vi.fn<MergeTools['git']>(async (cwd, args, maxBuffer, input) => {
      const output = await defaultMergeTools.git(cwd, args, maxBuffer, input);
      // The shared preflight already pinned its tip. Only the check-time read sees this commit.
      if (args[0] === 'merge-tree' && args[1] === '--write-tree') {
        put(tree, 'protected.ts', 'edited after the proposed tree was read');
        commit(tree);
      }
      return output;
    });
    await expect(
      automaticMerge(root, 'C-001', person, () => true, { check, git: run }),
    ).rejects.toThrow(/protected paths.*protected\.ts/);
    const commands = run.mock.calls.map(([, args]) => args);
    const comparison = `${head}...HEAD`;
    const at = commands.findIndex((args) => args[0] === 'diff' && args.includes(comparison));
    expect(at).toBeGreaterThanOrEqual(2);
    expect(commands.slice(at - 2, at)).toEqual([
      exactMain,
      ['rev-parse', '--verify', `${head}^{commit}`],
    ]);
    expectNoLooseMain(commands);
    expect(check).not.toHaveBeenCalled();
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  });

  it.each([
    'plan/agents.md',
    'plan/places.json',
    'products/sample/plan/places.json',
    'buffcore.config.ts',
    'protected.ts',
  ])('refuses %s without calling checks or moving main', async (file) => {
    const f = change(file);
    const check = vi.fn(async () => true);
    await expect(
      automaticMerge(f.root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
    ).rejects.toThrow(/protected paths.*merge it yourself/);
    expect(check).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });

  it.each(['rename', 'case', 'symlink', 'policy'] as const)(
    'refuses the %s settings alias before checks or moving main',
    async (attack) => {
      const f = change();
      if (attack === 'rename') git(f.tree, 'mv', 'plan/agents.md', 'settings.md');
      if (attack === 'case') {
        const text = readFileSync(join(f.tree, 'plan/agents.md'), 'utf8');
        put(f.tree, 'Plan/Agents.md', text);
        const blob = git(f.tree, 'hash-object', '-w', 'plan/agents.md');
        git(f.tree, 'update-index', '--add', '--cacheinfo', '100644', blob, 'Plan/Agents.md');
      }
      if (attack === 'symlink') {
        git(f.tree, 'config', 'core.symlinks', 'false');
        put(f.tree, 'settings.md', 'plan/agents.md');
        const blob = git(f.tree, 'hash-object', '-w', 'settings.md');
        git(f.tree, 'update-index', '--add', '--cacheinfo', '120000', blob, 'settings.md');
      }
      if (attack === 'policy') {
        put(f.tree, 'buffcore.config.ts', 'export default { agents: { protected: [] } };');
        git(f.tree, 'add', 'buffcore.config.ts');
      }
      git(f.tree, 'commit', '-qm', 'alias attack');
      const check = vi.fn(async () => true);
      await expect(
        automaticMerge(f.root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
      ).rejects.toThrow(/protected paths.*merge it yourself/);
      expect(check).not.toHaveBeenCalled();
      expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
    },
  );

  it('normalizes a configured protected path case alias too', async () => {
    const f = change('Protected.ts');
    const check = vi.fn(async () => true);
    await expect(
      automaticMerge(f.root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
    ).rejects.toThrow(/protected paths/);
    expect(check).not.toHaveBeenCalled();
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });

  it('says files the checks changed in its typed sentence, never the output tail', async () => {
    const f = change();
    const check = vi.fn(async (cwd: string) => {
      if (cwd.includes('ape-merge-')) put(cwd, 'tail-only-line.txt', 'x');
      return true;
    }) as unknown as MergeTools['check'];
    const result = await automaticMerge(f.root, 'C-001', person, () => true, {
      ...defaultMergeTools,
      check,
    });
    expect(result).toMatchObject({ ok: false, reason: 'checks' });
    expect(result).not.toHaveProperty('failure');
    expect(mergeText(result)).toContain('changed files');
    expect(JSON.stringify(result)).not.toContain('tail-only-line');
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  }, 60_000);

  it.each([false, undefined, null])('unknown or failed checks (%s) never merge', async (state) => {
    const f = change();
    const check = vi.fn(async () => state) as unknown as MergeTools['check'];
    expect(
      await automaticMerge(f.root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
    ).toMatchObject({ ok: false, reason: 'checks' });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });

  it('requires the sender’s build right rather than the local Git identity when hosted', async () => {
    const f = change();
    await expect(
      automaticMerge(
        f.root,
        'C-001',
        {
          hosted: true,
          identity: {
            viewer: {
              name: 'Reviewer',
              role: 'reviewer',
              rights: ['approve:brand'],
            },
          },
        },
        () => true,
      ),
    ).rejects.toThrow('build');
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });

  it('rechecks permission after a passing check and never merges after Stop', async () => {
    const f = change();
    let allowed = true;
    const check = vi.fn(async () => {
      allowed = false;
      return true;
    });
    expect(
      await automaticMerge(f.root, 'C-001', person, () => allowed, { ...defaultMergeTools, check }),
    ).toMatchObject({ ok: false, reason: 'checks' });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });

  it('refuses a changed tip even when the check reports success', async () => {
    const f = change();
    const check = vi.fn(async () => {
      put(f.tree, 'plan/agents.md', 'escalated');
      commit(f.tree);
      return true;
    });
    expect(
      await automaticMerge(f.root, 'C-001', person, () => true, { ...defaultMergeTools, check }),
    ).toMatchObject({ ok: false, reason: 'checks' });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.head);
  });
});

describe('protection and records fail closed', () => {
  it('reads the playground’s actual literal policy and allows unrelated feature-array spreads', () => {
    const source = readFileSync(
      new URL('../../../apps/playground/buffcore.config.ts', import.meta.url),
      'utf8',
    );
    expect(literalProtection(source)).toContain('/AGENTS.md');
    expect(
      literalProtection(
        "import { defineProduct } from '@buffcore/config'; export default defineProduct({ features: [...base], agents: { protected: [] } });",
      ),
    ).toEqual([]);
  });
  it.each([
    'export default { agents: { protected: [], ...policy } };',
    'export default { agents: { ...policy, protected: [] } };',
    'export default { agents: { protected: [], [name]: paths } };',
    'export default { agents: { protected: [], get protected() { return paths; } } };',
    'export default { agents: { protected: [], protected() { return paths; } } };',
    'export default { agents: { protected: [] }, ...policy };',
    'export default { ...policy, agents: { protected: [] } };',
    'export default { agents: { protected: [] }, [name]: policy };',
    'export default { agents: { protected: [] }, agents: policy };',
    'export default wrap({ agents: { protected: [] } });',
    'const base = defineProduct({ agents: { protected: [] } }); export default defineProduct({ ...base, agents: policy });',
    'export default defineProduct({ agents: { protected: [] } }, policy);',
    'export default defineProduct({ agents: { protected: [] } }) && policy;',
    'export default { agents: { protected: [] } }, policy;',
    'function defineProduct() { return policy; } export default defineProduct({ agents: { protected: [] } });',
    "import { other as defineProduct } from '@buffcore/config'; export default defineProduct({ agents: { protected: [] } });",
    'export default { agents: { protected: [] } }; mutate();',
  ])('never trusts an unresolved policy override: %s', (source) => {
    expect(literalProtection(source)).toBeUndefined();
  });
  it('reads only the committed literal policy, handling comments and folder/glob paths', async () => {
    const root = product();
    put(
      root,
      'buffcore.config.ts',
      "export default { agents: { protected: [/* paths */ '/scripts/check-*.mjs', '/private/'], hidden: [] } };\n",
    );
    commit(root);
    for (const file of ['scripts/check-own.mjs', 'private/rule.ts'])
      await expect(autoProtection(root, [file])).rejects.toThrow('protected paths');
    put(root, 'buffcore.config.ts', 'export default {agents: {protected: []}};');
    await expect(autoProtection(root, ['private/rule.ts'])).rejects.toThrow('protected paths');
    await expect(autoProtection(root, ['src/okay.ts'])).resolves.toBeUndefined();
  });

  it.each([
    'export default {}',
    'agents: {protected: rules}',
    'agents: {protected: [...rules]}',
    'agents: { protected: ["bad\\path"] }',
    'agents: {protected: []}, agents: {protected: []}',
  ])('does not guess a computed or damaged policy (%s)', (source) =>
    expect(literalProtection(source)).toBeUndefined(),
  );

  it('damaged committed protection and damaged choice records never become empty permission', async () => {
    const root = product();
    put(root, 'buffcore.config.ts', 'export default {};');
    commit(root);
    await expect(autoProtection(root, ['ordinary.ts'])).rejects.toThrow('cannot be read');
    const choice = {
      step: 'brief' as const,
      agent: 'claude',
      by: 'person@example.test',
      at: new Date().toISOString(),
      commit: git(root, 'rev-parse', 'HEAD'),
    };
    recordAutoChoice(root, choice);
    const folder = join(root, '.git/ape-autopilot');
    const file = join(folder, readdirSync(folder)[0] as string);
    writeFileSync(file, 'damaged');
    expect(readAutoChoices(root)).toBeUndefined();
    expect(() => recordAutoChoice(root, choice)).toThrow();
    expect(readFileSync(file, 'utf8')).toBe('damaged');
  });

  it('adds no MCP door for approval, automatic merge or revert', () => {
    expect(JSON.stringify(COMMAND_TOOLS)).not.toMatch(/autopilot|git revert|prototype approve/);
    for (const file of [
      'autopilot.ts',
      'autopilot-loop.ts',
      'autopilot-merge.ts',
      'loop-approve.ts',
    ]) {
      const source = readFileSync(new URL(`./commands/ui/${file}`, import.meta.url), 'utf8');
      expect(source).not.toMatch(/release-approval|deploy-run|approve:money|git commit/);
    }
  });
});

it.each(['en', 'es'])(
  'FS1R invalid snapshot locks become generated words in saved Autopilot chat (%s)',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const f = change();
    writeFileSync(snapshotFiles(f.root).lock, 'FS1R_RAW_MARKER invalid owner');
    const engine = new ChatEngine(f.root);
    const runner = new Runner(f.root);
    const http = server.createUiServer({
      product: 'Fixture',
      runner,
      stack: new Stack(f.root, { app: '', admin: '', api: '' }),
      script: async () => '',
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      token: 'fixture',
      routes: chatRoutes(engine),
    });
    const port = await server.listenLocal(http, 0);
    const check = vi.spyOn(defaultMergeTools, 'check').mockResolvedValue(true);
    const facts = vi
      .spyOn(processIdentity, 'studioFacts')
      .mockResolvedValue({ pid: 123, started: 'fixture', boot: 'fixture' });
    try {
      const chat = engine.store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
      const active: Active = {
        chat,
        person,
        tree: f.tree,
        contained: false,
        stopped: false,
        fallback: false,
        images: [],
      };
      await finishAutopilot(f.root, active, engine.store);
      const response = await fetch(`http://127.0.0.1:${port}/api/chats/${chat.id}`, {
        headers: { 'x-ape-token': 'fixture' },
      });
      expect(response.status).toBe(200);
      const saved = engine.store.get(chat.id);
      const json = await response.json();
      assertTransportKeys('autopilot.saved', saved);
      assertTransportKeys('autopilot.response', json);
      for (const entry of [saved, json]) {
        const text = JSON.stringify(entry);
        expect(text).toContain(locale === 'es' ? 'revisa su bloqueo' : 'check its lock');
        for (const forbidden of [
          f.root,
          'C:',
          'ape-snapshot-validation.lock',
          'invalid owner',
          'FS1R_RAW_MARKER',
          'node_modules',
        ])
          expect(text).not.toContain(forbidden);
      }
      expect(readAutoChoices(f.root)).toEqual([]);
    } finally {
      check.mockRestore();
      facts.mockRestore();
      await engine.shutdown();
      await new Promise<void>((done) => http.close(() => done()));
    }
  },
  30_000,
);
