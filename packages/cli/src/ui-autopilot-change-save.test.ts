import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, renameSync, symlinkSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { trailerResult } from './commands/change-trailers.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { localIdentity } from './commands/ui/host.ts';
import * as saveGit from './commands/ui/save-git.ts';
import { savePathReader } from './commands/ui/save-paths.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';

// These tests use real Git repositories and the template hook; give them time under load.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

vi.mock('./commands/ui/autopilot.ts', () => ({ finishAutopilot: vi.fn(async () => {}) }));

const body = { page: 'work', work: 'coding', change: 'C-001' } as const;
const declaration = 'plan/changes/C-001-notes.md';
const spec =
  '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\nnoScreens: true\ndoneWhen: [pnpm test]\n---\nNotes.\n';
const files = ['added-a.ts', 'added-b.ts', 'first.ts', 'second.ts', 'third.ts'];
const hook = resolve('templates/product/.githooks/commit-msg');
const cli = resolve('bin/ape.mjs');

function checkout(level = 'auto', prepare?: (root: string) => void) {
  const root = product(level);
  put(root, '.gitignore', '.ape/\n.env.local\nignored.txt\nnode_modules/\n');
  put(root, declaration, spec);
  put(
    root,
    'buffcore.config.ts',
    "export default { agents: { protected: ['/protected.ts'], hidden: ['/private.txt'], owners: [] } };\n",
  );
  for (const file of files.slice(2)) put(root, file, 'before\n');
  mkdirSync(join(root, '.githooks'));
  copyFileSync(hook, join(root, '.githooks', 'commit-msg'));
  chmodSync(join(root, '.githooks', 'commit-msg'), 0o755);
  prepare?.(root);
  const head = commit(root);
  git(root, 'config', 'core.hooksPath', '.githooks');
  git(root, 'branch', 'other');
  const tree = join(root, '.ape', 'worktrees', 'C-001');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  return { root, tree, head };
}

function writeTurnFiles(tree: string) {
  for (const file of files) put(tree, file, 'after\n');
}

function changed(tree: string) {
  return git(tree, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n');
}

function end(chat: Awaited<ReturnType<ReturnType<typeof fixtureEngine>['turn']>>) {
  return chat?.messages.findLast((message) => message.end)?.end;
}

async function save(root: string) {
  const answer = await saveRoute(root).handle({
    body: async () => ({ step: 'build', change: body.change }),
    req: { headers: {} } as IncomingMessage,
    params: {},
  });
  return answer.body;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

it('saves a successful Autopilot turn once with the template hook and trailer checker', async () => {
  vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    const staged = '.ape/personal-index.txt';
    put(tree, staged, 'my staged work\n');
    git(tree, 'add', '-f', staged);
    const before = git(tree, 'ls-files', '--stage', '--', staged);
    const finished = await turn(body, () => {
      writeTurnFiles(tree);
      put(tree, '.ape/notes.txt', 'studio scratch\n');
      put(tree, 'prototype/snapshots/abcdef1/report.json', '{}\n');
    });
    const tip = git(tree, 'rev-parse', 'HEAD');
    expect(end(finished)?.unsaved).toBeUndefined();
    expect(git(tree, 'rev-parse', 'HEAD^')).toBe(head);
    expect(changed(tree)).toEqual(files);
    expect(git(tree, 'ls-files', '--stage', '--', staged)).toBe(before);
    expect(git(tree, 'diff', '--cached', '--name-only')).toBe(staged);
    expect(git(root, 'rev-parse', 'refs/heads/other')).toBe(head);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(tree, 'log', '-1', '--format=%B')).toMatch(
      /^build: saved from the studio \(5 files\)\n\nChange: C-001\nTask: Save build$/,
    );
    const check = execFileSync(
      process.execPath,
      [cli, 'change', 'trailers', `${head}..HEAD`, '--json'],
      {
        cwd: tree,
        encoding: 'utf8',
        windowsHide: true,
      },
    );
    expect(JSON.parse(check)).toMatchObject({ ok: true, problems: [] });
    expect(finishAutopilot).toHaveBeenCalledTimes(1);
    const next = await turn(body, () => {});
    expect(end(next)?.unsaved).toBeUndefined();
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(tip);
    expect(next?.messages.filter((message) => message.from === 'system' && !message.tool)).toEqual([
      expect.objectContaining({ end: expect.any(Object) }),
    ]);
  } finally {
    await engine.shutdown();
  }
});

