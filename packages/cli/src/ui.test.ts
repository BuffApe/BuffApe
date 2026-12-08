// `ape ui` (W10): only this computer, by its own address and with this run's token; the commands
// each button runs, never a second command from the form's words; results read from each
// command's JSON; commands and the stack as tracked children; the page bundled from source.
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commandFor, resultOf } from './commands/ui/commands.ts';
import { allowedHost, allowedToken, newToken } from './commands/ui/guard.ts';
import { builtPage, pageChunk, pageHtml, pageScript } from './commands/ui/page.ts';
import { Runner, type Start, Tail } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { clearProducts, product } from './test/change-environment-fixture.ts';

// The run's one studio build stands in for bundling here (src/test/studio-page-setup.ts).
vi.mock('esbuild', () => import('./test/studio-page-replay.ts'));

afterAll(clearProducts);

/** A child process the test drives: write to its output, then end it with a code. */
function fakeChild() {
  const child = new EventEmitter() as Omit<ChildProcess, 'stdout' | 'stderr'> &
    ChildProcess & {
      stdout: PassThrough;
      stderr: PassThrough;
      finish: (code: number) => void;
    };
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  Object.assign(child, { stdout, stderr, exitCode: null, pid: undefined });
  child.finish = (code) => {
    Object.assign(child, { exitCode: code });
    child.emit('close', code);
  };
  return child;
}
const tick = () => new Promise((r) => setTimeout(r, 10));

describe('the guard', () => {
  it('takes only this computer’s own address, on its port', () => {
    expect(allowedHost('127.0.0.1:4810', 4810)).toBe(true);
    expect(allowedHost('localhost:4810', 4810)).toBe(true);
    expect(allowedHost('evil.test:4810', 4810)).toBe(false);
    expect(allowedHost('127.0.0.1:4811', 4810)).toBe(false);
    expect(allowedHost('192.0.2.7:4810', 4810)).toBe(false);
    expect(allowedHost(undefined, 4810)).toBe(false);
  });

  it('takes only this run’s token, which differs each run', () => {
    const token = newToken();
    expect(token).not.toBe(newToken());
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(allowedToken(token, token)).toBe(true);
    expect(allowedToken(`${token}x`, token)).toBe(false);
    expect(allowedToken(undefined, token)).toBe(false);
    expect(allowedToken([token], token)).toBe(false);
  });
});

