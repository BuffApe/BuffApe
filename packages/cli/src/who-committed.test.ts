import { type ExecFileOptions, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as discovery from './commands/ui/chat/find.ts';
import { who } from './commands/who.ts';

const fixture = vi.hoisted(() => ({
  root: '',
  outcome: 'success',
  calls: [] as { args: readonly string[]; timeout?: number }[],
}));
vi.mock('./project.ts', () => ({ findRoot: () => fixture.root }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');
  const run = promisify(actual.execFile);
  return {
    ...actual,
    execFile: Object.assign(vi.fn(actual.execFile), {
      [promisify.custom]: async (
        file: string,
        args: readonly string[],
        options: ExecFileOptions,
      ) => {
        if (file === 'git') {
          fixture.calls.push({ args, timeout: options.timeout });
          if (args.includes('show') && fixture.outcome !== 'success') {
            throw Object.assign(
              new Error('injected committed read failure'),
              fixture.outcome === 'timeout'
                ? { code: null, killed: true, signal: 'SIGTERM' }
                : { code: 128, killed: false },
            );
          }
        }
        // Every cat-file request succeeds against the real repository, even when show fails.
        return run(file, args, options);
      },
    }),
  };
});

const sandbox = resolve('.ape/mf1r-committed');
const saved =
  '---\ndefault: codex\nwork: {}\nlevel: guide\nmodel: { coding: saved-model }\neffort: { coding: high }\n---\n';
const working = saved.replace('saved-model', 'draft-model').replace('coding: high', 'coding: low');

function product(): void {
  const root = mkdtempSync(join(sandbox, 'product-'));
  fixture.root = root;
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'plan/agents.md'), saved);
  for (const args of [
    ['init', '-qb', 'main'],
    ['config', 'user.email', 'test@example.test'],
    ['config', 'user.name', 'Test'],
    ['config', 'core.hooksPath', '.no-hooks'],
    ['config', 'core.autocrlf', 'false'],
    ['add', '.'],
    ['commit', '-qm', 'saved settings'],
  ])
    execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
  writeFileSync(join(root, 'plan/agents.md'), working);
}

beforeAll(() => mkdirSync(sandbox, { recursive: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it.each(
  ['failure', 'timeout', 'success'].flatMap((outcome) =>
    ['en', 'es'].flatMap((locale) => [false, true].map((json) => ({ outcome, locale, json }))),
  ),
)(
  'one committed read: $outcome, cat-file succeeds ($locale, json=$json)',
  async ({ outcome, locale, json }) => {
    product();
    fixture.outcome = outcome;
    fixture.calls = [];
    vi.stubEnv('LC_ALL', locale);
    vi.spyOn(discovery, 'findAgents').mockResolvedValue([{ id: 'codex', state: 'ready' }]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await who('coding', { json });
    expect(process.exitCode).toBe(0);
    const success = outcome === 'success';
    const notice =
      locale === 'en'
        ? "plan/agents.md has changes that main does not have; only main's counts"
        : 'plan/agents.md tiene cambios que main no tiene; solo cuenta el archivo guardado en main';
    if (json) {
      const result = JSON.parse(String(log.mock.calls[0]?.[0]));
      expect.soft(result.choices.coding).toMatchObject({
        model: success ? 'saved-model' : 'auto',
        effort: success ? 'high' : 'auto',
      });
      if (success) expect.soft(result).toMatchObject({ agentsDiffer: true, notice });
      else
        for (const key of ['agentsDiffer', 'notice', 'model_effort_from', 'work_level_from'])
          expect.soft(result).not.toHaveProperty(key);
      expect.soft(result.settings.model).toEqual(success ? { coding: 'saved-model' } : undefined);
      expect.soft(result.settings.effort).toEqual(success ? { coding: 'high' } : undefined);
      expect.soft(result.settings.workingModel).toEqual({ coding: 'draft-model' });
    } else {
      expect.soft(log.mock.calls.filter(([line]) => line === notice)).toHaveLength(success ? 1 : 0);
      const text = log.mock.calls.flat().join('\n');
      expect.soft(text.includes('saved-model')).toBe(success);
      expect.soft(text.includes(locale === 'en' ? 'effort: high' : 'esfuerzo: high')).toBe(success);
    }
    // Both consumers must use the same contents: no second read can rescue a failure or move main.
    const contentsReads = fixture.calls.filter(
      ({ args }) => args.includes('show') || (args.includes('cat-file') && args.includes('blob')),
    );
    expect.soft(contentsReads).toHaveLength(1);
    expect.soft(contentsReads[0]?.args).toContain('show');
    expect.soft(contentsReads[0]?.timeout).toBe(10_000);
  },
);
