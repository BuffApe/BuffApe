import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkedCheckout, linkedCheckout } from './commands/ui/prototype-review.ts';
import { prototypeSnapshotRoute } from './commands/ui/prototype-snapshot.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import type { Stack } from './commands/ui/stack.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';

const bases: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true });
  await clearManualSnapshots();
});
// Real Git worktrees and HTTP requests are slower under Windows coverage instrumentation.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const stack = { info: () => ({ answers: { app: true, admin: true, api: true } }) } as Stack;
const asked = (body: unknown) => ({ body: async () => body }) as unknown as UiRequest;

/**
 * A product repository in the system's temporary folder, outside this checkout, at its path as
 * given (on Windows often a short 8.3 name, elsewhere sometimes a symlink), so only real-path
 * comparisons hold. C-002 has the studio's coding checkout; C-001 a person's own `git worktree add`.
 */
function product() {
  const base = mkdtempSync(join(tmpdir(), 'ape-fu37-r4-'));
  bases.push(base);
  const root = join(base, 'repo');
  mkdirSync(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
  const put = (path: string, text: string) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  git('init', '-qb', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '.no-hooks');
  put('.gitignore', '.ape/\n');
  put('buffcore.config.ts', 'export default {};');
  put('prototype/scenes.ts', 'export default { scenes: [] };');
  for (const [change, name] of [
    ['C-001', 'first'],
    ['C-002', 'second'],
  ])
    put(
      `plan/changes/${change}-${name}.md`,
      `---\nid: ${change}\ntitle: ${name}\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen:\n  - pnpm verify\n---\n${name}.\n`,
    );
  git('add', '.');
  git('commit', '-qm', 'fixture');
  // As ensureWorktree (chat/worktree.ts) makes it for coding, after approval on main.
  git(
    'worktree',
    'add',
    '-q',
    '-b',
    'change/C-002-second',
    join(root, '.ape', 'worktrees', 'C-002'),
  );
  git('worktree', 'add', '-q', '-b', 'change/C-001-first', join(base, 'C-001'));
  return {
    root,
    coding: realpathSync.native(join(root, '.ape', 'worktrees', 'C-002')),
    own: realpathSync.native(join(base, 'C-001')),
  };
}

/** A studio opened in `root`, as `ape ui` there would serve it, with its HTTP door for Record. */
async function studioAt(root: string) {
  const snapshot = prototypeSnapshotRoute({ runner: new Runner(root), stack });
  const server = createUiServer({
    token: 'fixture',
    product: 'Fixture',
    script: async () => '',
    runner: new Runner(root),
    stack,
    plan: () => ({
      changes: ['C-001', 'C-002'].map((id) => ({ id, title: id, type: 'feature', milestone: 'F' })),
      seeds: [],
      prototypeHome: true,
    }),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  return {
    read: async (change: string) =>
      (await snapshot.handle(asked({ action: 'read', change }))).body as Record<string, unknown>,
    record: (change: string) => {
      try {
        snapshot.record(change);
      } catch (error) {
        expect(error).toBeInstanceOf(LinkedCheckout);
        return (error as Error).message;
      }
      throw new Error('Recorded a linked change');
    },
    /** Record version's refusal, as the studio's button gets it. */
    run: async (change: string) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/run`, {
        method: 'POST',
        headers: { 'x-ape-token': 'fixture', origin: `http://127.0.0.1:${port}` },
        body: JSON.stringify({ id: `version:${change}` }),
      });
      return {
        status: response.status,
        error: ((await response.json()) as { error: string }).error,
      };
    },
    save: async (change: string) => {
      const answer = await saveRoute(root).handle(asked({ step: 'prototype', change }));
      return String((answer.body as { detail?: unknown }).detail);
    },
  };
}