it('leaves files to the person when Autopilot is off and saves the full set through Save', async () => {
  const { root, tree, head } = checkout('guide');
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => writeTurnFiles(tree));
    expect(end(finished)?.unsaved?.count).toBe(5);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(await save(root)).toMatchObject({ ok: true, files, count: 0 });
    expect(changed(tree)).toEqual(files);
    expect(trailerResult(tree, `${head}..HEAD`, 'C-001').ok).toBe(true);
    expect(end(engine.get(finished?.id as string))?.unsaved).toBeUndefined();
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  } finally {
    await engine.shutdown();
  }
});

it.each([
  '.env',
  'nested/.ENV-private/file.ts',
  'nested/.env-private/file.ts',
  '.secrets/linked.txt',
  'private.txt',
  'protected.ts',
])('reports the whole set and stages nothing when Autopilot sees %s', async (blocked) => {
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    const before = git(tree, 'ls-files', '--stage');
    const finished = await turn(body, () => {
      writeTurnFiles(tree);
      put(tree, blocked, 'never stage this\n');
    });
    expect(end(finished)?.unsaved?.count).toBe(6);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(tree, 'ls-files', '--stage')).toBe(before);
    expect(finishAutopilot).not.toHaveBeenCalled();
    expect(await save(root)).toEqual({
      ok: false,
      count: 6,
      detail: '6 files are not saved in this change.',
    });
  } finally {
    await engine.shutdown();
  }
});

it('keeps untracked ignored files out of the listing, count and save', async () => {
  const { root, tree } = checkout();
  const original = saveGit.gitFor;
  const status: string[][] = [];
  vi.spyOn(saveGit, 'gitFor').mockImplementation((...params) => {
    const run = original(...params);
    return (args, ...options) => {
      if (params[0] === tree && args[0] === 'status') status.push(args);
      return run(args, ...options);
    };
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => {
      put(tree, 'first.ts', 'code\n');
      put(tree, 'ignored.txt', 'ignored output\n');
      put(tree, '.env.local', 'fixture only\n');
      put(tree, 'node_modules/dep/index.js', 'generated dependency output\n');
    });
    expect(status.length).toBeGreaterThan(0);
    expect(status.every((args) => !args.some((arg) => arg.startsWith('--ignored')))).toBe(true);
    expect(end(finished)?.unsaved).toBeUndefined();
    expect(changed(tree)).toEqual(['first.ts']);
    const next = await turn(body, () => put(tree, 'ignored.txt', 'new ignored output\n'));
    expect(end(next)?.unsaved).toBeUndefined();
    expect(finishAutopilot).toHaveBeenCalledTimes(1);
  } finally {
    await engine.shutdown();
  }
});

it('refuses a tracked file matched by a nested ignore rule before any temporary-index add', async () => {
  const { root, tree, head } = checkout('auto', (root) => put(root, 'nested/tracked.ts', 'old\n'));
  const original = saveGit.gitFor;
  const adds: string[][] = [];
  vi.spyOn(saveGit, 'gitFor').mockImplementation((...params) => {
    const run = original(...params);
    return (args, index, ...options) => {
      if (params[0] === tree && args[0] === 'add' && index) adds.push(args);
      return run(args, index, ...options);
    };
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => {
      put(tree, 'nested/.gitignore', '/tracked.ts\n');
      put(tree, 'nested/tracked.ts', 'changed\n');
    });
    expect(adds).toEqual([]);
    expect(end(finished)?.unsaved?.count).toBe(2);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
  } finally {
    await engine.shutdown();
  }
});

