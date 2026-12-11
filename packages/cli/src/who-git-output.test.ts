import { execFileSync, type SpawnSyncOptions } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { mainAgentsFile } from './commands/agents-main-file.ts';
import * as discovery from './commands/ui/chat/find.ts';
import { who } from './commands/who.ts';

const fixture = vi.hoisted(() => ({
  root: '',
  noise: 'none',
  /** Each failure put in at main's committed read. */
  injected: 0,
  /** The environment of each git run of the reads. */
  envs: [] as NodeJS.ProcessEnv[],
}));
vi.mock('./project.ts', () => ({ findRoot: () => fixture.root }));
// The failures go in at main's committed read (authority-read.ts): a read that fails, however
// much it wrote first, is never taken as the file's size.
vi.mock('./commands/authority-read.ts', async (original) => {
  const actual = await original<typeof import('./commands/authority-read.ts')>();
  return {
    ...actual,
    readAuthoritySync: (...args: Parameters<typeof actual.readAuthoritySync>) => {
      if (args[1] !== 'plan/agents.md') return actual.readAuthoritySync(...args);
      if (fixture.noise === 'huge stderr' || fixture.noise === 'stderr after stdout') {
        fixture.injected += 1;
        throw Object.assign(new Error('stderr maxBuffer length exceeded'), {
          code: 'ENOBUFS',
          stdout: Buffer.alloc(fixture.noise === 'stderr after stdout' ? 1048577 : 0),
          stderr: Buffer.alloc(2097152),
        });
      }
      if (fixture.noise === 'nonzero') {
        fixture.injected += 1;
        // Git itself fails: a commit that isn't in the repository.
        return actual.readAuthoritySync(args[0], args[1], '0'.repeat(40));
      }
      return actual.readAuthoritySync(...args);
    },
  };
});
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return {
    ...actual,
    spawnSync: vi.fn((file: string, args: readonly string[], options: SpawnSyncOptions) => {
      if (/^git(\.exe)?$/i.test(basename(file))) fixture.envs.push({ ...options?.env });
      return actual.spawnSync(file, args, options);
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
    if (noise.startsWith('GIT_TRACE')) {
      // A commit not read yet, so git runs for it.
      git('commit', '-q', '--allow-empty', '-m', 'again');
      vi.stubEnv(noise, '1');
    }
    fixture.noise = noise;
    fixture.injected = 0;
    fixture.envs = [];
    if (noise.startsWith('GIT_TRACE')) {
      // safe-git.ts never hands git an inherited GIT_* setting: no trace, the page as committed.
      expect.soft(await mainAgentsFile(fixture.root)).toEqual(page);
      expect(fixture.envs.length).toBeGreaterThan(0);
      for (const env of fixture.envs) expect.soft(env[noise]).toBeUndefined();
    } else {
      expect.soft(await mainAgentsFile(fixture.root)).toBe('NOT-A-FILE');
      expect(fixture.injected).toBe(1);
    }
    await output(locale, json, false);

    vi.stubEnv('GIT_TRACE', '0');
    vi.stubEnv('GIT_TRACE2', '0');
    fixture.noise = 'nonzero';
    fixture.injected = 0;
    expect(await mainAgentsFile(fixture.root)).toBe('NOT-A-FILE');
    expect(fixture.injected).toBe(1);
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
