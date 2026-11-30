import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  addChangeCommand,
  changeResult,
  type ManifestView,
  resolveTouches,
} from './commands/change.ts';
import { readChange } from './commands/change-file.ts';
import { printJson } from './commands/json.ts';

// `ape change` itself reads the product at `at.root` and the manifest `at.manifest`.
const at = vi.hoisted(() => ({ root: '', manifest: null as unknown }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => at.root,
}));
vi.mock('./commands/inventory.ts', () => ({ loadInventory: async () => at.manifest }));

const root = mkdtempSync(join(tmpdir(), 'buffcore-change-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const header = (fields: string) => `---\n${fields}\n---\n\n## Goal\n\nCustomers read texts.\n`;
const C001 = header(`id: C-001
title: SMS inbox
milestone: Customers can text the shop
type: feature
touches:
  modules: [tasks, sms]
  screens: [/tasks, Messages, /inbox]
  tables: [tasks_task, sms_message]
doneWhen:
  - node -e "process.exit(0)"`);

const manifest: ManifestView = {
  modules: [
    { key: 'tasks', file: 'apps/api/src/modules/tasks/manifest.ts', tables: ['tasks_task'] },
  ],
  screens: {
    app: [{ route: '/tasks', file: 'apps/app/src/app/tasks.tsx' }],
    admin: [{ path: '/messages', screen: 'Messages', file: 'apps/admin/src/messages.tsx' }],
  },
  services: { processes: [{ name: 'api' }, { name: 'worker' }] },
};
const load = async () => manifest;
/** A hosting change: a new container beside the worker. */
const C003 = header(`id: C-003
title: Speech service
milestone: Customers can call the shop
type: hosting
touches:
  services: [worker, speech]
doneWhen:
  - pnpm verify`);

function plan(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, 'p-'));
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  mkdirSync(join(dir, 'plan', 'changes'), { recursive: true });
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(dir, 'plan', 'changes', name), text);
  return dir;
}

describe('a change file', () => {
  it('reads its header, its branch and its words', () => {
    const c = readChange('C-001-sms-inbox.md', C001);
    expect(c).toMatchObject({
      id: 'C-001',
      type: 'feature',
      dependsOn: [],
      file: 'plan/changes/C-001-sms-inbox.md',
      branch: 'change/C-001-sms-inbox',
      body: '## Goal\n\nCustomers read texts.',
    });
  });

  it('is reported with the file and the field when malformed', () => {
    const field = (name: string, text: string) => {
      const read = readChange(name, text);
      return 'field' in read ? `${read.file}: ${read.field}` : 'read';
    };
    expect(field('sms.md', C001)).toBe('plan/changes/sms.md: (file name)');
    expect(field('C-001-x.md', 'no header')).toBe('plan/changes/C-001-x.md: (header)');
    expect(field('C-001-x.md', header('id: [C-001'))).toBe('plan/changes/C-001-x.md: (header)');
    expect(field('C-001-x.md', C001.replace('type: feature', 'type: chore'))).toMatch(/: type$/);
    expect(field('C-001-x.md', C001.replace('  tables', '  rows'))).toMatch(/: touches$/);
    expect(field('C-001-x.md', C001.replace(/doneWhen:[\s\S]*?---/, '---'))).toMatch(/doneWhen$/);
    expect(field('C-002-x.md', C001)).toMatch(/: id$/);
  });

  it.each(['AbC1234', '1234567', 'a'.repeat(40)])(
    'reads doneIn %s via ape change',
    async (doneIn) => {
      const text = C001.replace('doneWhen:', `doneIn: '${doneIn}'\ndoneWhen:`);
      const dir = plan({ 'C-001-sms-inbox.md': text });
      expect(readChange('C-001-sms-inbox.md', text)).toMatchObject({ doneIn });
      expect(await changeResult(undefined, {}, load, dir)).toMatchObject({
        ok: true,
        problems: [],
      });
    },
  );

  it.each(['abc123', 'a'.repeat(41), 'abc123g', 'refs/heads/main'])(
    'rejects doneIn %s',
    (doneIn) => {
      const text = C001.replace('doneWhen:', `doneIn: '${doneIn}'\ndoneWhen:`);
      expect(readChange('C-001-sms-inbox.md', text)).toMatchObject({ field: 'doneIn' });
    },
  );
});

