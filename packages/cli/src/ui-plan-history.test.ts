import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { planFactsSchema } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { readChanges } from './commands/change-file.ts';
import * as git from './commands/safe-git.ts';
import { changeStates, readPlan } from './commands/ui/plan-files.ts';
import { listWorktrees } from './commands/ui/worktrees.ts';

const folders: string[] = [];
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const run = (root: string, ...args: string[]) => git.hostGitSync(root, args).trim();

afterEach(() => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function commit(root: string, message: string) {
  git.hostGitSync(
    root,
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--allow-empty',
      '--quiet',
      '--file=-',
    ],
    { input: message },
  );
  return run(root, 'rev-parse', 'HEAD');
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-plan-history-'));
  folders.push(root);
  run(root, 'init', '--quiet', '-b', 'main');
  mkdirSync(join(root, 'plan/changes'), { recursive: true });
  return root;
}

function change(root: string, id: string, doneIn?: string) {
  writeFileSync(
    join(root, `plan/changes/${id}-x.md`),
    `---\nid: ${id}\ntitle: Find notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm verify]\n${doneIn ? `doneIn: '${doneIn}'\n` : ''}---\nFind notes.\n`,
  );
}

it('reads a merged trailer after its branch has been deleted', async () => {
  const root = fixture();
  change(root, 'C-001');
  commit(root, 'start');
  run(root, 'switch', '-c', 'change/C-001-x');
  commit(root, 'build notes\n\nChange: C-001\nTask: add search');
  run(root, 'switch', 'main');
  run(
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'merge',
    '--no-ff',
    '-m',
    'merge notes',
    'change/C-001-x',
  );
  run(root, 'branch', '-d', 'change/C-001-x');

  expect(planFactsSchema.parse(await readPlan(root)).changes).toEqual([
    expect.objectContaining({ id: 'C-001', state: 'merged' }),
  ]);
});

it('recognizes each exact trailer on a commit saved directly on main', async () => {
  const root = fixture();
  for (const id of ['C-011', 'C-012']) change(root, id);
  commit(root, 'save design\n\nChange: C-011\nTask: save design\nChange: C-012');

  expect((await readPlan(root)).changes.map(({ id, state }) => [id, state])).toEqual([
    ['C-011', 'merged'],
    ['C-012', 'merged'],
  ]);
});

it('identifies direct trailer and doneIn evidence on main, and preserves ambiguous or real merges', async () => {
  const root = fixture();
  const direct = commit(root, 'save on main\n\nChange: C-001');
  change(root, 'C-001');
  change(root, 'C-002', direct);
  expect(
    (await readPlan(root)).changes.map(({ id, completedOnMain }) => [id, completedOnMain]),
  ).toEqual([
    ['C-001', true],
    ['C-002', true],
  ]);

  run(root, 'switch', '-qc', 'change/C-001-x');
  commit(root, 'finish on the branch');
  run(root, 'switch', '-q', 'main');
  run(
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'merge',
    '--no-ff',
    '-m',
    'finish work',
    'change/C-001-x',
  );
  for (const deleted of [false, true]) {
    if (deleted) run(root, 'branch', '-d', 'change/C-001-x');
    const plan = await readPlan(root);
    expect(plan.changes.map(({ state, completedOnMain }) => [state, completedOnMain])).toEqual([
      ['merged', undefined],
      ['merged', undefined],
    ]);
  }
});

it.each([
  ['a line in the body', 'describe notes\n\nChange: C-012\nThis is an example.\n\nTask: planning'],
  ['a longer id', 'save changes\n\nChange: C-0123'],
  ['a comma inside a value', 'save changes\n\nChange: C-012,C-013'],
  ['a continuation inside a value', 'save changes\n\nChange: C-012\n continued'],
])('ignores %s when looking for a trailer', async (_name, message) => {
  const root = fixture();
  change(root, 'C-012');
  commit(root, message);
  expect((await readPlan(root)).changes[0]?.state).toBe('planned');
});

it.each(['change: C-012', 'Change : C-012', 'Change:\tC-012', 'Change:  C-012'])(
  'requires the exact spelling and spacing in %j',
  async (line) => {
    const root = fixture();
    change(root, 'C-012');
    change(root, 'C-099');
    commit(root, `save changes\n\n${line}\nChange: C-099`);
    expect((await readPlan(root)).changes.map(({ state }) => state)).toEqual(['planned', 'merged']);
  },
);

it('recognizes full and short doneIn commits only when they are on main', async () => {
  const root = fixture();
  const main = commit(root, 'finish older work');
  run(root, 'switch', '-c', 'unmerged');
  const other = commit(root, 'finish elsewhere\n\nChange: C-005');
  run(root, 'switch', 'main');
  const short = run(root, 'rev-parse', '--short=7', main).toUpperCase();
  change(root, 'C-001', main);
  change(root, 'C-002', short);
  change(root, 'C-003', other);
  change(root, 'C-004', '0'.repeat(40));
  change(root, 'C-005', other.slice(0, 7));
  expect((await readPlan(root)).changes.map(({ state }) => state)).toEqual([
    'merged',
    'merged',
    'planned',
    'planned',
    'planned',
  ]);
});

it('uses the exact local main, even with a tag named main', async () => {
  const root = fixture();
  commit(root, 'start');
  change(root, 'C-001');
  run(root, 'switch', '-c', 'work');
  commit(root, 'off-main work\n\nChange: C-001');
  run(root, 'tag', 'main');
  expect((await readPlan(root)).changes[0]?.state).toBe('planned');
});

