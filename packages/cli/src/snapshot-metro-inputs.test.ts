import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { metroInputs } from './commands/prototype/snapshot-metro-inputs.ts';

const query =
  'platform=web&dev=true&hot=false&lazy=true&transform.engine=hermes&transform.routerRoot=src%2Fapp&unstable_transformProfile=hermes-stable';
const servers: Server[] = [];
const dir = mkdtempSync(join(tmpdir(), 'ape-metro-inputs-'));

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** A stand-in Metro server: its bundle names its own port and the API's, as Expo's does. */
async function metro(code: string, api: number) {
  const server = createServer((request, response) => {
    const { port } = server.address() as AddressInfo;
    if (request.url?.startsWith('/_scene')) {
      response.setHeader('content-type', 'text/html');
      return response.end(`<html><script src="/index.ts.bundle?${query}" defer></script></html>`);
    }
    response.setHeader('content-type', 'application/javascript');
    response.end(
      `process.env.EXPO_PUBLIC_API_URL="http://127.0.0.1:${api}";${code}\n//# sourceMappingURL=http://127.0.0.1:${port}/index.ts.map`,
    );
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const page = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/_scene?key=a`);
  const inputs = metroInputs(dir, dir, page);
  await inputs.prepare();
  return inputs.hash();
}

it('binds the same code served on other ports to the same runtime, and other code to another', async () => {
  const first = await metro('render(1)', 4100);
  expect(first).toMatch(/^[a-f0-9]{64}$/);
  // A run's ports are its own: a restarted server keeps the journal's binding.
  expect(await metro('render(1)', 4200)).toBe(first);
  expect(await metro('render(2)', 4100)).not.toBe(first);
  rmSync(dir, { recursive: true, force: true });
});
