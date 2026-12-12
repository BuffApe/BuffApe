// @vitest-environment node
// CT26: content end to end on a fresh product. The product template's config (`ape create`) gets
// publish and docs (`ape add`, `test/product.ts`), the MCP server and Approvals (`ape enable`).
// The Owner signs in (password and authenticator), registers an MCP client and connects it with
// OAuth and PKCE (connect's `oauthFlow`); with that client's token, `POST /mcp` lists the tools and
// `tools/call publish_create_record` writes a doc, which waits in Approvals (the dial's Draft)
// until the Owner approves it. The doc is published, served through the page door and kept (the
// second read draws nothing).
// Then its product's own block changes: a release whose upgrade breaks it is refused by the deploy
// check, the release with a working upgrade passes, and the page survives it with the same
// content. Last, `ape add @buffcore/site` writes `root: 'site'`, and `/` answers the home through
// the door.

import type { DeployCheckResult } from '@buffcore/contracts/content';
import { actAs, createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import type { Actor, App, ModuleManifest } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import docs, { DOC_KIND } from '../../../docs/src/server.ts';
// Connect's own test helper: publish's tests reach it by path, as they reach docs and site.
import { oauthFlow } from '../../../modules/src/connect/test/oauth-flow.ts';
import site, { PAGE_KIND } from '../../../site/src/server.ts';
import { pageStore } from '../cache/cache.ts';
import type { ReleaseChecks } from '../check/index.ts';
import publish from '../server.ts';
import { add, enable, freshProduct, modulesOf } from './test/product.ts';
import { broken2, drawn, nextRelease, QUOTE, release1, release2 } from './test/releases.ts';

const RECORDS = '/v1/admin/ext/publish/records';
const PATH = '/docs/getting-started';

const quote = (text: string) => ({ type: QUOTE, version: 1, settings: { text } });
const callout = (text: string) => ({
  type: 'docs.callout',
  version: 1,
  settings: { tone: 'tip', text },
});
const para = (text: string) => ({ type: 'paragraph', version: 1, settings: { text } });

/** The deploy check as `ape publish check` finds it: publish's `publish.release` entry. */
function deployCheck(app: App): Promise<DeployCheckResult> {
  const checks = app.composition.registries.get('publish.release')?.get('publish') as ReleaseChecks;
  return checks.check(app.ctx(), { release: app.env.APE_RELEASE });
}

describe('content end to end, on a fresh product', () => {
  let product: Awaited<ReturnType<typeof freshProduct>>;
  let t: TestApp;
  const opened: TestApp[] = [];
  const call = (
    on: TestApp,
    actor: Actor,
    method: 'GET' | 'POST' | 'PUT',
    url: string,
    payload?: object,
  ) => on.server.inject({ method, url, headers: actAs(actor), ...(payload ? { payload } : {}) });
  /** A public GET, and how many pages this process drew to answer it. */
  const read = async (on: TestApp, url: string) => {
    const before = drawn.count;
    const res = await on.server.inject({ method: 'GET', url });
    return { res, drew: drawn.count - before };
  };
  const publishLatest = async (on: TestApp, itemId: string) => {
    const detail = (await call(on, owner, 'GET', `${RECORDS}/${itemId}`)).json();
    const body = { versionId: detail.draftVersionId, revision: detail.revision };
    const res = await call(on, owner, 'POST', `${RECORDS}/${itemId}/publish`, body);
    expect(res.statusCode).toBe(200);
  };
  const release = async (p: typeof product, name: string, ...more: ModuleManifest[]) => {
    const next = await nextRelease(t, p, modulesOf(p, ...more), name);
    opened.push(next);
    return next;
  };

  beforeAll(async () => {
    const fresh = await freshProduct('Lanternbay');
    expect([fresh.extensions, fresh.root]).toEqual([undefined, undefined]);
    product = add(add(fresh, '@buffcore/publish', publish), '@buffcore/docs', docs);
    // The MCP door, and Approvals, where a machine's write waits for a person.
    for (const feature of ['mcp-server', 'ai', 'automation'] as const)
      product = enable(product, feature);
    // Docs claims no root: the console keeps `/`.
    expect(product.root).toBeUndefined();
    t = await createProductTestApp({
      product,
      modules: modulesOf(product, publish, docs, release1),
    });
  }, 60_000);
  afterAll(async () => {
    for (const next of opened.reverse()) await next.close();
    await t?.close();
  });

  let itemId: string;
  let page: string;

  it('writes a doc with a real MCP client, which waits for the Owner, then publishes it', async () => {
    const flow = oauthFlow(t);
    const { cookies } = await flow.owner();
    const connected = await flow.connect(cookies, await flow.register(cookies));
    const token = connected.tokens?.access_token;
    expect(token).toEqual(expect.any(String));
    const mcp = async (method: string, params?: object) =>
      (
        await t.server.inject({
          method: 'POST',
          url: '/mcp',
          headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/json, text/event-stream',
          },
          payload: { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) },
        })
      ).json().result;
    const names = (await mcp('tools/list')).tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain('publish_create_record');
    const content = {
      title: 'Getting started',
      path: PATH,
      fields: { group: 'Basics', order: 1 },
      body: [para('Install it first.'), quote('Small steps, every day.'), callout('Read this.')],
    };
    const called = await mcp('tools/call', {
      name: 'publish_create_record',
      arguments: { body: { kind: DOC_KIND, locale: 'en', content } },
    });
    expect(called.isError).toBeFalsy();
    const { waiting } = JSON.parse(called.content[0].text);
    expect(waiting).toEqual({ itemId: expect.any(String), displayId: expect.any(String) });
    // Nothing is written until the Owner approves.
    const none = (await call(t, owner, 'GET', `${RECORDS}?kind=${DOC_KIND}`)).json();
    expect(none.items).toEqual([]);
    const approve = `/v1/admin/automation/drafts/${waiting.itemId}/approve`;
    expect((await call(t, owner, 'POST', approve, {})).json()).toEqual({ resolution: 'approved' });
    const listed = (await call(t, owner, 'GET', `${RECORDS}?kind=${DOC_KIND}`)).json();
    itemId = listed.items.find((r: { path: string }) => r.path === PATH).itemId;
    expect((await read(t, PATH)).res.statusCode).toBe(404);
    await publishLatest(t, itemId);
  });

  it('serves the page through the page door, and serves the second read from the cache', async () => {
    const first = await read(t, PATH);
    expect(first).toMatchObject({ drew: 1, res: { statusCode: 200 } });
    page = first.res.body;
    for (const words of [
      'Getting started',
      'Install it first.',
      'Small steps, every day.',
      'Read this.',
    ])
      expect(page).toContain(words);
    expect((await pageStore(t.app).get(`page:en:${PATH}`)).entry?.html).toBe(page);
    const second = await read(t, PATH);
    expect(second).toMatchObject({ drew: 0, res: { statusCode: 200, body: page } });
  });

  it('refuses a release whose upgrade breaks the block, naming the record; the page stays', async () => {
    const broken = await release(product, 'e2e-broken', publish, docs, broken2);
    const result = await deployCheck(broken.app);
    expect(result).toMatchObject({ passed: false, failing: 1 });
    expect(result.failures[0]).toMatchObject({ itemId, path: PATH });
    expect(result.failures[0]?.problems.map((p) => [p.type, p.problem])).toEqual([
      [QUOTE, 'invalid_settings'],
    ]);
    // The deploy stops there: the release serving now still answers.
    expect((await read(t, PATH)).res).toMatchObject({ statusCode: 200, body: page });
  });

  let next: TestApp;
  it('passes the release with the upgrade, which serves the page with the same content', async () => {
    next = await release(product, 'e2e-2', publish, docs, release2);
    const result = await deployCheck(next.app);
    expect(result).toMatchObject({ passed: true, failing: 0, upgraded: 1 });
    expect(result.usage[QUOTE]).toBe(1);
    // A new release keeps its own pages: this one is drawn by the new code, from the old body.
    const after = await read(next, PATH);
    expect(after).toMatchObject({ drew: 1, res: { statusCode: 200 } });
    const article = (body: string) => body.match(/<article[\s\S]*<\/article>/)?.[0];
    expect(article(after.res.body)).toBeDefined();
    expect(article(after.res.body)).toBe(article(page));
    // The check wrote nothing: the stored block is still version 1, upgraded as it is read.
    const detail = (await call(next, owner, 'GET', `${RECORDS}/${itemId}`)).json();
    expect(detail.content.body[1]).toMatchObject({ type: QUOTE, version: 2 });
    const [stored] = await next.app.orm.em
      .fork()
      .execute<{ block: unknown }[]>(
        `select content->'body'->1 as block from content_versions where id = ?`,
        [detail.liveVersionId],
      );
    expect(stored?.block).toEqual(quote('Small steps, every day.'));
  });

  it('adds site, which claims the root, and / answers its home through the page door', async () => {
    const withSite = add(product, '@buffcore/site', site);
    expect(withSite.root).toBe('site');
    const served = await release(withSite, 'e2e-3', publish, docs, site, release2);
    const home = {
      title: 'Lanternbay home',
      path: '/',
      fields: {},
      body: [para('Welcome to the bay.')],
    };
    const made = await call(served, owner, 'POST', RECORDS, {
      kind: PAGE_KIND,
      locale: 'en',
      content: home,
    });
    expect(made.statusCode).toBe(200);
    expect((await read(served, '/')).res.statusCode).toBe(404);
    await publishLatest(served, made.json().itemId);
    // A newer draft of the home stays out of it.
    const draft = { ...home, body: [para('zzleakhome draft')] };
    const edit = { content: draft, baseVersionId: null, revision: null };
    expect(
      (await call(served, owner, 'PUT', `${RECORDS}/${made.json().itemId}`, edit)).statusCode,
    ).toBe(200);
    const root = await read(served, '/');
    expect(root.res.statusCode).toBe(200);
    expect(root.res.headers['content-type']).toMatch(/^text\/html/);
    expect(root.res.body).toContain('Welcome to the bay.');
    expect(root.res.body).not.toContain('zzleak');
    // The docs page answers beside it, still the same.
    const doc = await read(served, PATH);
    expect(doc.res.body).toContain('Small steps, every day.');
  });
});
