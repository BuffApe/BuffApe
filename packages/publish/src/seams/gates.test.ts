// @vitest-environment node
// A window on a live record (`pageGates`), in a scratch product whose own module gives docs a
// `window` field and a gate reading it: outside the window a doc's path answers not found, after it
// a 302 to a shown live page (by path or by record), never to a draft, itself or another ended one;
// the sitemap and menus leave it out; a kept page lasts no longer than its end, even when the end
// passes mid-render; a gate that throws hides nothing.
import { defineProduct } from '@buffcore/config';
import type { RecordKindDef } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, owner, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION, defineModule, type PageRedirect } from '@buffcore/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import publish, {
  answerPath,
  createRecord,
  destinations,
  pageGates,
  pageStore,
  publishRecord,
  type RenderedPage,
  recordFields,
  recordKind,
  recordPageHandler,
  recordPages,
  renderSources,
} from '../server.ts';

const product = defineProduct({
  name: 'Gated',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
  },
});

const docKind: RecordKindDef = {
  kind: 'doc',
  layout: 'docs',
  pathPrefix: '/docs',
  listed: true,
  fields: {},
};
const Window = z.object({
  start: z.string().optional(),
  end: z.string().optional(),
  path: z.string().optional(),
  itemId: z.string().optional(),
  /** A second gate's end. */
  second: z.string().optional(),
  /** The third gate throws. */
  boom: z.boolean().optional(),
});

/** When set, the clock jumps there while a page renders (its theme is read mid-render). */
let crossAt: number | null = null;
type Window = z.infer<typeof Window>;
const at = (v?: string) => (v ? new Date(v) : null);

const gated = defineModule({
  key: 'gated',
  description: 'Test-only: docs with a window.',
  contributes: [
    ...recordKind(docKind),
    recordFields.add({ 'gated.window': { kind: 'doc', fields: { window: Window.optional() } } }),
    pageGates.add({
      'gated.window': ({ fields }) => {
        const w = fields.window as Window | undefined;
        if (!w) return null;
        const after = w.path ? { path: w.path } : w.itemId ? { itemId: w.itemId } : null;
        return { start: at(w.start), end: at(w.end), after };
      },
      'gated.second': ({ fields }) => {
        const second = (fields.window as Window | undefined)?.second;
        return second ? { start: null, end: at(second), after: null } : null;
      },
      'gated.boom': ({ fields }) => {
        if ((fields.window as Window | undefined)?.boom) throw new Error('boom');
        return null;
      },
    }),
    renderSources.add({
      'gated.clock': {
        themeCss: () => {
          if (crossAt) vi.setSystemTime(crossAt);
          return '';
        },
      },
    }),
  ],
  pages: recordPages([docKind]),
});

const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const request = (path: string) => ({
  method: 'GET' as const,
  path,
  canonical: true,
  query: new URLSearchParams(),
});