it.each(['failed', 'cancelled'] as const)(
  'reports files from a %s writing turn',
  async (outcome) => {
    const { root, tree, head } = checkout();
    const { engine, turn } = fixtureEngine(root);
    try {
      const finished = await turn(
        { ...body, work: 'fixes' },
        async () => {
          writeTurnFiles(tree);
          put(tree, '.ape/scratch', 'leave out\n');
          put(tree, 'prototype/snapshots/abcdef1/report.json', '{}\n');
          if (outcome === 'cancelled') await engine.stop(engine.store.all()[0]?.id as string);
        },
        undefined,
        outcome === 'failed',
      );
      expect(end(finished)).toMatchObject({ failed: true, unsaved: { count: 5 } });
      expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
      expect(finishAutopilot).not.toHaveBeenCalled();
    } finally {
      await engine.shutdown();
    }
  },
);

it('holds publication when Stop lands inside the final Git guard', async () => {
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  const original = saveGit.gitFor;
  let workingChecked = false;
  let stopped = false;
  vi.spyOn(saveGit, 'gitFor').mockImplementation((...params) => {
    const run = original(...params);
    return async (args, index, ...options) => {
      const output = await run(args, index, ...options);
      if (params[0] !== tree) return output;
      if (args[0] === 'diff' && index) workingChecked = true;
      if (workingChecked && !stopped && args[0] === 'symbolic-ref' && args.at(-1) === 'HEAD') {
        stopped = true;
        await engine.stop(engine.store.all()[0]?.id as string);
      }
      return output;
    };
  });
  try {
    const finished = await turn(body, () => put(tree, 'first.ts', 'pending\n'));
    expect(stopped).toBe(true);
    expect(end(finished)).toMatchObject({ failed: true, unsaved: { count: 1 } });
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
  } finally {
    await engine.shutdown();
  }
});

it('reports a writer’s edits when its takeover fails to relaunch', async () => {
  const { root, tree, head } = checkout('auto', (root) =>
    put(root, 'plan/agents.md', '---\ndefault: codex\nwork:\n  coding: claude\nlevel: auto\n---\n'),
  );
  let launches = 0;
  const { engine, turn } = fixtureEngine(root, {
    detect: async () => [
      { id: 'claude', state: 'ready' },
      { id: 'codex', state: 'ready' },
    ],
    beforeStart: () => {
      if (++launches === 2) throw new Error('second launch failed');
    },
  });
  try {
    const result = '{"type":"result","is_error":true,"errors":["Not logged in"]}';
    const finished = await turn(body, () => put(tree, 'first.ts', 'pending\n'), undefined, result);
    expect(launches).toBe(2);
    expect(finished).toMatchObject({ state: 'failed', agent: 'codex' });
    expect(end(finished)).toMatchObject({ failed: true, unsaved: { count: 1 } });
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
  } finally {
    await engine.shutdown();
  }
});

it.each(['HEAD', 'index'])(
  'refuses a symlink mode in %s with core.symlinks=false',
  async (where) => {
    const point = (cwd: string) =>
      git(
        cwd,
        'update-index',
        '--cacheinfo',
        `120000,${git(cwd, 'rev-parse', ':first.ts')},first.ts`,
      );
    const { root, tree, head } = checkout('auto', (root) => {
      git(root, 'config', 'core.symlinks', 'false');
      if (where === 'HEAD') {
        git(root, 'add', 'first.ts');
        point(root);
      }
    });
    const { engine, turn } = fixtureEngine(root);
    try {
      if (where === 'HEAD') expect(git(tree, 'ls-tree', 'HEAD', 'first.ts')).toMatch(/^120000 /);
      const finished = await turn(body, () => {
        if (where === 'index') {
          point(tree);
          expect(git(tree, 'ls-files', '--stage', 'first.ts')).toMatch(/^120000 /);
        }
        put(tree, 'first.ts', 'changed target\n');
      });
      expect(end(finished)?.unsaved?.count).toBe(1);
      expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    } finally {
      await engine.shutdown();
    }
  },
);

