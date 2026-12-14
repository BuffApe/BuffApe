import {
  type ChildProcess,
  type ExecFileException,
  type ExecFileOptionsWithStringEncoding,
  execFile,
  execFileSync,
} from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import type { IncomingMessage, Server } from 'node:http';
import { dirname, join, resolve, sep } from 'node:path';
import { WORK } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { hostGitArgs } from './commands/safe-git.ts';
import { claudeRules } from './commands/ui/chat/permissions.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { workingTree } from './commands/ui/chat/worktree.ts';
import type { Runner } from './commands/ui/runner.ts';
import { planningSaveFiles, saveRoute, studioSave } from './commands/ui/save-route.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

vi.setConfig({ testTimeout: 30_000 });

const faults = vi.hoisted(() => ({ reset: false, hang: false, hanging: false }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const execFile = (
    file: string,
    args: readonly string[],
    options: ExecFileOptionsWithStringEncoding,
    callback: (error: ExecFileException | null, stdout: string, stderr: string) => void,
  ) => {
    if (file === 'git' && faults.reset && args.includes('reset')) {
      queueMicrotask(() =>
        callback(new Error('Injected index.lock failure'), '', 'index.lock held'),
      );
      return new EventEmitter() as ChildProcess;
    }
    if (file === 'git' && faults.hang && args.includes('pre-commit')) {
      faults.hanging = true;
      return new EventEmitter() as ChildProcess;
    }
    return actual.execFile(file, args, options, callback);
  };
  return { ...actual, execFile: vi.fn(execFile as typeof actual.execFile) };
});

