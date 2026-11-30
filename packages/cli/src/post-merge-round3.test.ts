import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeResult } from './commands/change.ts';
import { mergeOne } from './commands/change-merge.ts';
import { resultOf } from './commands/ui/commands.ts';
import { checkAfterMerge, postMergeRun } from './commands/ui/post-merge.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { coreRoutes, createUiServer, listenLocal } from './commands/ui/server.ts';
import { writeSnapshotEvidence } from './commands/ui/snapshot-evidence.ts';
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
  sentinel,
  snapshot,
} from './test/change-environment-fixture.ts';
import { diagnosticRun } from './test/snapshot-diagnostics.ts';

const bin = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url));
const exec = promisify(execFile);
afterEach(() => {
  vi.unstubAllEnvs();
  clearProducts();
});

async function studio(root: string) {
  const process = child();
  const start = vi.fn(() => process);
  const runner = new Runner(root, start);
  const options = {
    token: 'fixture',
    product: 'Fixture',
    runner,
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const server = createUiServer(options);
  await listenLocal(server, 0);
  const manual = () =>
    coreRoutes(options)
      .find((route) => route.path === '/api/run')
      ?.handle({ body: async () => ({ id: 'snapshot' }) } as UiRequest);
  return {
    process,
    start,
    runner,
    manual,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('recoverable commit snapshot gates', () => {
  it('keeps an asked gate closed when main is no longer checked out', async () => {
    const { root } = product(true);
    const head = git(root, 'rev-parse', 'HEAD');
    await checkAfterMerge(root, { ok: true, commit: head }, async () =>
      diagnosticRun({ state: 'failed' }),
    );
    git(root, 'checkout', '-qb', 'studio');
    expect((await postMergeRun(root, {}))?.state).toBe('failed');
  });
  it.each(['restart', 'revert', 'CLI merge'])(
    'a full manual snapshot clears the gate after %s',
    async (mode) => {
      const { root, tree } = product(true);
      if (mode === 'CLI merge')
        expect(await mergeOne(root, 'C-001')).toMatchObject({ ok: true, snapshotRequired: true });
      else {
        git(root, 'merge', '--no-ff', '--no-edit', 'change/C-001-first');
        const merged = git(root, 'rev-parse', 'HEAD');
        expect(
          await checkAfterMerge(
            root,
            { ok: true, commit: merged },
            async () => diagnosticRun({ state: 'failed', output: 'welcome: cut off' }),
            undefined,
            'C-001',
          ),
        ).toMatchObject({ ok: false });
        if (mode === 'revert') git(root, 'revert', '-m', '1', '--no-edit', merged);
        // A new runner has no old in-memory runs; the requested gate survives.
        expect((await postMergeRun(root, {}))?.state).toBe('failed');
      }
      const head = git(root, 'rev-parse', 'HEAD');
      const ui = await studio(root);
      try {
        const pending = ui.manual();
        await vi.waitFor(() => expect(ui.start).toHaveBeenCalledOnce(), { timeout: 10_000 });
        expect(ui.start.mock.calls[0]).toMatchObject([
          { cwd: root, validationCommit: head, environment: { FU28_SECRET: sentinel } },
          root,
        ]);
        done(ui.process, snapshot);
        expect(await pending).toMatchObject({ status: 202 });
        expect((await postMergeRun(root, ui.runner.all()))?.state).toBe('passed');
        expect((await postMergeRun(root, {}))?.state).toBe('passed');
        expect(git(root, 'status', '--porcelain')).toBe('');
        expect(git(tree, 'status', '--porcelain')).toBe('');
      } finally {
        await ui.close();
      }
    },
    30_000,
  );

  it('never uses a passing manual snapshot of another commit for the current main', async () => {
    const { root } = product(true);
    await writeSnapshotEvidence(root, {
      commit: git(root, 'rev-parse', 'HEAD'),
      result: 'failed',
      at: new Date().toISOString(),
    });
    const ui = await studio(root);
    try {
      const pending = ui.manual();
      await vi.waitFor(() => expect(ui.start).toHaveBeenCalledOnce(), { timeout: 10_000 });
      put(root, 'later.txt', 'later');
      commit(root);
      done(ui.process, snapshot);
      await pending;
      expect((await postMergeRun(root, ui.runner.all()))?.state).toBe('failed');
      expect((await postMergeRun(root, {}))?.state).toBe('failed');
    } finally {
      await ui.close();
    }
  });

  it('requires a clean main before running a manual snapshot', async () => {
    const { root } = product(true);
    await writeSnapshotEvidence(root, {
      commit: git(root, 'rev-parse', 'HEAD'),
      result: 'failed',
      at: new Date().toISOString(),
    });
    put(root, 'uncommitted.txt', 'edit');
    const ui = await studio(root);
    try {
      await ui.manual();
      expect(ui.start).not.toHaveBeenCalled();
      expect((await postMergeRun(root, ui.runner.all()))?.state).toBe('failed');
    } finally {
      await ui.close();
    }
  });

  it('refuses a manual snapshot while the merge snapshot runs without deleting its running entry', async () => {
    const { root } = product(true);
    const head = git(root, 'rev-parse', 'HEAD');
    const ui = await studio(root);
    try {
      const pending = checkAfterMerge(root, { ok: true, commit: head });
      await vi.waitFor(() => expect(ui.start).toHaveBeenCalledOnce(), { timeout: 10_000 });
      expect(await ui.manual()).toMatchObject({ status: 409 });
      expect(ui.start).toHaveBeenCalledOnce();
      expect(ui.runner.all()[`post-merge:${head}`]?.state).toBe('running');
      done(ui.process, snapshot);
      expect(await pending).toMatchObject({ ok: true });
    } finally {
      await ui.close();
    }
  });
});

describe('the CLI merge snapshot obligation', () => {
  it.each([
    ['en', false],
    ['en', true],
    ['es', false],
    ['es', true],
  ] as const)(
    'explains the settings scope in the check, Work card and merge result (%s, deferred=%s)',
    async (locale, deferred) => {
      vi.stubEnv('LC_ALL', locale);
      const { root, tree } = product(true);
      if (!deferred) {
        const file = 'plan/changes/C-001-first.md';
        put(
          tree,
          file,
          readFileSync(join(tree, file), 'utf8').replace('  - pnpm ape prototype snapshot\n', ''),
        );
        commit(tree);
      }
      const settings =
        locale === 'en'
          ? "Checks ran without the product's settings. Checks have your own file access. This development computer's .env must contain only development and sandbox values, never production secrets."
          : 'Las comprobaciones se ejecutaron sin la configuración del producto. Las comprobaciones tienen tu mismo acceso a los archivos. El archivo .env de este equipo de desarrollo solo debe contener valores de desarrollo y de pruebas, nunca secretos de producción.';
      const snapshot =
        locale === 'en'
          ? 'The screen snapshot runs after the merge, on main.'
          : 'La captura de pantallas se ejecuta después de integrar, en main.';
      const expected = deferred ? `${settings} ${snapshot}` : settings;
      const checked = await changeResult(
        'C-001',
        { check: true, json: true },
        async () => inventory,
        tree,
      );
      expect(checked.message).toBe(expected);
      expect(resultOf('change:C-001', 0, JSON.stringify(checked)).output).toBe(expected);
      expect(await mergeOne(root, 'C-001')).toMatchObject({ ok: true, message: expected });
    },
    30_000,
  );

  it.each([
    ['en', true, false],
    ['en', true, true],
    ['en', false, false],
    ['en', 'main', false],
    ['es', true, false],
    ['es', true, true],
    ['es', false, false],
    ['es', 'main', false],
  ] as const)(
    'reminds every prototype merge to run Snapshot (%s, prototype=%s, deferred=%s)',
    async (locale, prototype, deferred) => {
      vi.stubEnv('LC_ALL', locale);
      const { root, tree } = product(prototype === true);
      if (prototype === 'main') {
        put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
        commit(root);
      }
      if (!deferred) {
        const file = 'plan/changes/C-001-first.md';
        put(
          tree,
          file,
          readFileSync(join(tree, file), 'utf8').replace('  - pnpm ape prototype snapshot\n', ''),
        );
        commit(tree);
      }
      const result = await exec(process.execPath, [bin, 'change', 'merge', 'C-001'], {
        cwd: root,
        windowsHide: true,
      });
      expect(result.stdout).toContain(locale === 'en' ? 'Merged C-001:' : 'Integrado C-001:');
      expect(result.stdout).toContain(
        locale === 'en'
          ? "Checks ran without the product's settings."
          : 'Las comprobaciones se ejecutaron sin la configuración del producto.',
      );
      expect(
        result.stdout.includes(
          locale === 'en'
            ? 'The screen snapshot runs after the merge, on main.'
            : 'La captura de pantallas se ejecuta después de integrar, en main.',
        ),
      ).toBe(deferred);
      expect(
        result.stdout.includes(
          locale === 'en'
            ? 'Open the studio and run Snapshot.'
            : 'Abre el estudio y ejecuta Captura.',
        ),
      ).toBe(Boolean(prototype));
      expect(git(root, 'rev-parse', 'HEAD^2')).toBe(git(tree, 'rev-parse', 'HEAD'));
    },
    30_000,
  );
});
