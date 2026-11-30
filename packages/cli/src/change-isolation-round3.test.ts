import { linkSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mergeOne } from './commands/change-merge.ts';
import { commandEnvironment } from './commands/ui/command-environment.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { coreRoutes } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import {
  clearProducts,
  commit,
  git,
  product,
  put,
  values,
} from './test/change-environment-fixture.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  clearProducts();
});

describe('untrusted worktree checks', { timeout: 30_000 }, () => {
  it('removes inherited product secrets before the merge checker imports agent-owned code', async () => {
    const { root, tree } = product();
    for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
    const file = 'src/app.ts';
    put(
      tree,
      file,
      `if (${JSON.stringify(Object.keys(values))}.some(key => process.env[key])) throw new Error('A product value reached the check process');\n${readFileSync(join(tree, file), 'utf8')}`,
    );
    commit(tree);
    expect(await mergeOne(root, 'C-001')).toMatchObject({ ok: true, snapshotRequired: true });
  }, 30_000);
  it('does not inherit main settings, directly or through a descendant', async () => {
    const { root, tree } = product();
    for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
    const keys = JSON.stringify(Object.keys(values));
    put(
      tree,
      'descendant.cjs',
      `console.log(JSON.stringify(${keys}.map(k => process.env[k] ?? null)));`,
    );
    put(
      tree,
      'probe.cjs',
      `
      const fs = require('node:fs');
      const direct = ${keys}.map(k => process.env[k] ?? null);
      const child = JSON.parse(require('node:child_process').execFileSync(process.execPath, ['descendant.cjs'], {encoding:'utf8'}));
      fs.writeFileSync('leak.txt', JSON.stringify({direct, child}));
      for (const value of direct.filter(Boolean)) {
        console.log([...value].reverse().join(''));
        console.log(value.slice(0, 3) + '\\x1b[0m' + value.slice(3));
      }
    `,
    );
    commit(tree);
    const second = join(root, '.ape/worktrees/C-002');
    git(root, 'worktree', 'add', '-qb', 'change/C-002-second', second);
    const runner = new Runner(root);
    const route = coreRoutes({
      product: 'Fixture',
      runner,
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      script: async () => '',
      plan: () => ({
        changes: [{ id: 'C-001', title: 'First', type: 'feature', milestone: 'M1' }],
        seeds: [],
        prototypeHome: false,
      }),
    }).find((entry) => entry.path === '/api/run');
    expect(
      await route?.handle({ body: async () => ({ id: 'change:C-001' }) } as UiRequest),
    ).toMatchObject({ status: 202 });
    await vi.waitFor(() => expect(runner.all()['change:C-001']?.state).toBe('passed'), {
      timeout: 25_000,
    });
    const empty = Object.keys(values).map(() => null);
    expect(JSON.parse(readFileSync(join(tree, 'leak.txt'), 'utf8'))).toEqual({
      direct: empty,
      child: empty,
    });
    const output = JSON.stringify(runner.all());
    const files = readdirSync(join(root, '.ape/worktrees'), {
      recursive: true,
      withFileTypes: true,
    });
    for (const value of Object.values(values)) {
      expect(output).not.toContain(value);
      expect(output).not.toContain([...value].reverse().join(''));
      for (const file of files.filter((file) => file.isFile()))
        expect(readFileSync(join(file.parentPath, file.name), 'utf8')).not.toContain(value);
    }
  }, 30_000);

  it('uses only tracked example settings, never an ignored worktree environment or shell credential', () => {
    const { tree } = product();
    put(tree, '.env', 'OTHER_SECRET=planted\n');
    const scope = commandEnvironment(tree, {
      ...process.env,
      ...values,
      OTHER_SECRET: 'shell-private',
      NODE_OPTIONS: '--inspect',
    });
    expect(scope.environment.FU28_EXAMPLE).toBe('worktree-example');
    for (const key of [...Object.keys(values), 'OTHER_SECRET', 'NODE_OPTIONS'])
      expect(scope.environment[key]).toBeUndefined();
    put(tree, '.env.example', 'FU28_EXAMPLE=own-edited-example\n');
    commit(tree);
    expect(commandEnvironment(tree).environment.FU28_EXAMPLE).toBe('own-edited-example');
  });

  it('does not follow an agent-planted example link to main secrets', () => {
    const { root, tree } = product();
    const example = join(tree, '.env.example');
    unlinkSync(example);
    linkSync(join(root, '.env'), example);
    try {
      const scope = commandEnvironment(tree, {});
      expect(scope.environment.FU28_EXAMPLE).toBe('worktree-example');
      for (const key of Object.keys(values)) expect(scope.environment[key]).toBeUndefined();
    } finally {
      unlinkSync(example);
      put(tree, '.env.example', 'FU28_EXAMPLE=worktree-example\n');
    }
  });

  it('keeps public configuration and short values readable while hiding longer credentials', () => {
    const { root } = product();
    put(
      root,
      '.env',
      'APE_S3_BUCKET=shop\nAPE_AI_MODE=fixture\nAPE_S3_ENDPOINT=http://192.0.2.1:4390\nAPE_DEV_SERVICES=external\nGOOGLE_VERTEX_LOCATION=global\nAPE_S3_SECRET_KEY=Q-secret\n',
    );
    expect(
      commandEnvironment(root, {}).redact(
        'shop fixture http://192.0.2.1:4390 external global Q-secret',
      ),
    ).toBe('shop fixture http://192.0.2.1:4390 external global [redacted]');
    expect(commandEnvironment(root, { APE_S3_REGION_ID: 'Q' }).redact('region Q')).toBe('region Q');
    const credentialUrl = 'https://user:password@192.0.2.1/?token=private';
    put(root, '.env', `APE_S3_ENDPOINT=${credentialUrl}\n`);
    expect(commandEnvironment(root, {}).redact(credentialUrl)).toBe('[redacted]');
  });
});
