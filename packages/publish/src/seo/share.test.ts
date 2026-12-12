// @vitest-environment node
// CT21: a live page's share tags validate (every required Open Graph property, the card, JSON-LD
// that parses) and carry the default share image, or the page's own; the default share image can't
// be removed while set; JSON-LD can't break out of its script tag, and the page's policy is the
// door's, unchanged.

import { actAs, type TestApp } from '@buffcore/modules/testing';
import { PAGE_POLICY } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMedia } from '../media/library.ts';
import { removeMedia } from '../media/remove.ts';
import { jsonLd } from './json-ld.ts';
import { createApp, live, owner, uploadMedium, visit } from './test-app.ts';

const ORIGIN = 'http://localhost:4301';

/** The head's `<meta property|name=… content=…>` tags, by name (repeated ones in order). */
function metas(html: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const m of html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)) {
    found.set(m[1] as string, [...(found.get(m[1] as string) ?? []), m[2] as string]);
  }
  return found;
}

/** Every JSON-LD block, parsed. */
const ldOf = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) =>
    JSON.parse(m[1] as string),
  );

/** What a share-card reader requires: these properties, absolute URLs, a known type. */
function validates(tags: Map<string, string[]>) {
  for (const name of ['og:title', 'og:type', 'og:url', 'og:image', 'twitter:card']) {
    expect(tags.get(name), name).toHaveLength(1);
  }
  expect(['article', 'website']).toContain(tags.get('og:type')?.[0]);
  expect(new URL(tags.get('og:url')?.[0] as string).origin).toBe(ORIGIN);
  expect(new URL(tags.get('og:image')?.[0] as string).origin).toBe(ORIGIN);
}

