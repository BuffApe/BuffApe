import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, type MergeTools } from './commands/change-merge.ts';
import { claudeRules, shimPermissionArgs } from './commands/ui/chat/permissions.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { localIdentity } from './commands/ui/host.ts';
import { runMergeCheck, withCheckSnapshots } from './commands/ui/merge-check.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer } from './commands/ui/server.ts';
import { mergeText } from './commands/ui/snapshot-view.ts';
import { Stack } from './commands/ui/stack.ts';
import {
  automaticMerge,
  clearProducts,
  commit,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { diagnosticRun } from './test/snapshot-diagnostics.ts';

afterAll(clearProducts);
const studios: ReturnType<typeof createUiServer>[] = [];
afterEach(() => {
  for (const studio of studios.splice(0)) studio.emit('close');
  vi.unstubAllEnvs();
});
const names = ['report.json', 'data.json', 'design.json'];
const folder = (cwd: string) => `prototype/snapshots/${git(cwd, 'rev-parse', '--short', 'HEAD')}`;
const person = { identity: localIdentity(), hosted: false };

function setup(ok: boolean) {
  const root = product();
  const tree = join(root, '.ape/change');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'feature.txt', 'changed\n');
  commit(tree);
  const runner = new Runner(root);
  const check: MergeTools['check'] = async (cwd, _change, report) => {
    for (const name of names) put(cwd, `${folder(cwd)}/${name}`, 'generated');
    report?.(
      diagnosticRun({
        state: ok ? 'passed' : 'failed',
        problems: [{ path: 'src/check.ts', line: 1, message: 'Fix failing check' }],
      }),
    );
    return ok;
  };
  openStudio(root, runner);
  return { root, tree, runner, tools: { ...defaultMergeTools, check } };
}

describe('Autopilot check reports', () => {
  it.each([
    ['en', 'Checks failed'],
    ['es', 'Fallaron las comprobaciones'],
  ])(
    'shows only captured check findings in %s, keeps the failed run and cleans JSONs',
    async (locale, _words) => {
      vi.stubEnv('LC_ALL', locale);
      const f = setup(false);
      const main = git(f.root, 'rev-parse', 'main');
      const result = await automaticMerge(f.root, 'C-001', person, () => true, f.tools);
      expect(result).toMatchObject({ ok: false, reason: 'checks' });
      if (result.ok) throw new Error('fixture');
      expect(mergeText(result)).toBe('src/check.ts:1  Fix failing check');
      expect(result).not.toHaveProperty('output');
      expect(f.runner.all()['change:C-001']?.state).toBe('failed');
      expect(git(f.root, 'rev-parse', 'main')).toBe(main);
      expect(git(f.tree, 'status', '--porcelain')).toBe('');
      for (const name of names) expect(existsSync(join(f.tree, folder(f.tree), name))).toBe(false);
    },
    20_000,
  );

  it('cleans the same JSONs on success before checking and promoting the merged tree', async () => {
    const f = setup(true);
    expect((await automaticMerge(f.root, 'C-001', person, () => true, f.tools)).ok).toBe(true);
    expect(f.runner.all()['change:C-001']?.state).toBe('passed');
    expect(git(f.tree, 'status', '--porcelain')).toBe('');
    expect(git(f.root, 'status', '--porcelain')).toBe('');
  }, 20_000);

  it('restores existing snapshot bytes even on exceptions and preserves unrelated output', async () => {
    const root = product();
    const file = `${folder(root)}/report.json`;
    put(root, file, 'existing');
    await expect(
      withCheckSnapshots(root, 'C-001', async () => {
        for (const name of names) put(root, `${folder(root)}/${name}`, 'generated');
        put(root, 'unrelated.txt', 'keep');
        throw new Error('failed child');
      }),
    ).rejects.toThrow('failed child');
    expect(readFileSync(join(root, file), 'utf8')).toBe('existing');
    expect(readFileSync(join(root, 'unrelated.txt'), 'utf8')).toBe('keep');
    for (const name of names.slice(1))
      expect(existsSync(join(root, folder(root), name))).toBe(false);
  });
});

it.each(['coding', 'tests', 'fixes'] as const)(
  'allows both check orders only for the %s worktree id',
  (work) => {
    const f = setup(false);
    const args = buildArgs('claude', { work, folder: f.tree, root: f.root });
    const rules = claudeRules(work, f.tree);
    for (const tool of ['Bash', 'PowerShell']) {
      const allowed = (command: string) => rules.some((rule) => matches(rule, tool, command));
      for (const command of ['pnpm ape change C-001 --check', 'pnpm ape change --check C-001']) {
        const rule = `${tool}(${command})`;
        expect(allowed(command)).toBe(true);
        expect(args).toContain(rule);
        expect(shimPermissionArgs(f.root, f.tree).has(rule)).toBe(true);
      }
      for (const command of [
        'pnpm ape change C-002 --check',
        'pnpm ape change --check C-002',
        'pnpm ape change --check',
        'pnpm ape change C-001 --check --force',
        'pnpm ape change --check C-001 --force',
        'pnpm ape change C-001 merge --check',
        'pnpm ape change C-001 --check; git push',
        'pnpm ape change --check C-001 && git push',
      ])
        expect(allowed(command), `${tool}: ${command}`).toBe(false);
      for (const other of ['planning', 'loop', 'design', 'validation'] as const)
        expect(
          claudeRules(other, f.tree).some((rule) =>
            matches(rule, tool, 'pnpm ape change --check C-001'),
          ),
        ).toBe(false);
    }
  },
);

function matches(rule: string, tool: string, command: string): boolean {
  const prefix = `${tool}(`;
  if (!rule.startsWith(prefix) || !rule.endsWith(')')) return false;
  const pattern = rule.slice(prefix.length, -1);
  if (!pattern.endsWith(':*')) return command === pattern;
  const bare = pattern.slice(0, -2);
  return command === bare || command.startsWith(`${bare} `);
}

it('uses a reporter filename outside the protected check prefix', () => {
  expect(existsSync(new URL('./commands/ui/failed-checks.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('./commands/ui/snapshot-diagnostics.ts', import.meta.url))).toBe(true);
  expect(existsSync(new URL('./commands/ui/check-output.ts', import.meta.url))).toBe(false);
});

it('unregisters a closed studio without unregistering its replacement', async () => {
  const { root, runner } = setup(true);
  const first = openStudio(root, runner);
  const replacement = new Runner(root);
  const second = openStudio(root, replacement);
  const check: MergeTools['check'] = async (_cwd, _id, report) => {
    report?.(diagnosticRun({ state: 'passed' }));
    return true;
  };
  try {
    first.emit('close');
    await runMergeCheck(root, root, 'C-001', check);
    expect(replacement.all()['change:C-001']?.state).toBe('passed');
    second.emit('close');
    replacement.record('change:C-001');
    await runMergeCheck(root, root, 'C-001', check);
    expect(replacement.all()['change:C-001']).toBeUndefined();
  } finally {
    first.emit('close');
    second.emit('close');
  }
});

function openStudio(root: string, runner: Runner) {
  const server = createUiServer({
    token: 'fixture',
    product: 'Fixture',
    runner,
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  });
  studios.push(server);
  return server;
}
