// Escaping, link targets, the Markdown subset and reading the menus: pure, no database.

import type { RenderInput } from '@buffcore/contracts/content';
import { describe, expect, it } from 'vitest';
import { checkRenderer } from './blocks.ts';
import { headingRenderer, imageRenderer, outline } from './core-blocks.ts';
import { frameDocument } from './frame.ts';
import { EMPTY, escapeHtml, html, safeHref, trusted } from './html.ts';
import { notFoundLayout } from './layouts.ts';
import { absolute, isRtl, languageName } from './locales.ts';
import { markdown } from './markdown.ts';
import { docsNav, frameLinks } from './nav.ts';
import { NO_SOURCES } from './sources.ts';

const para = () => ({ type: 'paragraph', version: 1, settings: { text: 'x' } });

describe('html', () => {
  it('escapes every value unless it is already HTML', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
    const out = html`<p title="${'"><script>'}">${['<b>', trusted('<i>ok</i>')]}${null}${false}</p>`;
    expect(out.html).toBe('<p title="&quot;&gt;&lt;script&gt;">&lt;b&gt;<i>ok</i></p>');
  });

  it('keeps http, https and relative targets, and refuses every other scheme', () => {
    expect(safeHref('docs\\x')).toBeNull();
    for (const ok of ['/docs/x', '#top', '?q=1', 'docs/x', 'https://example.com/a', 'HTTP://x.y'])
      expect(safeHref(ok)).toBe(ok);
    for (const bad of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\tscript:alert(1)',
      ' javascript:alert(1)',
      'data:text/html,x',
      'vbscript:x',
      '//evil.example',
      '/\\evil.example',
      '',
    ])
      expect(safeHref(bad), bad).toBeNull();
  });
});

describe('markdown', () => {
  it('renders the subset: paragraphs, breaks, marks, code, links, lists and fences', () => {
    const out = markdown(
      'One **strong** and *em* and _also_ `code <b>`.\nNext line.\n\n- a\n- [b](/docs/b)\n\n1. one\n2. two\n\n```ts\nconst x = "<y>";\n```',
    ).html;
    expect(out).toBe(
      [
        '<p>One <strong>strong</strong> and <em>em</em> and <em>also</em> <code>code &lt;b&gt;</code>.<br>Next line.</p>',
        '<ul><li>a</li><li><a href="/docs/b">b</a></li></ul>',
        '<ol><li>one</li><li>two</li></ol>',
        '<pre data-language="ts"><code>const x = &quot;&lt;y&gt;&quot;;</code></pre>',
      ].join('\n'),
    );
  });

  it('keeps an unclosed fence as code to the end, and a fence with no language', () => {
    expect(markdown('```\n<x>\n\ny').html).toBe('<pre><code>&lt;x&gt;\n\ny</code></pre>');
  });

  it('shows raw HTML as text and drops an unsafe link target, keeping its words', () => {
    const out = markdown(
      '<img src=x onerror=alert(1)> [go](javascript:alert(1)) [x](data:text/html,y) [z](JavaScript:void)\u0000[y](https://a.b)',
    ).html;
    expect(out).toBe(
      '<p>&lt;img src=x onerror=alert(1)&gt; [go](javascript:alert(1)) x z<a href="https://a.b">y</a></p>',
    );
  });
});

