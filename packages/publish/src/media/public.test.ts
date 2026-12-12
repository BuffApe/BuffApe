// @vitest-environment node
// CT21: a live page's image loads for a signed-out visitor at `/media/<id>`, as stored, with
// `nosniff` and a day's cache; the same image is 404 once no live version uses it, and so is a
// draft's image, an SVG, anything that isn't a medium, and a path that isn't an upload ID. The
// default share image is served while set. A preview shows a draft's image from uploads' own
// signed-in address.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pageStore } from '../cache/cache.ts';
import { clearAllPages } from '../cache/purge.ts';
import { unpublishRecord } from '../records/publish.ts';
import { previewRecord } from '../render/page.ts';
import { setShareImage } from '../seo/settings.ts';
import { createApp, draft, image, live, owner, PNG, uploadMedium, visit } from '../seo/test-app.ts';
import { addMedia } from './library.ts';
import { MEDIA_CACHE_CONTROL } from './public.ts';
import { isPublicMedia } from './public-read.ts';

// Searches are counted through the module the handler reads.
vi.mock('./public-read.ts', async (real) => {
  const actual = await real<typeof import('./public-read.ts')>();
  return { ...actual, isPublicMedia: vi.fn(actual.isPublicMedia) };
});
const searched = vi.mocked(isPublicMedia);

describe('media on public pages', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());
  const ctx = () => t.app.ctx({ actor: owner });

  it('serves a live page’s image signed out, and 404 once no live version uses it', async () => {
    const id = await uploadMedium(t);
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(404);
    const page = await live(t, 'doc', '/docs/chart', { body: [image(id)] });
    expect((await visit(t, '/docs/chart')).body).toContain(`<img src="/media/${id}" alt="A chart"`);

    const res = await visit(t, `/media/${id}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe(MEDIA_CACHE_CONTROL);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.rawPayload).toEqual(PNG);
    // HEAD answers the same headers, no body.
    const head = await t.server.inject({ method: 'HEAD', url: `/media/${id}` });
    expect([head.statusCode, head.headers['content-type']]).toEqual([200, 'image/png']);

    await unpublishRecord(ctx(), page);
    const gone = await visit(t, `/media/${id}`);
    expect([gone.statusCode, gone.headers['cache-control']]).toEqual([404, 'no-store']);
  });

  it('searches once, keeps the answer, and a change clears it; a random ID costs no search', async () => {
    const id = await uploadMedium(t);
    const page = await live(t, 'doc', '/docs/kept', { body: [image(id)] });
    searched.mockClear();
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(200);
    expect(searched).toHaveBeenCalledTimes(1);
    // The text no longer holds the ID, written behind publish's back: a search would say no, so a
    // 200 means the kept answer was used and no search ran.
    await t.app.orm.em
      .fork()
      .execute(
        `update content_versions set content = jsonb_set(content, '{body}', '[]') where item_id = ?`,
        [page],
      );
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(200);
    expect(searched).toHaveBeenCalledTimes(1);
    await unpublishRecord(ctx(), page);
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(404);

    const random = '01900000-0000-7000-8000-00000000beef';
    searched.mockClear();
    expect((await visit(t, `/media/${random}`)).statusCode).toBe(404);
    expect(searched).not.toHaveBeenCalled();
    expect((await pageStore(t.app).get(`media:*:${random}`)).entry).toBeNull();
    expect((await pageStore(t.app).get(`media:*:${id}`)).entry).toMatchObject({ status: 404 });
  });

  it('runs one search for concurrent first requests for one medium', async () => {
    const id = await uploadMedium(t);
    await live(t, 'doc', '/docs/busy', { body: [image(id)] });
    await clearAllPages(t.app);
    searched.mockClear();
    const answers = await Promise.all(Array.from({ length: 5 }, () => visit(t, `/media/${id}`)));
    expect(answers.map((a) => a.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect(searched).toHaveBeenCalledTimes(1);
  });

  it('never serves a draft’s image; a preview reads it from uploads, signed in', async () => {
    const id = await uploadMedium(t);
    const made = await draft(t, 'doc', '/docs/secret', { body: [image(id)] });
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(404);

    const preview = await previewRecord(
      t.app.ctx({ actor: { ...owner, preview: {} } }),
      made.itemId,
    );
    expect(preview.html).toContain(`<img src="/v1/uploads/${id}/file"`);
    const signedIn = await t.server.inject({
      method: 'GET',
      url: `/v1/uploads/${id}/file`,
      headers: actAs(owner),
    });
    expect(signedIn.statusCode).toBe(200);
    const signedOut = await visit(t, `/v1/uploads/${id}/file`);
    expect(signedOut.statusCode).toBe(401);
  });

  it('serves the default share image while it is set', async () => {
    const id = await uploadMedium(t);
    await addMedia(ctx(), { uploadId: id, alt: 'Logo' });
    await setShareImage(ctx(), { uploadId: id });
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(200);
    await setShareImage(ctx(), { uploadId: null });
    expect((await visit(t, `/media/${id}`)).statusCode).toBe(404);
  });

  it('refuses an SVG, an upper-case or malformed ID, and a path below one', async () => {
    const svg = await uploadMedium(
      t,
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      'image/svg+xml',
    );
    await live(t, 'doc', '/docs/drawing', { body: [image(svg)] });
    expect((await visit(t, `/media/${svg}`)).statusCode).toBe(404);
    const id = await uploadMedium(t);
    await live(t, 'doc', '/docs/shown', { body: [image(id)] });
    for (const path of [
      `/media/${id.toUpperCase()}`,
      '/media/x',
      `/media/${id}/name.png`,
      '/media/',
    ]) {
      expect((await visit(t, path)).statusCode, path).toBe(404);
    }
  });
});