describe('what each button runs', () => {
  const ctx = { seeds: ['minimal'], changes: ['0001'] };
  const server = {
    destination: 'me@192.0.2.10',
    addressKind: 'network',
    address: '192.0.2.10',
  } as const;

  it('runs ape commands with --json where they have it, and the product’s pnpm verify', () => {
    expect(commandFor('verify', ctx)).toEqual({
      program: 'pnpm',
      args: ['run', 'verify'],
      json: false,
    });
    expect(commandFor('build:web', ctx)?.args).toEqual(['build', 'web', '--json']);
    expect(commandFor('design-check', ctx)?.args).toEqual(['design', 'check', '--json']);
    expect(commandFor('change:0001', ctx)?.args).toEqual(['change', '0001', '--check', '--json']);
    expect(commandFor('seed:minimal', ctx)?.args).toEqual(['seed', 'minimal']);
    expect(commandFor('server-setup', { ...ctx, server })?.args).toEqual([
      'server',
      'setup',
      'me@192.0.2.10',
      '--network-only',
      '192.0.2.10',
    ]);
    expect(commandFor('deploy', { ...ctx, server })?.args).toEqual([
      'deploy',
      'me@192.0.2.10',
      '--json',
    ]);
    for (const id of ['migrate', 'snapshot', 'backup-test', 'backup-list'])
      expect(commandFor(id, ctx)?.program).toBe('ape');
  });

  it('runs nothing it doesn’t know, and never an option or a second command from the form', () => {
    expect(commandFor('rm', ctx)).toBeNull();
    expect(commandFor('seed:other', ctx)).toBeNull();
    expect(commandFor('change:0009', ctx)).toBeNull();
    expect(commandFor('build:windows', ctx)).toBeNull();
    expect(commandFor('deploy', ctx)).toBeNull();
    const bad = (destination: string) =>
      commandFor('deploy', { ...ctx, server: { ...server, destination } });
    expect(bad('-oProxyCommand=calc')).toBeNull();
    expect(bad('me@host; rm -rf /')).toBeNull();
    expect(commandFor('server-setup', { ...ctx, server: { ...server, address: '' } })).toBeNull();
  });

  it('turns a phone platform on or off with the exact ape line, never forced', () => {
    expect(commandFor('enable:ios:com.acme.app', ctx)).toEqual({
      program: 'ape',
      args: ['enable', 'ios', '--id', 'com.acme.app', '--json'],
      json: true,
    });
    expect(commandFor('enable:android:com.acme.shop_2.app', ctx)?.args).toEqual([
      'enable',
      'android',
      '--id',
      'com.acme.shop_2.app',
      '--json',
    ]);
    expect(commandFor('disable:android', ctx)).toEqual({
      program: 'ape',
      args: ['disable', 'android', '--json'],
      json: true,
    });
    for (const id of [
      'enable:ios',
      'enable:ios:',
      'enable:web:com.acme.app',
      'enable:windows:com.acme.app',
      'enable:ios:-x',
      'enable:ios:--force',
      'enable:ios:-x.app',
      'enable:ios:--force.app',
      'enable:ios:com.acme.app-',
      'enable:ios:com.acme.app:extra',
      'enable:ios:com',
      'enable:ios:com.1acme.app',
      'enable:ios:com.acme..app',
      'enable:ios:com.acme.app --force',
      `enable:ios:com.${'a'.repeat(200)}`,
      'enable::com.acme.app',
      'enable',
      'disable',
      'disable:web',
      'disable:ios:com.acme.app',
      'disable:ios:--force',
    ])
      expect(commandFor(id, ctx), id).toBeNull();
    expect(commandFor(`enable:ios:com.${'a'.repeat(190)}`, ctx)).not.toBeNull();
  });

  it('shows the sentence of a refused platform change as the run’s output, cut to 300 characters', () => {
    const sentence = `The Android ID cannot change. ${'x'.repeat(400)}`;
    const refused = JSON.stringify({ ok: false, error: sentence });
    for (const [id, code] of [
      ['enable:ios:com.acme.app', 2],
      ['disable:android', 1],
      ['enable:ios:com.acme.app', 0],
    ] as const) {
      const result = resultOf(id, code, refused);
      expect(result).toMatchObject({
        state: 'failed',
        summary: { key: 'workbench.summary.refused' },
      });
      expect(result.output).toBe(sentence.slice(0, 300));
    }
    const done =
      '{"ok":true,"platform":"ios","enabled":true,"changed":true,"platforms":["web","ios"],"id":"com.acme.app"}';
    expect(resultOf('enable:ios:com.acme.app', 0, done)).toEqual({
      state: 'passed',
      summary: { key: 'workbench.summary.done' },
    });
    // The refusal rule is for these two ids only.
    expect(resultOf('build:ios', 1, refused).output).toBeUndefined();
  });

  it('reads each result from its exit code and its JSON', () => {
    expect(resultOf('verify', 0, '')).toEqual({
      state: 'passed',
      summary: { key: 'workbench.summary.done' },
    });
    expect(resultOf('verify', 1, '').summary).toEqual({
      key: 'workbench.summary.exit',
      values: { code: 1 },
    });
    const checks = JSON.stringify({ ok: false, checks: [{ ok: true }, { ok: false }] });
    expect(resultOf('change:1', 1, checks).summary?.values).toEqual({ passed: 1, total: 2 });
    expect(resultOf('change:1', 0, '{"ok":true}').summary?.key).toBe('workbench.summary.done');
    expect(resultOf('design-check', 1, '{"ok":false,"problems":[{},{}]}').summary?.values).toEqual({
      count: 2,
    });
    expect(
      resultOf('snapshot', 0, '{"ok":true,"folder":"prototype/snapshots/abc","problems":[]}'),
    ).toMatchObject({
      files: ['prototype/snapshots/abc'],
    });
    const built = '{"ok":true,"outputs":["dist/build-abc/web/app"],"durationMs":5}';
    expect(resultOf('build:web', 0, built)).toMatchObject({
      state: 'passed',
      files: ['dist/build-abc/web/app'],
    });
    expect(resultOf('build:web', 1, '{"ok":false}').summary?.key).toBe('workbench.summary.exit');
    expect(resultOf('build:ios', 2, '{"ok":false,"error":"No Expo login"}').summary?.key).toBe(
      'workbench.summary.refused',
    );
    // ape deploy --json says how it ended (`result`), with its exit code (AI_NATIVE.md).
    const deployed = (code: number, result: string) =>
      resultOf('deploy', code, JSON.stringify({ ok: code === 0, result, error: code ? 'x' : null }))
        .summary?.key;
    expect(deployed(0, 'deployed')).toBe('workbench.summary.deployed');
    expect(deployed(0, 'unchanged')).toBe('workbench.summary.deployed');
    expect(deployed(1, 'rolled_back')).toBe('workbench.summary.rolledBack');
    expect(deployed(2, 'refused')).toBe('workbench.summary.refused');
    expect(deployed(1, 'failed')).toBe('workbench.summary.exit');
    expect(resultOf('snapshot', 1, 'not json').state).toBe('failed');
  });
});