describe('a change with no screens', () => {
  const backend = C003.replace('touches:\n  services: [worker, speech]', 'touches: {}');
  const declare = (text: string, line: string) => text.replace('doneWhen', `${line}\ndoneWhen`);
  it('reads noScreens: true and leaves it absent when the header says nothing', () => {
    expect(readChange('C-003-x.md', declare(backend, 'noScreens: true'))).toMatchObject({
      noScreens: true,
    });
    expect(readChange('C-003-x.md', backend)).not.toHaveProperty('noScreens');
  });
  it.each([
    'noScreens: false',
    'noScreens: yes please',
    'noScreens: [true]',
    'noScreens: True',
    'noScreens: TRUE',
  ])('refuses %s in its field', (line) => {
    const read = readChange('C-003-x.md', declare(backend, line));
    expect('field' in read && read.field).toBe('noScreens');
  });
  it('refuses a design change, which needs its prototype', () => {
    const read = readChange(
      'C-003-x.md',
      declare(backend.replace('type: hosting', 'type: design'), 'noScreens: true'),
    );
    expect('field' in read && read.field).toBe('noScreens');
  });
  it('refuses a header that also lists screens', () => {
    const read = readChange('C-001-x.md', declare(C001, 'noScreens: true'));
    expect('field' in read && read.field).toBe('noScreens');
  });
});

describe('ape change', () => {
  it('resolves what a change touches against the manifest: where it exists, or new', () => {
    const c = readChange('C-001-sms-inbox.md', C001);
    if ('field' in c) throw new Error(c.message);
    expect(resolveTouches(c.touches, manifest)).toEqual({
      modules: [
        { name: 'tasks', exists: true, file: 'apps/api/src/modules/tasks/manifest.ts' },
        { name: 'sms', exists: false },
      ],
      screens: [
        { name: '/tasks', exists: true, file: 'apps/app/src/app/tasks.tsx' },
        { name: 'Messages', exists: true, file: 'apps/admin/src/messages.tsx' },
        { name: '/inbox', exists: false },
      ],
      tables: [
        { name: 'tasks_task', exists: true, module: 'tasks' },
        { name: 'sms_message', exists: false },
      ],
      services: [],
    });
  });

  it('takes a hosting change, with the services it touches found or new', () => {
    const c = readChange('C-003-speech.md', C003);
    if ('field' in c) throw new Error(c.message);
    expect(c.type).toBe('hosting');
    expect(resolveTouches(c.touches, manifest).services).toEqual([
      { name: 'worker', exists: true },
      { name: 'speech', exists: false },
    ]);
  });

  it('lists the changes, with the problems of the files that do not read', async () => {
    const dir = plan({
      'C-001-sms-inbox.md': C001,
      'C-002-replies.md': C001.replace('C-001', 'C-002').replace(
        'type: feature',
        'type: feature\ndependsOn: [C-009]',
      ),
      'C-003-broken.md': 'no header',
    });
    const result = await changeResult(undefined, {}, load, dir);
    expect(result).toMatchObject({
      ok: false,
      changes: [{ id: 'C-001', branch: 'change/C-001-sms-inbox' }, { id: 'C-002' }],
      problems: [
        { file: 'plan/changes/C-003-broken.md', field: '(header)' },
        {
          file: 'plan/changes/C-002-replies.md',
          field: 'dependsOn',
          message: 'no change C-009 in plan/changes',
        },
      ],
    });
    expect(await changeResult('C-003', {}, load, dir)).toMatchObject({ ok: false });
    await expect(changeResult('C-404', {}, load, dir)).rejects.toThrow(/No change C-404/);
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
    spawnSync(
      'git',
      [
        '-c',
        'user.name=Dev',
        '-c',
        'user.email=dev@example.test',
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        'start',
      ],
      { cwd: dir },
    );
    expect(await changeResult(undefined, { check: true }, load, dir)).toEqual({
      ok: true,
      message: 'Nothing to check: this is not a change branch.',
    });
    expect(await changeResult(undefined, {}, load, root)).toEqual({
      ok: true,
      changes: [],
      problems: [],
    });
  });

  it('runs the done-when checks: ok when each passes, not when one fails', async () => {
    const failing = C001.replace('  - node', '  - node -e "process.exit(3)"\n  - node');
    const dir = plan({
      'C-001-sms-inbox.md': C001,
      'C-002-planted.md': failing.replace('C-001', 'C-002'),
    });
    const quiet = vi.spyOn(console, 'log').mockImplementation(() => {});
    const passed = await changeResult('C-001', { check: true, json: true }, load, dir);
    const failed = await changeResult('C-002', { check: true, json: true }, load, dir);
    quiet.mockRestore();
    expect(passed).toMatchObject({ ok: true, checks: [{ ok: true, exitCode: 0 }] });
    expect(failed).toMatchObject({
      ok: false,
      checks: [{ command: 'node -e "process.exit(3)"', ok: false, exitCode: 3 }, { ok: true }],
    });
  }, 30_000);

  it('prints --json in the shared shape: the change, its branch, what it touches, its checks', async () => {
    const dir = plan({ 'C-001-sms-inbox.md': C001 });
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await printJson(() => changeResult('C-001', { check: true, json: true }, load, dir));
    const json = JSON.parse(String(out.mock.calls[0]?.[0]));
    out.mockRestore();
    expect(process.exitCode).toBe(0);
    expect(Object.keys(json)).toEqual(['ok', 'change', 'touches', 'checks']);
    expect(Object.keys(json.change)).toEqual([
      'id',
      'title',
      'milestone',
      'type',
      'dependsOn',
      'touches',
      'doneWhen',
      'file',
      'branch',
      'body',
    ]);
    expect(Object.keys(json.touches)).toEqual(['modules', 'screens', 'tables', 'services']);
    expect(json.checks).toEqual([{ command: 'node -e "process.exit(0)"', ok: true, exitCode: 0 }]);
  }, 30_000);
});

