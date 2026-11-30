import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as browser from './commands/prototype/browser.ts';
import * as sceneRender from './commands/prototype/scene-render.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import {
  recoveryClock,
  SnapshotServerUnavailable,
} from './commands/prototype/snapshot-recovery.ts';
import { snapAll } from './commands/prototype/snapshot-runner.ts';
import { devRecordFile } from './commands/stop.ts';
import { captureSnapshotCommand } from './commands/ui/snapshot-diagnostics-command.ts';
import { browserFixture, chromiumInstalled, smallScenes } from './test/prototype-browser.ts';

vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  availableParallelism: () => 4,
}));
const product = vi.hoisted(() => ({
  root: '',
  env: { APE_ENV: 'test', APE_API_URL: '', APE_ADMIN_URL: '', APE_APP_URL: '' },
}));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => product.root,
  loadEnv: () => product.env,
}));

function fakeClock(onSleep: (ms: number) => number | Promise<number>) {
  let now = 0;
  vi.spyOn(recoveryClock, 'now').mockImplementation(() => now);
  const sleep = vi.spyOn(recoveryClock, 'sleep').mockImplementation(async (ms, signal) => {
    now = await onSleep(ms);
    signal.throwIfAborted();
  });
  return {
    sleep,
    set: (value: number) => {
      now = value;
    },
  };
}

function twoRefusals() {
  const bothWaiting = Promise.withResolvers<number>();
  let waiting = 0;
  return fakeClock(() => {
    if (++waiting === 2) bothWaiting.resolve(30_000);
    return bothWaiting.promise;
  });
}

