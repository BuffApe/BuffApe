import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testEnv } from '@buffcore/server/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { newestReport } from './commands/prototype/report.ts';
import { commandEnvironment } from './commands/ui/command-environment.ts';
import { postMergeRun } from './commands/ui/post-merge.ts';
import { startChild } from './commands/ui/runner.ts';
import { readSnapshotEvidence, writeSnapshotEvidence } from './commands/ui/snapshot-evidence.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';
import { evidence, prove, studio } from './test/snapshot-evidence-fixture.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  clearProducts();
});

it('durable failure beats a cached passing runner result for HEAD', async () => {
  const { root } = product(true);
  const record = evidence(root, 'failed');
  await writeSnapshotEvidence(root, record);
  expect(
    (await postMergeRun(root, { [`post-merge:${record.commit}`]: { state: 'passed' } }))?.state,
  ).toBe('failed');
});

it('an ordinary real Snapshot keeps reports and runs.snapshot in the prototype review flow', async () => {
  const { root } = product(true);
  put(root, 'buffcore.config.ts', 'export default { locales: ["en"] };');
  const env = testEnv();
  put(
    root,
    '.env',
    Object.entries(env)
      .filter(([, v]) => typeof v === 'string')
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
  );
  commit(root);
  await prove(root);
  const ui = await studio(root, startChild);
  try {
    expect((await ui.post('/api/run', { id: 'snapshot' })).status).toBe(202);
    expect(ui.runner.all().snapshot?.state).toBe('passed');
    expect(await newestReport(root)).toBeTruthy();
    expect(existsSync(join(root, 'prototype/snapshots'))).toBe(true);
    expect(readSnapshotEvidence(root)).toMatchObject({
      state: 'record',
      evidence: { commit: git(root, 'rev-parse', 'HEAD'), result: 'passed' },
    });
  } finally {
    await ui.close();
  }
}, 40_000);

it('both skill copies name the shared merge command', () => {
  for (const file of [
    '.claude/skills/ape-plan-change/SKILL.md',
    'plugins/buffcore/skills/ape-plan-change/SKILL.md',
  ]) {
    const text = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
    expect(text).toContain('merge through `pnpm ape change merge C-012`');
    expect(text).not.toContain('git merge --no-ff');
  }
});

it('redacts longer shell settings and credentials without hiding short values or public configuration', () => {
  const { root } = product();
  put(root, '.env', '');
  const secret = 'fu28-shell-private-only';
  const database = 'postgres://fixture:private@192.0.2.1/test';
  const scope = commandEnvironment(root, {
    FU28_SECRET: secret,
    DATABASE_URL: database,
    UNKNOWN_SETTING: '§',
    APE_AI_MODE: 'fixture',
    APE_API_PORT: '1',
    FORCE_COLOR: '0',
    NODE_DISABLE_COMPILE_CACHE: '1',
    NPM_PACKAGE_FILES_0: 'bin',
    DEV: '1',
    SSR: '1',
    BASE_URL: '/',
  });
  expect(scope.environment).toMatchObject({ FU28_SECRET: secret, DATABASE_URL: database });
  expect(scope.redact(`bin/login-1 fixture /route ${secret} ${database} §`)).toBe(
    'bin/login-1 fixture /route [redacted] [redacted] §',
  );
});
