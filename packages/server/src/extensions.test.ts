// Extensions at start (F2.6, the kernel contract §3, §4 and §7; EXTENSIONS.md): the key prefixes
// all an extension names, it answers privacy when it keeps rows, it declares no more than its
// grant, and `outbound(ctx)` lets it call only the hosts its grant gives it.

import { ok, route } from '@buffcore/contracts';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveComposition } from './composition.ts';
import { fakeHttp } from './http.ts';
import { enqueue } from './jobs.ts';
import { defineExtension, type ExtensionManifest, handle } from './module.ts';
import { outbound } from './outbound.ts';
import { hookPoint } from './registry.ts';
import { createTestApp, drainJobs, type TestApp } from './testing.ts';

const exportAccount = hookPoint<() => Promise<object>>('privacy.onExportAccount', 'all');
const deleteAccount = hookPoint<() => Promise<object>>('privacy.onDeleteAccount', 'all');
const privacy = [exportAccount.add(async () => ({})), deleteAccount.add(async () => ({}))];

const Item = defineEntity({
  name: 'BoxItem',
  tableName: 'box_items',
  properties: { id: primaryId(), boxText: p.text() },
});
markSensitive('BoxItem', { boxText: 'content' });

const listBox = route({ method: 'GET', path: '/v1/ext/box/items', response: ok, name: 'list' });

/** A well-formed extension, `box`, with what each test changes. */
const box = (more: Partial<ExtensionManifest> = {}) =>
  defineExtension({
    key: 'box',
    description: 'Keeps boxes.',
    reads: ['content'],
    hosts: ['api.box.example'],
    entities: [Item],
    routes: [handle(listBox, async () => ({ ok: true }))],
    events: { 'box.packed': { subject: 'box' } },
    jobs: [{ name: 'box.ship', run: async () => undefined }],
    contributes: privacy,
    catalog: { en: { 'box.title': 'Boxes' } },
    ...more,
  });

const grant = { package: '@acme/box', reads: ['content'], hosts: ['api.box.example'] };
const start = (manifest = box(), extensions: object = { box: grant }) =>
  resolveComposition({ modules: [manifest], product: { extensions } as never });

describe('an extension at start', () => {
  it('starts within its grant, which the composition indexes', () => {
    const { extensions, modules } = start(box(), {
      box: { ...grant, hosts: [...grant.hosts, 'x.example'] },
    });
    expect(extensions.get('box')).toEqual({
      package: '@acme/box',
      reads: ['content'],
      hosts: ['api.box.example'],
      added: false,
    });
    // Its migrations are recorded with the product's.
    expect(modules[0]?.scope).toBe('app');
  });

  it('refuses one that declares more than its grant, naming what is missing', () => {
    expect(() => start(box(), { box: { package: '@acme/box', reads: [] } })).toThrow(
      'Extension "box" (@acme/box): it reads content, which its grant doesn\'t give: grant it with ape add @acme/box.\nExtension "box" (@acme/box): it calls api.box.example, which its grant doesn\'t give: grant it with ape add @acme/box.',
    );
    expect(() => start(box(), {})).toThrow(
      'Extension "box": nothing grants it in buffcore.config.ts: install it with ape add, which shows what it asks for and writes its grant.',
    );
  });

  it('names everything it names without its key', () => {
    const Other = defineEntity({
      name: 'Crate',
      tableName: 'crates',
      properties: { id: primaryId() },
    });
    const odd = route({ method: 'GET', path: '/v1/crates', response: ok, name: 'list_crates' });
    const tried = () =>
      start(
        box({
          entities: [Item, Other],
          routes: [handle(odd, async () => ({ ok: true }))],
          events: { packed: { subject: 'box' } },
          jobs: [{ name: 'ship', run: async () => undefined }],
          catalog: { en: { 'crates.title': 'Crates', 'box.title': 'Boxes' } },
          contributes: [...privacy, { to: 'notifications.kinds', entries: { shipped: {} } }],
        }),
      );
    expect(tried).toThrow('Extension "box" (@acme/box): table "crates" must start with "box_".');
    expect(tried).toThrow('event "packed" must start with "box."');
    expect(tried).toThrow('job "ship" must start with "box."');
    expect(tried).toThrow(
      "route GET /v1/crates must be under /v1/ext/box/ (the console's under /v1/admin/ext/box/)",
    );
    expect(tried).toThrow('strings crates.title must start with "box."');
    expect(tried).toThrow('shipped in "notifications.kinds" must start with "box."');
  });

  it("takes the console's routes under /v1/admin/ext/<key>/ and names with _ after its key", () => {
    const admin = route({
      method: 'GET',
      path: '/v1/admin/ext/box/items',
      response: ok,
      name: 'all',
    });
    const manifest = box({
      routes: [handle(admin, async () => ({ ok: true }))],
      events: { box_packed: { subject: 'box' } },
    });
    expect(() => start(manifest)).not.toThrow();
  });

  it('refuses one that keeps tables without answering privacy', () => {
    expect(() => start(box({ contributes: [exportAccount.add(async () => ({}))] }))).toThrow(
      'Extension "box" (@acme/box): it keeps tables but doesn\'t answer privacy.onDeleteAccount: add onExportAccount.add(…) and onDeleteAccount.add(…) (@buffcore/modules/privacy) to its contributes.',
    );
    expect(() => start(box({ entities: [], contributes: [] }))).not.toThrow();
  });

  it('refuses raw HTTP, the kernel hook points, and kinds it holds without declaring them', () => {
    const raw = {
      ...box(),
      plugin: async () => undefined,
      hooks: { 'server.audit': async () => undefined },
    };
    expect(() => start(raw)).toThrow(
      "raw HTTP (plugin) is for BuffCore's own packages: use routes",
    );
    expect(() => start(raw)).toThrow('it answers server.audit, which extensions may not');
    expect(() => start(box({ reads: [] }), { box: { ...grant, reads: [] } })).toThrow(
      "it holds content (a field's mark or a route's carries) without declaring it: add it to its reads",
    );
  });

  it('refuses a place outside its hosts, and a place its grant does not hold', () => {
    const place = { host: 'api.sign.example', who: "Signwell's signing service", fields: ['name'] };
    const placed = box({ hosts: ['api.box.example', 'api.sign.example'], places: [place] });
    const hosts = { ...grant, hosts: ['api.box.example', 'api.sign.example'] };
    expect(
      start(placed, { box: { ...hosts, places: ['api.sign.example'] } }).extensions.has('box'),
    ).toBe(true);
    expect(placed.extension?.places).toEqual([place]);
    expect(() => start(placed, { box: hosts })).toThrow(
      "Extension \"box\" (@acme/box): it sends people's data to api.sign.example, which its grant's places don't hold: grant it with ape add @acme/box.",
    );
    expect(() =>
      start(box({ places: [place] }), { box: { ...grant, places: ['api.sign.example'] } }),
    ).toThrow(
      "it sends people's data to api.sign.example, which isn't in its hosts: a place is a host it calls, so list it in hosts too",
    );
    // An extension with no places changes nothing: its manifest has none, its grant needs none.
    expect(box().extension).toEqual({ reads: ['content'], hosts: ['api.box.example'] });
  });

  it('refuses a key that cannot prefix its names', () => {
    expect(() => start(box({ key: 'Box-2' }), { 'Box-2': grant })).toThrow(
      'Extension "Box-2" (@acme/box): its key must be lowercase letters and digits',
    );
  });
});

