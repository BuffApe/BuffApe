// @vitest-environment node
// CT21 on a product with no uploads and no listed kind: the sitemap is empty, no medium has a
// URL, there is nothing to share without a record, and a kind with no prefix lets a redirect
// start anywhere free, but never at a reserved path.

import { owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../records/test-app.ts';
import { sourcesOf } from '../render/sources.ts';
import { updateRedirects } from './redirects.ts';
import { sitemapEntries } from './sitemap.ts';

describe('a bare product', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  it('lists nothing, serves no media and shares nothing without a record', async () => {
    const ctx = t.app.ctx({ actor: owner });
    expect(await sitemapEntries(t.app, ctx.em)).toEqual([]);
    const sources = sourcesOf(t.app);
    expect(sources.mediaUrl('01900000-0000-7000-8000-000000000001')).toBeNull();
    const page = { layout: 'site', canonical: '/', alternates: [], locale: 'en', record: null };
    expect(await sources.shareTags(ctx, page as never)).toBeNull();
  });

  it('lets a redirect start at any free path when a kind takes any', async () => {
    const ctx = t.app.ctx({ actor: owner });
    expect(
      await updateRedirects(ctx, { locale: 'en', add: [{ from: '/old', to: '/new' }] }),
    ).toEqual([{ from: '/old', to: '/new', record: null }]);
    expect(await updateRedirects(ctx, { locale: 'en', remove: ['/old'] })).toEqual([]);
    // Never from a reserved path, though a kind takes any free one.
    for (const from of ['/media/old', '/feed', '/v1/x', '/sitemaps/old']) {
      await expect(
        updateRedirects(ctx, { locale: 'en', add: [{ from, to: '/new' }] }),
        from,
      ).rejects.toMatchObject({ code: 'redirect_unserved' });
    }
  });
});
