import { request, type Server } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { allowedHost } from './commands/ui/guard.ts';
import { localStudioOrigin } from './commands/ui/prototype-origin.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

const studio = () =>
  createUiServer({
    token: 'fixture-token',
    product: 'Default-port fixture',
    script: async () => '',
    runner: new Runner('.'),
    stack: new Stack('.', { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  });
const close = async (server: Server) => {
  server.closeAllConnections();
  if (server.listening) await new Promise<void>((done) => server.close(() => done()));
};

it('Host x bound port accepts exactly the canonical loopback authority, including scheme defaults', () => {
  for (const [port, scheme] of [
    [80, 'http:'],
    [443, 'https:'],
    [443, 'http:'],
    [80, 'https:'],
    [4810, 'http:'],
  ] as const) {
    for (const address of ['127.0.0.1', 'localhost']) {
      const expected = new URL(localStudioOrigin(port, address, scheme) ?? '').host;
      expect(allowedHost(expected, port, scheme)).toBe(true);
      for (const host of [
        undefined,
        '',
        `${address}:1`,
        `${address}:${port + 1}`,
        'evil.test',
        `evil.test:${port}`,
        '192.0.2.7',
        `192.0.2.7:${port}`,
        '[::1]',
        `[::1]:${port}`,
        'LOCALHOST',
        `LOCALHOST:${port}`,
        `${expected},${expected}`,
        `${expected} ${expected}`,
        ...(expected === address ? [`${address}:${port}`] : [address]),
      ])
        expect(allowedHost(host, port, scheme)).toBe(false);
    }
  }
});

it('the server refuses repeated, empty and missing Host headers while preserving a valid request', async () => {
  const server = studio();
  try {
    const port = await listenLocal(server, 0);
    const own = `127.0.0.1:${port}`;
    const call = (host?: string | string[]) =>
      new Promise<number>((done, fail) => {
        const req = request(
          {
            host: '127.0.0.1',
            port,
            path: '/',
            setHost: false,
            headers: host === undefined ? [] : [host].flat().flatMap((value) => ['Host', value]),
          },
          (res) => {
            res.resume();
            res.on('end', () => done(res.statusCode ?? 0));
          },
        );
        req.on('error', fail);
        req.end();
      });
    expect(await call(own)).toBe(200);
    for (const host of [[own, own], [own, 'evil.test'], '', undefined])
      expect([400, 403]).toContain(await call(host));
  } finally {
    await close(server);
  }
});

let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => {
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser?.close();
});
it('Chromium reaches the real port-80 studio using bare, browser-canonicalized Host headers', async ({
  skip,
}) => {
  const server = studio();
  const context = await browser.newContext();
  try {
    try {
      await listenLocal(server, 80);
    } catch (error) {
      if (['EADDRINUSE', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        skip('Port 80 unavailable; the unconditional Host table covers default ports.');
        return;
      }
      throw error;
    }
    const hosts: (string | undefined)[] = [];
    server.on('request', (req) => hosts.push(req.headers.host));
    const page = await context.newPage();
    expect((await page.goto('http://127.0.0.1/'))?.status()).toBe(200);
    expect((await page.goto('http://LOCALHOST/'))?.status()).toBe(200);
    expect(hosts).toContain('127.0.0.1');
    expect(hosts).toContain('localhost');
    expect(await page.title()).toBe('Default-port fixture studio');
  } finally {
    await context.close();
    await close(server);
  }
});
