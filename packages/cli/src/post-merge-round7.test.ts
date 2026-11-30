import { readFileSync } from 'node:fs';
import { workbenchApi } from '@buffcore/contracts/workbench';
import { afterEach, expect, it, vi } from 'vitest';
import { Runner, type Start } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import {
  readSnapshotEvidence,
  snapshotFiles,
  writeSnapshotEvidence,
} from './commands/ui/snapshot-evidence.ts';
import { Stack } from './commands/ui/stack.ts';
import { child, clearProducts, git, product, put } from './test/change-environment-fixture.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  clearProducts();
});

it.each(['en', 'es'])(
  'returns unknown-lock recovery instructions from POST /api/run in %s',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const { root } = product(true);
    const gate = {
      version: 1 as const,
      commit: git(root, 'rev-parse', 'HEAD'),
      result: 'failed' as const,
      at: new Date().toISOString(),
    };
    await writeSnapshotEvidence(root, gate);
    const lock = snapshotFiles(root).lock;
    put(root, '.git/ape-snapshot-validation.lock', '{}');
    const start = vi.fn<Start>(() => child());
    const server = createUiServer({
      token: 'fixture',
      product: 'Fixture',
      runner: new Runner(root, start),
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      script: async () => '',
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    });
    const port = await listenLocal(server, 0);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [workbenchApi.tokenHeader]: 'fixture' },
        body: JSON.stringify({ id: 'snapshot' }),
      });
      const error =
        locale === 'en'
          ? 'The action could not finish; check its lock and try again.'
          : 'La acci\u00f3n no pudo terminar; revisa su bloqueo y vuelve a intentarlo.';
      expect(response.status).toBe(409);
      expect(await response.text()).toBe(JSON.stringify({ error }));
      expect(start).not.toHaveBeenCalled();
      expect(readFileSync(lock, 'utf8')).toBe('{}');
      expect(await readSnapshotEvidence(root)).toEqual({ state: 'record', evidence: gate });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
