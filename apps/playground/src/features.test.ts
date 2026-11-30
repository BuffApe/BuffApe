import type { AddressInfo } from 'node:net';
import { defineProduct, FEATURES, type ProductConfig } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { closeAuth } from '@buffcore/modules/identity';
import { startSession } from '@buffcore/modules/realtime';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import product from '../buffcore.config.ts';
import { playgroundModules } from './app.ts';
import { realtime } from './realtime.ts';

/** What a composed app serves and stores: its routes and its tables. */
async function inventory(t: TestApp) {
  const routes = t.app.modules.flatMap((m) =>
    (m.routes ?? []).map(({ route }) => `${route.method} ${route.path}`),
  );
  const rows = await t.app.orm.em
    .fork()
    .execute<{ tablename: string }[]>(
      "select tablename from pg_tables where schemaname = 'public' order by tablename",
    );
  return { routes, tables: rows.map((r) => r.tablename) };
}

async function start(config: ProductConfig): Promise<TestApp> {
  return createTestApp({ modules: playgroundModules(config), product: config });
}

const minor = (version: string) => Number(version.split('.')[1]);

/**
 * The playground's config pinned to an older BuffCore, without these features and without those
 * that arrived after the pin.
 */
const without = (buffcore: string, ...off: string[]) =>
  defineProduct({
    ...product,
    buffcore,
    features: product.features.filter(
      (f) => !off.includes(f) && minor(FEATURES[f].since) <= minor(buffcore),
    ),
  });

/** What turning a feature on adds to a composed app: only its own module's routes and tables. */
async function expectOnlyAdded(off: TestApp, on: TestApp, key: string) {
  const module = on.app.modules.find((m) => m.key === key);
  const [before, after] = await Promise.all([inventory(off), inventory(on)]);
  const added = {
    routes: after.routes.filter((r) => !before.routes.includes(r)),
    tables: after.tables.filter((r) => !before.tables.includes(r)),
  };
  expect(added.routes).toHaveLength(module?.routes?.length ?? 0);
  expect(added.tables).toHaveLength(module?.entities?.length ?? 0);
  expect(after.routes).toEqual(expect.arrayContaining(before.routes));
  expect(after.tables).toEqual(expect.arrayContaining(before.tables));
  return before;
}

/**
 * The playground with `realtime` turned on (as it ships) and off (FEATURES.md: every feature
 * works alone and together). Turning it on needs a v0.3 pin; a product pinned to 0.2.0 runs as
 * before.
 */
