// The v0.6 gate's playground: the composition as it ships (every v0.6 feature on) on a throwaway
// database with the minimal seeds, in fixture mode, listening on a free port of its own (an MCP
// client and the AI SDK's OpenAI client call it over a socket), with a worker beside it: a second
// app on the same database and queue that runs the jobs and beats as `worker`, as `src/worker.ts`
// does. The member signs in for real; the Owner through a header for console work (two-step
// sign-in can't be scripted there) and for real, with an authenticator, for OAuth; a device sends
// its grant. Emails sent on the worker are in its outbox; those sent in a request, in the API's.
import { createServer as listenProbe } from 'node:net';
import product from '../../apps/playground/buffcore.config.ts';
import { playgroundModules } from '../../apps/playground/src/app.ts';
import { DEVICE_HEADER, PROFILE_HEADER } from '../../packages/contracts/src/modules/devices.ts';
import { runSeeds } from '../../packages/db/src/index.ts';
import { closeAuth, MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { startHeartbeat } from '../../packages/server/src/heartbeat.ts';
import { type Actor, createApp, defineModule } from '../../packages/server/src/index.ts';
import { createTestApp } from '../../packages/server/src/testing.ts';
import { runJobs } from '../../packages/server/src/worker.ts';
import { ensureBucket } from '../../packages/storage/src/index.ts';

const gateAuth = defineModule({
  key: 'gate',
  description: 'The gate signs the Owner in from a header.',
  hooks: {
    'server.authenticate': async (request) => {
      const header = request.headers['x-gate-actor'];
      return typeof header === 'string' ? (JSON.parse(header) as Actor) : null;
    },
  },
});

export const OWNER: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };

/** A port nobody listens on, for the playground's own address. */
async function freePort(): Promise<number> {
  const probe = listenProbe();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  if (!address || typeof address === 'string') throw new Error('no free port');
  return address.port;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Headers = Record<string, string>;

export async function startStack() {
  const port = await freePort();
  const api = `http://127.0.0.1:${port}`;
  const modules = [...playgroundModules(product), gateAuth];
  const t = await createTestApp({ modules, product, env: { APE_API_URL: api } });
  await ensureBucket(t.app.env);
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  await t.server.listen({ port, host: '127.0.0.1' });
  const worker = await createApp({ product, modules, env: t.app.env, keyPrefix: t.app.keyPrefix });
  const failures: string[] = [];
  const runner = runJobs(worker, { concurrency: 4, onFailed: (e) => failures.push(e.message) });
  const heartbeat = startHeartbeat(worker, 'worker');

  /** One request: the status, the JSON body (or null), the raw bytes and the headers. */
  async function call(method: Method, url: string, headers: Headers, body?: object | Buffer) {
    const res = await t.server.inject({ method, url, headers, ...(body ? { payload: body } : {}) });
    const json =
      res.headers['content-type']?.toString().includes('json') && res.body ? res.json() : null;
    // biome-ignore lint/suspicious/noExplicitAny: the gate reads answers loosely and checks them
    return { status: res.statusCode, json: json as any, raw: res.rawPayload, headers: res.headers };
  }

  let cookie = '';
  /** The seeded member signs in through the sign-in library, as the app does. */
  async function signIn(password = MINIMAL.member.password) {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: MINIMAL.member.email, password },
      headers: { origin: t.app.env.APE_APP_URL },
    });
    cookie = [res.headers['set-cookie'] ?? []]
      .flat()
      .map((c) => c.split(';')[0])
      .join('; ');
    return res.statusCode;
  }

  const owner = (method: Method, url: string, body?: object) =>
    call(method, url, { 'x-gate-actor': JSON.stringify(OWNER) }, body);
  const member = (method: Method, url: string, body?: object | Buffer, headers: Headers = {}) =>
    call(method, url, { cookie, origin: t.app.env.APE_APP_URL, ...headers }, body);
  /** A device in profile mode: its grant, and the profile it acts as once one is picked. */
  const device =
    (secret: string, profileId?: string) => (method: Method, url: string, body?: object) =>
      call(
        method,
        url,
        { [DEVICE_HEADER]: secret, ...(profileId ? { [PROFILE_HEADER]: profileId } : {}) },
        body,
      );

  /** Rows straight from the database, for what no route shows. */
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);

  async function stop() {
    await heartbeat.stop();
    await runner.stop();
    await worker.close();
    await closeAuth(t.app);
    await t.close();
  }
  return {
    t,
    api,
    worker,
    heartbeat,
    call,
    signIn,
    owner,
    member,
    device,
    sql,
    failures,
    stop,
  };
}

export type Stack = Awaited<ReturnType<typeof startStack>>;

/** Asks `read` until `done` holds (every 200 ms), or throws after `ms`. */
export async function until<T>(read: () => Promise<T>, done: (v: T) => boolean, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > end) throw new Error(`still waiting after ${ms} ms`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
