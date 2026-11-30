import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { dirname, join } from 'node:path';
import {
  mergePreviewSchema,
  studioStateSchema,
  workbenchApi,
  workFactsSchema,
} from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { lockPath } from './commands/change-merge.ts';
import { MCP_TOOLS } from './commands/mcp.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { mergeHeld, mergeHoldName, mergeHoldPath } from './commands/ui/merge-hold.ts';
import {
  createUiServer,
  listenLocal,
  Runner,
  Stack,
  studioRoutes,
  studioState,
} from './commands/ui/server.ts';
import { snapshotFiles } from './commands/ui/snapshot-evidence.ts';
import { takeSnapshotLock } from './commands/ui/snapshot-lock.ts';
import { listWorktrees } from './commands/ui/worktrees.ts';
import { automaticMerge, clearProducts, commit, put } from './test/autopilot-fixture.ts';
import { mergeFixture } from './test/merge-authority-fixture.ts';

// Real Git repositories and merges: the default 5 s is too short on a busy computer.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((done) => server.close(() => done()))),
  );
});
afterAll(clearProducts);

const previewPath = `${workbenchApi.mergePreview}/C-001`;
const getGit = (cwd: string, ...args: string[]) => hostGitSync(cwd, args);
const planFile = 'plan/changes/C-001-notes.md';
const changePlan = (commands: string[], body = 'Notes.') =>
  `---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: ${JSON.stringify(commands)}\n---\n${body}\n`;