describe('the playground with realtime', () => {
  const live = without('0.3.1', 'generation');
  const quiet = without('0.2.0', 'realtime', 'generation');
  let off: TestApp;
  let on: TestApp;
  beforeAll(async () => {
    [off, on] = await Promise.all([start(quiet), start(live)]);
  });
  afterAll(async () => {
    for (const t of [off, on]) {
      if (!t) continue;
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('composes with it off, as a v0.2.0 product does', () => {
    expect(live.features).toContain('realtime');
    expect(quiet.features).not.toContain('realtime');
    expect(off.app.modules.map((m) => m.key)).not.toContain('realtime');
  });

  it('composes with it on: realtime after profiles, adding only its own routes and tables', async () => {
    const keys = on.app.modules.map((m) => m.key);
    expect(keys).toEqual(
      off.app.modules.flatMap((m) => (m.key === 'profiles' ? ['profiles', 'realtime'] : [m.key])),
    );
    const before = await expectOnlyAdded(off, on, 'realtime');
    expect(before.routes).toContain('GET /v1/notes');
    expect(before.tables).toContain('profiles');
  });

  it('serves the live-session socket at its path once realtime is on', async () => {
    const ctx = on.app.ctx({ actor: { kind: 'member', id: uuidv7() } });
    const { sessionId, wsTicket } = await startSession(ctx);
    await on.server.listen({ port: 0, host: '127.0.0.1' });
    const { port } = on.server.server.address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}${realtime.path}?ticket=${wsTicket}`);
    const answer = new Promise<Record<string, unknown>>((resolve) =>
      ws.addEventListener('message', (event) => resolve(JSON.parse(String(event.data)))),
    );
    await new Promise((resolve) => ws.addEventListener('open', resolve));
    const at = new Date().toISOString();
    ws.send(
      JSON.stringify({ t: 'hello', id: uuidv7(), seq: 1, sid: sessionId, at, lastServerSeq: 0 }),
    );
    expect(await answer).toMatchObject({ t: 'welcome', sid: sessionId, seq: 1, lastClientSeq: 0 });
    ws.close();
  });

  it('refuses realtime for a product pinned to 0.2.0', () => {
    expect(() => defineProduct({ ...product, buffcore: '0.2.0', features: ['realtime'] })).toThrow(
      /"realtime" arrives in BuffCore 0.3/,
    );
  });
});

/**
 * The playground with `generation` turned on (as it ships) and off: it needs a v0.4 pin, and adds
 * only its own routes and its table; the tip kind and its generate purpose are the playground's.
 */
describe('the playground with generation', () => {
  let off: TestApp;
  let on: TestApp;
  beforeAll(async () => {
    [off, on] = await Promise.all([start(without('0.3.1', 'generation')), start(without('0.4.0'))]);
  });
  afterAll(async () => {
    for (const t of [off, on]) {
      if (!t) continue;
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('composes with it on: generation right after ai, adding only its own routes and table', async () => {
    const keys = on.app.modules.map((m) => m.key);
    expect(keys.indexOf('generation')).toBe(keys.indexOf('ai') + 1);
    expect(off.app.modules.map((m) => m.key)).not.toContain('generation');
    const before = await expectOnlyAdded(off, on, 'generation');
    expect(before.tables).toContain('content_sets');
  });

  it('refuses generation for a product pinned to 0.3', () => {
    expect(() => defineProduct({ ...product, buffcore: '0.3.1' })).toThrow(
      /"generation" arrives in BuffCore 0.4/,
    );
  });
});

/**
 * The playground with v0.5's features on (as it ships) and off (pinned to 0.4): shared devices,
 * consent, push, the in-app list and uploads compose with the rest, and the notes stay open to
 * a device acting as a profile.
 */
describe("the playground with v0.5's features", () => {
  let off: TestApp;
  let on: TestApp;
  beforeAll(async () => {
    [off, on] = await Promise.all([start(without('0.4.0')), start(product)]);
  });
  afterAll(async () => {
    for (const t of [off, on]) {
      if (!t) continue;
      await closeAuth(t.app);
      await t.close();
    }
  });

  it('composes with them on, adding their modules and tables, and keeps everything else', async () => {
    const added = ['devices', 'consent', 'push', 'uploads'];
    const keys = on.app.modules.map((m) => m.key);
    expect(keys).toEqual(expect.arrayContaining(added));
    expect(off.app.modules.map((m) => m.key)).not.toEqual(expect.arrayContaining(['devices']));
    const [before, after] = await Promise.all([inventory(off), inventory(on)]);
    expect(after.routes).toEqual(expect.arrayContaining(before.routes));
    expect(after.routes).toContain('GET /v1/push/setup');
    expect(before.routes).not.toContain('GET /v1/push/setup');
    expect(after.tables).toEqual(
      expect.arrayContaining(['devices', 'consents', 'push_tokens', 'uploads']),
    );
  });

  it('opens the notes to a device acting as a profile, and nothing else of the product', () => {
    const notes = on.app.modules.find((m) => m.key === 'notes');
    const open = (notes?.routes ?? [])
      .filter(({ route }) => route.actors?.includes('profile'))
      .map(({ route }) => route);
    expect(open.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /v1/notes', 'POST /v1/notes']);
  });

  it('refuses them for a product pinned to 0.4', () => {
    expect(() => defineProduct({ ...product, buffcore: '0.4.0' })).toThrow(
      /"devices" arrives in BuffCore 0.5/,
    );
  });
});
