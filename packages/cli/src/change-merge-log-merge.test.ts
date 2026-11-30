import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addChangeCommand } from './commands/change.ts';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { checkFailure } from './commands/change-merge-failure.ts';
import { mergeCheck } from './commands/merge-check.ts';
import { readRecord } from './commands/ui/autopilot-records.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeText, mergeView } from './commands/ui/snapshot-view.ts';

// Real Git and the real `ape change --check --json` child.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const roots: string[] = [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (root: string, name: string, text: string) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const commit = (root: string) => {
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'fixture');
};
const NL = '\n';
const PLANTED = 'planted-example-secret-1';
const LOG = '.ape/logs/merge-failed-C-001.log';
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/**
 * Two done-when checks: `check.mjs` fails (in the merged checkout only, unless `FAIL_BOTH`) after
 * 300 lines and turbo's summary, and `after.mjs` passes after it. `.ape` is not in `.gitignore`.
 */
function product() {
  const root = mkdtempSync(join(tmpdir(), 'merge-log-run-'));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.autocrlf', 'false');
  write(root, '.gitignore', ['.env', 'wt/', ''].join(NL));
  write(root, 'package.json', `{"type":"module"}${NL}`);
  write(root, 'buffcore.config.ts', `export default {};${NL}`);
  write(root, '.env', `MAIN_ONLY=${PLANTED}${NL}`);
  write(
    root,
    'src/app.ts',
    `export default { product: { name: 'Fixture', buffcore: '0.8.0', platforms: ['web'], locales: ['en'], features: [] }, modules: [] };${NL}`,
  );
  const flag = JSON.stringify(join(root, '.env'));
  write(
    root,
    'check.mjs',
    [
      "import { readFileSync } from 'node:fs';",
      `const env = readFileSync(${flag}, 'utf8');`,
      "if (!process.cwd().includes('ape-merge-') && !env.includes('FAIL_BOTH')) process.exit(0);",
      "if (env.includes('PASS_NOW')) process.exit(0);",
      "console.log('very first line of the failing check ' + env.split('\\n')[0].split('=')[1]);",
      "for (let i = 0; i < 300; i++) console.log('output line ' + i);",
      "console.log(' Tasks:    0 successful, 1 total');",
      "console.log('Failed:    @fixture/web#test');",
      // Not `process.exit`: on Linux it drops what a busy reader has not taken yet, the summary first.
      'process.exitCode = 1;',
      '',
    ].join(NL),
  );
  write(root, 'after.mjs', `console.log('words of the passing check');${NL}`);
  write(
    root,
    'plan/changes/C-001-first.md',
    [
      '---',
      'id: C-001',
      'title: First',
      'milestone: M1',
      'type: feature',
      'touches: {}',
      'doneWhen:',
      '  - node check.mjs',
      '  - node after.mjs',
      '---',
      'Fixture checks.',
      '',
    ].join(NL),
  );
  commit(root);
  const tree = join(root, 'wt');
  git(root, 'worktree', 'add', '--quiet', '-b', 'change/C-001-first', tree);
  write(tree, 'feature.txt', `change${NL}`);
  commit(tree);
  const settings = (...extra: string[]) =>
    write(root, '.env', [`MAIN_ONLY=${PLANTED}`, ...extra, ''].join(NL));
  return { root, tree, old: git(root, 'rev-parse', 'main'), settings };
}

describe('a merge refused by its checks', () => {
  it('keeps the whole output of the failing check in the main checkout, and names it', async () => {
    const { root, old, settings } = product();
    const result = await mergeOne(root, 'C-001');
    expect(result).toMatchObject({
      ok: false,
      reason: 'checks',
      failure: { kind: 'check', tasks: ['@fixture/web#test'], log: LOG },
    });
    // The temporary checkout is gone; the log is not.
    expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('ape-merge-');
    const log = readFileSync(join(root, LOG), 'utf8');
    expect(log).toContain('very first line of the failing check');
    expect(log).toContain('output line 0');
    expect(log).toContain('output line 299');
    expect(log).not.toContain(PLANTED);
    expect(log).not.toContain('words of the passing check');
    // In the CLI, `--json` and the studio's one-line notice.
    for (const text of [mergeText(result as never), mergeView(result).detail ?? '']) {
      expect(text).toContain('Failing tasks: @fixture/web#test.');
      expect(text).toContain(`The full output is in ${LOG} in the main checkout.`);
    }
    expect(JSON.parse(JSON.stringify(mergeView(result))).failure.log).toBe(LOG);
    // The log is not tracked and does not leave main dirty, even with `.ape` not ignored.
    expect(git(root, 'status', '--porcelain', '--untracked-files=all')).toBe('');
    expect(git(root, 'rev-parse', 'main')).toBe(old);

    // The studio's route answers with the same words; a merge that goes through removes the log.
    const route = mergeRoutes(root)[0];
    const merge = () =>
      route?.handle({
        req: {} as IncomingMessage,
        params: {},
        body: async () => ({ change: 'C-001' }),
      });
    expect(await merge()).toMatchObject({
      status: 409,
      body: { detail: expect.stringContaining(LOG), failure: { log: LOG } },
    });
    settings('PASS_NOW=yes-pass');
    expect(await mergeOne(root, 'C-001', defaultMergeTools)).toMatchObject({ ok: true });
    expect(existsSync(join(root, LOG))).toBe(false);
  });

  it('shows no secret-shaped task name in the sentence, --json or the stored record', async () => {
    const { root } = product();
    const secrets = ['0123456789abcdef0123456789abcdef', 'hunter2xyz'];
    const output = [
      ' Tasks:    0 successful, 3 total',
      `Failed:    ${secrets[0]}#build, pkg#password:${secrets[1]}, web#test`,
    ].join(NL);
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(
      async (cwd, _change, _report, _measure, failed) => {
        if (!cwd.includes('ape-merge-')) return true;
        const json = { checks: [{ command: 'pnpm verify', ok: false, exitCode: 1, output }] };
        const same = (text: string) => text;
        failed?.(checkFailure(cwd, json, '', same, same));
        return false;
      },
    );
    const answer = await mergeRoutes(root)[0]?.handle({
      req: {} as IncomingMessage,
      params: {},
      body: async () => ({ change: 'C-001' }),
    });
    expect(answer).toMatchObject({ status: 409, body: { failure: { tasks: ['web#test'] } } });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const program = new Command();
    addChangeCommand(program);
    await program.parseAsync(['change', 'merge', 'C-001', '--json'], { from: 'user' });
    process.exitCode = 0;
    const printed = String(log.mock.calls.at(-1)?.[0]);
    const record = JSON.stringify(readRecord(root));
    expect(record).toContain('web#test');
    for (const text of [JSON.stringify(answer), printed, record])
      for (const secret of secrets) expect(text).not.toContain(secret);
  });

  it('keeps it for a check that fails in the change worktree, in the main checkout', async () => {
    const { root, tree, settings } = product();
    settings('FAIL_BOTH=yes-fail');
    const result = await mergeOne(root, 'C-001');
    expect(result).toMatchObject({ reason: 'checks', failure: { log: LOG } });
    expect(existsSync(join(root, LOG))).toBe(true);
    expect(existsSync(join(tree, LOG))).toBe(false);
  });

  it('keeps none for a caller that is told no reason (Autopilot)', async () => {
    const { root, tree, settings } = product();
    settings('FAIL_BOTH=yes-fail');
    expect(await mergeCheck(tree, 'C-001')).toBe(false);
    expect(existsSync(join(root, LOG))).toBe(false);
  });
});
