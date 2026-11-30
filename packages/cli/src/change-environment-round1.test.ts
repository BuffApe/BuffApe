import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeResult } from './commands/change.ts';
import { checkoutRoot, commandEnvironment } from './commands/ui/command-environment.ts';
import { deferredCheck } from './commands/ui/deferred-checks.ts';
import { checkAfterMerge, postMergeRun } from './commands/ui/post-merge.ts';
import { Redactor } from './commands/ui/redacted-stream.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { coreRoutes, createUiServer, listenLocal } from './commands/ui/server.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import { Stack } from './commands/ui/stack.ts';
import {
  child,
  clearProducts,
  commit,
  done,
  git,
  inventory,
  product,
  put,
  roots,
  sentinel,
  snapshot,
  values,
} from './test/change-environment-fixture.ts';

// The fixture's service URLs exercise environment isolation only.
vi.mock('./commands/services/reachability.ts', async (original) => ({
  ...(await original<typeof import('./commands/services/reachability.ts')>()),
  unavailableService: async () => undefined,
}));

afterEach(() => {
  vi.restoreAllMocks();
  clearProducts();
});
const options = (root: string, runner: Runner) => ({
  token: 'fixture',
  product: 'Fixture',
  runner,
  stack: new Stack(root, { app: '', admin: '', api: '' }),
  script: async () => '',
  plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
});

