import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { unavailableService } from './commands/services/reachability.ts';

vi.setConfig({ testTimeout: 120_000 });

async function listener(answer?: string | Buffer | ((socket: Socket) => void)) {
  const sockets = new Set<Socket>();
  const received = Promise.withResolvers<Buffer>();
  const disconnected = Promise.withResolvers<void>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      sockets.delete(socket);
      disconnected.resolve();
    });
    socket.once('data', (request) => {
      received.resolve(request);
      if (typeof answer === 'function') answer(socket);
      else if (answer) socket.end(answer);
    });
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
  return {
    port: address.port,
    request: received.promise,
    disconnected: disconnected.promise,
    async close() {
      for (const socket of sockets) socket.destroy();
      await once(server.close(), 'close');
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const postgres = (port: number) => ({
  DATABASE_URL: `postgres://test:password@127.0.0.1:${port}/db`,
});
const redis = (port: number) => ({ REDIS_URL: `redis://?host=127.0.0.1&port=${port}` });
const storage = (port: number) => ({ APE_S3_ENDPOINT: `http://127.0.0.1:${port}` });

it.each([
  ['Postgres', postgres],
  ['Redis', redis],
  ['RustFS', storage],
] as const)(
  'waits exactly two seconds for an answer from a silent %s listener',
  async (name, env) => {
    const server = await listener();
    vi.stubEnv('LC_ALL', 'en');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const probe = unavailableService(env(server.port));
      const done = vi.fn();
      void probe.then(done);
      // A TCP-only probe may resolve before it sends any data.
      expect(await Promise.race([server.request, probe])).toBeInstanceOf(Buffer);
      await vi.advanceTimersByTimeAsync(1_999);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toHaveBeenCalledExactlyOnceWith(`${name} is unreachable. Run pnpm services:up.`);
      await server.disconnected;
    } finally {
      vi.useRealTimers();
      await server.close();
    }
  },
);

// The fixture replies with AuthenticationOk and ReadyForQuery, then CommandComplete and ReadyForQuery.
const ready = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);
const authenticated = Buffer.concat([Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]), ready]);
const selected = Buffer.concat([
  Buffer.from([0x43, 0, 0, 0, 13]),
  Buffer.from('SELECT 1\0'),
  ready,
]);

it('runs select 1 using the check environment for a Postgres URL without a host or port', async () => {
  const query = vi.fn();
  const server = await listener((socket) => {
    socket.write(authenticated);
    socket.once('data', (request) => {
      query(request.subarray(5).toString());
      socket.write(selected);
    });
  });
  vi.stubEnv('PGHOST', '127.0.0.2');
  vi.stubEnv('PGPORT', '1');
  try {
    await expect(
      unavailableService({
        DATABASE_URL: 'postgres:///db',
        PGHOST: '127.0.0.1',
        PGPORT: String(server.port),
        PGUSER: 'fixture_pg_user',
      }),
    ).resolves.toBeUndefined();
    const startup = await server.request;
    expect(startup.subarray(8).toString()).toContain('user\0fixture_pg_user\0database\0db\0');
    expect(query).toHaveBeenCalledExactlyOnceWith('select 1\0');
    expect(process.env.PGHOST).toBe('127.0.0.2');
  } finally {
    await server.close();
  }
});

it('starts Postgres TLS directly when the check environment requests it', async () => {
  const server = await listener('not a TLS server');
  vi.stubEnv('LC_ALL', 'en');
  try {
    const probe = unavailableService({
      ...postgres(server.port),
      PGSSLMODE: 'no-verify',
      PGSSLNEGOTIATION: 'direct',
    });
    const request = await Promise.race([server.request, probe]);
    expect(request).toBeInstanceOf(Buffer);
    // TLS Handshake record, with a TLS 1.x legacy record version.
    expect(Buffer.isBuffer(request) && [...request.subarray(0, 2)]).toEqual([0x16, 0x03]);
    await expect(probe).resolves.toBe('Postgres is unreachable. Run pnpm services:up.');
  } finally {
    await server.close();
  }
});

it('gets PONG from the Redis host and port given only in the URL query', async () => {
  const server = await listener('+PONG\r\n');
  try {
    await expect(unavailableService(redis(server.port))).resolves.toBeUndefined();
    expect((await server.request).toString()).toMatch(/\r\nping\r\n/i);
  } finally {
    await server.close();
  }
});

it('accepts an HTTP denial as a reply from storage', async () => {
  const server = await listener('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  try {
    await expect(unavailableService(storage(server.port))).resolves.toBeUndefined();
    expect((await server.request).toString()).toMatch(/^HEAD \/ HTTP\/1\.1\r\n/);
  } finally {
    await server.close();
  }
});

it.each([
  ['Postgres', postgres],
  ['Redis', redis],
  ['RustFS', storage],
] as const)('rejects a non-protocol reply from %s', async (name, env) => {
  vi.stubEnv('LC_ALL', 'en');
  const server = await listener('hello\r\n');
  try {
    await expect(unavailableService(env(server.port))).resolves.toBe(
      `${name} is unreachable. Run pnpm services:up.`,
    );
  } finally {
    await server.close();
  }
});