describe('menus', () => {
  const links = frameLinks([
    {
      label: 'Guides',
      href: '/docs/a',
      children: [
        {
          label: 'Group',
          children: [
            { label: 'A', href: '/docs/a' },
            { label: 'B', href: '/docs/b' },
          ],
        },
        { label: 'C', href: '/docs/c' },
      ],
    },
    { label: 'API', href: '/docs/api', children: [{ label: 'D', href: '/docs/d' }] },
    { label: 'Bad', href: 'javascript:x' },
  ]);

  it('takes the tab holding the page, its sidebar, and previous and next in order', () => {
    const nav = docsNav(links, '/docs/b');
    expect(nav.active?.label).toBe('Guides');
    expect(nav.sidebar.map((l) => l.label)).toEqual(['Group', 'C']);
    expect([nav.prev?.label, nav.next?.label]).toEqual(['A', 'C']);
    expect(docsNav(links, '/docs/d')).toMatchObject({
      active: { label: 'API' },
      prev: null,
      next: null,
    });
    expect(docsNav(links, '/nowhere').active?.label).toBe('Guides');
    expect(docsNav(links, '/docs/c').next).toBeNull();
    expect(docsNav([], '/docs/c')).toEqual({
      tabs: [],
      active: null,
      sidebar: [],
      prev: null,
      next: null,
    });
    expect(links[2]?.href).toBeNull();
  });

  it('keeps a link’s own language, for a target shown in place from another', () => {
    expect(frameLinks([{ label: 'A', href: '/a', locale: 'en' }])).toEqual([
      { label: 'A', href: '/a', children: [], locale: 'en' },
    ]);
  });
});

