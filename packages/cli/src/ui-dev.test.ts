import type { ChildProcess } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Runner, Start } from './commands/ui/runner.ts';
import { listenLocal } from './commands/ui/server-request.ts';
import { type DockerExec, Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';

const urls = {
  app: 'http://localhost:7802',
  admin: 'http://localhost:7801',
  api: 'http://localhost:7800',
};
const folders: string[] = [];
function root() {
  const folder = mkdtempSync(join(tmpdir(), 'buffcore-u5-'));
  folders.push(folder);
  mkdirSync(join(folder, 'infra/docker'), { recursive: true });
  writeFileSync(join(folder, 'infra/docker/compose.yml'), 'services: {}');
  return folder;
}
afterEach(() => {
  for (const folder of folders.splice(0)) {
    if (!folder.startsWith(join(tmpdir(), 'buffcore-u5-'))) throw new Error('unexpected folder');
    rmSync(folder, { recursive: true, force: true });
  }
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function child() {
  const process = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
  }) as unknown as ChildProcess;
  return process;
}
const noDocker: DockerExec = async () => ({ stdout: '' });

describe('the Studio app probe', () => {
  const studio = 'http://127.0.0.1:7809';
  it.each([
    [{ 'content-security-policy': "frame-ancestors 'none'" }, true],
    [{ 'content-security-policy': 'frame-ancestors' }, true],
    [{ 'content-security-policy': 'frame-ancestors *' }, undefined],
    [{ 'content-security-policy': `frame-ancestors ${studio}` }, undefined],
    [{ 'content-security-policy': 'frame-ancestors http://127.0.0.1:*' }, undefined],
    [{ 'content-security-policy': 'frame-ancestors http://127.0.0.1:7810' }, true],
    [{ 'content-security-policy': 'frame-ancestors https://127.0.0.1:7809' }, true],
    [{ 'content-security-policy': 'frame-ancestors http://localhost:7809' }, true],
    [{ 'content-security-policy': `frame-ancestors ${studio}, frame-ancestors 'none'` }, true],
    [{ 'x-frame-options': 'DENY' }, true],
    [{ 'x-frame-options': 'SAMEORIGIN' }, true],
    [
      { 'content-security-policy': `frame-ancestors ${studio}`, 'x-frame-options': 'DENY' },
      undefined,
    ],
    [{ 'content-security-policy-report-only': "frame-ancestors 'none'" }, undefined],
  ] as const)('reports an answering app with %j (blocked: %s)', async (headers, blocked) => {
    const paths: string[] = [];
    const app = createServer((req, res) => {
      paths.push(`${req.method} ${req.url}`);
      res.writeHead(200, headers).end();
    });
    try {
      const port = await listenLocal(app, 0);
      const appUrl = `http://127.0.0.1:${port}/base`;
      const cwd = root();
      const stack = new Stack(cwd, { app: appUrl, admin: '', api: '' });
      stack.prototypeOrigin(studio);
      const state = studioState(
        cwd,
        {
          product: 'Example',
          stack,
          runner: { all: () => ({}) } as unknown as Runner,
          plan: () => ({ seeds: [], changes: [], prototypeHome: true }),
        },
        async () => [],
      );
      await stack.check();
      const reply = await state();
      expect(reply.appUrl).toBe(appUrl);
      expect(reply.stack.state).toBe('running');
      expect(reply.stack.answers?.app).toBe(true);
      expect(reply.stack.appFrame).toBe(blocked ? 'blocked' : undefined);
      expect(paths).toEqual([expect.stringMatching(/^HEAD \/base\/prototype\?embed=1&apeNav=/)]);
    } finally {
      app.closeAllConnections();
      await new Promise<void>((done) => app.close(() => done()));
    }
  });

  it('reports a silent app port as stopped without an app address or framing refusal', async () => {
    const app = createServer();
    const port = await listenLocal(app, 0);
    await new Promise<void>((done) => app.close(() => done()));
    const stack = new Stack(root(), { app: `http://127.0.0.1:${port}`, admin: '', api: '' });
    stack.prototypeOrigin(studio);
    await stack.check();
    expect(stack.info()).toMatchObject({ state: 'stopped', answers: { app: false } });
    expect(stack.info().appFrame).toBeUndefined();
  });

  it('counts a non-loopback GET answer without giving a framing verdict', async () => {
    const paths: string[] = [];
    const app = createServer((req, res) => {
      paths.push(`${req.method} ${req.url}`);
      res.writeHead(503, { 'x-frame-options': 'DENY' }).end();
    });
    try {
      const port = await listenLocal(app, 0);
      const address = `http://phone.example.test:${port}/base`;
      const fetchLocal = globalThis.fetch;
      vi.stubGlobal('fetch', (target: string | URL | Request, init?: RequestInit) => {
        if (String(target) !== address) return Promise.reject(new Error('No server'));
        return fetchLocal(`http://127.0.0.1:${port}/base`, init);
      });
      const stack = new Stack(
        root(),
        { app: address, admin: '', api: '' },
        undefined,
        undefined,
        noDocker,
      );
      stack.prototypeOrigin(studio);
      await stack.check();
      expect(stack.info()).toMatchObject({
        state: 'running',
        answers: { app: true },
        appFrame: 'unprobed',
      });
      expect(paths).toEqual(['GET /base']);
    } finally {
      app.closeAllConnections();
      await new Promise<void>((done) => app.close(() => done()));
    }
  });

  it('counts a redirect as an answer without visiting its destination', async () => {
    const paths: string[] = [];
    const app = createServer((req, res) => {
      paths.push(req.url ?? '');
      res.writeHead(302, { location: '/elsewhere', 'x-frame-options': 'DENY' }).end();
    });
    try {
      const port = await listenLocal(app, 0);
      const stack = new Stack(root(), { app: `http://127.0.0.1:${port}`, admin: '', api: '' });
      stack.prototypeOrigin(studio);
      await stack.check();
      expect(stack.info().answers?.app).toBe(true);
      expect(stack.info().appFrame).toBeUndefined();
      expect(paths).toHaveLength(1);
    } finally {
      app.closeAllConnections();
      await new Promise<void>((done) => app.close(() => done()));
    }
  });
});

describe('U5 dev servers', () => {
  it('recognizes even one surviving server and stops only through this checkout’s ape stop', async () => {
    const stop = child();
    const start = vi.fn<Start>(() => stop);
    let answering = true;
    const cwd = root();
    const stack = new Stack(
      cwd,
      urls,
      start,
      async (url) => answering && url === urls.api,
      noDocker,
    );
    await stack.check();
    expect(stack.info()).toMatchObject({
      state: 'running',
      earlierStart: true,
      answers: { api: true, admin: false, app: false },
    });
    stack.end();
    expect(start).toHaveBeenCalledExactlyOnceWith(
      { program: 'ape', args: ['stop'], json: false },
      cwd,
    );
    answering = false;
    stop.emit('close', 0);
    await vi.waitFor(() => expect(stack.info().state).toBe('stopped'));
    expect(stack.info().earlierStart).toBe(false);
  });

  it('rechecks ports on Start and names the held ports without launching a child', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const start = vi.fn<Start>();
    let answering = false;
    const stack = new Stack(
      root(),
      urls,
      start,
      async (url) => answering && url !== urls.app,
      noDocker,
    );
    await stack.check();
    answering = true;
    stack.begin();
    await vi.waitFor(() =>
      expect(stack.info().output).toBe(
        'Ports 7801, 7800 are in use; stop the earlier servers first.',
      ),
    );
    expect(start).not.toHaveBeenCalled();
    stack.release();
    expect(start).not.toHaveBeenCalled();
  });

  it('turns a split EADDRINUSE line into the same one-sentence refusal, leaving Starting', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const dev = child();
    const start = vi.fn<Start>(() => dev);
    const stack = new Stack(root(), urls, start, async () => false, noDocker);
    stack.begin();
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    dev.stderr?.emit('data', Buffer.from('Error: EADDR'));
    dev.stderr?.emit('data', Buffer.from('INUSE: address already in use 7800\n'));
    expect(stack.info()).toMatchObject({
      state: 'running',
      earlierStart: true,
      output: 'Ports 7800 are in use; stop the earlier servers first.',
    });
  });

  it('translates the port refusal into Spanish', async () => {
    vi.stubEnv('LC_ALL', 'es');
    const stack = new Stack(root(), urls, vi.fn<Start>(), async () => true, noDocker);
    stack.begin();
    await vi.waitFor(() =>
      expect(stack.info().output).toBe(
        'Los puertos 7802, 7801, 7800 están en uso; detén primero los servidores anteriores.',
      ),
    );
  });

  it('does not start a pending child after Stop or studio shutdown', async () => {
    for (const action of ['end', 'release'] as const) {
      let resolve!: (value: boolean) => void;
      const answer = new Promise<boolean>((done) => {
        resolve = done;
      });
      const start = vi.fn<Start>(() => child());
      const stack = new Stack(root(), urls, start, () => answer, noDocker);
      stack.begin();
      stack[action]();
      resolve(false);
      await new Promise((done) => setImmediate(done));
      expect(start.mock.calls.map(([spec]) => spec.args[0])).toEqual(
        action === 'end' ? ['stop'] : [],
      );
    }
  });

  it('publishes the app URL only when that app answers, independently of the API', async () => {
    const cwd = root();
    execFileSync('git', ['init', '-b', 'main', '--quiet'], { cwd });
    let app = false;
    const stack = new Stack(
      cwd,
      urls,
      vi.fn<Start>(),
      async (url) => app && url === urls.app,
      noDocker,
    );
    const state = studioState(
      cwd,
      {
        product: 'Example',
        stack,
        runner: { all: () => ({}) } as unknown as Runner,
        plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
      },
      async () => [],
    );
    await stack.check();
    expect((await state()).appUrl).toBeUndefined();
    app = true;
    await stack.check();
    expect((await state()).appUrl).toBe(urls.app);
    app = false;
    await stack.check();
    expect((await state()).appUrl).toBeUndefined();
  });
});

