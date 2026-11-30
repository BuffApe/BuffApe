import { type ExecFileOptions, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { mainAgentsFile } from './commands/agents-main-file.ts';
import * as discovery from './commands/ui/chat/find.ts';
import { who } from './commands/who.ts';

const fixture = vi.hoisted(() => ({ root: '', noise: 'none', stderrOverflow: false }));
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
        if (file !== 'git' || !args.includes('show')) return run(file, args, options);
        try {
          if (fixture.noise.startsWith('GIT_TRACE')) {
            // Force real trace output past the capture limit; the page's stdout fits in 64 B.
            return await run(file, args, { ...options, maxBuffer: 64 });
          }
          if (fixture.noise === 'huge stderr' || fixture.noise === 'stderr after stdout') {
            const prefix =
              fixture.noise === 'stderr after stdout'
                ? 'process.stdout.write(Buffer.alloc(1048577), () => noise());'
                : 'noise();';
            return await run(
              process.execPath,
              ['-e', `function noise() { process.stderr.write(Buffer.alloc(2097152)); } ${prefix}`],
              options,
            );
          }
          if (fixture.noise === 'nonzero')
            return await run(file, ['show', 'refs/heads/missing:plan/agents.md'], options);
          return await run(file, args, options);
        } catch (error) {
          fixture.stderrOverflow = (error as Error).message === 'stderr maxBuffer length exceeded';
          throw error;
        }
      },
    }),
  };
});

const sandbox = resolve('.ape/mf1r-git-output');
const limit = 1024 * 1024;
const page = Buffer.from('---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');

function git(...args: string[]): void {
  execFileSync('git', args, { cwd: fixture.root, windowsHide: true, stdio: 'pipe' });
}

function product(): void {
  fixture.root = mkdtempSync(join(sandbox, 'product-'));
  mkdirSync(join(fixture.root, 'plan'));
  writeFileSync(join(fixture.root, 'plan/agents.md'), page);
  for (const args of [
    ['init', '-qb', 'main'],
    ['config', 'user.email', 'test@example.test'],
    ['config', 'user.name', 'Test'],
    ['config', 'core.hooksPath', '.no-hooks'],
    ['config', 'core.autocrlf', 'false'],
    ['add', '.'],
    ['commit', '-qm', 'settings'],
  ])
    git(...args);
}

function commitBytes(length: number): void {
  writeFileSync(
    join(fixture.root, 'plan/agents.md'),
    Buffer.concat([page, Buffer.alloc(length - page.length, 0x61)]),
  );
  git('add', '.');
  git('commit', '-qm', 'sized file');
}

async function output(locale: string, json: boolean, different: boolean): Promise<void> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await who('coding', { json });
  expect.soft(process.exitCode).toBe(0);
  const notice =
    locale === 'en'
      ? "plan/agents.md has changes that main does not have; only main's counts"
      : 'plan/agents.md tiene cambios que main no tiene; solo cuenta el archivo guardado en main';
  if (json) {
    const result = JSON.parse(String(log.mock.calls[0]?.[0]));
    if (different) expect.soft(result).toMatchObject({ agentsDiffer: true, notice });
    else
      for (const key of ['agentsDiffer', 'notice', 'model_effort_from', 'work_level_from'])
        expect.soft(result).not.toHaveProperty(key);
  } else
    expect.soft(log.mock.calls.filter(([line]) => line === notice)).toHaveLength(different ? 1 : 0);
  log.mockRestore();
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
  ['GIT_TRACE', 'GIT_TRACE2', 'huge stderr', 'stderr after stdout'].flatMap((noise) =>
    ['en', 'es'].flatMap((locale) => [false, true].map((json) => ({ noise, locale, json }))),
  ),
)(
  '$noise is not file size ($locale, json=$json)',
  async ({ noise, locale, json }) => {
    product();
    vi.stubEnv('LC_ALL', locale);
    vi.stubEnv('GIT_TRACE', '0');
    vi.stubEnv('GIT_TRACE2', '0');
    vi.spyOn(discovery, 'findAgents').mockResolvedValue([{ id: 'claude', state: 'ready' }]);
    fixture.noise = 'none';
    await output(locale, json, false); // No stderr and identical files: no notice.
    if (noise.startsWith('GIT_TRACE')) vi.stubEnv(noise, '1');
    fixture.noise = noise;
    fixture.stderrOverflow = false;
    expect.soft(await mainAgentsFile(fixture.root)).toBe('NOT-A-FILE');
    expect(fixture.stderrOverflow).toBe(true);
    await output(locale, json, false);

    vi.stubEnv('GIT_TRACE', '0');
    vi.stubEnv('GIT_TRACE2', '0');
    fixture.noise = 'nonzero';
    expect(await mainAgentsFile(fixture.root)).toBe('NOT-A-FILE');
    await output(locale, json, false); // A Git failure also cannot report a difference.

    fixture.noise = 'none';
    commitBytes(Math.ceil(limit * 1.1));
    writeFileSync(join(fixture.root, 'plan/agents.md'), page);
    expect(await mainAgentsFile(fixture.root)).toBe('TOO-BIG');
    await output(locale, json, true); // Real stdout overflow still warns against a small file.

    commitBytes(limit);
    const exact = await mainAgentsFile(fixture.root);
    expect(Buffer.isBuffer(exact) && exact.length).toBe(limit);
    await output(locale, json, false); // Exactly the limit remains comparable and equal.
    writeFileSync(join(fixture.root, 'plan/agents.md'), page);
    await output(locale, json, true); // Exactly the limit can also prove a byte difference.
  },
  30_000,
);
