// A TCP relay between the web app and the API, to drop the live socket the way a network does:
// `pause()` loses what the server sends (the socket still looks open to both ends), `down()`
// cuts every connection and refuses new ones, `up()` lets them through again.
import { connect, createServer, type Socket } from 'node:net';

export function startRelay(port: number, target: number) {
  const pairs = new Set<[Socket, Socket]>();
  let paused = false;
  let refusing = false;
  const server = createServer((client) => {
    if (refusing) return void client.destroy();
    const upstream = connect(target, '127.0.0.1');
    const pair: [Socket, Socket] = [client, upstream];
    pairs.add(pair);
    client.on('data', (d) => upstream.write(d));
    upstream.on('data', (d) => {
      if (!paused) client.write(d);
    });
    const end = () => {
      pairs.delete(pair);
      client.destroy();
      upstream.destroy();
    };
    for (const s of pair) {
      s.on('close', end);
      s.on('error', end);
    }
  });
  return {
    listen: () => new Promise<void>((resolve) => server.listen(port, resolve)),
    /** The server's bytes are lost from now on; the client's still arrive. */
    pause() {
      paused = true;
    },
    /** Cut every connection (as a network that vanished) and refuse new ones. */
    down() {
      refusing = true;
      for (const [a, b] of pairs) {
        a.destroy();
        b.destroy();
      }
      pairs.clear();
    },
    up() {
      paused = false;
      refusing = false;
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const [a, b] of pairs) {
          a.destroy();
          b.destroy();
        }
        server.close(() => resolve());
      }),
  };
}

export type Relay = ReturnType<typeof startRelay>;
