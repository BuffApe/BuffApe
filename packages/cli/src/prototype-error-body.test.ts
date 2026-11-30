import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { errorBody } from './commands/prototype/module-errors.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const servers: Server[] = [];

async function listen(server: Server) {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No fixture port');
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  vi.restoreAllMocks();
});

it('limits a stalled error-body read to one second and closes its request', async () => {
  let closed: Promise<unknown> | undefined;
  const origin = await listen(
    createServer((request, response) => {
      request.once('error', () => {});
      closed = new Promise<void>((done) => response.once('close', () => done()));
      response.writeHead(500);
      response.write('Incomplete error');
    }),
  );
  const start = performance.now();
  await expect(
    errorBody(`${origin}/module`, new AbortController().signal, { urls: { admin: origin } }),
  ).rejects.toThrow();
  expect(performance.now() - start).toBeLessThan(5000);
  expect(closed).toBeDefined();
  await closed;
});

it('aborts the body read when its scene closes', async () => {
  let ready = () => {};
  const reading = new Promise<void>((done) => {
    ready = done;
  });
  let closed: Promise<unknown> | undefined;
  const origin = await listen(
    createServer((request, response) => {
      request.once('error', () => {});
      closed = new Promise<void>((done) => response.once('close', () => done()));
      response.writeHead(500);
      response.write('Incomplete error');
      ready();
    }),
  );
  const stop = new AbortController();
  const sent = vi.spyOn(globalThis, 'fetch');
  const body = errorBody(`${origin}/module`, stop.signal, { urls: { app: origin } });
  const ended = expect(body).rejects.toThrow();
  await reading;
  stop.abort();
  expect(sent.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await ended;
  await closed;
});

it('does not follow redirects to another loopback origin', async () => {
  let foreignHits = 0;
  const foreign = await listen(
    createServer((_request, response) => {
      foreignHits++;
      response.end('Foreign secret');
    }),
  );
  const origin = await listen(
    createServer((_request, response) => {
      response.writeHead(302, { location: `${foreign}/private?token=secret` });
      response.end();
    }),
  );
  await expect(
    errorBody(`${origin}/module`, new AbortController().signal, { urls: { admin: origin } }),
  ).rejects.toThrow();
  expect(foreignHits).toBe(0);
});

it('does not issue even an initial Node request to an unconfigured origin', async () => {
  let hits = 0;
  const foreign = await listen(
    createServer((_request, response) => {
      hits++;
      response.end('Foreign secret');
    }),
  );
  expect(
    await errorBody(`${foreign}/private?token=secret`, new AbortController().signal, {
      urls: { admin: 'http://127.0.0.1:1' },
    }),
  ).toBe('');
  expect(hits).toBe(0);
});