describe('parts', () => {
  it('anchors headings uniquely, by id or by their words, and skips a broken one', () => {
    const h = (text: unknown, id?: string) => ({
      type: 'heading',
      version: 1,
      ...(id ? { id } : {}),
      settings: { level: 2, text },
    });
    const entries = outline([
      h('Hello world'),
      h('Hello world'),
      h('!!!'),
      h('x', 'my-id'),
      h(5),
      para(),
    ]);
    expect(entries.map((e) => e.id)).toEqual(['hello-world', 'hello-world-2', 'section', 'my-id']);
  });

  it("never gives a heading a reserved ID, such as a tab set's radio (`dc-`) or the frame's (`pp-`)", () => {
    const h = (text: string, id?: string) => ({
      type: 'heading',
      version: 1,
      ...(id ? { id } : {}),
      settings: { level: 2, text },
    });
    const entries = outline([
      h('Install', 'dc-tabs-3-abc'),
      h('Main', 'PP-main'),
      h('DC tabs'),
      h('Kept', 'h-dc-tabs'),
    ]);
    expect(entries.map((e) => e.id)).toEqual(['install', 'main', 'h-dc-tabs', 'h-dc-tabs-2']);
  });

  it('draws a heading and an image, and an image with no URL as nothing', () => {
    const context = {
      index: 0,
      anchors: new Map([[0, 'a']]),
      mediaUrl: (id: string) => `/m/${id}`,
      locale: 'en',
      t: (key: string) => key,
    };
    expect(headingRenderer.render({ level: 3, text: '<b>' } as never, context)?.html).toBe(
      '<h3 id="a">&lt;b&gt;</h3>',
    );
    expect(imageRenderer.render({ uploadId: 'u', alt: 'A "cat"' } as never, context)?.html).toBe(
      '<figure class="pp-figure"><img src="/m/u" alt="A &quot;cat&quot;" loading="lazy" decoding="async"></figure>',
    );
    expect(
      imageRenderer.render({ uploadId: 'u', alt: '' } as never, {
        ...context,
        mediaUrl: () => null,
      }),
    ).toBeNull();
  });

  it('knows right-to-left languages and names languages, falling back to the code', () => {
    expect([isRtl('ar'), isRtl('he-IL'), isRtl('ar-XB'), isRtl('en'), isRtl('es-MX')]).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(languageName('es', 'en')).toBe('Spanish');
    expect(languageName('es', '!!')).toBe('es');
  });

  it('keys a renderer by its type, and answers nothing while no source does', async () => {
    expect(checkRenderer({ type: 'a', version: 1, render: () => null }, 'a')).toBeUndefined();
    expect(checkRenderer({ type: 'a', version: 1, render: () => null }, 'b')).toContain('"a"');
    // Styles that would end the page's <style> are refused at start, naming the block.
    const css = (text: string) => ({ type: 'a', version: 1, render: () => null, css: text });
    expect(checkRenderer(css('.a{color:red}'), 'a')).toBeUndefined();
    expect(checkRenderer(css('.a{}</style><script>x()</script>'), 'a')).toContain('"a"');
    const none = NO_SOURCES;
    expect(await none.menus({} as never, 'en', 'site')).toEqual({});
    expect(await none.places({} as never, 'en', 'docs')).toEqual({});
    expect([
      none.themeCss({} as never),
      none.mediaUrl('x'),
      none.searchPath('en', {} as never),
      none.searchAssets({} as never, 'en'),
    ]).toEqual(['', null, null, null]);
    expect(none.part({ part: 'x', settings: {}, consent: null }, 'head', {} as never)).toBeNull();
    expect(await none.shareTags({} as never, {} as never)).toBeNull();
  });

  it('draws the frame for a one-language product with no menus: no language switch', () => {
    const app = {
      name: 'Solo',
      product: { locales: [] },
      env: { APE_APP_URL: 'https://solo.test' },
      composition: { registries: new Map() },
    } as never;
    const input: RenderInput = {
      record: null,
      layout: 'site',
      navigation: {},
      places: {},
      alternates: [],
      canonical: '/x',
      preview: false,
      locale: 'en',
      status: 404,
    };
    const view = { app, input, t: (key: string) => key, sources: NO_SOURCES, mode: null, here: '' };
    const page = frameDocument(view, notFoundLayout(view), { title: 'T' });
    expect(page).not.toContain('class="pp-lang"');
    expect(page).not.toContain('class="pp-banner"');
    expect(page).toContain('<form class="pp-search" role="search" method="get"><input');
    expect(page).toContain('<meta name="robots" content="noindex, nofollow">');
    // A link to a page in another language carries that language and its direction.
    const footer = {
      links: [
        { label: 'Ar', href: '/ar', locale: 'ar' },
        { label: 'En', href: '/en', locale: 'en' },
      ],
    };
    const marked = { ...input, navigation: { footer } };
    const linked = frameDocument({ ...view, input: marked }, EMPTY, { title: 'T' });
    expect(linked).toContain('translate="no" lang="ar" dir="rtl">Ar</a>');
    expect(linked).toContain('translate="no">En</a>');
    // A theme whose CSS holds `</` is refused whole: nothing of it reaches the page.
    const hostile = { ...NO_SOURCES, themeCss: () => ':root{--a:1}</style><script>x()</script>' };
    const refused = frameDocument({ ...view, sources: hostile }, notFoundLayout(view), {
      title: 'T',
    });
    expect(refused).not.toMatch(/<script|--a:1/);
    const kept = { ...NO_SOURCES, themeCss: () => ':root{--a:1}' };
    expect(frameDocument({ ...view, sources: kept }, EMPTY, { title: 'T' })).toContain(
      ':root{--a:1}',
    );
  });

  it('builds canonical and hreflang URLs on the address pages are served at', () => {
    // Production: the admin and the API share the product's address; the web app has its own port.
    const production = {
      APE_ADMIN_URL: 'https://shop.example',
      APE_API_URL: 'https://shop.example',
      APE_APP_URL: 'https://shop.example:8443',
    };
    expect(absolute({ env: production } as never, '/es/docs/x')).toBe(
      'https://shop.example/es/docs/x',
    );
    // Development: the admin's server (4301) sends pages to the API.
    const dev = {
      APE_API_URL: 'http://localhost:4300',
      APE_ADMIN_URL: 'http://localhost:4301',
      APE_APP_URL: 'http://localhost:4302',
    };
    expect(absolute({ env: dev } as never, '/docs/x')).toBe('http://localhost:4301/docs/x');
    expect(absolute({ env: { APE_API_URL: 'http://api.test' } } as never, '/x')).toBe(
      'http://api.test/x',
    );
    expect(absolute({ env: {} } as never, '/x')).toBe('/x');
  });
});
