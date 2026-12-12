// @vitest-environment node
// Pages in the playground's own composition: before a home exists `/` is the not-found page; then
// each of site's four templates, made into a page and published, renders at `/` or its path
// through publish's resolver and renderer, and the server answers `/` and `/about` with them
// through the page door (the playground's `root: 'site'`); the API and the console's paths answer
// as before.
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import {
  answerPath,
  createFromTemplate,
  publishRecord,
  type RenderedPage,
} from '@buffcore/publish';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from './app.ts';

const request = (path: string) => ({
  method: 'GET' as const,
  path,
  canonical: true,
  query: new URLSearchParams(),
});

describe('the playground’s pages', () => {
  let t: TestApp;
  const page = async (path: string) =>
    (await answerPath(request(path), t.app.ctx())) as RenderedPage;

  beforeAll(async () => {
    t = await createProductTestApp(composition);
  });
  afterAll(() => t?.close());

  it('answers / with the not-found page before a home is live', async () => {
    expect((await page('/')).status).toBe(404);
  });

  it.each([
    ['home', '/', 'Your team’s work, in sync'],
    ['landing', '/offer', 'Three months of Team, on us'],
    ['about', '/about', 'We make shared work calm'],
    ['pricing', '/pricing', 'Simple prices, per person'],
  ])('renders the %s template at %s once it is live', async (name, path, title) => {
    const ctx = t.app.ctx({ actor: owner });
    const made = await createFromTemplate(ctx, `site.${name}`, { locale: 'en', title: name, path });
    expect((await page(path)).status).toBe(404);
    await publishRecord(ctx, made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    const res = await page(path);
    expect(res.status).toBe(200);
    expect(res.html).toContain(`<h1 translate="no">${title}</h1>`);
  });

  it('answers / with the live home and /about with its page through the page door', async () => {
    const home = await t.server.inject({ method: 'GET', url: '/' });
    expect(home.statusCode).toBe(200);
    expect(home.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(home.body).toContain('<h1 translate="no">Your team’s work, in sync</h1>');
    const about = await t.server.inject({ method: 'GET', url: '/about' });
    expect(about.statusCode).toBe(200);
    expect(about.body).toContain('<h1 translate="no">We make shared work calm</h1>');
    const missing = await t.server.inject({ method: 'GET', url: '/nowhere' });
    expect([missing.statusCode, missing.headers['cache-control']]).toEqual([404, 'no-store']);
  });

  it("leaves the API and the console's paths to the server, as before", async () => {
    for (const url of ['/v1/nope', '/app', '/settings']) {
      const res = await t.server.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(404);
      expect(res.headers['content-type']).toMatch(/json/);
    }
  });
});