const words = {
  en: {
    nothing: 'Nothing was saved.',
    built:
      'C-002 is being built in its own checkout. Its approved prototype is on main, so there is nothing to record from that checkout. Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch.',
    builtHere:
      'This studio is open in the checkout where C-002 is being built. Its approved prototype is on main',
    settings:
      'Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch.',
  },
  es: {
    nothing: 'No se guardó nada.',
    built:
      'C-002 se está construyendo en su propia copia de trabajo. Su prototipo aprobado está en main, así que no hay nada que registrar desde esa copia de trabajo. Tomar instantánea la dibuja allí con sus propios servidores, y Guardar conserva los archivos de su instantánea en la rama del cambio.',
    builtHere:
      'Este estudio está abierto en la copia de trabajo donde se está construyendo C-002. Su prototipo aprobado está en main',
    settings:
      'Tomar instantánea la dibuja allí con sus propios servidores, y Guardar conserva los archivos de su instantánea en la rama del cambio.',
  },
};

describe.each(['en', 'es'] as const)('%s: a change in its own checkout', (locale) => {
  const { nothing, built, builtHere, settings } = words[locale];
  const useLocale = () => vi.stubEnv('LC_ALL', locale === 'es' ? 'es_ES.UTF-8' : 'en_US.UTF-8');

  it('in the coding checkout, says it is being built from main’s approval, with no steps', async () => {
    useLocale();
    const f = product();
    const main = await studioAt(f.root);
    expect(await main.read('C-002')).toMatchObject({
      linked: true,
      coding: true,
      source: { checkout: f.coding },
    });
    expect((await main.read('C-002')).here).toBeUndefined();
    const refused = await main.run('C-002');
    expect(refused).toEqual({ status: 409, error: built });
    expect(main.record('C-002')).toBe(built);
    expect(await main.save('C-002')).toBe(`${nothing} ${built}`);
    // The studio opened in that checkout says the same of itself.
    const own = await studioAt(f.coding);
    expect(await own.read('C-002')).toMatchObject({ linked: true, here: true, coding: true });
    for (const text of [
      own.record('C-002'),
      await own.save('C-002'),
      (await own.run('C-002')).error,
    ]) {
      expect(text).toContain(builtHere);
      expect(text).not.toContain(f.coding);
      expect(text).not.toContain('pnpm ape prototype');
    }
  });

  it('in a person’s own checkout, gives the one terminal step, and that the snapshot is taken and saved there', async () => {
    useLocale();
    const f = product();
    const main = await studioAt(f.root);
    const read = await main.read('C-001');
    expect(read).toMatchObject({ linked: true, source: { checkout: f.own } });
    expect(read.coding).toBeUndefined();
    const refused = await main.run('C-001');
    expect(refused.status).toBe(409);
    expect(await main.save('C-001')).toBe(`${nothing} ${refused.error}`);
    for (const text of [refused.error, main.record('C-001')]) {
      expect(text).toContain(f.own);
      expect(text).toContain('pnpm ape prototype version C-001 --why');
      expect(text).toContain(settings);
      expect(text).not.toMatch(/\.env|port block|bloque de puertos|pnpm ape dev/);
    }
  });
});

it('reads a checkout outside main’s .ape/worktrees as a person’s own, even one beside it', () => {
  const f = product();
  const sibling = join(f.root, '.ape', 'worktrees-old');
  execFileSync('git', ['worktree', 'move', f.own, sibling], { cwd: f.root, windowsHide: true });
  expect(linkedCheckout(f.root, 'C-001')).toMatchObject({ here: false, coding: false });
  expect(linkedCheckout(f.root, 'C-002')).toMatchObject({ here: false, coding: true });
});

it('starts no snapshot for a request that arrives after close()', async () => {
  const f = await manualSnapshotFixture();
  const { source } = await f.read();
  // A request whose body is still arriving keeps its connection open past close().
  const answer = await new Promise<{ status?: number; body: string }>((done, fail) => {
    const open = request(
      {
        host: '127.0.0.1',
        port: f.port,
        method: 'POST',
        path: '/api/prototype/snapshot',
        headers: { 'x-ape-token': 'fixture', origin: `http://127.0.0.1:${f.port}` },
      },
      (response) => {
        let body = '';
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => done({ status: response.statusCode, body }));
      },
    );
    open.on('error', fail);
    open.write('{');
    setTimeout(() => {
      f.server.close();
      open.end(JSON.stringify({ action: 'start', change: 'C-001', source }).slice(1));
    }, 50);
  });
  expect(answer.status).toBe(200);
  expect(JSON.parse(answer.body).status).toBe('idle');
  await new Promise((done) => setTimeout(done, 50));
  expect(f.started).toEqual([]);
});
