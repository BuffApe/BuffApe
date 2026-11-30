import { createPrivateKey } from 'node:crypto';
import http, { createServer } from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import type { TLSSocket } from 'node:tls';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createHttp } from './http.ts';

// Self-signed test key and certificate for receiver.example; no live service uses these.
// Node 24 can generate keys but cannot issue the matching X.509 certificate without extra tooling.
const key = createPrivateKey({
  key: Buffer.from(
    'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgXPXsAo/Dy4iACewKqYNWyGYR7HJBDevBiM19P4MHDoChRANCAATTJkFLvquCKacizFOFjUwR2LkxqGXjYSZIcSdjyH29vsAfET39CK6nIr8/RfciKsRHtAGbNwzp0oGx4xVh6qhu',
    'base64',
  ),
  type: 'pkcs8',
  format: 'der',
}).export({ type: 'pkcs8', format: 'pem' });
const cert = `-----BEGIN CERTIFICATE-----
MIIBqzCCAVCgAwIBAgIUXH1mxhvLwVx9UBwDL+flp2uaLBUwCgYIKoZIzj0EAwIw
GzEZMBcGA1UEAwwQcmVjZWl2ZXIuZXhhbXBsZTAgFw0yNjExMDQxNjM0MDZaGA8y
MTI2MTAxMTE2MzQwNlowGzEZMBcGA1UEAwwQcmVjZWl2ZXIuZXhhbXBsZTBZMBMG
ByqGSM49AgEGCCqGSM49AwEHA0IABNMmQUu+q4IppyLMU4WNTBHYuTGoZeNhJkhx
J2PIfb2+wB8RPf0Irqcivz9F9yIqxEe0AZs3DOnSgbHjFWHqqG6jcDBuMB0GA1Ud
DgQWBBR/SIaY5V8ow+OQwBbB1CbGiXWB6TAfBgNVHSMEGDAWgBR/SIaY5V8ow+OQ
wBbB1CbGiXWB6TAPBgNVHRMBAf8EBTADAQH/MBsGA1UdEQQUMBKCEHJlY2VpdmVy
LmV4YW1wbGUwCgYIKoZIzj0EAwIDSQAwRgIhAJaAc+agKmzIqN+CUKMCaOKYGYwe
zeqlc4UYIvPiU8YpAiEAySB+VhKcb3ig0Hoq5kz1e03apfDVYmGHhdmx2V/b0UM=
-----END CERTIFICATE-----`;