describe('ape change on the command line', () => {
  it('prints the list, a change with what it touches, its checks and the problems', async () => {
    at.root = plan({ 'C-001-sms-inbox.md': C001, 'C-002-broken.md': 'no header' });
    at.manifest = manifest;
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((line) => lines.push(String(line)));
    const program = new Command('ape').exitOverride();
    addChangeCommand(program);
    await program.parseAsync(['change'], { from: 'user' });
    expect(process.exitCode).toBe(1);
    await program.parseAsync(['change', 'C-001', '--check'], { from: 'user' });
    log.mockRestore();
    process.exitCode = 0;
    const text = lines.join('\n');
    expect(text).toContain('C-001  SMS inbox  (feature, Customers can text the shop)');
    expect(text).toContain('✗ plan/changes/C-002-broken.md: (header)');
    expect(text).toContain('Branch  change/C-001-sms-inbox');
    expect(text).toContain('  module  sms  new');
    expect(text).toContain('  table   tasks_task  in tasks');
    expect(text).toContain('✓ node -e "process.exit(0)"');
  }, 30_000);
});

// The product template's commit-msg hook, in a scratch repository.
describe('the Change and Task trailers', () => {
  const hook = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'templates',
    'product',
    '.githooks',
    'commit-msg',
  );
  const repo = mkdtempSync(join(root, 'git-'));
  const git = (...args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  const commit = (message: string) => git('commit', '-q', '--allow-empty', '-m', message).status;

  it('are required on a change branch, and only there', () => {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'dev@example.test');
    git('config', 'user.name', 'Dev');
    mkdirSync(join(repo, '.githooks'));
    copyFileSync(hook, join(repo, '.githooks', 'commit-msg'));
    chmodSync(join(repo, '.githooks', 'commit-msg'), 0o755);
    git('config', 'core.hooksPath', '.githooks');
    expect(commit('chore: start')).toBe(0);
    git('switch', '-q', '-c', 'change/C-012-sms-inbox');
    expect(commit('feat: inbox')).toBe(1);
    expect(commit('feat: inbox\n\nChange: C-013\nTask: add the inbox')).toBe(1);
    expect(commit('feat: inbox\n\nChange: C-012')).toBe(1);
    expect(commit('feat: inbox\n\nChange: C-012\nTask: add the inbox')).toBe(0);
    git('switch', '-q', '-c', 'spike');
    expect(commit('wip')).toBe(0);
  }, 30_000);
});
