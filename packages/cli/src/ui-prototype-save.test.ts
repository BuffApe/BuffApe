import { chmodSync, existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import type { Right } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import {
  approvedVersion,
  approveVersion,
  readVersions,
  recordVersion,
} from './commands/prototype/versions.ts';
import { prototypeArtifact } from './commands/ui/approval-artifact.ts';
import type { HostApproval } from './commands/ui/approval-authority.ts';
import { brandApprovalRoute } from './commands/ui/approve.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { ensureWorktree, openWorktree } from './commands/ui/chat/worktree.ts';
import { prototypeApproval } from './commands/ui/loop-approve.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { brandDesign } from './test/brand-fixture.ts';

const file = 'prototype/versions/C-001.json';
const request = { change: 'C-001', version: 1 };
const servers: Server[] = [];
const engines: ChatEngine[] = [];
async function fixture(level = 'guide', hook?: string) {
  const root = product(level);
  // A hook the product commits belongs to the snapshot's source commit, so it is no changed input.
  if (hook !== undefined) writeHook(root, hook);
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  const source = commit(root);
  put(
    root,
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: new Date().toISOString(),
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit(root);
  await recordVersion(root, 'C-001', 'First draft');
  return {
    root,
    before: readFileSync(join(root, file), 'utf8'),
    /** From here on a committed hook does its work (until then it lets the fixture's own commits through). */
    arm: () => put(root, '.git/armed', '1\n'),
  };
}
async function hosted(root: string) {
  const viewer = {
    name: 'Sender',
    email: 'sender@example.test',
    role: 'owner',
    rights: [] as Right[],
  };
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    signIn: async () => ({ viewer }),
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    routes: [brandApprovalRoute(root)],
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = () =>
    fetch(`http://127.0.0.1:${port}/api/approve`, {
      method: 'POST',
      headers: { origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ kind: 'prototype', ...request }),
    });
  return { viewer, call };
}
/** A hook the product commits (with the fixture's first commit): the Save refuses a hooks folder that differs from the last commit. */
function writeHook(root: string, text: string) {
  const inert = '#!/bin/sh\n[ -e .git/armed ] || exit 0\n';
  put(root, '.no-hooks/pre-commit', text.replace(/^#!\/bin\/sh\n/, inert));
  chmodSync(join(root, '.no-hooks/pre-commit'), 0o755);
}
afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.shutdown();
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  vi.unstubAllEnvs();
});
afterAll(clearProducts);

it('commits only the record as the person and starts a build with a valid approval', async () => {
  const { root } = await fixture();
  put(root, 'unrelated.txt', 'staged work\n');
  git(root, 'add', 'unrelated.txt');
  put(root, 'other.txt', 'unstaged work\n');
  const staged = git(root, 'diff', '--cached');
  const answer = await prototypeApproval(root, request);
  expect(answer.status).toBe(201);
  expect(JSON.parse(git(root, 'show', `main:${file}`))).toEqual(answer.body);
  expect(git(root, 'log', '-1', '--format=%an <%ae>|%cn <%ce>', 'main')).toBe(
    'Person <person@example.test>|Person <person@example.test>',
  );
  expect(git(root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'main')).toBe(file);
  expect(git(root, 'diff', '--cached')).toBe(staged);
  expect(readFileSync(join(root, 'other.txt'), 'utf8')).toBe('unstaged work\n');
  const tree = await ensureWorktree(root, 'C-001');
  expect(readFileSync(join(tree, file), 'utf8')).toBe(`${git(root, 'show', `main:${file}`)}\n`);
  expect(approvedVersion(tree, 'C-001')).toEqual(approvedVersion(root, 'C-001'));
});

it('refuses a failed commit with its reason and restores the record and staging byte for byte', async () => {
  const { root, before, arm } = await fixture(
    'guide',
    '#!/bin/sh\necho "FU25 commit refused" >&2\nexit 1\n',
  );
  arm();
  git(root, 'add', file);
  const staged = git(root, 'diff', '--cached');
  const head = git(root, 'rev-parse', 'main');
  const answer = await prototypeApproval(root, request);
  expect(answer.status).toBe(409);
  expect(answer.body).toMatchObject({ error: expect.stringContaining('FU25 commit refused') });
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
  expect(git(root, 'rev-parse', 'main')).toBe(head);
  expect(git(root, 'diff', '--cached')).toBe(staged);
});

it('refuses a hook-changed staged record before main moves', async () => {
  // The hook rewrites the staged record, so it is refused before committing.
  const { root, before, arm } = await fixture(
    'guide',
    ['#!/bin/sh', `printf '{"rewritten":true}' > ${file}`, `git add ${file}`, ''].join('\n'),
  );
  arm();
  const head = git(root, 'rev-parse', 'main');
  const answer = await prototypeApproval(root, request);
  expect(answer.status).toBe(409);
  expect(answer.body).toMatchObject({
    error: expect.stringContaining('a repository check changed these files'),
  });
  expect(git(root, 'rev-parse', 'main')).toBe(head);
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
});

it('refuses a hooks file that differs from the last commit before running any hook', async () => {
  const { root, before } = await fixture();
  const head = git(root, 'rev-parse', 'main');
  put(root, '.no-hooks/pre-commit', '#!/bin/sh\ntouch hook-ran\n');
  chmodSync(join(root, '.no-hooks/pre-commit'), 0o755);
  const answer = await prototypeApproval(root, request);
  expect(answer.status).toBe(409);
  expect(answer.body).toMatchObject({
    error: expect.stringContaining('differ from the last commit'),
  });
  expect(existsSync(join(root, 'hook-ran'))).toBe(false);
  expect(git(root, 'rev-parse', 'main')).toBe(head);
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
});

it.each([false, true])(
  'asks before making a worktree for an old unsaved approval (record on main: %s)',
  async (recorded) => {
    const { root } = await fixture();
    if (recorded) commit(root);
    approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
    git(root, 'add', file);
    const install = vi.fn();
    await expect(
      openWorktree(root, 'C-001', new AbortController().signal, { install }),
    ).rejects.toThrow('Approve the prototype again to save it.');
    expect(install).not.toHaveBeenCalled();
    expect(existsSync(join(root, '.ape/worktrees/C-001'))).toBe(false);
    expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('change/C-001');
    expect(git(root, 'branch', '--list', 'change/*')).toBe('');
  },
);

it('shows the actionable refusal in the coding chat without launching the agent', async () => {
  const { root } = await fixture();
  approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
  const start = vi.fn();
  const engine = new ChatEngine(root, {
    detect: async () => [{ id: 'claude', state: 'ready' }],
    start,
  });
  engines.push(engine);
  const chat = await engine.create({ work: 'coding', page: 'work', change: 'C-001' });
  expect(await engine.send(chat.id, 'Start the build')).toBe(true);
  expect(engine.get(chat.id)?.messages.at(-1)?.text).toBe(
    'Approve the prototype again to save it.',
  );
  expect(start).not.toHaveBeenCalled();
  expect(existsSync(join(root, '.ape/worktrees/C-001'))).toBe(false);
});

it('saves a held approval unchanged even after a newer snapshot is committed', async () => {
  const { root } = await fixture();
  approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
  const before = readFileSync(join(root, file), 'utf8');
  put(
    root,
    `prototype/snapshots/${git(root, 'rev-parse', 'HEAD')}/report.json`,
    JSON.stringify({
      commit: git(root, 'rev-parse', 'HEAD'),
      createdAt: new Date().toISOString(),
      dirty: false,
      design: 'newer-design',
      scenes: [{ key: 'new-home', screenshots: { light: 'new-home.png' } }],
      problems: [],
    }),
  );
  put(
    root,
    `prototype/snapshots/${git(root, 'rev-parse', 'HEAD')}/data.json`,
    '{"records":[],"relationships":[]}',
  );
  git(root, 'add', 'prototype/snapshots');
  git(root, 'commit', '-qm', 'newer snapshot only');
  expect((await prototypeApproval(root, request)).status).toBe(201);
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
  expect(git(root, 'show', `main:${file}`)).toBe(before.trim());
  expect(approvedVersion(await ensureWorktree(root, 'C-001'), 'C-001').version).toBe(1);
  expect((await prototypeApproval(root, request)).status).toBe(409);
});

it('never lets another signer or an agent save an old person-only approval', async () => {
  const { root } = await fixture();
  approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
  const before = readFileSync(join(root, file), 'utf8');
  const head = git(root, 'rev-parse', 'main');
  expect((await prototypeApproval(root, request, 'other@example.test')).status).toBe(409);
  expect(
    (await prototypeApproval(root, request, 'person@example.test', undefined, 'claude')).status,
  ).toBe(409);
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
  expect(git(root, 'rev-parse', 'main')).toBe(head);
  expect(
    (await prototypeApproval(root, request, 'person@example.test', undefined, '')).status,
  ).toBe(409);
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
  expect(git(root, 'rev-parse', 'main')).toBe(head);
  expect((await prototypeApproval(root, request)).status).toBe(201);
  expect(git(root, 'show', `main:${file}`)).toBe(before.trim());
});

it('refuses approval away from main without changing the record', async () => {
  const { root, before } = await fixture();
  git(root, 'checkout', '-qb', 'change/elsewhere');
  const answer = await prototypeApproval(root, request);
  expect(answer.status).toBe(409);
  expect(answer.body).toMatchObject({ error: expect.stringContaining('main') });
  expect(readFileSync(join(root, file), 'utf8')).toBe(before);
});

it('keeps the host sender as commit author and never borrows the local agent identity or another person’s rights', async () => {
  const { root } = await fixture();
  put(root, 'plan/approvals.md', '---\nprototype: {kind: one, of: [sender@example.test]}\n---\n');
  // Save policy alone: the version record remains pending approval.
  git(root, 'add', 'plan/approvals.md');
  git(root, 'commit', '-qm', 'person-only rule');
  git(root, 'config', 'user.name', 'Local Agent');
  git(root, 'config', 'user.email', 'agent@example.test');
  const { viewer, call } = await hosted(root);
  const head = git(root, 'rev-parse', 'main');
  expect((await call()).status).toBe(403);
  expect(git(root, 'rev-parse', 'main')).toBe(head);
  viewer.rights = ['approve:prototype'];
  const answer = await call();
  expect(answer.status).toBe(201);
  const saved = JSON.parse(git(root, 'show', `main:${file}`));
  expect(saved.approved.approval.signatures).toEqual([
    expect.objectContaining({ by: 'sender@example.test', role: 'owner' }),
  ]);
  expect(saved.approved.approval.signatures[0].agent).toBeUndefined();
  expect(git(root, 'log', '-1', '--format=%ae|%ce', 'main')).toBe(
    'sender@example.test|sender@example.test',
  );
  expect(git(root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'main')).toBe(file);
});

it.each([undefined, 'claude'])(
  'binds both Git identities despite inherited agent variables (%s)',
  async (agent) => {
    const { root } = await fixture();
    for (const key of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) vi.stubEnv(key, 'Inherited Agent');
    for (const key of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL'])
      vi.stubEnv(key, 'agent@example.test');
    const answer = await prototypeApproval(root, request, undefined, undefined, agent);
    expect(answer.status).toBe(201);
    expect(git(root, 'log', '-1', '--format=%an <%ae>|%cn <%ce>', 'main')).toBe(
      'Person <person@example.test>|Person <person@example.test>',
    );
    const saved = JSON.parse(git(root, 'show', `main:${file}`));
    expect(saved.approved.approval.signatures[0].by).toBe('person@example.test');
    expect(saved.approved.approval.signatures[0].agent).toBe(agent);
    expect(git(root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'main')).toBe(file);
  },
);

it.each([
  { registered: true, hosted: false },
  { registered: true, hosted: true },
  { registered: false, hosted: false },
  { registered: false, hosted: true },
])(
  'catches up as the sender (registered: $registered, hosted: $hosted)',
  async ({ registered, hosted }) => {
    const { root } = await fixture();
    const tree = await ensureWorktree(root, 'C-001');
    put(tree, 'feature.txt', 'existing feature\n');
    commit(tree);
    expect(() => approvedVersion(tree, 'C-001')).toThrow();
    if (!registered) git(root, 'worktree', 'remove', tree);
    approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
    expect((await prototypeApproval(root, request)).status).toBe(201);
    const main = git(root, 'rev-parse', 'main');
    for (const key of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) vi.stubEnv(key, 'Inherited Agent');
    for (const key of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL'])
      vi.stubEnv(key, 'agent@example.test');
    const person = hosted
      ? {
          identity: {
            viewer: {
              name: 'Hosted Sender',
              email: 'sender@example.test',
              role: 'owner',
              rights: 'all' as const,
            },
          },
          hosted: true,
        }
      : undefined;
    const f = fixtureEngine(root);
    engines.push(f.engine);
    const chat = await f.turn(
      { work: 'coding', page: 'work', change: 'C-001' },
      () => {
        expect(approvedVersion(tree, 'C-001')).toEqual(approvedVersion(root, 'C-001'));
        expect(readFileSync(join(tree, 'feature.txt'), 'utf8')).toBe('existing feature\n');
      },
      person,
    );
    expect(chat?.state).toBe('idle');
    expect(git(tree, 'show', '-s', '--format=%P', 'HEAD').split(' ')).toHaveLength(2);
    const identity = hosted
      ? 'Hosted Sender <sender@example.test>'
      : 'Person <person@example.test>';
    expect(git(tree, 'log', '-1', '--format=%an <%ae>|%cn <%ce>')).toBe(`${identity}|${identity}`);
    expect(git(root, 'rev-parse', 'main')).toBe(main);
    expect(git(tree, 'status', '--porcelain')).toBe('');
  },
);

it.each(['dirty', 'conflict', 'locked'])(
  'refuses to launch when approval catch-up is %s',
  async (reason) => {
    const { root } = await fixture();
    const tree = await ensureWorktree(root, 'C-001');
    if (reason === 'conflict') {
      put(tree, file, 'branch record\n');
      commit(tree);
    }
    const tip = git(tree, 'rev-parse', 'HEAD');
    approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
    expect((await prototypeApproval(root, request)).status).toBe(201);
    const main = git(root, 'rev-parse', 'main');
    if (reason === 'dirty') put(tree, 'unfinished.txt', 'keep me\n');
    if (reason === 'locked') put(root, '.git/ape-merge.lock', 'C-999');
    const start = vi.fn();
    const engine = new ChatEngine(root, {
      detect: async () => [{ id: 'claude', state: 'ready' }],
      start,
    });
    engines.push(engine);
    const chat = await engine.create({ work: 'coding', page: 'work', change: 'C-001' });
    expect(await engine.send(chat.id, 'Start the build')).toBe(true);
    expect(start).not.toHaveBeenCalled();
    expect(engine.get(chat.id)?.messages.at(-1)?.text).toBe(
      'Catch up this change with main in Work, then start the build again.',
    );
    expect(git(root, 'rev-parse', 'main')).toBe(main);
    expect(git(tree, 'rev-parse', 'HEAD')).toBe(tip);
    expect(git(tree, 'diff', '--name-only', '--diff-filter=U')).toBe('');
    if (reason === 'dirty')
      expect(readFileSync(join(tree, 'unfinished.txt'), 'utf8')).toBe('keep me\n');
  },
);

it.each(['release', 'money', 'rule'])(
  'keeps the %s door person-only and allows the original signer control',
  async (door) => {
    const { root } = await fixture('auto');
    if (door === 'rule') {
      put(
        root,
        'plan/approvals.md',
        '---\nprototype: {kind: one, of: [person@example.test]}\n---\n',
      );
      git(root, 'add', 'plan/approvals.md');
      git(root, 'commit', '-qm', 'person-only rule');
    }
    approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
    const before = readFileSync(join(root, file), 'utf8');
    const main = git(root, 'rev-parse', 'main');
    const f = fixtureEngine(root);
    engines.push(f.engine);
    const chat = await f.turn(
      { work: 'loop', page: door === 'rule' ? 'prototype' : door },
      () => {},
    );
    expect(chat?.messages.map((message) => message.text).join()).toContain('needs your OK');
    expect(git(root, 'rev-parse', 'main')).toBe(main);
    expect(git(root, 'ls-tree', '--name-only', 'main', '--', file)).toBe('');
    expect(readFileSync(join(root, file), 'utf8')).toBe(before);
    expect((await prototypeApproval(root, request)).status).toBe(201);
    expect(git(root, 'show', `main:${file}`)).toBe(before.trim());
    expect(
      JSON.parse(git(root, 'show', `main:${file}`)).approved.approval.signatures[0].agent,
    ).toBeUndefined();
  },
);

it('catches up and launches for a hosted sender whose host supplies an approval authority', async () => {
  const { root } = await fixture();
  const tree = await ensureWorktree(root, 'C-001');
  put(tree, 'feature.txt', 'existing feature\n');
  commit(tree);
  approveVersion(root, 'C-001', 1, 'person@example.test', new Date());
  expect((await prototypeApproval(root, request)).status).toBe(201);
  const approval = vi.fn<HostApproval>(async ({ artifact }) => {
    expect(artifact).toEqual(prototypeArtifact(root, 'C-001', 1));
    return { allowed: true, approval: readVersions(root, 'C-001').approved?.approval ?? null };
  });
  const person = {
    identity: {
      viewer: {
        name: 'Hosted Sender',
        email: 'sender@example.test',
        role: 'owner',
        rights: 'all' as const,
      },
    },
    hosted: true,
    approval,
  };
  const f = fixtureEngine(root);
  engines.push(f.engine);
  const chat = await f.turn(
    { work: 'coding', page: 'work', change: 'C-001' },
    () => {
      expect(approvedVersion(tree, 'C-001')).toEqual(approvedVersion(root, 'C-001'));
    },
    person,
  );
  expect(chat?.state).toBe('idle');
  expect(approval).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'check', viewer: person.identity.viewer }),
  );
});
