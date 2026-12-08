import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';

// The starter's two checks, run with the real turbo on a product made with ape create: `pnpm
// check` covers what changed since main, `pnpm verify` everything with no saved results. The
// packages' own scripts are swapped for no-ops, so turbo's scheduling and cache are what is tested.
const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
vi.mock('./bundled.ts', async (actual) => ({
  ...(await actual<typeof import('./bundled.ts')>()),
  bundledPath: () => join(repo, '.claude/skills'),
}));

const scripts = JSON.parse(
  readFileSync(new URL('../templates/product/package.json', import.meta.url), 'utf8'),
).scripts as Record<'check' | 'verify', string>;
// The turbo runs of a script; `pnpm lint` between them is checked elsewhere.
const turboRuns = (script: string) =>
  script
    .split(' && ')
    .filter((part) => part.startsWith('turbo run '))
    .map((part) => part.slice('turbo '.length).split(' '));

let folder: string;
let product: string;
let packages: string[];

// Turbo's settings are set here, never inherited: a TURBO_FORCE or TURBO_CONCURRENCY=1 from outside
// (a forced full check, say) must not change what these runs replay.
const outside = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('TURBO_')),
);
const env = {
  ...outside,
  PATH: [join(repo, 'node_modules', '.bin'), process.env.PATH ?? process.env.Path].join(delimiter),
  TURBO_CONCURRENCY: '4',
  TURBO_CACHE: 'local:rw',
  TURBO_SCM_BASE: 'main',
  TURBO_TELEMETRY_DISABLED: '1',
  TURBO_NO_UPDATE_NOTIFIER: '1',
  npm_config_offline: 'true',
  GIT_CONFIG_GLOBAL: '',
  GIT_CONFIG_NOSYSTEM: '1',
};

function run(cwd: string, command: string, args: string[]) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    // turbo is a .cmd shim on Windows; its arguments here hold no spaces.
    shell: command === 'turbo' && process.platform === 'win32',
    timeout: 60_000,
  });
  const output = `${result.stdout}${result.stderr}`;
  expect(result.status, output).toBe(0);
  return result.stdout;
}
const git = (cwd: string, ...args: string[]) =>
  run(cwd, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args]);

// The tasks each turbo run of a script would run, from turbo's dry run: `package#task`.
function planned(cwd: string, script: string) {
  return turboRuns(script)
    .flatMap((args) => {
      const plan = JSON.parse(run(cwd, 'turbo', [...args, '--dry=json'])) as {
        tasks: { taskId: string }[];
      };
      return plan.tasks.map((task) => task.taskId);
    })
    .sort();
}
// Turbo's own count of replayed results: "Cached:    3 cached, 3 total".
function cached(cwd: string, args: string[]) {
  const line = /Cached:\s+(\d+) cached, (\d+) total/.exec(run(cwd, 'turbo', args));
  return [Number(line?.[1]), Number(line?.[2])];
}
const every = (...tasks: string[]) =>
  packages.flatMap((name) => tasks.map((task) => `${name}#${task}`)).sort();

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'ape-create-checks-'));
  vi.spyOn(process, 'cwd').mockReturnValue(folder);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('GIT_AUTHOR_NAME', 'Test');
  vi.stubEnv('GIT_AUTHOR_EMAIL', 'test@example.test');
  vi.stubEnv('GIT_COMMITTER_NAME', 'Test');
  vi.stubEnv('GIT_COMMITTER_EMAIL', 'test@example.test');
  await create('demo', { json: true, block: '61' });
  product = join(folder, 'demo');
  packages = [];
  for (const app of readdirSync(join(product, 'apps'))) {
    const file = join(product, 'apps', app, 'package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    pkg.scripts = { ...pkg.scripts, typecheck: 'node -e ""', test: 'node -e ""' };
    writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
    packages.push(pkg.name);
  }
  git(product, 'commit', '-qam', 'no-op checks');
}, 120_000);

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe("the starter's checks", () => {
  it('check runs only the changed app, and a root input makes every package run', () => {
    expect(packages.length).toBeGreaterThanOrEqual(3);
    const admin = packages.find((name) => name.endsWith('admin'));
    const source = readdirSync(join(product, 'apps', 'admin', 'src')).find((f) =>
      f.endsWith('.ts'),
    );
    expect(source).toBeDefined();
    appendFileSync(join(product, 'apps', 'admin', 'src', String(source)), '// one line\n');
    expect(planned(product, scripts.check)).toEqual([`${admin}#test`, `${admin}#typecheck`]);
    git(product, 'checkout', '--', '.');

    expect(planned(product, scripts.check)).toEqual([]);
    for (const file of ['buffcore.config.ts', 'vitest.shared.ts', 'tsconfig.base.json']) {
      appendFileSync(join(product, file), '\n// one line\n');
      expect(planned(product, scripts.check), file).toEqual(every('test', 'typecheck'));
      git(product, 'checkout', '--', '.');
    }
    writeFileSync(join(product, 'design', 'new.ts'), 'export {};\n');
    expect(planned(product, scripts.check)).toEqual(every('test', 'typecheck'));
    rmSync(join(product, 'design', 'new.ts'));
  }, 60_000);

  it('verify runs every product package with no saved results, even when all are saved', () => {
    for (const args of turboRuns(scripts.verify)) {
      expect(args).toContain('--force');
      cached(
        product,
        args.filter((arg) => arg !== '--force'),
      );
      expect(cached(product, args)).toEqual([0, packages.length]);
    }
    const tasks = planned(product, scripts.verify);
    expect(tasks).toEqual(every('test', 'typecheck'));
    expect(tasks.filter((task) => task.startsWith('@buffcore/'))).toEqual([]);
  }, 60_000);

  it('a new git worktree replays the main checkout’s saved results', () => {
    cached(product, ['run', 'typecheck']);
    const tree = join(folder, 'tree');
    git(product, 'worktree', 'add', '-q', '-b', 'change/one', tree);
    expect(cached(tree, ['run', 'typecheck'])).toEqual([packages.length, packages.length]);
  }, 60_000);
});