describe.skipIf(!chromiumInstalled)('snapshot server recovery in Chromium', () => {
  const output = browserFixture();
  beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
  const servers: Server[] = [];
  const listen = async (server: Server, port: number) => {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  };
  const stop = async (server: Server) => {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  };
  const serve = async (handler: RequestListener) => {
    const server = createServer(handler);
    servers.push(server);
    await listen(server, 0);
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}`,
      stop: () => stop(server),
      start: () => listen(server, port),
    };
  };
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(stop));
    process.exitCode = undefined;
  });

  const page = (locale: string | null, script = '') =>
    `<!doctype html><html lang="${locale}"><div id="root"><p>Scene</p></div>${script}</html>`;

  async function fixture(name: string, children: unknown[]) {
    const root = join(output.dir, name);
    await mkdir(join(root, '.ape'), { recursive: true });
    await mkdir(join(root, 'prototype'), { recursive: true });
    await writeFile(devRecordFile(root), JSON.stringify({ pid: 1234, children }));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], {
        cwd: root,
      });
    git('init', '-q');
    return { root, git };
  }

  it('names the stopped API, its recorded exit code and the scene that needs it', async () => {
    fakeClock(() => 30_000);
    const api = await serve((_request, response) => response.end(''));
    const app = await serve((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const script =
        url.searchParams.get('key') === 'fu1-1' ? `<script src="${api.url}/api.js"></script>` : '';
      response.setHeader('content-type', 'text/html');
      response.end(page(url.searchParams.get('locale'), script));
    });
    const { root } = await fixture('known-product', [
      { pid: 2345, name: 'api', command: 'fixture-api' },
    ]);
    const run = await output.run('known-exit');
    const open = browser.openScene;
    const started: string[] = [];
    vi.spyOn(browser, 'openScene').mockImplementation(async (page, url, locale) => {
      const key = new URL(url).searchParams.get('key') ?? '';
      if (key === 'fu1-1' && !started.includes(key)) {
        await api.stop();
        await writeFile(
          devRecordFile(root),
          JSON.stringify({ pid: 1234, children: [{ pid: 2345, name: 'api', exitCode: 7 }] }),
        );
      }
      started.push(key);
      return open(page, url, locale);
    });
    const captured = await captureSnapshotCommand(
      async () => {
        await snapAll(
          smallScenes(['app', 'app', 'app']).scenes,
          {
            ...run,
            root,
            urls: { app: app.url, admin: app.url, api: api.url },
          },
          1,
        );
        throw new Error('The fixture API did not restart');
      },
      () => root,
    );
    expect(captured).toMatchObject({
      kind: 'refused',
      diagnostics: {
        total: 1,
        findings: [
          {
            path: 'prototype/scenes.ts',
            message: 'Server "api" is not answering for scene "fu1-1". Last exit code was 7.',
          },
        ],
      },
    });
    expect(started.filter((key) => key === 'fu1-0')).toHaveLength(3);
    expect(started).not.toContain('fu1-2');
  });

  it("names the exit the run's own record gives before .ape/dev.json's", async () => {
    fakeClock(() => 30_000);
    const api = await serve((_request, response) => response.end(''));
    const app = await serve((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const script =
        url.searchParams.get('key') === 'fu1-1' ? `<script src="${api.url}/api.js"></script>` : '';
      response.setHeader('content-type', 'text/html');
      response.end(page(url.searchParams.get('locale'), script));
    });
    const { root } = await fixture('own-exit', [
      { pid: 2345, name: 'api', command: 'fixture-api', exitCode: 7 },
    ]);
    const run = await output.run('own-exit-run');
    const open = browser.openScene;
    vi.spyOn(browser, 'openScene').mockImplementation(async (page, url, locale) => {
      if (new URL(url).searchParams.get('key') === 'fu1-1') await api.stop();
      return open(page, url, locale);
    });
    const captured = await captureSnapshotCommand(
      async () => {
        await snapAll(
          smallScenes(['app', 'app', 'app']).scenes,
          {
            ...run,
            root,
            urls: { app: app.url, admin: app.url, api: api.url },
            serverExit: (server) => (server === 'api' ? { code: 9 } : undefined),
          },
          1,
        );
        throw new Error('The fixture API did not restart');
      },
      () => root,
    );
    expect(captured).toMatchObject({
      kind: 'refused',
      diagnostics: {
        findings: [
          {
            message: 'Server "api" is not answering for scene "fu1-1". Last exit code was 9.',
          },
        ],
      },
    });
  });

  it('captures the interrupted scene once when its server returns', async () => {
    const hits: string[] = [];
    const app = await serve((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      hits.push(`${url.searchParams.get('key')}:${url.searchParams.get('mode')}`);
      response.setHeader('content-type', 'text/html');
      response.end(page(url.searchParams.get('locale')));
    });
    const run = await output.run('returned');
    const open = browser.openScene;
    let stopped = false;
    let now = 0;
    const { sleep } = fakeClock(async (ms) => {
      now += ms;
      if (now === 2000) await app.start();
      return now;
    });
    vi.spyOn(browser, 'openScene').mockImplementation(async (page, url, locale) => {
      if (!stopped && new URL(url).searchParams.get('key') === 'fu1-1') {
        stopped = true;
        await app.stop();
      }
      return open(page, url, locale);
    });
    const captured = await snapAll(
      smallScenes(['app', 'app']).scenes,
      {
        ...run,
        urls: { app: app.url, admin: app.url },
      },
      1,
    );
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 1000]);
    expect(captured.flatMap(({ screenshots }) => Object.values(screenshots))).toHaveLength(4);
    expect(hits.sort()).toEqual([
      'fu1-0:dark',
      'fu1-0:light',
      'fu1-0:light',
      'fu1-1:dark',
      'fu1-1:light',
    ]);
  });

  it('waits once and prints one problem per absent origin with unknown status', async () => {
    const app = await serve((_request, response) => response.end(''));
    const admin = await serve((_request, response) => response.end(''));
    await Promise.all([app.stop(), admin.stop()]);
    const { sleep } = twoRefusals();
    const { root, git } = await fixture('absent-product', [{ pid: 2345, command: 'older ape' }]);
    product.root = root;
    product.env.APE_APP_URL = app.url;
    product.env.APE_ADMIN_URL = admin.url;
    await writeFile(join(root, 'buffcore.config.ts'), "export default { locales: ['en'] };");
    await writeFile(
      join(root, 'prototype', 'scenes.ts'),
      `export default ${JSON.stringify(smallScenes(['app', 'admin', 'app', 'admin']))};`,
    );
    git('add', 'buffcore.config.ts', 'prototype/scenes.ts');
    git('commit', '-qm', 'fixture scenes');
    const out: string[] = [];
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await snapshot({ json: true });
    } finally {
      stdout.mockRestore();
    }
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 1000]);
    expect(recoveryClock.now()).toBe(30_000);
    expect(process.exitCode).toBe(2);
    expect(JSON.parse(out.join(''))).toMatchObject({
      ok: false,
      problemCount: 2,
      problems: expect.arrayContaining(
        [
          {
            path: 'prototype/scenes.ts',
            message: 'Server "app" is not answering for scene "fu1-0". Exit status is unknown.',
          },
          {
            path: 'prototype/scenes.ts',
            message: 'Server "admin" is not answering for scene "fu1-1". Exit status is unknown.',
          },
        ].map((finding) => expect.objectContaining(finding)),
      ),
    });
  });

  it('reports a shared dependency once when both surfaces lose it', async () => {
    const { sleep } = twoRefusals();
    const run = await output.run('shared-dependency');
    const api = 'http://127.0.0.1:45123';
    vi.spyOn(browser, 'openScene').mockRejectedValue(new browser.ConnectionRefused(api));
    const failure = await snapAll(smallScenes(['app', 'admin']).scenes, {
      ...run,
      urls: { ...run.urls, api },
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      problems: [expect.objectContaining({ detail: expect.stringContaining('Server "api"') })],
    });
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('caps a recovery render at the time left and does not start the legacy retry at expiry', async () => {
    const run = await output.run('cap');
    const clock = fakeClock(() => 29_750);
    const timeouts = vi.spyOn(AbortSignal, 'timeout');
    const render = sceneRender.renderScene;
    const calls = vi.spyOn(sceneRender, 'renderScene').mockImplementation(async (...args) => {
      if (calls.mock.calls.length === 1) return render(...args);
      if (calls.mock.calls.length === 2) throw new browser.ConnectionRefused(run.urls.app);
      if (calls.mock.calls.length === 3) {
        expect(args[3]).toBe(250);
        expect(args[5]?.aborted).toBe(false);
        clock.set(30_000);
        throw new browser.PageLoadError('transient load after refusal');
      }
      throw new Error('Render started after expiry');
    });
    await expect(
      snapAll(smallScenes().scenes, { ...run, sceneTimeout: 120_000 }),
    ).rejects.toBeInstanceOf(SnapshotServerUnavailable);
    expect(calls).toHaveBeenCalledTimes(3);
    expect(clock.sleep).toHaveBeenCalledOnce();
    expect(timeouts).toHaveBeenCalledWith(250);
  });

  it.each(['active', 'warm'] as const)(
    'cancels a sibling in the same %s batch after a refusal',
    async (phase) => {
      fakeClock(() => 30_000);
      const run = await output.run(`cancel-${phase}`);
      const open = browser.openScene;
      const started = Promise.withResolvers<Parameters<typeof open>[0]>();
      const release = Promise.withResolvers<void>();
      let warmed = false;
      vi.spyOn(browser, 'openScene').mockImplementation(async (page, url, locale) => {
        const key = new URL(url).searchParams.get('key');
        if (key === 'fu1-1') {
          started.resolve(page);
          await Promise.race([
            new Promise<void>((resolve) => page.once('close', () => resolve())),
            release.promise,
          ]);
          throw new Error('Fixture released the sibling');
        }
        if (phase === 'active' && !warmed) {
          warmed = true;
          return open(page, url, locale);
        }
        await started.promise;
        throw new browser.ConnectionRefused(run.urls.app);
      });
      const outcome = snapAll(
        smallScenes(phase === 'warm' ? ['app', 'admin'] : ['app', 'app']).scenes,
        run,
      ).catch((error: unknown) => error);
      try {
        const sibling = await started.promise;
        await vi.waitFor(() => expect(sibling.isClosed()).toBe(true), { timeout: 3000 });
        const failure = await outcome;
        expect(failure).toBeInstanceOf(SnapshotServerUnavailable);
        expect(failure).toMatchObject({ problems: [{ scene: 'fu1-0' }] });
      } finally {
        release.resolve();
        await outcome;
      }
    },
  );
});
