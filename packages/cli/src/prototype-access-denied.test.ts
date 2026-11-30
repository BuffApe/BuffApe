import * as syncFs from 'node:fs';
import * as fs from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { afterEach, expect, it, vi } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { dataResult } from './commands/prototype/data.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { isLinkedCheckout } from './commands/prototype/snapshot-env.ts';
import { freePorts } from './commands/prototype/snapshot-servers.ts';
import { setup } from './commands/prototype/snapshot-setup.ts';
import { takeRunLocks } from './commands/prototype/snapshot-slots.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { SnapshotBusy, takeSnapshotLock } from './commands/ui/snapshot-lock.ts';
import { failedSnapshotResult } from './commands/ui/snapshot-problems.ts';
import { diagnosticsText } from './commands/ui/snapshot-view.ts';

vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof fs>()),
  readdir: vi.fn(),
}));
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof syncFs>();
  return { ...actual, writeFileSync: vi.fn(actual.writeFileSync) };
});
vi.mock('./commands/prototype/versions.ts', () => ({
  approvedVersion: () => ({ commit: 'fixture' }),
  versionSnapshot: () => ({ model: { records: [], relationships: [] }, snapshot: 'fixture' }),
}));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => import.meta.dirname,
}));
vi.mock('./commands/prototype/snapshot-setup.ts', async (original) => {
  const actual = await original<typeof import('./commands/prototype/snapshot-setup.ts')>();
  return { ...actual, setup: vi.fn(actual.setup) };
});
vi.mock('./commands/design/state.ts', () => ({ designState: vi.fn() }));
vi.mock('./commands/safe-git.ts', async (original) => ({
  ...(await original<typeof import('./commands/safe-git.ts')>()),
  hostGitSync: vi.fn(() => import.meta.dirname),
  hostGitBytes: vi.fn(() => Buffer.from('')),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(setup).mockReset();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
});

const denied = (code = 'EACCES') => Object.assign(new Error('private fixture path'), { code });

it('fails a data check with instructions when the sample folder cannot be read', async () => {
  vi.mocked(fs.readdir).mockRejectedValueOnce(denied());
  await expect(dataResult('fixture', { change: 'C-001', check: true })).rejects.toThrow(
    'Access to Git history or sample data was denied. From this change’s worktree, run `pnpm ape prototype data --check --change C-001`',
  );
});

it('names a blocked Chromium launch and local port reservation', async () => {
  vi.spyOn(chromium, 'launch').mockRejectedValueOnce(new Error('browserType.launch: spawn EPERM'));
  await expect(launchBrowser()).rejects.toThrow('Access to start Playwright’s Chromium was denied');
  await expect(
    freePorts(1, async () => {
      throw denied();
    }),
  ).rejects.toThrow('Access to open a localhost port for the snapshot was denied');
});

it.each([
  {
    key: 'prototype.snapshotGitAccess',
    en: 'Git metadata was denied',
    es: 'metadatos de Git del árbol de trabajo',
    refuse() {
      vi.mocked(hostGitSync).mockImplementationOnce(() => {
        throw denied();
      });
    },
  },
  {
    key: 'prototype.portAccess',
    en: 'open a localhost port',
    es: 'abrir un puerto local',
    refuse() {
      vi.mocked(setup).mockImplementationOnce(async () => {
        await freePorts(1, async () => {
          throw denied();
        });
        throw new Error('Port was not denied');
      });
    },
  },
  {
    key: 'prototype.browserAccess',
    en: 'start Playwright’s Chromium',
    es: 'iniciar Chromium de Playwright',
    refuse() {
      vi.spyOn(chromium, 'launch').mockRejectedValueOnce(denied('EPERM'));
      vi.mocked(setup).mockImplementationOnce(async () => {
        await launchBrowser();
        throw new Error('Chromium was not denied');
      });
    },
  },
])('preserves $key and its recovery command through capture', async ({ key, en, es, refuse }) => {
  vi.stubEnv('LC_ALL', 'en');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  refuse();
  await snapshot();
  expect(process.exitCode).toBe(2);
  const printed = log.mock.calls.flat().join('\n');
  expect(printed).toContain(en);
  expect(printed).toContain('`pnpm ape prototype snapshot` in your own terminal');
  expect(printed).not.toContain('private fixture path');

  vi.stubEnv('LC_ALL', 'es');
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  refuse();
  await snapshot({ json: true });
  expect(process.exitCode).toBe(2);
  const raw = write.mock.calls.map(([chunk]) => String(chunk)).join('');
  write.mockRestore();
  const json = JSON.parse(raw);
  const diagnostics = { findings: [], total: 0, sentence: key };
  expect(raw).not.toContain('private fixture path');
  expect(json).toMatchObject({ ok: false, diagnostics });
  expect(json.error).toContain(es);
  expect(json.error).toContain('`pnpm ape prototype snapshot` en tu terminal');
  const received = failedSnapshotResult(import.meta.dirname, raw);
  expect(received).toEqual(diagnostics);
  expect(diagnosticsText(received)).toBe(json.error);
});

it.each([
  ['en', 'Access to read sample data in prototype/data was denied.', 'in your own terminal'],
  [
    'es',
    'Se denegó el acceso de lectura a los datos de ejemplo en prototype/data.',
    'en tu terminal',
  ],
])('reports a denied snapshot data scan in %s', async (locale, message, terminal) => {
  vi.stubEnv('LC_ALL', locale);
  const root = import.meta.dirname;
  vi.mocked(setup).mockResolvedValue({
    root,
    checkout: { head: 'abc123', check() {} },
    scenes: { scenes: [] },
    servers: {},
  } as unknown as Awaited<ReturnType<typeof setup>>);
  vi.mocked(fs.readdir).mockRejectedValueOnce(denied());
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await snapshot();
  expect(vi.mocked(fs.readdir)).toHaveBeenCalledWith(expect.stringMatching(/prototype[/\\]data$/));
  expect(process.exitCode).toBe(2);
  const printed = output.mock.calls.flat().join('\n');
  expect(printed).toContain(message);
  expect(printed).toContain('pnpm ape prototype snapshot');
  expect(printed).toContain(terminal);
  expect(printed).not.toContain('EACCES');
});

it('distinguishes denied access to a snapshot lock from a busy checkout and releases its lease', async () => {
  const release = vi.fn();
  const take = vi
    .fn()
    .mockResolvedValueOnce({ release })
    .mockRejectedValueOnce(new SnapshotBusy({ cause: denied('EPERM') }))
    .mockRejectedValueOnce(new SnapshotBusy());
  await expect(takeRunLocks('fixture', take)).rejects.toThrow(
    'Access to the snapshot lock in the repository’s Git metadata was denied',
  );
  expect(release).toHaveBeenCalledOnce();
  expect(take).toHaveBeenCalledTimes(3);
});

it('takes the second snapshot slot when access to the first slot is denied', async () => {
  const own = { release: vi.fn() };
  const second = { release: vi.fn() };
  const take = vi
    .fn()
    .mockResolvedValueOnce(own)
    .mockRejectedValueOnce(denied())
    .mockResolvedValueOnce(second);
  const lease = await takeRunLocks('fixture', take);
  expect(take).toHaveBeenLastCalledWith(expect.stringMatching(/ape-snapshot-slot-2\.lock$/));
  expect(own.release).not.toHaveBeenCalled();
  lease.release();
  expect(second.release).toHaveBeenCalledOnce();
  expect(own.release).toHaveBeenCalledOnce();
});

it('reports the worktree Git metadata if Git cannot read it', () => {
  vi.mocked(hostGitSync).mockImplementationOnce(() => {
    throw Object.assign(new Error('fixture git call'), {
      stderr: Buffer.from('fatal: could not open worktree gitdir: Permission denied'),
    });
  });
  expect(() => isLinkedCheckout('fixture')).toThrow(
    'Access to the worktree’s Git metadata was denied',
  );
});

it('preserves a permission refusal from the actual lock writer', async () => {
  vi.mocked(syncFs.writeFileSync).mockImplementationOnce(() => {
    throw denied('EPERM');
  });
  const facts = {
    own: async () => ({ pid: 1, started: 'fixture' }),
    read: async () => null,
  };
  await expect(takeRunLocks('fixture', (file) => takeSnapshotLock(file, facts))).rejects.toThrow(
    'Access to the snapshot lock in the repository’s Git metadata was denied',
  );
});
