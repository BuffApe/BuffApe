// The gate's playground: the composition as it ships (every v0.5 feature on, no service on) on a
// throwaway database with the minimal seeds, a one-minute deletion hold, and a worker beside it:
// a second app on the same database and queue that runs the jobs, as `src/worker.ts` does. The API
// is reached in process (no ports); emails and pushes are sent on the worker, so its outbox and
// fake push hold them. The member signs in for real; the Owner through a header (an
// Owner's two-step sign-in can't be scripted); a device sends its grant. Outside services are
// played by `fakeHttp`: Resend accepts one made-up key and refuses every other.

import product from '../../apps/playground/buffcore.config.ts';
import { playgroundModules } from '../../apps/playground/src/app.ts';
import { DEVICE_HEADER, PROFILE_HEADER } from '../../packages/contracts/src/modules/devices.ts';
import { runSeeds } from '../../packages/db/src/index.ts';
import { closeAuth, MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { RESEND_URL } from '../../packages/modules/src/notifications/providers/resend.ts';
import { fakeHttp } from '../../packages/server/src/http.ts';
import { type Actor, createApp, defineModule } from '../../packages/server/src/index.ts';
import { createTestApp } from '../../packages/server/src/testing.ts';
import { runJobs } from '../../packages/server/src/worker.ts';
import { ensureBucket } from '../../packages/storage/src/index.ts';

/** The made-up Resend key fake Resend accepts; any other is refused as Resend refuses a bad key. */
export const ACCEPTED_KEY = 're_gate_accepted_made_up';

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

const OWNER: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };

/** Resend, played: an accepted key gets a message ID; any other key gets Resend's 401. */
function fakeResend() {
  let sent = 0;
  return fakeHttp({
    [`POST ${RESEND_URL}`]: (req) =>
      req.headers?.authorization === `Bearer ${ACCEPTED_KEY}`
        ? { body: { id: `gate-resend-${++sent}` } }
        : { status: 401, body: { name: 'validation_error', message: 'API key is invalid' } },
  });
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Headers = Record<string, string>;

export async function startStack() {
  // One minute's hold, so the gate sees a deletion run (the playground keeps BuffCore's 7 days).
  const modules = [...playgroundModules(product, { holdDays: 1 / 1440 }), gateAuth];
  const http = fakeResend();
  const t = await createTestApp({ modules, product, http });
  await ensureBucket(t.app.env);
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  const worker = await createApp({
    product,
    modules,
    env: t.app.env,
    keyPrefix: t.app.keyPrefix,
    http,
  });
  const failures: string[] = [];
  const runner = runJobs(worker, { concurrency: 4, onFailed: (e) => failures.push(e.message) });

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
  async function signIn() {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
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
    call(method, url, { cookie, ...headers }, body);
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
    await runner.stop();
    await worker.close();
    await closeAuth(t.app);
    await t.close();
  }
  return { t, worker, http, call, signIn, owner, member, device, sql, failures, stop };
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

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
