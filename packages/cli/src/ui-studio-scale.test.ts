import cp, { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StudioState } from '@buffcore/contracts/workbench';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { UiRequest } from './commands/ui/routes.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { warmGitSafety } from './test/git-warm.ts';
import { brief, commit, git, put, roadmap } from './test/milestone-fixture.ts';

// Real Git, 25 linked worktrees, 74 chats: its own timeouts (the default gate allows 5 s a test).
vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });

const MERGED = 12;
const OPEN = 3;
const CHATS = 74;
const calls: { sync: boolean; args: string }[] = [];
const restore: (() => void)[] = [];

type Spawner = { spawn: (...args: never[]) => unknown };
const patched = cp as unknown as Record<string, unknown>;

/** Count every process the studio starts, the way the diagnosis measured. */
function watchSpawns() {
  const proto = cp.ChildProcess.prototype as unknown as Spawner;
  const spawn = proto.spawn;
  proto.spawn = function (this: unknown, options: { file: string; args?: string[] }) {
    calls.push({ sync: false, args: `${options.file} ${(options.args ?? []).join(' ')}` });
    return (spawn as (...args: unknown[]) => unknown).apply(this, [options]);
  } as Spawner['spawn'];
  restore.push(() => {
    proto.spawn = spawn;
  });
  for (const name of ['spawnSync', 'execFileSync', 'execSync']) {
    const original = patched[name] as (...args: unknown[]) => unknown;
    patched[name] = (...args: unknown[]) => {
      const list = Array.isArray(args[1]) ? args[1].join(' ') : '';
      calls.push({ sync: true, args: `${name} ${String(args[0])} ${list}` });
      return original(...args);
    };
    restore.push(() => {
      patched[name] = original;
    });
  }
  syncBuiltinESMExports();
}

let root = '';
const options = () => ({
  product: 'Fixture',
  stack: new Stack(root, { app: '', admin: '', api: '' }),
  runner: { all: () => ({}) } as never,
  plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
});

