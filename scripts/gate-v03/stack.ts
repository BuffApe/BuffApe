// The gate's playground: the composition as it ships (realtime on) on a throwaway database with the
// minimal seeds, its API, a relay in front of the API for the web app (to drop its socket), the
// web app and the admin console. Ports 4384–4389 only.
import composition from '../../apps/playground/src/app.ts';
import { runSeeds } from '../../packages/db/src/index.ts';
import { closeAuth } from '../../packages/modules/src/identity/index.ts';
import { type Actor, defineModule } from '../../packages/server/src/index.ts';
import { createTestApp } from '../../packages/server/src/testing.ts';
import { startRelay } from './relay.ts';
import { type Server, startAdmin, startApp } from './servers.ts';

export const PORTS = { api: 4384, app: 4385, admin: 4386, relay: 4387 };
const url = (port: number) => `http://localhost:${port}`;
export const URLS = {
  api: url(PORTS.api),
  app: url(PORTS.app),
  admin: url(PORTS.admin),
  relay: url(PORTS.relay),
};

/** The admin console signs in from a header the gate adds (an Owner's two-step sign-in can't be scripted). */
const checkAuth = defineModule({
  key: 'gate',
  description: 'The gate signs the console in from a header.',
  hooks: {
    'server.authenticate': async (request) => {
      const header = request.headers['x-gate-actor'];
      return typeof header === 'string' ? (JSON.parse(header) as Actor) : null;
    },
  },
});

export async function startStack(root: string) {
  const t = await createTestApp({
    modules: [...composition.modules, checkAuth],
    product: composition.product,
    env: { APE_API_URL: URLS.api, APE_APP_URL: URLS.app, APE_ADMIN_URL: URLS.admin },
  });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  const relay = startRelay(PORTS.relay, PORTS.api);
  const servers: Server[] = [];
  const stop = async () => {
    for (const server of servers) server.stop();
    await relay.close();
    await closeAuth(t.app);
    await t.close();
  };
  try {
    await t.server.listen({ port: PORTS.api, host: 'localhost' });
    await relay.listen();
    servers.push(await startApp(root, PORTS.app, URLS.relay));
    servers.push(await startAdmin(root, PORTS.admin, URLS.app, URLS.api));
  } catch (error) {
    await stop();
    throw error;
  }
  return { t, relay, stop };
}

export type Stack = Awaited<ReturnType<typeof startStack>>;