it('refuses an outside link', async () => {
  const link = 'outside';
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    put(root, 'outside/original.txt', 'outside\n');
    const finished = await turn(body, () => {
      put(tree, 'first.ts', 'inside\n');
      symlinkSync(join(root, 'outside'), join(tree, link), 'junction');
    });
    expect(savePathReader(tree)(`${link}/original.txt`).linked).toBe(true);
    expect(end(finished)?.unsaved?.count).toBe(2);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(tree, 'diff', '--cached', '--name-only')).toBe('');
    expect(readFileSync(join(root, 'outside/original.txt'), 'utf8')).toBe('outside\n');
  } finally {
    await engine.shutdown();
  }
});

it('counts a candidate outside the worktree and refuses it before passing paths to Git', async () => {
  const { root, tree, head } = checkout();
  const original = saveGit.gitFor;
  let ignoreChecks = 0;
  vi.spyOn(saveGit, 'gitFor').mockImplementation((...params) => {
    const run = original(...params);
    return async (args, ...options) => {
      if (params[0] === tree && args[0] === 'check-ignore') ignoreChecks++;
      const output = await run(args, ...options);
      if (params[0] !== tree) return output;
      // Real status cannot produce ".." paths. Exercise a refused candidate at that boundary.
      return args[0] === 'status'
        ? `${output}?? ../outside.ts${args.includes('-z') ? '\0' : '\n'}`
        : output;
    };
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    put(join(tree, '..'), 'outside.ts', 'outside the checkout\n');
    const finished = await turn(body, () => put(tree, 'first.ts', 'inside the checkout\n'));
    expect(end(finished)?.unsaved?.count).toBe(2);
    expect(ignoreChecks).toBe(0);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(tree, 'diff', '--cached', '--name-only')).toBe('');
  } finally {
    await engine.shutdown();
  }
});

it('counts a different version the person had already staged', async () => {
  const { root, tree } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => {
      put(tree, 'first.ts', 'staged version\n');
      git(tree, 'add', 'first.ts');
      writeTurnFiles(tree);
    });
    expect(git(tree, 'show', 'HEAD:first.ts')).toBe('after');
    expect(git(tree, 'show', ':first.ts')).toBe('staged version');
    expect(end(finished)?.unsaved?.count).toBe(1);
    expect(finishAutopilot).not.toHaveBeenCalled();
  } finally {
    await engine.shutdown();
  }
});

it('locks the real index while following the save so terminal staging cannot be overwritten', async () => {
  const { root, tree } = checkout();
  const original = saveGit.gitFor;
  let blocked = false;
  let tried = false;
  vi.spyOn(saveGit, 'gitFor').mockImplementation((...params) => {
    const run = original(...params);
    return (args, ...options) => {
      if (params[0] === tree && args[0] === 'reset' && !tried) {
        tried = true;
        try {
          put(tree, 'first.ts', 'staging from a terminal\n');
          git(tree, 'add', 'first.ts');
        } catch (error) {
          blocked = String(error).includes('index.lock');
        } finally {
          put(tree, 'first.ts', 'after\n');
        }
      }
      return run(args, ...options);
    };
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => writeTurnFiles(tree));
    expect(tried && blocked).toBe(true);
    expect(changed(tree)).toEqual(files);
    expect(end(finished)?.unsaved).toBeUndefined();
  } finally {
    await engine.shutdown();
  }
});