beforeAll(() => {
  // git-safety's one-time probes run before the count: the product makes them once per process.
  warmGitSafety();
  root = mkdtempSync(join(tmpdir(), 'buffcore-hot93-'));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.name', 'F');
  git(root, 'config', 'user.email', 'f@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  put(root, '.gitignore', '.ape/\n');
  const ids = Array.from(
    { length: MERGED + OPEN },
    (_, i) => `C-${String(i + 1).padStart(3, '0')}`,
  );
  for (const id of ids) put(root, `plan/changes/${id}-notes.md`, brief(id, 'M-001'));
  // More change files and snapshot folders than the worktree count suggests: a real product's.
  for (let n = 0; n < 100; n++)
    put(root, `plan/changes/C-${300 + n}-more.md`, brief(`C-${300 + n}`));
  for (let n = 0; n < 45; n++) put(root, `prototype/snapshots/${n}/report.json`, '{}\n');
  roadmap(root, ids);
  commit(root);
  // One commit per merged change, a worktree on each branch, and one octopus merge of them all.
  const tip = git(root, 'rev-parse', 'HEAD');
  const tree = git(root, 'rev-parse', 'HEAD^{tree}');
  for (const [at, id] of ids.entries()) {
    const branch = `change/${id}-notes`;
    const sha = at < MERGED ? git(root, 'commit-tree', tree, '-p', tip, '-m', `work ${id}`) : tip;
    git(root, 'branch', branch, sha);
    git(root, 'worktree', 'add', '-q', join(root, '.ape', 'changes', id), branch);
  }
  const merged = ids.slice(0, MERGED).map((id) => `change/${id}-notes`);
  git(root, 'merge', '--no-ff', '-q', '-m', 'merge all', ...merged);
  const refs = Array.from(
    { length: 37 },
    (_, n) => `create refs/heads/spare/${n} ${tip}
`,
  );
  execFileSync('git', ['update-ref', '--stdin'], { cwd: root, input: refs.join('') });
  // Chats of about two megabytes each.
  const text = 'The agent read src/app/index.ts and ran `pnpm test`. '.repeat(100);
  for (let n = 0; n < CHATS; n++) {
    const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const messages = Array.from({ length: 100 }, (_, i) => ({
      from: i % 2 ? 'agent' : 'you',
      text: `${i} ${text}`,
      at: '2026-11-03T12:00:00.000Z',
    }));
    mkdirSync(join(root, '.ape', 'chats', id), { recursive: true });
    const chat = { id, title: `Chat ${n}`, work: 'coding', page: '', agent: 'claude' };
    writeFileSync(
      join(root, '.ape', 'chats', id, 'chat.json'),
      JSON.stringify({ ...chat, state: 'idle', messages }),
    );
  }
});

afterAll(() => {
  for (const undo of restore.splice(0)) undo();
  syncBuiltinESMExports();
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

// The local person reads everything (`own`).
const request = {
  req: {},
  params: {},
  body: async () => ({}),
  identity: { viewer: { own: true, rights: 'all' } },
} as unknown as UiRequest;

describe('GET /api/studio at scale', () => {
  it('answers from cached facts: one refresh, no spawn on the request, no status for merged trees', async () => {
    watchSpawns();
    const state = studioState(root, options(), async () => [], undefined, true);
    const routes = studioRoutes(root, state, true);
    const route = routes.find((entry) => entry.path === '/api/studio' && entry.method === 'GET');
    const get = async () => (await route?.handle(request))?.body as StudioState;
    calls.length = 0;
    // A burst on a cold cache joins one refresh.
    const burst = await Promise.all(Array.from({ length: 10 }, get));
    let seen = burst[0];
    for (let wait = 0; !(seen?.work && seen.chats) && wait < 900; wait++) {
      await new Promise((done) => setTimeout(done, 100));
      seen = await get();
    }
    expect(seen?.work?.worktrees).toHaveLength(MERGED + OPEN);
    expect(seen?.chats).toHaveLength(CHATS);
    expect(seen?.work?.worktrees.filter((tree) => tree.merge === 'merged')).toHaveLength(MERGED);
    const listings = calls.filter((call) => /worktree list --porcelain -z/.test(call.args));
    expect(listings.length).toBeLessThan(10);
    expect(calls.filter((call) => call.sync)).toEqual([]);
    const statuses = () => calls.filter((call) => /\bstatus --porcelain/.test(call.args)).length;
    expect(statuses()).toBe(MERGED + OPEN);

    // Within the TTL a burst of requests starts no process at all.
    calls.length = 0;
    await Promise.all(Array.from({ length: 10 }, get));
    expect(calls).toEqual([]);

    // After the TTL the answer is still the last read at once; the one refresh a request starts reads the
    // open worktrees again, and the merged, clean ones are settled: no status for them.
    calls.length = 0;
    let after = await get();
    // The refresh interval is twice the last refresh's own time: ask until one starts.
    for (let wait = 0; !calls.length && wait < 900; wait++) {
      await new Promise((done) => setTimeout(done, 100));
      after = await get();
    }
    expect(after?.work?.worktrees).toHaveLength(MERGED + OPEN);
    for (let quiet = 0, seen = -1; quiet < 3; ) {
      await new Promise((done) => setTimeout(done, 1000));
      quiet = calls.length === seen ? quiet + 1 : 0;
      seen = calls.length;
    }
    expect(calls.filter((call) => call.sync)).toEqual([]);
    expect(statuses()).toBe(OPEN);
    // One refresh: the worktree listing is read by its three readers (work, levels, release) once each.
    const lists = calls.filter((call) => /worktree list --porcelain -z/.test(call.args));
    expect(lists.length).toBeLessThanOrEqual(3);
  });

  it('derives the entry of an automatic merge from the record without a process the request waits on', async () => {
    const state = studioState(root, options(), async () => [], undefined, true);
    const route = studioRoutes(root, state, true).find(
      (entry) => entry.path === '/api/studio' && entry.method === 'GET',
    );
    const get = async () => (await route?.handle(request))?.body as StudioState;
    for (let wait = 0; !(await get()).work && wait < 900; wait++)
      await new Promise((done) => setTimeout(done, 100));
    // The host's merge of a change, as the record keeps it (main holds the head already).
    const open = `C-${String(MERGED + 1).padStart(3, '0')}`;
    const main = git(root, 'rev-parse', 'main');
    const head = git(root, 'rev-parse', `change/${open}-notes`);
    const common = git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    mkdirSync(join(common, 'ape-autopilot'), { recursive: true });
    const record = {
      choices: [],
      pending: [
        {
          change: open,
          head,
          askedAt: '2026-11-25T10:00:00.000Z',
          revision: 'r1',
          main,
          automatic: true,
          published: true,
        },
      ],
      outcomes: [],
      local: [],
    };
    writeFileSync(
      join(common, 'ape-autopilot', `${createHash('sha256').update('').digest('hex')}.json`),
      JSON.stringify(record),
    );
    calls.length = 0;
    let merges = (await get()).work?.merges;
    for (let wait = 0; !merges?.length && wait < 900; wait++) {
      await new Promise((done) => setTimeout(done, 100));
      merges = (await get()).work?.merges;
    }
    expect(merges?.map((entry) => entry.change)).toEqual([open]);
    // The hold's place and the record's place are read without blocking the event loop.
    expect(calls.filter((call) => call.sync)).toEqual([]);
  });
});
