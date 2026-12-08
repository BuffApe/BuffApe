import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const template = (file: string) =>
  readFileSync(new URL(`../templates/product/${file}`, import.meta.url), 'utf8');
const { packageManager, scripts } = JSON.parse(template('package.json')) as {
  packageManager: string;
  scripts: Record<'typecheck' | 'lint' | 'test' | 'check' | 'verify' | 'coverage', string>;
};

// Files at the product's root sit outside every workspace package, so a task's default inputs
// never see them. As global dependencies they change every task's hash and, for turbo's
// --affected, make every package affected (create-checks proves it). turbo 2.11 ignores a file
// that is only a $TURBO_ROOT$ task input there.
const turbo = JSON.parse(template('turbo.json')) as {
  globalDependencies: string[];
  globalPassThroughEnv: string[];
  tasks: Record<string, { inputs?: string[] }>;
};

it('counts the root files every package depends on as global dependencies', () => {
  expect(turbo.globalDependencies).toEqual([
    'buffcore.config.ts',
    'design/**',
    'prototype/**',
    'tsconfig.base.json',
    'vitest.shared.ts',
    'turbo.json',
    'package.json',
    'pnpm-lock.yaml',
  ]);
  for (const task of Object.values(turbo.tasks)) expect(task.inputs).toBeUndefined();
});

// Turbo's strict env mode hides other variables from tasks; the worker count changes no result.
it('lets VITEST_MAX_WORKERS reach the tests without changing their hash', () => {
  expect(turbo.globalPassThroughEnv).toEqual(['VITEST_MAX_WORKERS']);
});

it('gives starter API tests and hooks 60 seconds', () => {
  const config = template('apps/api/vitest.config.ts');
  expect(config).toContain('testTimeout: 60_000,');
  expect(config).toContain('hookTimeout: 60_000,');
});

it('uses the capped test app and caps backend file workers in the starter and its extensions', () => {
  const extension = (file: string) =>
    readFileSync(new URL(`../templates/extension/${file}`, import.meta.url), 'utf8');
  const setups = [template('apps/api/src/app.test.ts'), extension('src/{{key}}.test.ts')];
  for (const setup of setups) {
    expect(setup).toContain("from '@buffcore/modules/testing'");
    expect(setup).toContain('await createProductTestApp(');
    expect(setup).toContain('() => t?.close()');
  }
  expect(template('vitest.shared.ts')).toContain('export const maxWorkers = testWorkers();');
  for (const config of [template('apps/api/vitest.config.ts'), extension('vitest.config.ts')]) {
    expect(config).toContain("import { coverage, databaseWorkers } from '../../vitest.shared.ts';");
    expect(config).toMatch(/^\s+maxWorkers: databaseWorkers,$/m);
  }
});

it('uses one test concurrency limit and continues each Turbo run in check and verify', () => {
  expect(scripts.test).toBe('turbo run test --concurrency=2');
  expect(scripts.coverage).toBe('pnpm test && ape coverage');
  expect(scripts.check.split(' && ')).toEqual([
    'turbo run typecheck --affected --continue',
    'pnpm lint',
    'turbo run test --affected --concurrency=2 --continue',
  ]);
  expect(scripts.verify.split(' && ')).toEqual([
    'turbo run typecheck --force --continue',
    'pnpm lint',
    'turbo run test --force --concurrency=2 --continue',
  ]);
});

function writeVerifyFixture(dir: string, task: string, secondExit: number) {
  writeFileSync(join(dir, 'pnpm-workspace.yaml'), template('pnpm-workspace.yaml'));
  writeFileSync(join(dir, 'turbo.json'), template('turbo.json'));
  const { typecheck, lint, test, verify } = scripts;
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'verify-fixture',
      private: true,
      packageManager,
      scripts: { typecheck, lint, test, verify },
    }),
  );

  // Keep the real lint script while stubbing checks unrelated to Turbo's scheduling.
  const bin = join(dir, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  for (const tool of ['biome', 'ape']) {
    writeFileSync(join(bin, tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    if (process.platform === 'win32') {
      writeFileSync(join(bin, `${tool}.cmd`), '@exit /b 0\r\n');
    }
  }

  writeFileSync(
    join(dir, 'task.mjs'),
    `import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const [, , name, status] = process.argv;
if (name === 'second') {
  const deadline = Date.now() + 30_000;
  while (!existsSync('../first/finished')) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for the first package');
    await wait(25);
  }
  // Give Turbo time to cancel this task once the first failure exits.
  await wait(2_000);
}
writeFileSync('finished', '');
process.exitCode = Number(status);
`,
  );
  for (const [name, status] of [
    ['first', 1],
    ['second', secondExit],
  ] as const) {
    const pkg = join(dir, 'packages', name);
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      join(pkg, 'package.json'),
      JSON.stringify({
        name,
        scripts: {
          typecheck: 'node -e ""',
          test: 'node -e ""',
          [task]: `node ../../task.mjs ${name} ${status}`,
        },
      }),
    );
  }
}

it.each([
  { task: 'test', secondExit: 0, failures: ['first#test'] },
  { task: 'typecheck', secondExit: 1, failures: ['first#typecheck', 'second#typecheck'] },
])(
  'finishes both packages when starter verify fails at $task',
  ({ task, secondExit, failures }) => {
    const dir = mkdtempSync(join(tmpdir(), 'ape-create-verify-'));
    try {
      writeVerifyFixture(dir, task, secondExit);

      const bin = fileURLToPath(new URL('../../../node_modules/.bin/', import.meta.url));
      const result = spawnSync('pnpm run verify', {
        cwd: dir,
        encoding: 'utf8',
        shell: true,
        timeout: 60_000,
        env: {
          ...process.env,
          PATH: [bin, process.env.PATH ?? process.env.Path].join(delimiter),
          npm_config_offline: 'true',
          // Its own, never inherited: the fixture needs both packages' tasks running at once.
          TURBO_CONCURRENCY: '4',
          TURBO_CACHE: 'local:rw',
          TURBO_TELEMETRY_DISABLED: '1',
          TURBO_NO_UPDATE_NOTIFIER: '1',
        },
      });
      const output = `${result.stdout}${result.stderr}`;
      expect(result.error).toBeUndefined();
      expect(result.status, output).toBe(1);
      const failed = /^\s*Failed:[ \t]*(.+)$/m.exec(output)?.[1];
      expect(failed?.trim().split(', ').sort(), output).toEqual(failures);
      expect(existsSync(join(dir, 'packages', 'first', 'finished')), output).toBe(true);
      expect(
        existsSync(join(dir, 'packages', 'second', 'finished')),
        `Second package did not finish.\n${output}`,
      ).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  30_000,
);