describe('pinned environments and streaming output', () => {
  it('defers a mixed list with a trailing fallback intact and preserves its successful shell result on main', async () => {
    const { root, tree } = product(true);
    const command =
      'node -e "process.exit(1)" && pnpm ape prototype snapshot || node -e "process.exit(0)"';
    expect(deferredCheck(command)).toEqual({ after: command });
    const file = 'plan/changes/C-001-first.md';
    put(
      tree,
      file,
      readFileSync(join(tree, file), 'utf8').replace(
        '  - node probe.cjs\n  - pnpm ape prototype snapshot',
        `  - ${command}`,
      ),
    );
    commit(tree);
    const deferred = await changeResult(
      'C-001',
      { check: true, json: true },
      async () => inventory,
      tree,
    );
    expect(deferred).toMatchObject({
      ok: true,
      checks: [{ command, afterMerge: true, ok: false, exitCode: null }],
    });
    expect(deferred.checks).toHaveLength(1);
    git(root, 'merge', '--no-ff', '--no-edit', 'change/C-001-first');
    const checked = await changeResult(
      'C-001',
      { check: true, json: true },
      async () => inventory,
      root,
    );
    expect(checked).toMatchObject({ ok: true, checks: [{ command, ok: true, exitCode: 0 }] });
    expect(checked.checks).toHaveLength(1);
  });

  it.each([0, 1])(
    'keeps a simple conjunction prefix and its actual exit status %i before deferring the snapshot',
    async (code) => {
      const { tree } = product(true);
      const before = `node -e "process.exit(${code})"`;
      const after = 'pnpm ape prototype snapshot';
      expect(deferredCheck(`${before} && ${after}`)).toEqual({ before, after });
      const file = 'plan/changes/C-001-first.md';
      put(
        tree,
        file,
        readFileSync(join(tree, file), 'utf8').replace(
          '  - node probe.cjs\n  - pnpm ape prototype snapshot',
          `  - ${before} && ${after}`,
        ),
      );
      const result = await changeResult(
        'C-001',
        { check: true, json: true },
        async () => inventory,
        tree,
      );
      expect(result).toMatchObject({
        ok: code === 0,
        checks: [
          { command: before, ok: code === 0, exitCode: code },
          { command: after, ok: false, exitCode: null, afterMerge: true },
        ],
      });
    },
  );

  it.each(['studio', 'detached'])(
    'keeps the primary checkout when main is not checked out (%s)',
    async (branch) => {
      const { root, tree } = product(true);
      if (branch === 'detached') git(root, 'checkout', '--detach');
      else git(root, 'checkout', '-qb', branch);
      expect(checkoutRoot(tree)).toBe(root);
      const scope = commandEnvironment(tree, { ...process.env, ...values });
      expect(scope.linked).toBe(true);
      for (const key of Object.keys(values)) expect(scope.environment[key]).toBeUndefined();
      const out = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
      const result = await changeResult(
        'C-001',
        { check: true, json: true },
        async () => inventory,
        tree,
      );
      expect(result).toMatchObject({
        ok: true,
        checks: [{ ok: true }, { afterMerge: true, ok: false }],
      });
      for (const value of Object.values(values))
        expect(JSON.stringify(out.mock.calls)).not.toContain(value);
    },
  );

  it('fails closed before starting a child when its product checkout cannot be found', () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-fu28-'));
    roots.push(root);
    expect(() => commandEnvironment(root, values)).toThrow(
      'The product checkout could not be found; checks have stopped.',
    );
    const start = vi.fn(() => child());
    const runner = new Runner(root, start);
    runner.run('snapshot', { program: 'ape', args: ['prototype', 'snapshot'], json: true });
    expect(start).not.toHaveBeenCalled();
    expect(runner.all().snapshot?.state).toBe('failed');
  });

  it('keeps public configuration and short values readable while hiding longer credentials', () => {
    const { root } = product(true);
    put(
      root,
      '.env',
      'APE_ENV=development\nAPE_API_PORT=1\nAPE_API_HOST=localhost\nAPE_ADMIN_URL=http://localhost:4301\nUNKNOWN_CREDENTIAL=x\n',
    );
    const scope = commandEnvironment(root, {});
    expect(scope.redact('login-1 localhost:4301 http://localhost:4301 development x')).toBe(
      'login-1 localhost:4301 http://localhost:4301 development x',
    );
    put(
      root,
      '.env',
      'APE_APP_URL=https://user:password@192.0.2.1\nAPE_ADMIN_URL=https://192.0.2.2/?token=private\nUNKNOWN_CREDENTIAL=1\n',
    );
    const privateScope = commandEnvironment(root, {});
    expect(privateScope.redact('https://user:password@192.0.2.1')).toBe('[redacted]');
    expect(privateScope.redact('https://192.0.2.2/?token=private')).toBe('[redacted]');
    expect(privateScope.redact('1')).toBe('1');
  });

  it.each(['file', 'shell'])(
    'ignores whitespace-only %s values while hiding padded and trimmed secrets',
    (source) => {
      const { root } = product(true);
      put(root, '.env', source === 'file' ? 'BLANK="      "\nTOKEN="  s3cr3t-value  "\n' : '');
      const scope = commandEnvironment(
        root,
        source === 'shell' ? { BLANK: '      ', TOKEN: '  s3cr3t-value  ' } : {},
      );
      expect(scope.hidden).toEqual(['  s3cr3t-value  ', 's3cr3t-value']);
      expect(scope.redact('before      after')).toBe('before      after');
      expect(scope.redact('<  s3cr3t-value  /s3cr3t-value>')).toBe('<[redacted]/[redacted]>');
      const stream = new Redactor(scope.hidden);
      expect(
        stream.write(Buffer.from('<  s3cr3t-value  /s3cr3t-value/      >')) + stream.end(),
      ).toBe('<[redacted]/[redacted]/      >');
    },
  );

  it('redacts secrets split at every byte, including UTF-8, without swallowing ordinary text', () => {
    const secret = 'private-秘密-value';
    const bytes = Buffer.from(`before ${secret} after`);
    for (let split = 1; split < bytes.length; split++) {
      const stream = new Redactor([secret]);
      expect(
        stream.write(bytes.subarray(0, split)) + stream.write(bytes.subarray(split)) + stream.end(),
      ).toBe('before [redacted] after');
    }
  });

  it('streams a passing check larger than five MiB, with no execution output limit', async () => {
    const { tree } = product(true);
    put(
      tree,
      'noisy.cjs',
      `process.stdout.write('Z'.repeat(5 * 1024 * 1024 + 1)); process.stderr.write(process.env.FU28_SECRET || '');`,
    );
    const file = 'plan/changes/C-001-first.md';
    put(
      tree,
      file,
      readFileSync(join(tree, file), 'utf8').replace('node probe.cjs', 'node noisy.cjs'),
    );
    let count = 0;
    let leaked = false;
    const out = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      count += Buffer.byteLength(chunk);
      leaked ||= String(chunk).includes(sentinel);
      return true;
    });
    const result = await changeResult(
      'C-001',
      { check: true, json: true },
      async () => inventory,
      tree,
    );
    expect(result.ok).toBe(true);
    expect(count).toBeGreaterThan(5 * 1024 * 1024);
    expect(out.mock.calls.length).toBeGreaterThan(2);
    expect(leaked).toBe(false);
  }, 20_000);

  it('keeps shell quoting and dependent commands intact when splitting a declared check', () => {
    expect(
      deferredCheck(
        'node -e "console.log(\'a && b\')" && pnpm ape prototype snapshot --scene "login-1" && pnpm test',
      ),
    ).toEqual({
      before: 'node -e "console.log(\'a && b\')"',
      after: 'pnpm ape prototype snapshot --scene "login-1" && pnpm test',
    });
    expect(deferredCheck('pnpm test || pnpm ape prototype snapshot --scene login')).toEqual({
      after: 'pnpm test || pnpm ape prototype snapshot --scene login',
    });
  });
});