describe('U5 product Docker state', () => {
  it.each([
    ['[{"State":"running","Health":"healthy"}]', 'up'],
    ['{"State":"running"}\n{"State":"running","Health":""}\n', 'up'],
    ['[{"State":"running"},{"State":"exited"}]', 'down'],
    ['[{"State":"running","Health":"unhealthy"}]', 'down'],
    ['', 'down'],
    ['[]', 'down'],
    ['not JSON', 'unknown'],
    ['[{"Status":"Up"}]', 'unknown'],
  ])('reads %s as %s through execFile without a shell', async (stdout, docker) => {
    const exec = vi.fn<DockerExec>(async () => ({ stdout }));
    const cwd = root();
    const stack = new Stack(cwd, urls, vi.fn<Start>(), async () => false, exec);
    await stack.check();
    expect(stack.info().docker).toBe(docker);
    expect(exec).toHaveBeenCalledExactlyOnceWith(
      'docker',
      ['compose', '-f', 'infra/docker/compose.yml', 'ps', '--all', '--format', 'json'],
      { cwd, encoding: 'utf8', shell: false, timeout: 2000, windowsHide: true },
    );
  });

  it('caches for ten seconds, coalesces polls, and forgets Up when Docker stops answering', async () => {
    let now = 0;
    let resolve!: (value: { stdout: string }) => void;
    const exec = vi.fn<DockerExec>(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const stack = new Stack(
      root(),
      urls,
      vi.fn<Start>(),
      async () => false,
      exec,
      () => now,
    );
    const pending = stack.check();
    await stack.check();
    expect(exec).toHaveBeenCalledOnce();
    resolve({ stdout: '[{"State":"running"}]' });
    await pending;
    expect(stack.info().docker).toBe('up');
    now = 9999;
    await stack.check();
    expect(exec).toHaveBeenCalledOnce();
    now = 10_000;
    exec.mockRejectedValueOnce(new Error('spawn docker ENOENT'));
    await stack.check();
    expect(exec).toHaveBeenCalledTimes(2);
    expect(stack.info().docker).toBe('unknown');
  });
});
