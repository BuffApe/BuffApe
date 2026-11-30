import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { expect, it } from 'vitest';
import { Stack } from './commands/ui/stack.ts';

const ipv4 = '127.0.0.1';
const ipv6 = '::1';

async function bind(server: Server, host: string, port = 0) {
  await once(server.listen(port, host), 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected an HTTP port');
  return address.port;
}

for (const hosts of [[ipv4], [ipv6], [ipv4, ipv6]]) {
  it(`reaches each stack port through every loopback spelling when bound to ${hosts.join(' and ')}`, async ({
    skip,
  }) => {
    const servers: Server[] = [];
    try {
      let port = 0;
      for (const host of hosts) {
        const server = createServer((_req, res) => res.writeHead(503).end());
        servers.push(server);
        try {
          port = await bind(server, host, port);
        } catch (error) {
          if (
            host === ipv6 &&
            ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(
              (error as NodeJS.ErrnoException).code ?? '',
            )
          ) {
            skip('IPv6 loopback is unavailable');
          }
          throw error;
        }
      }
      for (const host of ['localhost', ipv4, `[${ipv6}]`]) {
        const url = `http://${host}:${port}/base`;
        const addresses = { app: url, admin: url, api: url };
        const stack = new Stack(import.meta.dirname, addresses);
        stack.prototypeOrigin('http://127.0.0.1:1');
        await stack.refresh();
        expect(stack.info()).toMatchObject({
          ...addresses,
          state: 'running',
          answers: { app: true, admin: true, api: true },
        });
      }
    } finally {
      await Promise.all(
        servers.map(async (server) => {
          server.closeAllConnections();
          if (server.listening) await new Promise<void>((done) => server.close(() => done()));
        }),
      );
    }
  }, 120_000);
}
