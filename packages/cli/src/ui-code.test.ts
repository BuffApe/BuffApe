import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request, type Server } from 'node:http';
import { join, resolve } from 'node:path';
import { workbenchApi } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localCode } from './commands/ui/code.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal, type UiServerOptions } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

const servers: Server[] = [];
const folders: string[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((s) => new Promise<void>((done) => s.close(() => done()))),
  );
  for (const root of folders.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function printed(clock = () => performance.now()) {
  const notice = vi.fn();
  const code = localCode(notice, clock);
  let text = '';
  code.print((value) => {
    text = value;
  });
  return { code, text, notice };
}

async function fixture(hosted = false) {
  const base = resolve('.ape/u18-code-tests');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  folders.push(root);
  let time = 100;
  const secret = printed(() => time);
  const runner = new Runner(root, () => {
    throw new Error('no children');
  });
  const stack = new Stack(root, { app: '', admin: '', api: '' });
  const signIn = vi.fn(async () => ({
    viewer: { name: 'Host', role: 'owner', rights: 'all' as const },
  }));
  const options: UiServerOptions = {
    token: 'new-run-token',
    code: secret.code,
    product: 'Test',
    runner,
    stack,
    script: async () => 'script',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    routes: [
      {
        method: 'GET',
        path: '/api/studio',
        readable: true,
        handle: () => ({ status: 200, body: { product: 'Test' } }),
      },
    ],
    ...(hosted ? { signIn } : {}),
  };
  const server = createUiServer(options);
  servers.push(server);
  const port = await listenLocal(server, 0);
  const origin = `http://127.0.0.1:${port}`;
  const send = (
    body: unknown,
    headers: Record<string, string | undefined> = {},
    method = 'POST',
    path = workbenchApi.code as string,
  ) =>
    new Promise<{ status: number; body: string; headers: Record<string, unknown> }>(
      (done, failed) => {
        const head = {
          host: `127.0.0.1:${port}`,
          origin,
          'content-type': 'application/json',
          ...headers,
        };
        const req = request(
          {
            hostname: '127.0.0.1',
            port,
            path,
            method,
            headers: Object.fromEntries(Object.entries(head).filter(([, v]) => v !== undefined)),
          },
          (res) => {
            let text = '';
            res.on('data', (part) => {
              text += part;
            });
            res.on('end', () =>
              done({ status: res.statusCode ?? 0, body: text, headers: res.headers }),
            );
          },
        );
        req.on('error', failed);
        req.end(typeof body === 'string' ? body : JSON.stringify(body));
      },
    );
  return {
    ...secret,
    root,
    runner,
    stack,
    signIn,
    options,
    origin,
    port,
    send,
    expire: () => {
      time += 300_000;
    },
  };
}

describe('one memory-only code per local studio run', () => {
  it('prints six unambiguous random symbols once, normalises, then refuses reuse', () => {
    const { code, text, notice } = printed();
    expect(text).toMatch(/^[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{3}$/);
    expect(printed().text).not.toBe(text);
    const again = vi.fn();
    code.print(again);
    expect(again).not.toHaveBeenCalled();
    expect(code.redeem(`  ${text.toLowerCase().replace('-', ' - ')}  `)).toBe(true);
    expect(code.redeem(text)).toBe(false);
    code.print(again);
    expect(again).not.toHaveBeenCalled();
    expect(notice.mock.calls).toEqual([['used']]);
  });

  it('cannot redeem before printing and starts its five minutes at print, on a monotonic clock', () => {
    let time = 0;
    const code = localCode(vi.fn(), () => time);
    expect(code.redeem('anything')).toBe(false);
    time = 900_000;
    let text = '';
    code.print((value) => {
      text = value;
    });
    time += 299_999;
    vi.spyOn(Date, 'now').mockReturnValue(Number.MAX_SAFE_INTEGER);
    expect(code.redeem(text)).toBe(true);
  });

  it('uses the code synchronously before notifying its use', () => {
    let text = '';
    const code = localCode(() => expect(code.redeem(text)).toBe(false));
    code.print((value) => {
      text = value;
    });
    expect(code.redeem(text)).toBe(true);
  });

  it('kills five wrong guesses, without replacement, and still opens the printed address', async () => {
    const f = await fixture();
    const answers = await Promise.all(Array.from({ length: 5 }, () => f.send({ code: 'wrong' })));
    const right = await f.send({ code: f.text });
    for (const res of [...answers, right]) {
      expect(res.status).toBe(403);
      expect(res.body).toBe('{"reason":"code-refused"}');
    }
    expect(f.notice.mock.calls).toEqual([['killed']]);
    const print = vi.fn();
    f.code.print(print);
    expect(print).not.toHaveBeenCalled();
    expect(
      (await f.send(undefined, { 'x-ape-token': 'new-run-token' }, 'GET', '/api/state')).status,
    ).toBe(200);
  });

  it.each([undefined, 'https://foreign.test', 'null', 'http://127.0.0.1:1', 'http://localhost:1'])(
    'refuses Origin %s, even with the code',
    async (origin) => {
      const f = await fixture();
      const res = await f.send({ code: f.text }, { origin });
      expect(res.status).toBe(403);
      expect(res.body).not.toContain(f.text);
      expect((await f.send({ code: f.text })).status).toBe(200);
    },
  );

  it('refuses a foreign Host, mismatched local origin, non-JSON and non-POST requests', async () => {
    const f = await fixture();
    for (const headers of [
      { host: `foreign.test:${f.port}` },
      { origin: `http://localhost:${f.port}` },
      { 'content-type': 'text/plain' },
      { 'content-type': undefined },
    ])
      expect((await f.send({ code: f.text }, headers)).status).toBe(403);
    expect((await f.send(undefined, {}, 'GET')).status).toBe(403);
    expect((await f.send({ code: f.text })).status).toBe(200);
  });

  it('accepts localhost only on this port with its exact Origin and JSON charset', async () => {
    const f = await fixture();
    const res = await f.send(
      { code: f.text },
      {
        host: `localhost:${f.port}`,
        origin: `http://localhost:${f.port}`,
        'content-type': 'application/json; charset=utf-8',
      },
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ token: 'new-run-token' });
  });

  it('an expired code, a used code and the second old tab receive the identical refusal', async () => {
    const expired = await fixture();
    expired.expire();
    const used = await fixture();
    expect((await used.send({ code: used.text })).status).toBe(200);
    const answers = [
      await expired.send({ code: expired.text }),
      await used.send({ code: used.text }),
      await used.send({ code: 'wrong' }),
    ];
    for (const res of answers) {
      expect(res.status).toBe(403);
      expect(res.body).toBe('{"reason":"code-refused"}');
    }
    expect(expired.notice).not.toHaveBeenCalled();
    expect(used.notice.mock.calls).toEqual([['used']]);
  });

  it('spends a guess on malformed or non-schema bodies, without echoing them', async () => {
    const f = await fixture();
    for (const body of [
      '{',
      {},
      { code: 123 },
      { code: f.text, extra: true },
      { code: 'x'.repeat(201) },
    ]) {
      expect((await f.send(body)).body).toBe('{"reason":"code-refused"}');
    }
    expect((await f.send({ code: f.text })).status).toBe(403);
    expect(f.notice.mock.calls).toEqual([['killed']]);
  });

  it('allows only one of simultaneous right-code exchanges, without CORS or caching', async () => {
    const f = await fixture();
    const responses = await Promise.all([f.send({ code: f.text }), f.send({ code: f.text })]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 403]);
    for (const res of responses) {
      expect(res.headers['cache-control']).toBe('no-store');
      expect(Object.keys(res.headers).some((key) => key.startsWith('access-control-'))).toBe(false);
    }
    expect(f.notice.mock.calls).toEqual([['used']]);
  });

  it('does not offer the route in hosted mode, even without sign-in', async () => {
    const f = await fixture(true);
    f.signIn.mockResolvedValue(null as never);
    expect((await f.send({ code: f.text })).status).toBe(404);
    expect((await f.send(undefined, {}, 'GET')).status).toBe(404);
    expect(f.signIn).not.toHaveBeenCalled();
    expect(f.code.redeem(f.text)).toBe(true);
  });

  it('lets no other page frame the local studio, and leaves a host its own framing', async () => {
    const local = await fixture();
    const page = await local.send(undefined, {}, 'GET', '/');
    expect(page.status).toBe(200);
    expect(page.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    expect(page.headers['x-frame-options']).toBe('DENY');
    const hosted = await fixture(true);
    const hostedPage = await hosted.send(undefined, {}, 'GET', '/');
    expect(hostedPage.status).toBe(200);
    expect(hostedPage.headers['x-frame-options']).toBeUndefined();
  });

  it('labels only local token refusals; no other API becomes tokenless', async () => {
    const f = await fixture();
    for (const path of ['/api/state', '/api/studio', '/api/stack', '/api/run', '/api/missing']) {
      const res = await f.send(undefined, {}, 'GET', path);
      expect(res.status).toBe(403);
      expect(JSON.parse(res.body).reason).toBe('local-token');
    }
    const wrongHost = await f.send(undefined, { host: 'foreign.test' }, 'GET', '/api/studio');
    expect(JSON.parse(wrongHost.body).reason).toBeUndefined();
  });

  it('keeps the code out of every API answer, runner output, files and environment', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    const env = { ...process.env };
    const f = await fixture();
    const answers = [];
    for (const path of ['/api/state', '/api/studio', '/api/run', '/api/stack', '/api/missing']) {
      answers.push(await f.send(undefined, { 'x-ape-token': 'new-run-token' }, 'GET', path));
    }
    answers.push(
      await f.send({ code: 'wrong' }),
      await f.send({ code: f.text }),
      await f.send({ code: f.text }),
    );
    for (const value of [
      answers,
      f.runner.all(),
      f.options,
      process.env,
      logs.map((log) => log.mock.calls),
    ]) {
      expect(JSON.stringify(value)).not.toContain(f.text);
      expect(JSON.stringify(value)).not.toContain(f.text.replace('-', ''));
    }
    expect(process.env).toEqual(env);
    const files = readdirSync(f.root, { recursive: true, withFileTypes: true }).filter((entry) =>
      entry.isFile(),
    );
    for (const file of files)
      expect(readFileSync(join(file.parentPath, file.name), 'utf8')).not.toContain(f.text);
  });
});