describe('page gates', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const draft = (path: string, window?: Window) =>
    createRecord(ctx(), {
      kind: 'doc',
      locale: 'en',
      content: { title: `Doc ${path}`, path, fields: window ? { window } : {}, body: [] },
    });
  const live = async (path: string, window?: Window) => {
    const made = await draft(path, window);
    await publishRecord(ctx(), made.itemId, {
      versionId: made.versionId,
      revision: made.revision as string,
    });
    return made;
  };
  const answer = async (path: string) =>
    (await answerPath(request(path), t.app.ctx())) as RenderedPage | PageRedirect;
  const status = async (path: string) => ((await answer(path)) as RenderedPage).status;
  const sitemap = async () =>
    (await t.server.inject({ method: 'GET', url: '/sitemap.xml' })).body as string;

  beforeAll(async () => {
    t = await createProductTestApp({
      product,
      modules: [...buffcoreModules(product), publish, gated],
    });
  });
  afterAll(() => t?.close());
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides a record before its start and after its end, leading on only to a shown page', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const now = Date.now();
    const end = iso(now - 1000);
    const target = await live('/docs/target');
    const hidden = await draft('/docs/hidden');
    await live('/docs/later', { start: iso(now + HOUR) });
    await live('/docs/by-path', { end, path: '/docs/target' });
    await live('/docs/by-id', { end, itemId: target.itemId });
    await live('/docs/to-draft', { end, path: '/docs/hidden' });
    await live('/docs/to-draft-id', { end, itemId: hidden.itemId });
    await live('/docs/to-ended', { end, path: '/docs/by-path' });
    const self = await live('/docs/self', { end });
    await live('/docs/self-id', { end, itemId: self.itemId });
    await live('/docs/none', { end });
    await live('/docs/missing', { end, itemId: '01900000-0000-7000-8000-0000000000ff' });

    expect(await status('/docs/later')).toBe(404);
    expect(await answer('/docs/by-path')).toEqual({ redirect: '/docs/target', status: 302 });
    expect(await answer('/docs/by-id')).toEqual({ redirect: '/docs/target', status: 302 });
    expect(await answer('/es/docs/by-id')).toEqual({ redirect: '/es/docs/target', status: 302 });
    for (const path of ['to-draft', 'to-draft-id', 'to-ended', 'self', 'none', 'missing']) {
      expect(await status(`/docs/${path}`), path).toBe(404);
    }
    const map = await sitemap();
    expect(map).toContain('/docs/target<');
    expect(map).not.toContain('/docs/later<');
    expect(map).not.toContain('/docs/by-path<');
  });

  it('keeps a page no longer than its end, and not at all within a second of it', async () => {
    const soon = await live('/docs/soon', { end: iso(Date.now() + 120_000) });
    expect(soon).toBeDefined();
    expect(await recordPageHandler(request('/docs/soon'), t.app.ctx())).toMatchObject({
      status: 200,
    });
    const key = `${t.app.keyPrefix}content:${t.app.env.APE_RELEASE}:page:en:/docs/soon`;
    expect(await t.app.redis.ttl(key)).toBeGreaterThan(0);
    expect(await t.app.redis.ttl(key)).toBeLessThanOrEqual(120);
    await live('/docs/now', { end: iso(Date.now() + 500) });
    await recordPageHandler(request('/docs/now'), t.app.ctx());
    expect((await pageStore(t.app).get('page:en:/docs/now')).entry).toBeNull();
    // A start passed and no end: shown, kept as long as any page.
    await live('/docs/open', { start: iso(0) });
    expect(await status('/docs/open')).toBe(200);
    // Two gates: the sooner end bounds the page, whichever gives it.
    const ends = [iso(Date.now() + 60_000), iso(Date.now() + HOUR)];
    for (const [path, end, second] of [
      ['/docs/first-sooner', ends[0], ends[1]],
      ['/docs/second-sooner', ends[1], ends[0]],
    ] as const) {
      await live(path, { end, second });
      const page = (await answer(path)) as RenderedPage;
      expect(page.until, path).toEqual(new Date(ends[0] as string));
    }
  });

  it('never keeps a page whose end passes while it renders', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const end = Date.now() + 120_000;
    await live('/docs/crossing', { end: iso(end) });
    crossAt = end + 1000;
    try {
      const page = await recordPageHandler(request('/docs/crossing'), t.app.ctx());
      expect(page).toMatchObject({ status: 200 });
    } finally {
      crossAt = null;
    }
    expect((await pageStore(t.app).get('page:en:/docs/crossing')).entry).toBeNull();
  });

  it('shows a record whose gate throws, and every other page and the sitemap still answer', async () => {
    await live('/docs/boom', { boom: true });
    const fine = await live('/docs/fine');
    expect(fine).toBeDefined();
    expect(await status('/docs/boom')).toBe(200);
    expect(await status('/docs/fine')).toBe(200);
    const res = await t.server.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('/docs/boom<');
    expect(res.body).toContain('/docs/fine<');
  });

  it("follows a target's translation at another path, in the reader's language", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date() });
    const target = await live('/docs/goal');
    const variant = await createRecord(ctx(), {
      kind: 'doc',
      locale: 'es',
      sourceItemId: target.itemId,
      content: { title: 'Meta', path: '/docs/meta', fields: {}, body: [] },
    });
    await publishRecord(ctx(), variant.itemId, {
      versionId: variant.versionId,
      revision: variant.revision as string,
    });
    const spanish = await createRecord(ctx(), {
      kind: 'doc',
      locale: 'es',
      content: {
        title: 'Fin',
        path: '/docs/fin',
        fields: { window: { end: iso(Date.now() - 1000), path: '/docs/goal' } },
        body: [],
      },
    });
    await publishRecord(ctx(), spanish.itemId, {
      versionId: spanish.versionId,
      revision: spanish.revision as string,
    });
    expect(await answer('/es/docs/fin')).toEqual({ redirect: '/es/docs/meta', status: 302 });
  });

  it('leaves records outside their window out of menus', async () => {
    const now = Date.now();
    const shown = await live('/docs/menu-shown');
    const ended = await live('/docs/menu-ended', { end: iso(now - 1000) });
    const later = await live('/docs/menu-later', { start: iso(now + HOUR) });
    const found = await destinations(t.app.ctx(), 'en', [shown.itemId, ended.itemId, later.itemId]);
    expect([...found.keys()]).toEqual([shown.itemId]);
  });
});