describe('the runner', () => {
  it('keeps a running command’s output, then its result and time, and runs it once at a time', async () => {
    const child = fakeChild();
    let now = 1000;
    const start = vi.fn<Start>(() => child);
    const runner = new Runner('/repo', start, () => now);
    const spec = { program: 'ape' as const, args: ['build', 'web', '--json'], json: true };
    expect(runner.run('build:web', spec)).toBe(true);
    expect(runner.run('build:web', spec)).toBe(false);
    expect(start).toHaveBeenCalledWith(spec, '/repo');
    child.stderr?.write('\u001b[32mBuilding the app\u001b[0m\r\n');
    await tick();
    expect(runner.all()['build:web']).toEqual({ state: 'running', output: 'Building the app' });
    child.stdout?.write('{"ok":true,"outputs":["dist/x"]}');
    await tick();
    now = 4000;
    child.finish(0);
    expect(runner.all()['build:web']).toMatchObject({
      state: 'passed',
      files: ['dist/x'],
      durationMs: 3000,
    });
  });

  it('shows why a command refused, and a command that couldn’t start', async () => {
    const child = fakeChild();
    const runner = new Runner('/repo', () => child);
    runner.run('build:ios', { program: 'ape', args: [], json: true });
    child.stdout?.write('{"ok":false,"error":"Name an Expo login first."}');
    await tick();
    child.finish(2);
    expect(runner.all()['build:ios']).toMatchObject({
      state: 'failed',
      output: 'Name an Expo login first.',
    });
    const broken = fakeChild();
    const other = new Runner('/repo', () => broken);
    other.run('verify', { program: 'pnpm', args: ['run', 'verify'], json: false });
    broken.emit('error', new Error('spawn pnpm ENOENT'));
    expect(other.all().verify).toMatchObject({ state: 'failed', output: 'spawn pnpm ENOENT' });
  });

  it('keeps only the end of a long output', () => {
    const tail = new Tail();
    tail.add(Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n'));
    expect(tail.toString().split('\n')).toHaveLength(60);
    expect(tail.toString().endsWith('line 99')).toBe(true);
  });

  it('cancels a stalled command once and ignores its late output and close after a new run', () => {
    const stalled = fakeChild();
    const next = fakeChild();
    const start = vi.fn<Start>().mockReturnValueOnce(stalled).mockReturnValueOnce(next);
    const kill = vi.fn();
    const ended = vi.fn();
    const runner = new Runner(product().root, start, Date.now, kill);
    const controller = new AbortController();
    const spec = { program: 'ape' as const, args: ['prototype', 'snapshot', '--json'], json: true };
    expect(runner.run('snapshot', spec, ended, controller.signal)).toBe(true);
    controller.abort();
    expect(kill).toHaveBeenCalledExactlyOnceWith(stalled, false, true);
    expect(ended).toHaveBeenCalledOnce();
    expect(runner.all().snapshot?.state).toBe('failed');
    expect(runner.run('snapshot', spec, undefined, controller.signal)).toBe(false);
    expect(start).toHaveBeenCalledOnce();
    expect(runner.run('snapshot', spec)).toBe(true);
    stalled.stderr?.emit('data', 'late progress');
    stalled.stdout?.emit('data', '{"ok":true}');
    stalled.finish(0);
    expect(runner.all().snapshot).toMatchObject({
      state: 'running',
      diagnostics: { findings: [], total: 0 },
    });
    expect(runner.all().snapshot).not.toHaveProperty('output');
    expect(ended).toHaveBeenCalledOnce();
    next.finish(1);
  });
});

describe('the stack', () => {
  const urls = {
    app: 'http://localhost:4802',
    admin: 'http://localhost:4801',
    api: 'http://localhost:4800',
  };

  it('starts ape dev, is running only once the API and the admin answer, and stops with ape stop', async () => {
    const dev = fakeChild();
    const stop = fakeChild();
    const start = vi.fn<Start>((spec) => (spec.args[0] === 'dev' ? dev : stop));
    let answering = false;
    const stack = new Stack('/repo', urls, start, async () => answering);
    expect(stack.info()).toEqual({ state: 'stopped', ...urls });
    stack.begin();
    dev.stdout?.write('[api] listening\n');
    await tick();
    expect(stack.info()).toMatchObject({ state: 'starting', output: '[api] listening' });
    answering = true;
    await stack.check();
    expect(stack.info().state).toBe('running');
    stack.begin();
    expect(start).toHaveBeenCalledTimes(1);
    stack.end();
    expect(stack.info().state).toBe('stopping');
    expect(start).toHaveBeenLastCalledWith(
      { program: 'ape', args: ['stop'], json: false },
      '/repo',
    );
    stop.finish(0);
    answering = false;
    await stack.check();
    expect(stack.info().state).toBe('stopped');
  });

  it('never says stopped while the servers still answer after ape stop', async () => {
    const stop = fakeChild();
    const stack = new Stack(
      '/repo',
      urls,
      () => stop,
      async () => true,
    );
    await stack.check();
    stack.end();
    stop.stdout?.write('Still running: process 7 (node vite).\n');
    stop.finish(1);
    await vi.waitFor(() => expect(stack.info().state).not.toBe('stopping'));
    expect(stack.info()).toMatchObject({
      state: 'running',
      output: expect.stringMatching(/^Still running/),
    });
  });

  it('shows a stack started elsewhere as running, and leaves it when ape ui stops', async () => {
    const start = vi.fn<Start>();
    const stack = new Stack('/repo', urls, start, async () => true);
    await stack.check();
    expect(stack.info().state).toBe('running');
    stack.begin();
    stack.release();
    expect(start).not.toHaveBeenCalled();
  });
});

describe('the server', () => {
  const token = newToken();
  const run = vi.fn(() => true);
  const begin = vi.fn();
  const end = vi.fn();
  let prototypeOrigin: string | undefined;
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createUiServer({
      token,
      product: 'play<ground>',
      script: async () => 'console.log("page")',
      stack: {
        info: () => ({ state: 'stopped' }),
        begin,
        end,
        prototypeOrigin: (origin: string | undefined) => {
          prototypeOrigin = origin;
        },
      } as unknown as Stack,
      runner: { run, all: () => ({}) } as unknown as Runner,
      plan: () => ({
        changes: [{ id: '0001', title: 'A', type: 'feature', milestone: 'm' }],
        seeds: ['minimal'],
        prototypeHome: true,
      }),
    });
    port = await listenLocal(server, 0);
  });
  afterAll(() => server.close());

  it('gives the dev stack the actual studio listener origin before accepting a Start', () => {
    expect(prototypeOrigin).toBe(`http://127.0.0.1:${port}`);
  });

  /** A request as a browser sends it, with the Host header it chooses. */
  const call = (
    path: string,
    {
      host = `127.0.0.1:${port}`,
      method = 'GET',
      body,
      auth = token,
    }: Record<string, string | undefined> = {},
  ) =>
    new Promise<{ status: number; text: string }>((done, failed) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path,
          method,
          headers: {
            host,
            ...(auth ? { 'x-ape-token': auth } : {}),
            'content-type': 'application/json',
          },
        },
        (res) => {
          let text = '';
          res.on('data', (d) => {
            text += d;
          });
          res.on('end', () => done({ status: res.statusCode ?? 0, text }));
        },
      );
      req.on('error', failed);
      req.end(body);
    });

  it('listens on the loopback address only', () => {
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  });

  it('refuses a request addressed to any other host, which stops DNS rebinding', async () => {
    expect((await call('/api/state', { host: `evil.test:${port}` })).status).toBe(403);
    expect((await call('/', { host: `evil.test:${port}` })).status).toBe(403);
    expect((await call('/api/state', { host: `192.0.2.7:${port}` })).status).toBe(403);
  });

  it('refuses every API call without this run’s token, so another page can’t run commands', async () => {
    expect((await call('/api/state', { auth: '' })).status).toBe(403);
    expect((await call('/api/state', { auth: 'guess' })).status).toBe(403);
    const posted = await call('/api/run', {
      method: 'POST',
      auth: '',
      body: '{"id":"verify"}',
    });
    expect(posted.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it('serves the page and its script, and the state with the token', async () => {
    const page = await call('/', { auth: '' });
    expect(page.status).toBe(200);
    expect(page.text).toContain('<title>play&lt;ground&gt; studio</title>');
    expect((await call('/page.js', { auth: '' })).text).toBe('console.log("page")');
    const state = JSON.parse((await call('/api/state')).text);
    expect(state).toMatchObject({
      product: 'play<ground>',
      seeds: ['minimal'],
      prototypeHome: true,
      stack: { state: 'stopped' },
    });
    expect((await call('/nothing')).status).toBe(404);
    expect((await call('/api/nothing')).status).toBe(404);
  });

  it('runs a known command, and refuses an unknown one or a bad body', async () => {
    expect((await call('/api/run', { method: 'POST', body: '{"id":"build:web"}' })).status).toBe(
      202,
    );
    expect(run).toHaveBeenCalledWith('build:web', {
      program: 'ape',
      args: ['build', 'web', '--json'],
      json: true,
    });
    expect((await call('/api/run', { method: 'POST', body: '{"id":"seed:other"}' })).status).toBe(
      400,
    );
    expect((await call('/api/run', { method: 'POST', body: 'not json' })).status).toBe(400);
    run.mockReturnValueOnce(false);
    expect((await call('/api/run', { method: 'POST', body: '{"id":"verify"}' })).status).toBe(409);
  });

  it('starts and stops the stack', async () => {
    await call('/api/stack', { method: 'POST', body: '{"action":"start"}' });
    await call('/api/stack', { method: 'POST', body: '{"action":"stop"}' });
    expect(begin).toHaveBeenCalled();
    expect(end).toHaveBeenCalled();
  });
});

describe('the page', () => {
  it('is the admin shell’s workbench, bundled from source in this checkout', async () => {
    const script = await pageScript();
    // The page and the chunks it imports (each language is a chunk of its own).
    const names = [...script.matchAll(/chunks\/([\w-]+\.js)/g)].map((m) => m[1] as string);
    const chunks = await Promise.all(names.map((name) => pageChunk(name)));
    expect([script, ...chunks].join('\n')).toContain('x-ape-token');
    expect(script.length).toBeGreaterThan(10_000);
  }, 60_000);

  it('is the built script in a published CLI', async () => {
    const cli = mkdtempSync(join(tmpdir(), 'ape-ui-'));
    mkdirSync(join(cli, 'dist', 'ui'), { recursive: true });
    writeFileSync(builtPage(cli), 'built();');
    expect(await pageScript(cli)).toBe('built();');
  });

  it('names the product in its title, escaped', () => {
    expect(pageHtml('a & "b"')).toContain('<title>a &amp; &quot;b&quot; studio</title>');
  });
});

describe("the CLI's own code", () => {
  // The admin shell is a build-time dependency only: a CLI installed without it (published, or in
  // a server's image) must still start, so nothing imports it at run time.
  it('imports nothing from the admin shell at run time', () => {
    const src = join(import.meta.dirname, 'commands');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
    );
    const runtime = files.filter((file) =>
      /^import (?!type )[^;]*from '@buffcore\/admin-shell/m.test(
        // Template strings hold code for other places (the page's entry), not this file's imports.
        readFileSync(join(src, file), 'utf8').replace(/`[^`]*`/g, '``'),
      ),
    );
    expect(runtime).toEqual([]);
  });
});
