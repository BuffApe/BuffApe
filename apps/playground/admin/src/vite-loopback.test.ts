import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

const listeners = [{ host: '127.0.0.1', address: '127.0.0.1', configured: false }];
const interfaces = Object.values(networkInterfaces()).flat();
if (interfaces.some((entry) => entry?.address === '::1')) {
  listeners.push({ host: '::1', address: '[::1]', configured: true });
}

it.each(listeners)(
  'serves the development admin console on $address',
  async ({ host, address, configured }) => {
    vi.stubEnv('APE_ADMIN_URL', configured ? `http://${address}:4701` : undefined);
    const server = await createServer({
      configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
      server: { port: 0, watch: null, ws: false },
    });
    try {
      expect(server.config.server.host).toBe(host);
      await server.listen();
      const bound = server.httpServer?.address();
      if (!bound || typeof bound === 'string') throw new Error('No Vite listener');
      const response = await fetch(`http://${address}:${bound.port}/manifest.webmanifest`);
      expect(response.status).toBe(200);
      // The playground's site answers its root: the console starts at /app.
      expect(await response.json()).toMatchObject({ start_url: '/app', scope: '/' });
    } finally {
      await server.close();
    }
  },
  120_000,
);