it('reads trailers and ancestry once each for 150 changes', async () => {
  const root = fixture();
  const sha = commit(root, 'saved on main\n\nChange: C-001');
  for (let n = 1; n <= 150; n++)
    change(root, `C-${String(n).padStart(3, '0')}`, n === 1 ? undefined : sha);
  const call = vi.spyOn(git, 'hostGit');
  const facts = await changeStates(root, (await readChanges(root)).changes);
  expect(facts).toHaveLength(150);
  expect(facts.every(({ state }) => state === 'merged')).toBe(true);
  expect(call.mock.calls.map(([, [command]]) => command).sort()).toEqual([
    'for-each-ref',
    'log',
    'rev-list',
    'rev-parse',
    'rev-parse',
    'show-ref',
  ]);
  expect(
    call.mock.calls.filter(([, args]) => args.includes('--is-shallow-repository')),
  ).toHaveLength(1);
});

it('keeps evidence in a shallow clone and skips inference from its surviving branch tips', async () => {
  const root = fixture();
  const oldMain = commit(root, 'start');
  run(root, 'switch', '-c', 'side');
  commit(root, 'side work');
  run(root, 'switch', 'main');
  commit(root, 'middle');
  commit(root, 'finish work\n\nChange: C-002');
  run(
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'merge',
    '--no-ff',
    '-m',
    'merge side',
    'side',
  );
  const shallow = join(root, 'shallow');
  // Test setup with plain git: the studio's git allows no transport (GIT_ALLOW_PROTOCOL=none).
  execFileSync('git', ['clone', '--quiet', '--depth=3', pathToFileURL(root).href, shallow]);
  mkdirSync(join(shallow, 'plan/changes'), { recursive: true });
  change(shallow, 'C-001');
  change(shallow, 'C-002');
  change(shallow, 'C-003', oldMain.slice(0, 12));
  run(
    shallow,
    'worktree',
    'add',
    '--quiet',
    '-b',
    'change/C-001-x',
    join(root, 'preview'),
    oldMain,
  );
  expect(run(shallow, 'rev-list', '--first-parent', 'HEAD')).not.toContain(oldMain);
  expect((await readPlan(shallow)).changes.map(({ state }) => state)).toEqual([
    'started',
    'merged',
    'merged',
  ]);
  expect((await listWorktrees(shallow))[0]?.merge).toBe('clean');
});

it('keeps the trailer and ancestry reads small across 53,000 commits', async () => {
  const root = fixture();
  const count = 53_000;
  const input = Array.from({ length: count }, (_, at) => {
    const message =
      at === 0
        ? 'old\n\nChange: C-001\n'
        : at === count - 1
          ? 'new\n\nChange: C-002\n'
          : 'ordinary\n';
    return `commit refs/heads/main\nmark :${at + 1}\ncommitter Test <test@example.test> ${1700000000 + at} +0000\ndata ${Buffer.byteLength(message)}\n${message}${at ? `from :${at}\n` : ''}\n`;
  }).join('');
  git.hostGitSync(root, ['fast-import', '--quiet'], { input });
  const old = run(root, 'rev-list', '--max-parents=0', 'HEAD');
  change(root, 'C-001');
  change(root, 'C-002');
  change(root, 'C-003', old);
  change(root, 'C-004');
  run(root, 'branch', 'change/C-004-x', old);
  const call = vi.spyOn(git, 'hostGit');
  const facts = await changeStates(root, (await readChanges(root)).changes);
  expect(facts.map(({ state }) => state)).toEqual(['merged', 'merged', 'merged', 'started']);
  const log = call.mock.calls.findIndex(([, [command]]) => command === 'log');
  const ancestry = call.mock.calls.findIndex(([, [command]]) => command === 'rev-list');
  // The two records carry only the abbreviated commit and the trailer, even on large histories.
  expect(await call.mock.results[log]?.value).toMatch(
    /^[0-9a-f]{7,40}\nChange: C-002\n\0[0-9a-f]{7,40}\nChange: C-001\n\0$/,
  );
  expect(Buffer.byteLength(await call.mock.results[ancestry]?.value)).toBeLessThan(1024 * 1024);
});

it('discards even complete trailer evidence before an oversized record', async () => {
  const root = fixture();
  const sha = commit(root, 'older work\n\nChange: C-001');
  change(root, 'C-001');
  change(root, 'C-002', sha);
  change(root, 'C-003');
  commit(root, `oversized\n\nChange: ${'x'.repeat(git.HOST_GIT_MAX_BUFFER)}\nChange: C-003`);
  change(root, 'C-004');
  commit(root, 'newer work\n\nChange: C-004');
  const call = vi.spyOn(git, 'hostGit');
  const facts = await changeStates(root, (await readChanges(root)).changes);
  const at = call.mock.calls.findIndex(([, [command]]) => command === 'log');
  await expect(call.mock.results[at]?.value).rejects.toMatchObject({
    code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
  });
  const prefix = await call.mock.results[at]?.value.catch(
    (error: { stdout?: string }) => error.stdout,
  );
  expect(prefix).toMatch(/^[0-9a-f]{7,40}\nChange: C-004\n\0/);
  expect(facts.map(({ state }) => state)).toEqual(['planned', 'planned', 'planned', 'planned']);
});
