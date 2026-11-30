import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeResult } from './commands/change.ts';
import { agentStart } from './commands/ui/chat/process.ts';
import { checkoutRoot, commandEnvironment } from './commands/ui/command-environment.ts';
import { resultOf } from './commands/ui/commands.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { coreRoutes } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import {
  clearProducts,
  git,
  inventory,
  product,
  put,
  roots,
  sentinel,
  values,
} from './test/change-environment-fixture.ts';
import { snapshotRunView } from './test/snapshot-diagnostics.ts';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  clearProducts();
});

describe('the product environment stays outside worktree checks', () => {
  it('runs a combined command prefix and defers the original snapshot arguments', async () => {
    const { tree } = product();
    const file = 'plan/changes/C-001-first.md';
    put(
      tree,
      file,
      readFileSync(join(tree, file), 'utf8').replace(
        'pnpm ape prototype snapshot',
        'node -e "console.log(42)" && pnpm ape prototype snapshot --scene missing-scene',
      ),
    );
    const out = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const result = await changeResult(
      'C-001',
      { check: true, json: true },
      async () => inventory,
      tree,
    );
    expect(result).toMatchObject({
      ok: true,
      checks: [
        { ok: true },
        { command: 'node -e "console.log(42)"', ok: true },
        {
          command: 'pnpm ape prototype snapshot --scene missing-scene',
          afterMerge: true,
          ok: false,
        },
      ],
    });
    expect(out.mock.calls.map(([text]) => String(text)).join('')).toContain('42');
  });

  it('checks a committed worktree from the studio, without copying secrets or changing the parent', async () => {
    const { root, tree } = product();
    const before = { ...process.env };
    const runner = new Runner(root);
    const options = {
      product: 'Fixture',
      runner,
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      script: async () => '',
      plan: () => ({
        changes: [{ id: 'C-001', title: 'First', type: 'feature', milestone: 'M1' }],
        seeds: [],
        prototypeHome: false,
      }),
    };
    const route = coreRoutes(options).find((route) => route.path === '/api/run');
    expect(
      await route?.handle({ body: async () => ({ id: 'change:C-001' }) } as UiRequest),
    ).toMatchObject({ status: 202 });
    await vi.waitFor(() => expect(runner.all()['change:C-001']?.state).toBe('passed'), {
      timeout: 25_000,
    });
    expect(snapshotRunView(runner.all()['change:C-001'])).toMatchObject({
      summary: { values: { passed: 1, total: 1 } },
      output: expect.stringContaining('after the merge'),
    });
    expect(JSON.stringify(runner.all())).not.toContain(sentinel);
    expect(process.env).toEqual(before);
    expect(existsSync(join(tree, '.env'))).toBe(false);
    expect(git(tree, 'status', '--porcelain')).toBe('');
    const second = join(root, '.ape/worktrees/C-002');
    git(root, 'worktree', 'add', '-qb', 'change/C-002-second', second);
    const files = readdirSync(join(root, '.ape/worktrees'), {
      recursive: true,
      withFileTypes: true,
    }).filter((file) => file.isFile());
    const inherited = commandEnvironment(root).environment;
    const privateValues = [
      ...Object.values(values),
      ...Object.keys(values)
        .map((key) => inherited[key])
        .filter((value): value is string => Boolean(value)),
    ];
    for (const file of files) {
      expect(file.name).not.toBe('.env');
      for (const value of privateValues)
        expect(readFileSync(join(file.parentPath, file.name), 'utf8')).not.toContain(value);
    }
  }, 30_000);

  it('ignores worktree secrets and does not need or read a main environment file', async () => {
    const { root, tree } = product();
    put(tree, '.env', 'FU28_SECRET=planted\n');
    expect(commandEnvironment(tree).environment.FU28_SECRET).toBeUndefined();
    rmSync(join(root, '.env'));
    expect((await changeResult('C-001', { check: true }, async () => inventory, tree)).ok).toBe(
      true,
    );
  });

  it('keeps shell precedence and the product offset in a monorepo', () => {
    const { root, tree } = product();
    mkdirSync(join(tree, 'apps/product'), { recursive: true });
    put(root, 'apps/product/.env', `FU28_SECRET=${sentinel}\n`);
    expect(checkoutRoot(join(tree, 'apps/product'))).toBe(resolve(root, 'apps/product'));
    const scope = commandEnvironment(join(root, 'apps/product'), { FU28_SECRET: 'shell-override' });
    expect(scope.environment.FU28_SECRET).toBe('shell-override');
    expect(scope.redact(`${sentinel} shell-override`)).toBe('[redacted] [redacted]');
  });

  it('never gives a subsequent coding-agent process the product values', async () => {
    const { root, tree } = product();
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const checked = await changeResult(
      'C-001',
      { check: true, json: true },
      async () => inventory,
      tree,
    );
    expect(checked.ok).toBe(true);
    const external = mkdtempSync(join(tmpdir(), 'ape-fu28-'));
    roots.push(external);
    const win = process.platform === 'win32';
    put(
      external,
      'probe.cjs',
      `console.log(JSON.stringify({ values: ${JSON.stringify(Object.keys({ FU28_SECRET: 0, DATABASE_URL: 0, REDIS_URL: 0, APE_AUTH_SECRET: 0, APE_ENCRYPTION_KEY: 0 }))}.map(key => process.env[key] ?? null), file: require('node:fs').existsSync('.env') }));`,
    );
    const bin = join(external, win ? 'codex.cmd' : 'codex');
    writeFileSync(
      bin,
      win
        ? `@"${process.execPath}" "${join(external, 'probe.cjs')}"\r\n`
        : `#!/bin/sh\n"${process.execPath}" "${join(external, 'probe.cjs')}"\n`,
      { mode: 0o755 },
    );
    const start = agentStart(root, { ...process.env, PATH: external, ...values });
    const agent = start(
      { program: 'pnpm', args: ['exec', 'codex', '--version'], json: true },
      tree,
    );
    let output = '';
    agent.stdout?.on('data', (chunk) => {
      output += chunk;
    });
    await new Promise<void>((resolve, reject) => {
      agent.once('close', (code) =>
        code === 0 ? resolve() : reject(new Error(`agent exited ${code}`)),
      );
      agent.once('error', reject);
    });
    expect(JSON.parse(output)).toEqual({
      file: false,
      values: Object.keys(values).map(() => null),
    });
    for (const value of Object.values(values)) expect(output).not.toContain(value);
  });

  it('labels a deferred snapshot without counting it as a passed check', async () => {
    const { root, tree } = product();
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const result = await changeResult(
      'C-001',
      { check: true, json: true },
      async () => inventory,
      tree,
    );
    expect(result).toMatchObject({
      ok: true,
      checks: [{ ok: true }, { ok: false, afterMerge: true, exitCode: null }],
    });
    expect(resultOf('change:C-001', 0, JSON.stringify(result))).toMatchObject({
      summary: { values: { passed: 1, total: 1 } },
      output: expect.stringContaining('after the merge'),
    });
    expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(sentinel);
    expect(commandEnvironment(root).environment.FU28_SECRET).toBe(sentinel);
  });
});
