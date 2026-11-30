import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { providerFetch } from './fetch.ts';

// providerFetch on Node's real fetch, against a server on this machine: no network.

describe('providerFetch', () => {
  let server: Server;
  let base: string;
  let arrived: (() => void) | undefined;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/hello') res.end('hello');
      // '/never' answers nothing: only the caller's signal ends it.
      else arrived?.();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("calls through Node's own fetch with its dispatcher", async () => {
    const res = await providerFetch(`${base}/hello`);
    expect(await res.text()).toBe('hello');
  });

  it("ends a call whose headers never come by the caller's signal, its only limit", async () => {
    // The caller aborts once the request is on the server, so nothing here waits on a clock.
    const caller = new AbortController();
    const reached = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const call = providerFetch(`${base}/never`, { signal: caller.signal });
    const rejected = expect(call).rejects.toThrow(/aborted/i);
    await reached;
    caller.abort();
    await rejected;
  });
});
