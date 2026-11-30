import { spawn } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { checkAfterMerge } from './commands/ui/post-merge.ts';
import { releaseApproval } from './commands/ui/release-approval.ts';
import type { DiagnosticRun } from './commands/ui/snapshot-diagnostics.ts';
import * as evidenceModule from './commands/ui/snapshot-evidence.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import { child, clearProducts, git, product } from './test/change-environment-fixture.ts';
import { diagnosticRun } from './test/snapshot-diagnostics.ts';
import { prove, studio } from './test/snapshot-evidence-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clearProducts();
});

function denyDeletion(root: string, file: string) {
  const holder = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$f = [IO.File]::Open($env:APE_TEST_EVIDENCE, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read); try { [Console]::WriteLine("ready"); [Console]::In.ReadLine() | Out-Null } finally { $f.Dispose() }',
    ],
    { cwd: root, env: snapshotEnvironment({ APE_TEST_EVIDENCE: file }), windowsHide: true },
  );
  let output = '';
  holder.stdout.on('data', (chunk) => {
    output += String(chunk);
  });
  const closed = new Promise((resolve) => holder.once('close', resolve));
  return {
    ready: () => vi.waitFor(() => expect(output).toContain('ready'), { timeout: 5_000 }),
    release: async () => {
      holder.kill();
      await closed;
    },
  };
}

it.each(['en', 'es'])(
  'a merge landing during Snapshot names its commit and the retry in %s',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const { root } = product(true);
    const old = git(root, 'rev-parse', 'HEAD');
    let finish!: (run: DiagnosticRun) => void;
    const pending = new Promise<DiagnosticRun>((resolve) => {
      finish = resolve;
    });
    const snapshot = vi.fn(async () => pending);
    const validating = checkAfterMerge(root, { ok: true, commit: old }, snapshot);
    const ui = await studio(root);
    try {
      await vi.waitFor(() => expect(snapshot).toHaveBeenCalledOnce(), { timeout: 10_000 });
      const response = await ui.post('/api/merge', { change: 'C-001' });
      const head = git(root, 'rev-parse', 'HEAD');
      expect(head).not.toBe(old);
      expect(response.status).toBe(409);
      const result = (await response.json()) as { commit: string; detail: string };
      expect(result.commit).toBe(head);
      expect(result.detail).toContain(head);
      expect(result.detail).toContain(
        locale === 'en' ? 'Run Snapshot again on main' : 'Ejecuta Captura de nuevo en main',
      );
    } finally {
      finish(diagnosticRun({ state: 'failed' }));
      await validating;
      await ui.close();
    }
  },
  30_000,
);

it.each(['en', 'es'])('aborted and missing runners have a plain reason in %s', async (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const { root } = product(true);
  const commit = git(root, 'rev-parse', 'HEAD');
  const stopped = new AbortController();
  stopped.abort();
  const cases = [
    {
      run: undefined,
      signal: undefined,
      reason:
        locale === 'en'
          ? 'No Snapshot runner is available'
          : 'No hay ningún ejecutor de capturas disponible',
    },
    {
      run: async () => diagnosticRun({ state: 'passed' }),
      signal: stopped.signal,
      reason: locale === 'en' ? 'was stopped before it completed' : 'se detuvo antes de terminar',
    },
    {
      run: async () => diagnosticRun({ state: 'failed' }),
      signal: undefined,
      reason: locale === 'en' ? 'supplied no diagnostic' : 'no proporcionó ningún diagnóstico',
    },
  ];
  for (const entry of cases) {
    const result = await checkAfterMerge(root, { ok: true, commit }, entry.run, entry.signal);
    expect(mergeView(result)).toMatchObject({ ok: false, detail: expect.any(String) });
    expect(result).not.toHaveProperty('output');
    expect(evidenceModule.readSnapshotEvidence(root)).toMatchObject({
      state: 'record',
      evidence: { result: 'failed', diagnostics: { findings: [], total: 0 } },
    });
  }
});

it('removes earlier passing evidence when its replacement cannot be written', async () => {
  const { root } = product(true);
  await prove(root);
  vi.spyOn(evidenceModule, 'writeSnapshotEvidence').mockRejectedValue(new Error('write refused'));
  const result = await checkAfterMerge(root, { ok: true, commit: git(root, 'rev-parse', 'HEAD') });
  expect(mergeView(result)).toMatchObject({
    ok: false,
    detail: expect.stringContaining('is closed'),
  });
  expect(evidenceModule.readSnapshotEvidence(root).state).toBe('missing');
  expect(releaseApproval(root).status).toBe(409);
});

it.skipIf(process.platform !== 'win32').each(['en', 'es'])(
  'a read-only passing record returns an honest failure in %s',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const { root } = product(true);
    await prove(root);
    const file = evidenceModule.snapshotFiles(root).evidence;
    const before = readFileSync(file, 'utf8');
    chmodSync(file, 0o444);
    const start = vi.fn(() => child());
    const ui = await studio(root, start);
    const holder = denyDeletion(root, file);
    try {
      await holder.ready();
      const response = await ui.post('/api/run', { id: 'snapshot' });
      expect(response.status).toBe(409);
      const text = ((await response.json()) as { error: string }).error;
      expect(text).not.toContain(file);
      expect(text).toContain(
        locale === 'en'
          ? 'Earlier passing Snapshot proof could not be removed'
          : 'No se pudo eliminar la prueba de captura anterior',
      );
      expect(text).not.toContain(locale === 'en' ? 'is closed' : 'queda cerrada');
      expect(readFileSync(file, 'utf8')).toBe(before);
      expect(start).not.toHaveBeenCalled();
      expect(releaseApproval(root).status).toBe(201);
    } finally {
      await holder.release();
      if (existsSync(file)) chmodSync(file, 0o600);
      await ui.close();
    }
  },
  20_000,
);
