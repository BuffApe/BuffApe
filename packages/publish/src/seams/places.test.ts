// @vitest-environment node
// The `ape-site-tool` skill, followed in a scratch product: an analytics script in the head waits
// for the visitor's consent (inert until then), the page's security policy is unchanged, a part
// shows only in its layouts, and content reaches a place only escaped.

import type { TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { html, trusted } from '../server.ts';
import { checkPart, type FramePart, placePart } from './index.ts';
import { createApp, DOC_KIND, draft, publishDraft } from './test/product.ts';

describe('places in the frame, followed in a product', () => {
  let t: TestApp;
  const get = (url: string) => t.server.inject({ method: 'GET', url });

  beforeAll(async () => {
    t = await createApp();
    await publishDraft(
      t,
      await draft(t, DOC_KIND, {
        path: '/docs/tool',
        summary: 'Tool.',
        fields: { reading_time: 2 },
      }),
    );
    await publishDraft(t, await draft(t, 'case_study', { path: '/cases/tool', summary: 'Tool.' }));
  });
  afterAll(() => t?.close());

  it('puts the analytics script in the head, inert until the visitor consents', async () => {
    const res = await get('/docs/tool');
    const head = res.body.slice(0, res.body.indexOf('</head>'));
    expect(head).toContain(
      '<template data-consent="analytics" data-part="extras.analytics"><script src="/tools/stats.js" data-site="example" defer></script></template>',
    );
    // A site verification needs no consent: only a meta tag, as it is.
    expect(head).toContain('<meta name="site-verification" content="example-token">');
    // Nowhere outside its template.
    expect(res.body.split('<script').length).toBe(2);
    const policy = String(res.headers['content-security-policy']).split('; ');
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("default-src 'self'");
  });

  it('shows a part only in its layouts, reading the record it is drawn on', async () => {
    const doc = (await get('/docs/tool')).body;
    expect(doc).toContain('<p class="pp-muted">2 min read</p>');
    const es = (await get('/es/docs/tool')).body;
    expect(es).toContain('2 min de lectura');
    const page = (await get('/cases/tool')).body;
    expect(page).not.toContain('min read');
    expect(page).toContain('data-part="extras.analytics"');
    // The not-found page has the frame's parts too, with no record.
    const missing = await get('/docs/nowhere');
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain('data-part="extras.analytics"');
    expect(missing.body).not.toContain('min read');
  });
});

describe('a part', () => {
  const part = (more: Partial<FramePart>): FramePart => ({
    place: 'footer',
    render: () => null,
    ...more,
  });

  it('is checked at start: its place, its layouts, and consent for what loads', () => {
    expect(checkPart(part({}), 'a.b')).toBeUndefined();
    expect(checkPart(part({ place: 'head', consent: 'analytics' }), 'a.b')).toBeUndefined();
    expect(checkPart(part({ place: 'head' }), 'a.b')).toBeUndefined();
    // Code that writes a script, a frame or a picture needs a purpose, in any place.
    // Read from the code's text, so each tag is written in its function.
    const renders = [
      () => trusted('<script src="/s.js"></script>'),
      () => html`<IFRAME src="/f">`,
      () => html`<img src="/i.png">`,
    ];
    for (const render of renders) {
      expect(checkPart(part({ render }), 'a.b')).toContain('must name the consent');
      expect(checkPart(part({ place: 'head', render }), 'a.b')).toContain('must name the consent');
      expect(checkPart(part({ render, consent: 'ads' }), 'a.b')).toBeUndefined();
    }
    expect(checkPart(part({ place: 'nowhere' as never }), 'a.b')).toContain('place "nowhere"');
    expect(checkPart(part({ layouts: ['wiki' as never] }), 'a.b')).toContain('layout "wiki"');
    expect(checkPart(part({ consent: 'Bad Purpose' }), 'a.b')).toContain('short lowercase');
  });

  const placed = (consent: string | null = null) => ({ part: 'a.b', settings: {}, consent });

  it('escapes content: a record value reaches a place only as text', () => {
    const title = '<script>alert(1)</script>';
    const out = placePart(placed(), 'footer', () => html`<p>${title}</p>`);
    expect(out.html).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
    const quoted = placePart(placed('ads'), 'footer', () => trusted('<i>x</i>'));
    expect(quoted.html).toBe('<template data-consent="ads" data-part="a.b"><i>x</i></template>');
  });

  it('is left out when it would escape its rules: loading without consent, a throw, a template end', () => {
    const markup = () => trusted('<meta name="x">');
    // In the head without consent, only meta and link tags.
    expect(placePart(placed(), 'head', markup).html).toBe('<meta name="x">');
    const tags = '<meta name="x"> <link rel="preload" href="/f.woff2" as="font">';
    expect(placePart(placed(), 'head', () => trusted(tags)).html).toBe(tags);
    for (const other of ['<style>p{}</style>', '<meta name="x"><p>hi</p>', '<base href="/">'])
      expect(placePart(placed(), 'head', () => trusted(other)).html).toBe('');
    expect(placePart(placed('stats'), 'head', markup).html).toContain('<meta name="x">');
    // Anything that loads needs consent, in any place; with it, it is held inert.
    for (const loads of [
      '<script>x()</script>',
      '<iframe src="/f"></iframe>',
      '<IMG src="/i.png">',
    ]) {
      expect(placePart(placed(), 'footer', () => trusted(loads)).html).toBe('');
      expect(placePart(placed(), 'head', () => trusted(loads)).html).toBe('');
      expect(placePart(placed('ads'), 'after_body', () => trusted(loads)).html).toContain(
        '<template data-consent="ads"',
      );
    }
    expect(placePart(placed(), 'footer', () => trusted('<p>text</p>')).html).toBe('<p>text</p>');
    const boom = () => {
      throw new Error('boom');
    };
    expect(placePart(placed(), 'footer', boom).html).toBe('');
    const breakout = () => trusted('</TEMPLATE><script src="/x.js"></script>');
    expect(placePart(placed('stats'), 'footer', breakout).html).toBe('');
    expect(placePart(placed(), 'footer', () => null).html).toBe('');
  });
});