// These tests make several Git round trips; their deadline must exceed each 10-second wait.
describe('the studio runner validates main', { timeout: 30_000 }, () => {
  it('keeps a passing declared scene and its dependent command before the full ship snapshot', async () => {
    const { root, tree } = product(true);
    const file = 'plan/changes/C-001-first.md';
    const command = 'pnpm ape prototype snapshot --scene "login-1" && node -e "process.exit(0)"';
    put(
      tree,
      file,
      readFileSync(join(tree, file), 'utf8').replace('pnpm ape prototype snapshot', command),
    );
    commit(tree);
    git(root, 'merge', '--no-ff', '--no-edit', 'change/C-001-first');
    const commitId = git(root, 'rev-parse', 'HEAD');
    const scene = child();
    const full = child();
    const start = vi.fn().mockReturnValueOnce(scene).mockReturnValueOnce(full);
    const runner = new Runner(root, start);
    const server = createUiServer(options(root, runner));
    await listenLocal(server, 0);
    try {
      const pending = checkAfterMerge(
        root,
        { ok: true, commit: commitId },
        undefined,
        undefined,
        'C-001',
      );
      await vi.waitFor(() => expect(start).toHaveBeenCalledOnce(), { timeout: 10_000 });
      expect(start.mock.calls[0]).toMatchObject([{ program: 'shell', args: [command] }, root]);
      scene.emit('close', 0);
      await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2), { timeout: 10_000 });
      expect(start.mock.calls[1]).toMatchObject([
        {
          program: 'ape',
          args: ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
          validationCommit: commitId,
        },
        root,
      ]);
      expect((await postMergeRun(root, runner.all()))?.state).toBe('running');
      done(full, snapshot);
      expect(await pending).toMatchObject({ ok: true });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('uses the runner in checkout A with main in B and refreshes a failed gate by manual Snapshot', async () => {
    const { root, tree } = product(true);
    git(root, 'checkout', '-qb', 'studio');
    const main = join(root, '.ape/worktrees/main');
    git(root, 'worktree', 'add', main, 'main');
    git(main, 'merge', '--no-ff', '--no-edit', 'change/C-001-first');
    const commitId = git(main, 'rev-parse', 'HEAD');
    const first = child();
    const retry = child();
    const ordinary = child();
    const start = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(retry)
      .mockReturnValueOnce(ordinary);
    const runner = new Runner(root, start);
    const config = options(root, runner);
    const server = createUiServer(config);
    await listenLocal(server, 0);
    try {
      const pending = checkAfterMerge(
        root,
        { ok: true, commit: commitId },
        undefined,
        undefined,
        'C-001',
      );
      await vi.waitFor(() => expect(start).toHaveBeenCalledOnce(), { timeout: 10_000 });
      expect(start.mock.calls[0]).toMatchObject([{ cwd: main, validationCommit: commitId }, main]);
      expect(start.mock.calls[0]?.[0].environment.FU28_SECRET).toBeUndefined();
      expect(git(tree, 'rev-parse', 'HEAD')).toBe(git(main, 'rev-parse', 'HEAD^2'));
      done(
        first,
        { ...snapshot, ok: false, problems: [{ scene: 'login-1', detail: 'too faint' }] },
        1,
      );
      expect(mergeView(await pending)).toMatchObject({
        ok: false,
        detail: expect.stringContaining('login-1'),
      });
      expect((await postMergeRun(root, runner.all()))?.state).toBe('failed');
      const route = coreRoutes(config).find((entry) => entry.path === '/api/run');
      const manual = route?.handle({ body: async () => ({ id: 'snapshot' }) } as UiRequest);
      await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2), { timeout: 10_000 });
      done(retry, snapshot);
      expect(await manual).toMatchObject({ status: 202 });
      expect((await postMergeRun(root, runner.all()))?.state).toBe('passed');
      expect(git(main, 'status', '--porcelain')).toBe('');
      put(main, '.env', 'FU28_SECRET=main-checkout-own-setting');
      const full = route?.handle({ body: async () => ({ id: 'snapshot' }) } as UiRequest);
      await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(3), { timeout: 10_000 });
      expect(start.mock.calls[2]?.[0]).toMatchObject({
        program: 'ape',
        environment: { FU28_SECRET: 'main-checkout-own-setting' },
      });
      expect(start.mock.calls[2]?.[0].validationCommit).toBeUndefined();
      done(ordinary, snapshot);
      await full;
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('runs declared scene arguments after merge, then a manual full Snapshot can prove the same HEAD', async () => {
    const { root, tree } = product(true);
    const file = 'plan/changes/C-001-first.md';
    put(
      tree,
      file,
      readFileSync(join(tree, file), 'utf8').replace(
        'pnpm ape prototype snapshot',
        'pnpm ape prototype snapshot --scene missing-scene',
      ),
    );
    commit(tree);
    git(root, 'merge', '--no-ff', '--no-edit', 'change/C-001-first');
    const commitId = git(root, 'rev-parse', 'HEAD');
    const failed = child();
    const repeated = child();
    const start = vi.fn().mockReturnValueOnce(failed).mockReturnValueOnce(repeated);
    const runner = new Runner(root, start);
    const config = options(root, runner);
    const server = createUiServer(config);
    await listenLocal(server, 0);
    try {
      const pending = checkAfterMerge(
        root,
        { ok: true, commit: commitId },
        undefined,
        undefined,
        'C-001',
      );
      await vi.waitFor(() => expect(start).toHaveBeenCalledOnce(), { timeout: 10_000 });
      expect(start.mock.calls[0]).toMatchObject([
        { program: 'shell', args: ['pnpm ape prototype snapshot --scene missing-scene'] },
        root,
      ]);
      failed.stderr?.emit('data', 'No scene "missing-scene" in prototype/scenes.ts');
      failed.emit('close', 2);
      expect(mergeView(await pending)).toMatchObject({
        ok: false,
        detail: expect.stringContaining('missing-scene'),
      });
      runner.record('snapshot', { state: 'passed' });
      expect((await postMergeRun(root, runner.all()))?.state).toBe('failed');
      const manual = coreRoutes(config)
        .find((entry) => entry.path === '/api/run')
        ?.handle({ body: async () => ({ id: 'snapshot' }) } as UiRequest);
      await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2), { timeout: 10_000 });
      expect(start.mock.calls[1]?.[0]).toMatchObject({
        program: 'ape',
        args: ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
      });
      done(repeated, snapshot);
      await manual;
      expect((await postMergeRun(root, runner.all()))?.state).toBe('passed');
      expect(start).toHaveBeenCalledTimes(2);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