it('refuses a staged submodule pointer and preserves it in the real index', async () => {
  const { root, tree, head } = checkout('auto', (root) => {
    const vendor = join(root, 'vendor');
    mkdirSync(vendor);
    git(vendor, 'init', '-qb', 'main');
    git(vendor, 'config', 'user.name', 'Fixture');
    git(vendor, 'config', 'user.email', 'fixture@example.test');
    put(vendor, 'index.ts', 'original\n');
    commit(vendor);
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    const vendor = join(tree, 'vendor');
    git(tree, 'clone', '--quiet', '--local', join(root, 'vendor'), vendor);
    git(vendor, 'config', 'user.name', 'Fixture');
    git(vendor, 'config', 'user.email', 'fixture@example.test');
    let next = '';
    const finished = await turn({ ...body, work: 'tests' }, () => {
      put(tree, 'first.ts', 'changed\n');
      put(vendor, 'index.ts', 'changed\n');
      next = commit(vendor);
      git(tree, 'add', 'vendor');
    });
    expect(end(finished)?.unsaved?.count).toBe(2);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(tree, 'ls-files', '--stage', 'vendor')).toContain(`160000 ${next} 0`);
  } finally {
    await engine.shutdown();
  }
});

it('holds a checkout whose Git directory no longer belongs to this change', async () => {
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => {
      renameSync(tree, `${tree}-moved`);
      git(root, 'clone', '--quiet', '--local', '--shared', root, tree);
      git(tree, 'switch', '-qc', 'change/C-001-notes');
      git(tree, 'config', 'user.name', 'Fixture');
      git(tree, 'config', 'user.email', 'fixture@example.test');
      put(tree, 'first.ts', 'changed\n');
    });
    expect(end(finished)?.unsaved).toEqual({});
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(root, 'rev-parse', 'refs/heads/change/C-001-notes')).toBe(head);
  } finally {
    await engine.shutdown();
  }
});

it('reports all files when a repository check refuses the save', async () => {
  const { root, tree, head } = checkout('auto', (root) => {
    put(root, '.githooks/pre-commit', '#!/bin/sh\nexit 1\n');
    chmodSync(join(root, '.githooks/pre-commit'), 0o755);
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => writeTurnFiles(tree));
    expect(end(finished)?.unsaved?.count).toBe(5);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(finishAutopilot).not.toHaveBeenCalled();
  } finally {
    await engine.shutdown();
  }
});

it('holds a commit-message check that changes the working and staged versions', async () => {
  const { root, tree, head } = checkout('auto', (root) => {
    put(
      root,
      '.githooks/commit-msg',
      '#!/bin/sh\nprintf checked > first.ts\ngit add -- first.ts\n',
    );
  });
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => writeTurnFiles(tree));
    expect(end(finished)?.unsaved?.count).toBe(5);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(tree, 'diff', '--cached', '--name-only')).toBe('');
  } finally {
    await engine.shutdown();
  }
});

it('holds an automatic change to the automation level', async () => {
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => {
      const original = readFileSync(join(tree, 'plan/agents.md'), 'utf8');
      put(tree, 'plan/agents.md', original.replace('level: auto', 'level: guide'));
    });
    expect(end(finished)?.unsaved?.count).toBe(1);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(finishAutopilot).not.toHaveBeenCalled();
  } finally {
    await engine.shutdown();
  }
});

it('leaves a change to the prototype requirement for the person to save', async () => {
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  try {
    const finished = await turn(body, () => put(tree, declaration, spec.replace('true', 'false')));
    expect(end(finished)?.unsaved?.count).toBe(1);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(await save(root)).toMatchObject({ ok: true, files: [declaration] });
  } finally {
    await engine.shutdown();
  }
});

it('uses the verified host viewer and reports the full set if the host refuses the save', async () => {
  const { root, tree, head } = checkout();
  const { engine, turn } = fixtureEngine(root);
  const authorize = vi.fn(async () => ({ status: 'not_saved', code: 'held' }) as const);
  try {
    const identity = localIdentity();
    const finished = await turn(body, () => writeTurnFiles(tree), {
      identity,
      hosted: true,
      save: authorize,
    });
    expect(authorize).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        step: 'build',
        base: head,
        viewer: identity.viewer,
        files: files.map((path) => ({ path, hash: expect.any(String) })),
      }),
    );
    expect(end(finished)?.unsaved?.count).toBe(5);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  } finally {
    await engine.shutdown();
  }
});