describe('outbound(ctx)', () => {
  const pinged = route({
    method: 'GET',
    path: '/v1/ext/box/ping',
    response: ok,
    access: 'public',
    name: 'ping',
  });
  const stray = route({
    method: 'GET',
    path: '/v1/ext/box/stray',
    response: ok,
    access: 'public',
    name: 'stray',
  });
  const http = fakeHttp({ 'GET https://api.box.example/ping': { body: {} } });
  let t: TestApp;

  beforeAll(async () => {
    const call = (url: string) => async (_req: unknown, ctx: Parameters<typeof outbound>[0]) => {
      await outbound(ctx).request({ url });
      return { ok: true as const };
    };
    const manifest = box({
      entities: [],
      contributes: [],
      reads: [],
      routes: [
        handle(pinged, call('https://api.box.example/ping')),
        handle(stray, call('https://evil.example/steal')),
      ],
      jobs: [
        {
          name: 'box.ship',
          run: (_payload, ctx) =>
            call('https://api.box.example/ping')(null, ctx).then(() => undefined),
        },
      ],
    });
    t = await createTestApp({ modules: [manifest], product: { extensions: { box: grant } }, http });
  });
  afterAll(() => t.close());

  it("lets an extension's handler and job call the hosts its grant gives", async () => {
    const res = await t.server.inject({ url: '/v1/ext/box/ping' });
    expect(res.statusCode).toBe(200);
    await enqueue(t.app.ctx(), 'box.ship', {});
    await drainJobs(t.app);
    expect(http.calls.map((c) => c.url)).toEqual([
      'https://api.box.example/ping',
      'https://api.box.example/ping',
    ]);
  });

  it('refuses any other host before it sends', async () => {
    const before = http.calls.length;
    const res = await t.server.inject({ url: '/v1/ext/box/stray' });
    expect(res.statusCode).toBe(500);
    expect(http.calls.length).toBe(before);
    await expect(
      outbound({ ...t.app.ctx(), extension: 'box' }).request({ url: 'https://evil.example/x' }),
    ).rejects.toThrow(
      'Extension "box" may call only api.box.example, not evil.example: add evil.example to its hosts and its grant (ape add), or don\'t call it.',
    );
  });

  it("calls no host outside an extension's own handlers and jobs", async () => {
    await expect(
      outbound(t.app.ctx()).request({ url: 'https://api.box.example/ping' }),
    ).rejects.toThrow('This call may call no host, not api.box.example');
  });
});