describe('share tags', () => {
  let t: TestApp;
  let fallback: string;
  let own: string;
  beforeAll(async () => {
    t = await createApp();
    const ctx = () => t.app.ctx({ actor: owner });
    fallback = await uploadMedium(t);
    own = await uploadMedium(t);
    await addMedia(ctx(), { uploadId: fallback, alt: 'The product' });
    await addMedia(ctx(), { uploadId: own, alt: 'A cover' });
  });
  afterAll(() => t?.close());

  const setDefault = (uploadId: string | null) =>
    t.server.inject({
      method: 'PUT',
      url: '/v1/admin/ext/publish/share-image',
      headers: actAs(owner),
      payload: { uploadId },
    });

  it('carries the default share image on a doc, with a breadcrumb', async () => {
    await live(t, 'doc', '/docs', { title: 'Docs' });
    const start = await live(t, 'doc', '/docs/start', { summary: 'How to begin.' });
    await live(t, 'doc', '/docs/empezar', { locale: 'es', sourceItemId: start });
    const before = await visit(t, '/docs/start');
    expect(metas(before.body).get('og:image')).toBeUndefined();
    expect(metas(before.body).get('twitter:card')).toEqual(['summary']);

    expect((await setDefault(fallback)).json()).toEqual({ uploadId: fallback });
    const res = await visit(t, '/docs/start');
    expect(res.headers['content-security-policy']).toBe(PAGE_POLICY);
    const tags = metas(res.body);
    validates(tags);
    expect(Object.fromEntries([...tags].map(([k, v]) => [k, v.join(' | ')]))).toMatchObject({
      description: 'How to begin.',
      'og:type': 'website',
      'og:site_name': 'Atlas',
      'og:title': 'Title of /docs/start',
      'og:description': 'How to begin.',
      'og:url': `${ORIGIN}/docs/start`,
      'og:locale': 'en',
      'og:locale:alternate': 'es',
      'og:image': `${ORIGIN}/media/${fallback}`,
      'twitter:card': 'summary_large_image',
      'twitter:image': `${ORIGIN}/media/${fallback}`,
    });
    expect(ldOf(res.body)).toEqual([
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Docs', item: `${ORIGIN}/docs` },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Title of /docs/start',
            item: `${ORIGIN}/docs/start`,
          },
        ],
      },
    ]);
  });

  it('uses a post’s own picture, as an article', async () => {
    await live(t, 'post', '/blog/launch', {
      title: 'We launched',
      summary: 'It is out.',
      fields: { author: 'Ada', shareImage: own },
    });
    const html = (await visit(t, '/blog/launch')).body;
    const tags = metas(html);
    validates(tags);
    expect(tags.get('og:type')).toEqual(['article']);
    expect(tags.get('og:image')).toEqual([`${ORIGIN}/media/${own}`]);
    expect(tags.get('article:published_time')?.[0]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(ldOf(html)[0]).toMatchObject({
      '@type': 'Article',
      headline: 'We launched',
      description: 'It is out.',
      image: [`${ORIGIN}/media/${own}`],
      author: { '@type': 'Person', name: 'Ada' },
      publisher: { '@type': 'Organization', name: 'Atlas' },
    });
  });

  it('keeps JSON-LD inside its script tag, whatever the text', async () => {
    const hostile = '</script><script>alert(1)</script><!-- & \u2028 </SCRIPT >';
    const block = jsonLd({ headline: hostile }).html;
    const inner = block.slice('<script type="application/ld+json">'.length, -'</script>'.length);
    expect(inner).not.toMatch(/<|>|&/);
    expect(JSON.parse(inner)).toEqual({ headline: hostile });

    await live(t, 'post', '/blog/hostile', { title: hostile, fields: { author: hostile } });
    const html = (await visit(t, '/blog/hostile')).body;
    // One script element in the page, closed once: nothing else opens or ends one.
    expect(html.match(/<script/gi)).toHaveLength(1);
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(html).not.toContain('<!--');
    expect(ldOf(html)[0]).toMatchObject({ headline: hostile, author: { name: hostile } });
  });

  it('keeps the default share image from being removed, until cleared', async () => {
    await expect(removeMedia(t.app.ctx({ actor: owner }), fallback)).rejects.toMatchObject({
      code: 'media_in_use',
      details: { shareImage: true },
    });
    expect((await setDefault(null)).json()).toEqual({ uploadId: null });
    expect(metas((await visit(t, '/docs/start')).body).get('og:image')).toBeUndefined();
    await removeMedia(t.app.ctx({ actor: owner }), fallback);
    // Only a medium in the library can be the default.
    expect((await setDefault(fallback)).statusCode).toBe(404);
  });

  it('takes only a ready raster picture as the default: never an SVG or one still processing', async () => {
    const svg = await uploadMedium(t, Buffer.from('<svg/>'), 'image/svg+xml');
    await addMedia(t.app.ctx({ actor: owner }), { uploadId: svg, alt: 'A drawing' });
    const waiting = await uploadMedium(t);
    await t.app.orm.em
      .fork()
      .execute("update uploads set status = 'processing' where id = ?", [waiting]);
    await addMedia(t.app.ctx({ actor: owner }), { uploadId: waiting, alt: 'Soon' });
    for (const id of [svg, waiting]) {
      const res = await setDefault(id);
      expect([res.statusCode, res.json().code]).toEqual([400, 'share_image_refused']);
    }
    expect((await setDefault(own)).statusCode).toBe(200);
    await setDefault(null);
  });

  it('leaves out what a page doesn’t have: no picture, summary, author or page above', async () => {
    await live(t, 'post', '/blog/plain', { title: 'Plain' });
    const post = (await visit(t, '/blog/plain')).body;
    expect(metas(post).get('og:description')).toBeUndefined();
    expect(Object.keys(ldOf(post)[0]).sort()).toEqual(
      [
        '@context',
        '@type',
        'datePublished',
        'headline',
        'inLanguage',
        'mainEntityOfPage',
        'publisher',
      ].sort(),
    );
    await live(t, 'doc', '/docs/orphan/deep');
    // A path above with no live page is skipped.
    const trail = ldOf((await visit(t, '/docs/orphan/deep')).body)[0].itemListElement;
    expect(trail.map((s: { name: string }) => s.name)).toEqual([
      'Docs',
      'Title of /docs/orphan/deep',
    ]);
    expect(ldOf((await visit(t, '/docs')).body)).toEqual([]);
  });

  it('leaves share tags out of the not-found page', async () => {
    const res = await visit(t, '/docs/missing');
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('og:');
    expect(res.body).not.toContain('ld+json');
  });
});