const base = resolve('.ape/u10-save-tests');
const roots: string[] = [];
const servers: Server[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

function fixture() {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
  git(root, 'config', 'user.name', 'Local Person');
  git(root, 'config', 'user.email', 'local@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', join(root, '.git/hooks'));
  const write = (path: string, text = 'new content') => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('.gitignore', '.ape/\nignored.txt\n');
  write('plan/brief.md', 'old brief');
  write('plan/deleted.md', 'delete me');
  write('app.ts', 'old app');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const head = git(root, 'rev-parse', 'HEAD');
  const route = saveRoute(root);
  const rawSave = async (
    step = 'brief',
    fingerprint?: string,
    hosted = false,
    files?: string[],
  ) => {
    const answer = await route.handle({
      body: async () => ({
        step,
        ...(fingerprint ? { fingerprint } : {}),
        ...(files ? { files } : {}),
      }),
      req: { headers: {} } as IncomingMessage,
      params: {},
      hosted,
      identity: {
        viewer: {
          name: 'Studio Viewer',
          email: 'viewer@example.test',
          role: 'owner',
          rights: ['build'],
        },
      },
    });
    return answer.body as {
      ok: boolean;
      commit?: string;
      files?: string[];
      other?: string[];
      candidates?: string[];
      kinds?: Record<string, string>;
      refused?: { file?: string; reason: string };
      preview?: string[];
      fingerprint?: string;
      detail: string;
    };
  };
  const save = async (step = 'brief', fingerprint?: string, hosted = false, files?: string[]) => {
    const planning = ['brief', 'plan', 'journeys'].includes(step);
    const selected = files ?? (planning ? await planningSaveFiles(root) : undefined);
    const answer = await rawSave(step, fingerprint, hosted, selected);
    return planning && !fingerprint && answer.fingerprint
      ? rawSave(step, answer.fingerprint, hosted, answer.preview)
      : answer;
  };
  // Git skips a hook without its execute bit on Linux and macOS, so set it as a product would.
  const hook = (text: string) => {
    write('.git/hooks/pre-commit', text);
    chmodSync(join(root, '.git/hooks/pre-commit'), 0o755);
  };
  return { root, write, hook, save, head };
}

afterEach(async () => {
  vi.useRealTimers();
  Object.assign(faults, { reset: false, hang: false, hanging: false });
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  vi.unstubAllEnvs();
});

describe('saving a studio step', () => {
  it('uses guide for an absent main even when a nested ref spells main', async () => {
    const f = fixture();
    const policy = '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n';
    f.write('plan/agents.md', policy);
    git(f.root, 'add', 'plan/agents.md');
    git(f.root, 'commit', '-qm', 'nested policy');
    git(f.root, 'update-ref', 'refs/heads/refs/heads/main', 'HEAD');
    git(f.root, 'update-ref', '-d', 'refs/heads/main');
    expect(git(f.root, 'show', 'refs/heads/main:./plan/agents.md')).toContain('level: auto');
    git(f.root, 'read-tree', '--empty');
    // Without main's file Skip permission prompts is off in effect: a save that turns it on (a file
    // that never names it) is refused, and an unchanged one says so.
    const control = { control: { source: 'host' as const, where: 'Fixture host' } };
    f.write('plan/agents.md', policy.replace('level: auto', 'level: guide'));
    expect(
      await studioSave(f.root, { step: 'level' }, undefined, undefined, control),
    ).toMatchObject({ ok: false });
    f.write('plan/agents.md', policy.replace('level: auto', 'level: guide\nneverAsk: false'));
    const result = await studioSave(f.root, { step: 'level' }, undefined, undefined, control);
    expect(result).toMatchObject({ ok: true, commit: expect.any(String) });
    expect(git(f.root, 'show', 'HEAD:plan/agents.md')).toContain('level: guide');
  });

  it.each(['brief', 'plan', 'journeys'])(
    'saves only the planning boundary for %s, preserving unrelated staging',
    async (step) => {
      const f = fixture();
      f.write('plan/brief.md', 'new brief');
      f.write('plan/new.md');
      unlinkSync(join(f.root, 'plan/deleted.md'));
      f.write('app.ts', 'staged app');
      git(f.root, 'add', 'app.ts');
      f.write('app.ts', 'unstaged app');
      f.write('other.txt');
      const staged = git(f.root, 'show', ':app.ts');
      const result = await f.save(step);
      expect(result).toMatchObject({
        ok: true,
        commit: expect.any(String),
        files: ['plan/brief.md', 'plan/deleted.md', 'plan/new.md'],
        other: ['app.ts', 'other.txt'],
      });
      // The files left out come apart in `other`; the reason names only what was saved.
      expect(result.detail).not.toContain('other.txt');
      expect(
        git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n'),
      ).toEqual(result.files);
      expect(git(f.root, 'show', ':app.ts')).toBe(staged);
      expect(readFileSync(join(f.root, 'app.ts'), 'utf8')).toBe('unstaged app');
      expect(git(f.root, 'log', '-1', '--format=%B')).toBe(
        `${step}: saved from the studio (3 files)`,
      );
      expect(git(f.root, 'log', '-1', '--format=%an|%ae')).toBe('Local Person|local@example.test');
    },
  );

  it.each(['brand', 'prototype'])(
    'previews %s, requires the exact paths and content, and excludes ignored files and .ape',
    async (step) => {
      const f = fixture();
      f.write('prototype.ts');
      f.write('.ape/local.txt');
      f.write('ignored.txt');
      const first = await f.save(step, undefined, false, ['prototype.ts']);
      expect(first).toMatchObject({
        ok: false,
        preview: ['prototype.ts'],
        fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
      expect(git(f.root, 'diff', '--cached', '--name-only')).toBe('');
      f.write('prototype.ts', 'changed content at the same path');
      const changed = await f.save(step, first.fingerprint, false, ['prototype.ts']);
      expect(changed.ok).toBe(false);
      expect(changed.preview).toEqual(first.preview);
      expect(changed.fingerprint).not.toBe(first.fingerprint);
      f.write('new.ts');
      const added = await f.save(step, changed.fingerprint, false, ['new.ts', 'prototype.ts']);
      expect(added).toMatchObject({ ok: false, preview: ['new.ts', 'prototype.ts'] });
      expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
      const result = await f.save(step, added.fingerprint, false, added.preview);
      expect(result).toMatchObject({ ok: true, commit: expect.any(String), files: added.preview });
      expect(git(f.root, 'status', '--porcelain')).toBe('');
    },
  );

  it('refuses a running loop chat, but a change chat does not block main', async () => {
    const f = fixture();
    f.write('plan/new.md');
    const store = new ChatStore(f.root);
    const chat = store.create({ page: 'brand', work: 'design' }, 'claude');
    chat.state = 'running';
    store.save(chat);
    expect(await f.save()).toMatchObject({
      ok: false,
      detail: expect.stringContaining('loop chat'),
    });
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    chat.change = 'C-001';
    store.save(chat);
    expect((await f.save()).ok).toBe(true);
  });

  it('refuses an old design fingerprint even when every previewed change disappeared', async () => {
    const f = fixture();
    f.write('new.ts');
    const first = await f.save('prototype', undefined, false, ['new.ts']);
    unlinkSync(join(f.root, 'new.ts'));
    const empty = await f.save('prototype', first.fingerprint, false, ['new.ts']);
    expect(empty).toMatchObject({ ok: false, preview: [], fingerprint: expect.any(String) });
    expect(empty.fingerprint).not.toBe(first.fingerprint);
    expect(await f.save('prototype', empty.fingerprint)).toMatchObject({ ok: true, files: [] });
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });

  it.each(['branch', 'detached'])('refuses off main (%s)', async (mode) => {
    const f = fixture();
    git(f.root, 'checkout', ...(mode === 'branch' ? ['-b', 'other'] : ['--detach']));
    f.write('plan/new.md');
    expect(await f.save()).toMatchObject({
      ok: false,
      detail: 'Open main before saving this step.',
    });
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });

  it('runs the product hook and reports cleaned last lines without committing or disturbing staging', async () => {
    const f = fixture();
    f.write('plan/new.md');
    f.hook(
      '#!/bin/sh\nprintf "\\033[31mhook refused\\033[0m\\npassword=secret-value\\n" >&2\nexit 1\n',
    );
    const result = await f.save();
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('hook refused');
    expect(result.detail).toContain('[redacted]');
    expect(result.detail).not.toContain('secret-value');
    expect(result.detail).not.toContain(String.fromCharCode(27));
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    expect(git(f.root, 'diff', '--cached', '--name-only')).toBe('');
  });

  it('authors hosted saves as the viewer without changing git configuration', async () => {
    const f = fixture();
    f.write('plan/new.md');
    expect((await f.save('brief', undefined, true)).ok).toBe(true);
    expect(git(f.root, 'show', '-s', '--format=%an|%ae|%cn|%ce')).toBe(
      'Studio Viewer|viewer@example.test|Studio Viewer|viewer@example.test',
    );
    expect(git(f.root, 'config', 'user.name')).toBe('Local Person');
  });

  it('returns ok without a commit when nothing belongs to the step', async () => {
    const f = fixture();
    expect(await f.save()).toMatchObject({ ok: true, files: [], other: [] });
    f.write('app.ts');
    const result = await f.save();
    expect(result).toMatchObject({ ok: true, files: [], other: ['app.ts'] });
    expect(result.commit).toBeUndefined();
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });

  it('translates refusals into Spanish', async () => {
    vi.stubEnv('LC_ALL', 'es');
    const f = fixture();
    f.write('other.txt');
    expect(await f.save()).toMatchObject({ ok: true, other: ['other.txt'] });
    git(f.root, 'checkout', '-b', 'other');
    expect((await f.save()).detail).toBe('Abre main antes de guardar este paso.');
  });

  it('registers a build-only door whose hosted origin and rights are checked before git', async () => {
    const f = fixture();
    const routes = studioRoutes(f.root, async () => {
      throw new Error('not read');
    });
    expect(routes.find((route) => route.path === '/api/save')).toMatchObject({
      method: 'POST',
      right: 'build',
    });
    let rights: 'build' | 'comment' = 'comment';
    const server = createUiServer({
      product: 'Fixture',
      script: async () => '',
      routes,
      stack: {} as never,
      runner: {} as never,
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      signIn: async () => ({ viewer: { name: 'Viewer', role: 'owner', rights: [rights] } }),
    });
    servers.push(server);
    const port = await listenLocal(server, 0);
    const call = (origin?: string) =>
      fetch(`http://127.0.0.1:${port}/api/save`, {
        method: 'POST',
        headers: { ...(origin ? { origin } : {}) },
        body: JSON.stringify({ step: 'brief' }),
      });
    const own = `http://127.0.0.1:${port}`;
    expect((await call(own)).status).toBe(403);
    rights = 'build';
    expect((await call()).status).toBe(403);
    expect((await call('https://other.example.test')).status).toBe(403);
    expect(await (await call(own)).json()).toMatchObject({ ok: true });
  });

  it('reports the existing commit and recovery when refreshing the index fails', async () => {
    const f = fixture();
    f.write('plan/new.md');
    faults.reset = true;
    const result = await f.save();
    expect(result).toMatchObject({
      ok: false,
      commit: git(f.root, 'rev-parse', 'HEAD'),
      files: ['plan/new.md'],
    });
    expect(result.commit).not.toBe(f.head);
    expect(result.detail).toContain(`Commit ${result.commit} exists`);
    expect(result.detail).toContain('refreshing the index failed');
    expect(result.detail).toContain('git reset HEAD --');
    expect(result.detail).not.toContain('Nothing was committed');
  });

  it('does not leak literal pathspec handling into product hooks', async () => {
    const f = fixture();
    f.write('plan/new.md');
    f.hook(
      '#!/bin/sh\nif printenv GIT_LITERAL_PATHSPECS >/dev/null; then exit 1; fi\ntest -n "$(git ls-files -- \'*.md\')" || exit 1\ntouch hook-ran.txt\n',
    );
    expect((await f.save()).ok).toBe(true);
    expect(existsSync(join(f.root, 'hook-ran.txt'))).toBe(true);
    expect(git(f.root, 'rev-parse', 'HEAD')).not.toBe(f.head);
  });

  it('leaves every planning-denied path unsaved, including root and nested glob matches', async () => {
    const f = fixture();
    const denied = [
      'plan/agents.md',
      'plan/.claude/settings.json',
      'plan/nested/.claude/rules/a.md',
      'plan/biome.json',
      'plan/nested/biome.jsonc',
      'plan/nested/node_modules/a.ts',
    ];
    f.write('plan/new.md');
    for (const file of denied) f.write(file);
    const result = await f.save();
    expect(result).toMatchObject({ ok: true, files: ['plan/new.md'], other: denied.sort() });
    for (const file of denied) expect(result.detail).not.toContain(file);
    expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(
      'plan/new.md',
    );
  });

  it('times out a hanging Git call and releases the next save', async () => {
    const f = fixture();
    f.write('plan/new.md');
    faults.hang = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = f.save();
    await vi.waitFor(() => expect(faults.hanging).toBe(true), { timeout: 30_000 });
    expect((await f.save()).detail).toContain('Another save is running');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(faults.hanging).toBe(true);
    await vi.advanceTimersByTimeAsync(480_000);
    expect(await pending).toMatchObject({
      ok: false,
      detail: expect.stringContaining('ran too long'),
    });
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    vi.useRealTimers();
    faults.hang = false;
    expect((await f.save()).ok).toBe(true);
  });

  it('refuses a local save without the studio token before touching git', async () => {
    const f = fixture();
    f.write('plan/new.md');
    const server = createUiServer({
      product: 'Fixture',
      token: 'studio-token',
      script: async () => '',
      routes: [saveRoute(f.root)],
      stack: {} as never,
      runner: {} as never,
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    });
    servers.push(server);
    const port = await listenLocal(server, 0);
    const call = (token?: string) =>
      fetch(`http://127.0.0.1:${port}/api/save`, {
        method: 'POST',
        headers: token ? { 'x-ape-token': token } : {},
        body: JSON.stringify({ step: 'brief' }),
      });
    expect((await call()).status).toBe(403);
    expect((await call('wrong-token')).status).toBe(403);
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    expect(await (await call('studio-token')).json()).toMatchObject({
      ok: false,
      preview: ['plan/new.md'],
    });
  });

  it.each(['en', 'es'])(
    'answers its own reason and the files outside the save as separate fields in %s',
    async (locale) => {
      vi.stubEnv('LC_ALL', locale);
      const f = fixture();
      f.write('plan/brief.md', 'new brief');
      f.write('other.txt');
      const result = await f.save();
      expect(result).toMatchObject({ ok: true, files: ['plan/brief.md'], other: ['other.txt'] });
      // Each client words the files outside the save; the reason never lists them.
      expect(result.detail).toBe(
        locale === 'en' ? 'Saved: "plan/brief.md".' : 'Guardado: "plan/brief.md".',
      );
    },
  );
});

it.each([...WORK, 'loop'] as const)(
  'gives no %s allow list the save door or commit access on main',
  (work) => {
    const f = fixture();
    const rules = claudeRules(work);
    expect(rules.join('\n')).not.toContain('/api/save');
    const coding = ['coding', 'tests', 'fixes'].includes(work);
    const tree = workingTree(f.root, { work, ...(coding ? { change: 'C-001' } : {}) });
    if (rules.some((rule) => rule.includes('git commit'))) expect(tree).not.toBe(f.root);
    else expect(rules.join('\n')).not.toContain('git commit');
    for (const agent of ['claude', 'codex', 'opencode'] as const) {
      const args = buildArgs(agent, { work, folder: f.root, contained: true });
      expect(args.join('\n')).not.toContain('/api/save');
    }
    expect(JSON.stringify(COMMAND_TOOLS)).not.toContain('/api/save');
  },
);

it('U13 previews the exact planning save, including staged, deleted and new files, for local and hosted readers', async () => {
  const f = fixture();
  f.write('plan/brief.md', 'edited');
  f.write('plan/changes/C-002-new.md');
  f.write('plan/staged.md');
  git(f.root, 'add', 'plan/staged.md');
  unlinkSync(join(f.root, 'plan/deleted.md'));
  f.write('app.ts', 'unrelated');
  f.write('ignored.txt');
  const files = ['plan/brief.md', 'plan/changes/C-002-new.md', 'plan/deleted.md', 'plan/staged.md'];
  expect(await planningSaveFiles(f.root)).toEqual(files);
  expect(
    await planningSaveFiles(f.root, { name: 'Viewer', role: 'owner', rights: ['build'] }),
  ).toEqual(files);
  expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  expect((await f.save()).files).toEqual(files);
  expect(await planningSaveFiles(f.root)).toEqual([]);
});
it('U13 omits an unknown preview when Git cannot read the repository', async () => {
  const f = fixture();
  expect(await planningSaveFiles(join(f.root, 'missing'))).toBeUndefined();
});

it('U13 scopes each hosted poll to that viewer using the save Git reader', async () => {
  const f = fixture();
  f.write('plan/brief.md', 'hosted edit');
  const options = {
    product: 'Hosted test',
    stack: new Stack(f.root, { app: '', admin: '', api: '' }, undefined, async () => false),
    runner: { all: () => ({}) } as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const state = studioState(f.root, options, async () => []);
  let name = 'First Viewer';
  const server = createUiServer({
    ...options,
    script: async () => '',
    routes: studioRoutes(f.root, state),
    signIn: async () => ({
      viewer: { name, email: 'viewer@example.test', role: 'owner', rights: ['build'] },
    }),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  for (const viewer of ['First Viewer', 'Second Viewer']) {
    name = viewer;
    const before = vi.mocked(execFile).mock.calls.length;
    const response = await fetch(`http://127.0.0.1:${port}/api/studio`);
    expect(response.status).toBe(200);
    expect((await response.json()).plan.unsaved).toEqual(['plan/brief.md']);
    const readers = vi
      .mocked(execFile)
      .mock.calls.slice(before)
      .filter(
        ([program, , options]) =>
          program === 'git' &&
          (options as ExecFileOptionsWithStringEncoding)?.env?.GIT_AUTHOR_NAME === viewer,
      );
    // Each read starts with safe-git.ts's settings: a read runs none of the product's hooks.
    const safe = hostGitArgs([]);
    expect(readers.map(([, args]) => (args as string[]).slice(0, safe.length))).toEqual(
      readers.map(() => safe),
    );
    expect(readers.map(([, args]) => (args as string[]).slice(safe.length))).toEqual([
      ['rev-parse', '--verify', 'HEAD'],
      // A diff never runs an external diff or textconv driver (git-safety.ts).
      [
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--name-only',
        '--no-renames',
        '--relative',
        '-z',
        f.head,
      ],
      ['ls-files', '--others', '--exclude-standard', '-z'],
    ]);
  }
  const before = vi.mocked(execFile).mock.calls.length;
  await state();
  const authorNames = vi
    .mocked(execFile)
    .mock.calls.slice(before)
    .map(([, , options]) => (options as ExecFileOptionsWithStringEncoding)?.env?.GIT_AUTHOR_NAME);
  expect(authorNames).not.toContain('Second Viewer');
  expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
});

describe('FU35 explicit reviewed save', () => {
  it.each(['brand', 'prototype'])(
    'starts %s with its defaults and commits only selected modifications, additions and deletions',
    async (step) => {
      const f = fixture();
      f.write('plan/brief.md', 'selected source');
      f.write('screens/NewView.tsx');
      unlinkSync(join(f.root, 'plan/deleted.md'));
      f.write('scratch/notes.md', 'keep notes');
      f.write('app.ts', 'staged unrelated');
      git(f.root, 'add', 'app.ts');
      f.write('app.ts', 'unstaged unrelated');
      const index = git(f.root, 'show', ':app.ts');
      const initial = await f.save(step);
      expect(initial.preview).toEqual(step === 'prototype' ? initial.candidates : []);
      expect(initial.candidates).toContain('scratch/notes.md');
      const files = ['plan/brief.md', 'plan/deleted.md', 'screens/NewView.tsx'];
      const preview = await f.save(step, undefined, false, files);
      expect(preview.preview).toEqual(files);
      expect(preview.kinds).toMatchObject({
        'plan/brief.md': 'modify',
        'plan/deleted.md': 'delete',
        'screens/NewView.tsx': 'add',
      });
      const saved = await f.save(step, preview.fingerprint, false, files);
      expect(saved.files).toEqual(files);
      expect(saved.ok).toBe(true);
      expect(
        git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').split('\n'),
      ).toEqual(files);
      expect(git(f.root, 'show', ':app.ts')).toBe(index);
      expect(readFileSync(join(f.root, 'scratch/notes.md'), 'utf8')).toBe('keep notes');
      expect(readFileSync(join(f.root, 'app.ts'), 'utf8')).toBe('unstaged unrelated');
    },
  );
  it('invalidates selection changes but ignores unrelated content changes', async () => {
    const f = fixture();
    f.write('screens/NewView.tsx');
    f.write('design/theme.ts');
    const preview = await f.save('brand', undefined, false, ['design/theme.ts']);
    f.write('scratch/notes.md');
    const same = await f.save('brand', undefined, false, ['design/theme.ts']);
    expect(same.fingerprint).toBe(preview.fingerprint);
    const changed = await f.save('brand', preview.fingerprint, false, ['screens/NewView.tsx']);
    expect(changed.ok).toBe(false);
    expect(changed.fingerprint).not.toBe(preview.fingerprint);
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });
  it('names a safe refused file and retries the identical set, preserving partial staging', async () => {
    const f = fixture();
    f.write('plan/brief.md', 'staged version');
    git(f.root, 'add', 'plan/brief.md');
    f.write('plan/brief.md', 'reviewed version');
    const preview = await f.save('brand', undefined, false, ['plan/brief.md']);
    f.hook(
      '#!/bin/sh\nprintf "plan/brief.md: temporarily locked\\npassword=private-value\\n" >&2\nexit 1\n',
    );
    const refused = await f.save('brand', preview.fingerprint, false, preview.preview);
    expect(refused.refused?.file).toBe('plan/brief.md');
    expect(refused.refused?.reason).toContain('temporarily locked');
    expect(refused.refused?.reason).not.toContain('private-value');
    expect(refused.fingerprint).toBe(preview.fingerprint);
    expect(git(f.root, 'show', ':plan/brief.md')).toBe('staged version');
    expect(readFileSync(join(f.root, 'plan/brief.md'), 'utf8')).toBe('reviewed version');
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    f.hook('#!/bin/sh\nexit 0\n');
    expect((await f.save('brand', refused.fingerprint, false, refused.preview)).ok).toBe(true);
    expect(git(f.root, 'show', ':plan/brief.md')).toBe('staged version');
  });
  it('honestly reports a trusted hook which changes the saved paths', async () => {
    const f = fixture();
    f.write('design/theme.ts');
    f.write('scratch/notes.md', 'keep');
    const preview = await f.save('brand', undefined, false, ['design/theme.ts']);
    f.hook('#!/bin/sh\ngit add scratch/notes.md\n');
    const refused = await f.save('brand', preview.fingerprint, false, preview.preview);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain('"scratch/notes.md"');
    expect(refused.detail).toContain('a repository check changed these files');
    // HS2: main never moves to a tree the person did not review, and the real index stays.
    expect(refused).not.toHaveProperty('commit');
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    expect(git(f.root, 'write-tree')).toBe(git(f.root, 'rev-parse', 'HEAD^{tree}'));
    expect(readFileSync(join(f.root, 'scratch/notes.md'), 'utf8')).toBe('keep');
  });
  it("refuses a changed tree and never overwrites the person's own staging", async () => {
    const f = fixture();
    f.write('design/theme.ts');
    f.write('plan/brief.md', 'staged version');
    git(f.root, 'add', 'plan/brief.md');
    f.write('plan/brief.md', 'reviewed version');
    const files = ['design/theme.ts', 'plan/brief.md'];
    const preview = await f.save('brand', undefined, false, files);
    f.hook('#!/bin/sh\nprintf "formatted\\n" > design/theme.ts\ngit add design/theme.ts\n');
    const refused = await f.save('brand', preview.fingerprint, false, preview.preview);
    expect(refused.ok).toBe(false);
    expect(refused).not.toHaveProperty('commit');
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    // plan/brief.md was staged with other content than the reviewed one: it stays staged.
    expect(git(f.root, 'show', ':plan/brief.md')).toBe('staged version');
    expect(readFileSync(join(f.root, 'plan/brief.md'), 'utf8')).toBe('reviewed version');
  });
});