async function studio(root: string, hosted: boolean) {
  const options = {
    product: 'Fixture',
    script: async () => '',
    runner: new Runner(root),
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    ...(hosted
      ? {
          signIn: async ({ headers }) => {
            const name = headers.authorization;
            if (!name || name === 'mcp') return null;
            const rights =
              name === 'owner' || name === 'turn'
                ? ['settings' as const]
                : name === 'viewer'
                  ? ['read:runs' as const]
                  : [];
            return { viewer: { name, role: name, rights, own: name === 'owner' } };
          },
        }
      : { token: 'person-token' }),
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  return async (
    path: string,
    name: string,
    body?: unknown,
    origin = url,
    token = 'person-token',
  ) => {
    const response = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: name,
        origin,
        'content-type': 'application/json',
        'x-ape-token': token,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
}

it.each(['clean', 'conflict'] as const)(
  'previews a real %s branch without writing or disclosing file names',
  async (merge) => {
    const f = mergeFixture('private-file-name.txt');
    put(f.root, merge === 'clean' ? 'main-only.txt' : 'private-file-name.txt', 'from main\n');
    commit(f.root);
    for (let n = 0; n < 180; n++) put(f.tree, `many/file-${n}.txt`, `${n}\n`);
    put(
      f.tree,
      'plan/changes/C-001-notes.md',
      '---\nid: C-001\ntitle: Notes\ntype: feature\nmilestone: First\ntouches: {}\ndoneWhen: [node test, branch-only-command, ape prototype snapshot]\n---\nNotes.\n',
    );
    commit(f.tree);
    const call = await studio(f.root, true);
    const lock = await lockPath(f.root);
    writeFileSync(lock, 'C-002');
    const facts = () => [
      getGit(f.root, 'status', '--porcelain=v1'),
      getGit(f.tree, 'status', '--porcelain=v1'),
      getGit(f.root, 'show-ref'),
      getGit(f.root, 'count-objects', '-v'),
      getGit(f.root, 'worktree', 'list', '--porcelain'),
    ];
    const unseen = facts();
    expect((await call(previewPath, 'viewer')).body).toMatchObject({ merge: 'unknown' });
    expect(facts()).toEqual(unseen);
    const work = await listWorktrees(f.root);
    expect(work[0]).toMatchObject({ merge, behind: 1 });
    const before = facts();
    const response = await call(previewPath, 'viewer');
    expect(response.status).toBe(200);
    expect(mergePreviewSchema.parse(response.body)).toEqual({
      change: 'C-001',
      merge,
      behind: 1,
      filesChanged: 182,
      held: false,
      busy: true,
      checks: { before: { commands: ['node test'], more: 1 }, after: { commands: [], more: 1 } },
    });
    expect(JSON.stringify(response.body)).not.toMatch(
      /private-file-name|file-179|branch-only-command/,
    );
    expect(facts()).toEqual(before);
    put(f.root, 'another.txt', 'another commit\n');
    commit(f.root);
    const newer = await call(previewPath, 'viewer');
    expect(newer.body).toMatchObject({ merge: 'unknown', behind: 2 });
  },
);

it('restricts the hold to the studio person and keeps old state clients compatible across restart', async () => {
  const f = mergeFixture();
  const call = await studio(f.root, true);
  const file = mergeHoldPath(f.root);
  assert(file);
  expect((await call(previewPath, 'no-read')).status).toBe(403);
  expect((await call(previewPath, 'owner')).status).toBe(200);
  expect((await call(`${workbenchApi.mergePreview}/C-001%2Fbad`, 'viewer')).status).toBe(400);
  expect((await call(workbenchApi.mergeHold, 'viewer', { held: true })).status).toBe(403);
  expect((await call(workbenchApi.mergeHold, 'turn', { held: true })).status).toBe(403);
  expect((await call(workbenchApi.mergeHold, 'mcp', { held: true })).status).toBe(401);
  expect(MCP_TOOLS).not.toContain('merge_hold');
  expect(
    (await call(workbenchApi.mergeHold, 'owner', { held: true }, 'https://other.test')).status,
  ).toBe(403);
  expect(
    (await call(workbenchApi.mergeHold, 'owner', { held: true, caller: 'agent' })).status,
  ).toBe(400);
  expect(existsSync(file)).toBe(false);
  expect(await call(workbenchApi.mergeHold, 'owner', { held: true })).toEqual({
    status: 200,
    body: { held: true },
  });
  const firstServer = servers.pop();
  assert(firstServer);
  await new Promise<void>((done) => firstServer.close(() => done()));
  const restored = await studio(f.root, false);
  const status = await restored('/api/studio', 'owner');
  expect(studioStateSchema.parse(status.body).work?.autopilotMergeHeld).toBe(true);
  const legacy = studioStateSchema.extend({
    work: workFactsSchema.omit({ autopilotMergeHeld: true }).optional(),
  });
  expect(legacy.parse(status.body).work).not.toHaveProperty('autopilotMergeHeld');
  expect((await restored(previewPath, 'owner')).body).toMatchObject({ held: true, busy: false });
  expect(
    (await restored(workbenchApi.mergeHold, 'agent', { held: false }, undefined, 'not-a-token'))
      .status,
  ).toBe(403);
  expect(mergeHeld(file)).toBe(true);
  expect(await restored(workbenchApi.mergeHold, 'owner', { held: false })).toEqual({
    status: 200,
    body: { held: false },
  });
  expect(mergeHeld(file)).toBe(false);
});

it('toggles the hold with a dirty main checkout and an active Snapshot lock', async () => {
  const f = mergeFixture();
  const call = await studio(f.root, true);
  const unsaved = join(f.root, 'unsaved.txt');
  writeFileSync(unsaved, 'unsaved work\n');
  const facts = () =>
    [f.root, f.tree].map((folder) => [
      getGit(folder, 'status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching'),
      getGit(folder, 'log', '--all', '--format=%H %P'),
    ]);
  const lock = snapshotFiles(f.root).lock;
  const own = async () => ({ pid: process.pid, started: 'fixture-start' });
  const snapshot = await takeSnapshotLock(lock, { own, read: own });
  try {
    const before = facts();
    const file = join(dirname(lock), mergeHoldName);
    expect(await call(workbenchApi.mergeHold, 'owner', { held: true })).toEqual({
      status: 200,
      body: { held: true },
    });
    expect(readFileSync(file, 'utf8')).toBe('on\n');
    expect(facts()).toEqual(before);
    expect(await automaticMerge(f.root, 'C-001', f.person(), () => true, f.tools)).toMatchObject({
      ok: false,
      code: 'autopilot_merge_held',
    });
    expect(f.check).not.toHaveBeenCalled();
    expect(await call(workbenchApi.mergeHold, 'owner', { held: false })).toEqual({
      status: 200,
      body: { held: false },
    });
    expect(readFileSync(file, 'utf8')).toBe('off\n');
    expect(existsSync(lock)).toBe(true);
    expect(facts()).toEqual(before);
    expect(readFileSync(unsaved, 'utf8')).toBe('unsaved work\n');
  } finally {
    snapshot.release();
  }
});

it('reads only the selected plan and returns 20 of its 21 visible commands', async () => {
  const f = mergeFixture();
  const commands = Array.from({ length: 21 }, (_, i) => `pnpm test --case ${i + 1}`);
  put(f.root, planFile, changePlan(commands));
  commit(f.root);
  put(f.tree, planFile, changePlan(commands));
  commit(f.tree);
  // An unrelated .md entry cannot be opened as a file and must not affect this preview.
  mkdirSync(join(f.root, 'plan/changes/C-002-unrelated.md'));
  const call = await studio(f.root, true);
  const response = await call(previewPath, 'viewer');
  expect(response.status).toBe(200);
  expect(response.body.checks.before).toEqual({ commands: commands.slice(0, 20), more: 1 });
});

it.each(['public plan', 'branch plan', 'merge record'] as const)(
  'keeps the preview counts when the %s is too large',
  async (source) => {
    const f = mergeFixture();
    const file = mergeHoldPath(f.root);
    assert(file);
    if (source === 'merge record') {
      const key = createHash('sha256').update('').digest('hex');
      put(dirname(file), `ape-autopilot/${key}.json`, `[]${' '.repeat(600 * 1024)}`);
    } else {
      const root = source === 'public plan' ? f.root : f.tree;
      put(root, planFile, changePlan(['node test'], 'x'.repeat(65 * 1024)));
      commit(root);
    }
    const call = await studio(f.root, true);
    const response = await call(previewPath, 'viewer');
    expect(response.status).toBe(200);
    const preview = mergePreviewSchema.parse(response.body);
    expect(preview).toMatchObject({
      filesChanged: source === 'branch plan' ? 2 : 1,
      behind: source === 'public plan' ? 1 : 0,
      limited: true,
    });
    if (source === 'merge record') expect(preview.checks?.before.commands).toEqual(['node test']);
    else expect(preview.checks).toBeNull();
  },
);
