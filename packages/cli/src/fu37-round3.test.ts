import { type ChildProcess, spawn } from 'node:child_process';
import { request } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkedCheckout } from './commands/ui/prototype-review.ts';
import { prototypeSnapshotRoute } from './commands/ui/prototype-snapshot.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner, stopTree } from './commands/ui/runner.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import type { Stack } from './commands/ui/stack.ts';
import {
  clearManualSnapshots,
  endProcess,
  gone,
  hangingSnapshot,
  manualSnapshotFixture,
} from './test/manual-snapshot-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

afterEach(async () => {
  vi.unstubAllEnvs();
  await clearManualSnapshots();
});
// Real Git worktrees and HTTP requests are slower under Windows coverage instrumentation.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const asked = (body: unknown) => ({ body: async () => body }) as unknown as UiRequest;
/** A studio opened in `root`, as `ape ui` there would serve it. */
function studioAt(root: string) {
  const stack = { info: () => ({ answers: { app: true, admin: true, api: true } }) } as Stack;
  const snapshot = prototypeSnapshotRoute({ runner: new Runner(root), stack });
  return {
    read: async () =>
      (await snapshot.handle(asked({ action: 'read', change: 'C-001' }))).body as Record<
        string,
        unknown
      > & { source: { checkout: string } },
    record: () => {
      try {
        snapshot.record('C-001');
      } catch (error) {
        expect(error).toBeInstanceOf(LinkedCheckout);
        return (error as Error).message;
      }
      throw new Error('Recorded a linked change');
    },
    save: async () => {
      const answer = await saveRoute(root).handle(asked({ step: 'prototype', change: 'C-001' }));
      return String((answer.body as { detail?: unknown }).detail);
    },
  };
}

const words = {
  en: { here: 'in this folder', there: 'in that folder', nothing: 'Nothing was saved.' },
  es: { here: 'en esta carpeta', there: 'en esa carpeta', nothing: 'No se guardó nada.' },
};

describe.each(['en', 'es'] as const)('%s: a change kept in its own checkout', (locale) => {
  const { here, there, nothing } = words[locale];
  // The studio takes and saves the snapshot there; only the version is recorded in a terminal.
  const steps = ['pnpm ape prototype version C-001 --why'];
  it('names the terminal steps there, from main and from the studio opened in it', async () => {
    vi.stubEnv('LC_ALL', locale === 'es' ? 'es_ES.UTF-8' : 'en_US.UTF-8');
    const f = await manualSnapshotFixture();
    const tree = f.linked();
    const main = studioAt(f.root);
    expect(await main.read()).toMatchObject({ linked: true, source: { checkout: tree } });
    expect((await main.read()).here).toBeUndefined();
    for (const text of [main.record(), await main.save()]) {
      expect(text).toContain(tree);
      expect(text).toContain(there);
      for (const step of steps) expect(text).toContain(step);
      expect(text).not.toContain('ape ui');
    }
    expect(await main.save()).toMatch(new RegExp(`^${nothing}`));
    // The studio opened in that checkout is the folder: it names no path, never itself.
    const own = studioAt(tree);
    expect(await own.read()).toMatchObject({
      linked: true,
      here: true,
      source: { checkout: tree },
    });
    for (const text of [own.record(), await own.save()]) {
      expect(text).not.toContain(tree);
      expect(text).toContain(here);
      for (const step of steps) expect(text).toContain(step);
    }
  });
});

it('stops a running snapshot when close() is called, though a request is still open', async () => {
  let child: ChildProcess | undefined;
  let grandchild: number | undefined;
  const f = await manualSnapshotFixture(
    undefined,
    (_spec, cwd) => {
      child = spawn(process.execPath, ['-e', hangingSnapshot()], {
        cwd,
        env: snapshotEnvironment(),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return child;
    },
    stopTree,
  );
  // A request whose body never ends keeps its connection, and the server's 'close' event, waiting.
  const open = request({
    host: '127.0.0.1',
    port: f.port,
    method: 'POST',
    path: '/api/prototype/snapshot',
    headers: { 'x-ape-token': 'fixture', origin: `http://127.0.0.1:${f.port}` },
  });
  open.on('error', () => {});
  try {
    await f.start();
    grandchild = await f.grandchild();
    expect((await f.read()).status).toBe('running');
    open.write('{');
    await new Promise((done) => setTimeout(done, 50));
    f.server.close();
    expect(await gone(child?.pid)).toBe(true);
    // As for a limit: elsewhere the child is stopped alone; Windows stops the whole tree.
    if (process.platform === 'win32') expect(await gone(grandchild)).toBe(true);
  } finally {
    open.destroy();
    if (child) stopTree(child, false, true);
    endProcess(grandchild);
  }
});