describe('createHttp', () => {
  it('refuses a redirect before a signed request can reach another host', async () => {
    let forwarded = 0;
    const target = createServer((_req, res) => {
      forwarded++;
      res.end('{}');
    });
    const redirect = createServer((_req, res) => {
      res.writeHead(307, { location: 'http://127.0.0.1:9102/other' });
      res.end();
    });
    await new Promise<void>((resolve) => target.listen(9102, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => redirect.listen(9101, '127.0.0.1', resolve));
    try {
      await expect(
        createHttp(pino({ level: 'silent' })).request({
          method: 'POST',
          url: 'http://127.0.0.1:9101/',
          redirect: 'error',
          body: 'private body',
          headers: { 'webhook-signature': 'private signature' },
        }),
      ).rejects.toThrow();
      expect(forwarded).toBe(0);
    } finally {
      await Promise.all(
        [target, redirect].map(
          (server) => new Promise<void>((resolve) => server.close(() => resolve())),
        ),
      );
    }
  });
  it('sends bytes as they are and other bodies as JSON', async () => {
    const received: { type: string | undefined; body: Buffer }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        received.push({ type: req.headers['content-type'], body: Buffer.concat(chunks) });
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const http = createHttp(pino({ level: 'silent' }));
    const bytes = Uint8Array.from([0, 1, 254, 255, 128]);
    try {
      await http.request({
        method: 'POST',
        url,
        body: bytes,
        headers: { 'content-type': 'application/octet-stream' },
      });
      await http.request({ method: 'POST', url, body: { a: 1 } });
    } finally {
      server.close();
    }
    expect(received[0]?.type).toBe('application/octet-stream');
    expect([...(received[0]?.body ?? [])]).toEqual([...bytes]);
    expect(received[1]?.type).toBe('application/json');
    expect(received[1]?.body.toString()).toBe('{"a":1}');
  });

  it('connects to the pinned address without resolving the URL host, keeping its Host and bytes', async () => {
    const received: { host?: string; url?: string; body: Buffer }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        received.push({ host: req.headers.host, url: req.url, body: Buffer.concat(chunks) });
        res.writeHead(201, { 'x-receiver': 'ok' });
        res.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => server.listen(9104, '127.0.0.1', resolve));
    const client = createHttp(pino({ level: 'silent' }));
    try {
      const reply = await client.request({
        method: 'POST',
        url: 'http://unresolvable.invalid:9104/path?q=1',
        address: '127.0.0.1',
        body: Uint8Array.from([0, 1, 254, 255]),
      });
      expect(reply.status).toBe(201);
      expect(reply.headers.get('x-receiver')).toBe('ok');
      expect(reply.json()).toEqual({ ok: true });
      expect(received).toEqual([
        {
          host: 'unresolvable.invalid:9104',
          url: '/path?q=1',
          body: Buffer.from([0, 1, 254, 255]),
        },
      ]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('keeps the TLS SNI name and validates its certificate when connecting to a pinned IP', async () => {
    const seen: { host?: string; servername: TLSSocket['servername'] }[] = [];
    const server = https.createServer({ key, cert }, (req, res) => {
      seen.push({ host: req.headers.host, servername: (req.socket as TLSSocket).servername });
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(9105, '127.0.0.1', resolve));
    const original = https.request;
    // Trust only this test CA; leave the transport's certificate and hostname checks enabled.
    const trusted = vi
      .spyOn(https, 'request')
      .mockImplementation(((
        url: URL,
        options: https.RequestOptions,
        callback: Parameters<typeof https.request>[2],
      ) => original(url, { ...options, ca: cert }, callback)) as typeof https.request);
    const client = createHttp(pino({ level: 'silent' }));
    const request = { method: 'POST' as const, address: '127.0.0.1', body: { a: 1 } };
    try {
      expect(
        (await client.request({ ...request, url: 'https://receiver.example:9105/' })).status,
      ).toBe(200);
      expect(seen).toEqual([{ host: 'receiver.example:9105', servername: 'receiver.example' }]);
      await expect(
        client.request({ ...request, url: 'https://wrong.example:9105/' }),
      ).rejects.toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
      expect(seen).toHaveLength(1);
      trusted.mockRestore();
      await expect(
        client.request({ ...request, url: 'https://receiver.example:9105/' }),
      ).rejects.toMatchObject({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
    } finally {
      trusted.mockRestore();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('refuses redirects on pinned connections without forwarding the signed body', async () => {
    let forwarded = 0;
    const server = createServer((req, res) => {
      if (req.url === '/next') forwarded++;
      res.writeHead(307, { location: 'http://127.0.0.1:9106/next' });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(9106, '127.0.0.1', resolve));
    try {
      await expect(
        createHttp(pino({ level: 'silent' })).request({
          method: 'POST',
          url: 'http://receiver.example:9106/',
          address: '127.0.0.1',
          body: 'private body',
          headers: { 'webhook-signature': 'private signature' },
          redirect: 'error',
        }),
      ).rejects.toThrow('HTTP redirect refused');
      expect(forwarded).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects a hostname in place of a pinned IP before connecting', async () => {
    await expect(
      createHttp(pino({ level: 'silent' })).request({
        method: 'POST',
        url: 'https://receiver.example/',
        address: 'rebound.example',
      }),
    ).rejects.toThrow('Pinned HTTP addresses must be IPs');
  });

  it('falls back from refused checked IPv6 to checked IPv4, keeping the host name', async () => {
    const seen: (string | undefined)[] = [];
    const attempted: string[][] = [];
    const server = createServer((req, res) => {
      seen.push(req.headers.host);
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(9108, '127.0.0.1', resolve));
    const original = http.request;
    const requests = vi.spyOn(http, 'request').mockImplementation(((
      url: URL,
      options: http.RequestOptions,
      callback: Parameters<typeof http.request>[2],
    ) => {
      const request = original(url, options, callback);
      request.on('socket', (socket) =>
        socket.on('connect', () => {
          attempted.push(socket.autoSelectFamilyAttemptedAddresses ?? []);
        }),
      );
      return request;
    }) as typeof http.request);
    try {
      const reply = await createHttp(pino({ level: 'silent' })).request({
        method: 'POST',
        url: 'http://localhost:9108/',
        address: ['::1', '127.0.0.1'],
        timeoutMs: 1000,
      });
      expect(reply.status).toBe(200);
      expect(seen).toEqual(['localhost:9108']);
      expect(attempted).toEqual([['::1:9108', '127.0.0.1:9108']]);
    } finally {
      requests.mockRestore();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('never falls back to an unchecked DNS address or connects to an unchecked URL IP', async () => {
    let received = 0;
    const server = createServer((_req, res) => {
      received++;
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(9109, '127.0.0.1', resolve));
    const client = createHttp(pino({ level: 'silent' }));
    try {
      // localhost's working IPv4 receiver is absent from the checked set.
      await expect(
        client.request({
          method: 'POST',
          url: 'http://localhost:9109/',
          address: ['::1', '127.0.0.2'],
          timeoutMs: 1000,
        }),
      ).rejects.toThrow();
      await expect(
        client.request({
          method: 'POST',
          url: 'http://127.0.0.1:9109/',
          address: ['::1'],
        }),
      ).rejects.toThrow('Pinned HTTP addresses must include the URL IP');
      expect(received).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('times out a pinned connection while reading its response without logging its path or body', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200);
      res.write('partial response');
    });
    await new Promise<void>((resolve) => server.listen(9107, '127.0.0.1', resolve));
    const log = pino({ level: 'silent' });
    const warn = vi.spyOn(log, 'warn');
    try {
      await expect(
        createHttp(log).request({
          method: 'POST',
          url: 'http://receiver.example:9107/private-path?token=private-query',
          address: '127.0.0.1',
          body: 'private body',
          timeoutMs: 50,
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(warn).toHaveBeenCalledWith(
        {
          http: {
            method: 'POST',
            host: 'receiver.example:9107',
            ms: expect.any(Number),
            attempt: 1,
          },
        },
        'outbound http failed',
      );
      for (const privateText of ['private-path', 'private-query', 'private body']) {
        expect(JSON.stringify(warn.mock.calls)).not.toContain(privateText);
      }
    } finally {
      warn.mockRestore();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('fails a response longer than maxBytes on both paths, and reads one within it', async () => {
    const server = createServer((_req, res) => res.end('x'.repeat(2000)));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const http = createHttp(pino({ level: 'silent' }));
    try {
      const get = { url, retries: 0 };
      expect((await http.request({ ...get, maxBytes: 2000 })).text).toHaveLength(2000);
      expect((await http.request(get)).text).toHaveLength(2000);
      await expect(http.request({ ...get, maxBytes: 1999 })).rejects.toThrow('too large');
      await expect(
        http.request({ ...get, maxBytes: 1999, address: '127.0.0.1' }),
      ).rejects.toThrow();
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
