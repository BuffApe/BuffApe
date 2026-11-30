// The gate's playground: the composition as it ships (generation on) on a throwaway database with
// the minimal seeds, in fixture mode, and a worker beside it: a second app on the same database and
// queue that runs the jobs, as `src/worker.ts` does. The API is reached in process (no ports).
import composition from '../../apps/playground/src/app.ts';
import { runSeeds } from '../../packages/db/src/index.ts';
import { closeAuth, MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { type Actor, createApp, defineModule } from '../../packages/server/src/index.ts';
import { createTestApp } from '../../packages/server/src/testing.ts';
import { runJobs } from '../../packages/server/src/worker.ts';

/** The console signs in from a header the gate adds (an Owner's two-step sign-in can't be scripted). */
const gateAuth = defineModule({
  key: 'gate',
  description: 'The gate signs people in from a header.',
  hooks: {
    'server.authenticate': async (request) => {
      const header = request.headers['x-gate-actor'];
      return typeof header === 'string' ? (JSON.parse(header) as Actor) : null;
    },
  },
});

export const ACTORS = {
  owner: { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] },
  member: { kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] },
} satisfies Record<string, Actor>;

export async function startStack() {
  const modules = [...composition.modules, gateAuth];
  const t = await createTestApp({ modules, product: composition.product });
  await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  // The worker: its own app (own connections), the API's database and queue.
  const worker = await createApp({
    product: composition.product,
    modules,
    env: t.app.env,
    keyPrefix: t.app.keyPrefix,
  });
  const failures: string[] = [];
  const runner = runJobs(worker, {
    concurrency: 4,
    onFailed: (error) => failures.push(error.message),
  });

  /** Calls the API as the Owner (or the member); answers the status and the JSON body. */
  async function api(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    body?: object,
    as: keyof typeof ACTORS = 'owner',
  ) {
    const res = await t.server.inject({
      method,
      url,
      headers: { 'x-gate-actor': JSON.stringify(ACTORS[as]) },
      ...(body ? { payload: body } : {}),
    });
    // biome-ignore lint/suspicious/noExplicitAny: the gate reads answers loosely and checks them
    return { status: res.statusCode, json: (res.body ? res.json() : null) as any };
  }

  /** Rows straight from the database, for what no route shows (the audit log's actors). */
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);

  async function stop() {
    await runner.stop();
    await worker.close();
    await closeAuth(t.app);
    await t.close();
  }
  return { t, api, sql, failures, stop };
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
