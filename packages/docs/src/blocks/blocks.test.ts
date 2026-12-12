// Each docs block on its own: its definition (type, version 1, label, uploads), its renderer at
// the same version with the docs sheet, and an XSS probe in every text field of every block that
// comes out inert, escaped as text, never as markup, an attribute or a link.

import type { BlockContext } from '@buffcore/publish';
import { describe, expect, it } from 'vitest';
import en from '../locales/en.ts';
import {
  accordion,
  CALLOUT_TONES,
  CARD_ICONS,
  callout,
  cards,
  codeGroup,
  DOCS_CSS,
  docsBlockList,
  image,
  MAX_TABS,
  steps,
  tabs,
} from './index.ts';
import type { DocsBlock } from './parts.ts';

const PROBE = `"><script>alert(1)</script><img src=x onerror=alert(2)>' onmouseover='alert(3)`;
/** A probe short enough for a tab's label (40 characters). */
const SHORT = `"><script>x()</script><b onclick='y'>`;
const UPLOAD = '01900000-0000-7000-8000-000000000001';

const context = (over: Partial<BlockContext> = {}): BlockContext => ({
  index: 3,
  anchors: new Map(),
  mediaUrl: (id) => `/media/${id}`,
  locale: 'en',
  t: (key) => (en as Record<string, string>)[key] ?? key,
  ...over,
});

const draw = (b: DocsBlock, settings: unknown, over: Partial<BlockContext> = {}) => {
  const parsed = b.definition.settings.parse(settings);
  return b.renderer.render(parsed as never, context(over))?.html ?? null;
};

/** Markup a probe would add if it got through: an element, an event handler, a script link. */
function inert(out: string | null) {
  expect(out).not.toBeNull();
  // Attribute values are dropped first: a quote inside one is escaped, so what's left is markup.
  const markup = (out as string).replace(/"[^"]*"/g, '""');
  expect(markup).not.toMatch(/<script|<img src=x|<[^>]*\son\w+=/i);
  expect(out).not.toMatch(/href="javascript/i);
  expect(out).toContain('&lt;script&gt;');
}

describe('docs blocks', () => {
  it('are each a docs.<name> definition at version 1 with its label, and a renderer to match', () => {
    for (const b of docsBlockList) {
      expect(b.definition.type).toMatch(/^docs\.[a-z_]+$/);
      expect(b.definition.version).toBe(1);
      expect(b.renderer).toMatchObject({ type: b.definition.type, version: 1, css: DOCS_CSS });
      expect(en).toHaveProperty(b.definition.labelKey as string);
    }
    expect(image.definition.uploads).toEqual(['uploadId']);
    expect(callout.definition.uploads).toBeUndefined();
    for (const tone of CALLOUT_TONES) expect(en).toHaveProperty(`docs.callout.${tone}`);
  });

  it('takes an XSS probe in every text field of every block, inert', () => {
    for (const tone of CALLOUT_TONES) inert(draw(callout, { tone, text: PROBE }));
    inert(draw(steps, { steps: [{ title: PROBE, text: PROBE }] }));
    inert(draw(tabs, { title: SHORT, tabs: [{ label: SHORT, text: PROBE }] }));
    inert(draw(cards, { cards: [{ title: PROBE, text: PROBE, href: '/docs/x' }] }));
    inert(draw(accordion, { items: [{ title: PROBE, text: PROBE }] }));
    inert(draw(codeGroup, { title: SHORT, files: [{ label: SHORT, code: PROBE }] }));
    inert(draw(image, { uploadId: UPLOAD, alt: PROBE, caption: PROBE }));
    // Markdown links keep only safe targets; a raw HTML tag in Markdown stays text.
    const md = draw(callout, {
      tone: 'tip',
      text: '[a](javascript:alert(1)) [b](JaVa\tScRiPt:alert(2)) [ok](/docs/x) <b>bold</b>',
    });
    expect(md).not.toMatch(/href="javascript|<b>/i);
    expect(md).toContain('<a href="/docs/x">ok</a>');
  });

  it("draws a card whose target isn't safe as a plain card, should one reach the page", () => {
    const out = cards.renderer.render(
      { cards: [{ title: 'x', text: '', href: 'javascript:alert(1)' }] } as never,
      context(),
    );
    expect(out?.html).toBe(
      '<div class="dc-cards"><div class="dc-card"><span class="dc-card-title" translate="no">x</span></div></div>',
    );
  });

  it('keeps every card icon drawable, and refuses an unknown one', () => {
    for (const name of CARD_ICONS)
      expect(draw(cards, { cards: [{ title: 'x', icon: name }] })).toContain('<svg class="dc-icon');
    expect(
      cards.definition.settings.safeParse({ cards: [{ title: 'x', icon: 'y' }] }).success,
    ).toBe(false);
  });

  it('numbers steps in the reader’s language', () => {
    const many = { steps: Array.from({ length: 3 }, (_, i) => ({ title: `S${i}` })) };
    expect(draw(steps, many, { locale: 'ar-EG' })).toContain('aria-hidden="true">٣</span>');
  });

  it('switches tabs with radio buttons: a group per block, the first checked, up to the most', () => {
    const settings = {
      tabs: [
        { label: 'A', text: 'a' },
        { label: 'B', text: '' },
      ],
    };
    const one = draw(tabs, settings) as string;
    const other = draw(tabs, settings, { index: 4 }) as string;
    const name = (html: string) => /name="([^"]+)"/.exec(html)?.[1];
    expect(name(one)).toMatch(/^dc-tabs-3-/);
    expect(name(one)).not.toBe(name(other));
    expect(one.match(/ checked>/g)).toHaveLength(1);
    // The radios, and only they, sit in a radio group named by its kind's label, or its title.
    expect(one).toMatch(
      /^<div class="dc-tabs dc-tabs"><div class="dc-tab-row" role="radiogroup" aria-label="Tabs">(<input[^>]*><label[^>]*>[^<]*<\/label>)+<\/div><div class="dc-panels">/,
    );
    expect(draw(codeGroup, { files: [{ label: 'a', code: '' }] })).toContain(
      'aria-label="Code group"',
    );
    expect(draw(tabs, { ...settings, title: 'Install' })).toContain('aria-label="Install"');
    // An empty panel is kept, so each tab still opens its own place.
    expect(one).toContain('<div class="dc-panel"></div>');
    const full = {
      tabs: Array.from({ length: MAX_TABS + 1 }, (_, i) => ({ label: `T${i}`, text: '' })),
    };
    expect(tabs.definition.settings.safeParse(full).success).toBe(false);
    for (let n = 1; n <= MAX_TABS; n++) expect(DOCS_CSS).toContain(`:nth-of-type(${n}):checked`);
    // Panels hide only where `:has()` can show the chosen one; elsewhere every panel shows.
    expect(DOCS_CSS.match(/\.dc-panel\{display:none\}/g)).toHaveLength(1);
    expect(DOCS_CSS).toContain('@supports selector(:has(*)){.dc-panel{display:none}');
  });

  it('opens only the accordion items marked open', () => {
    const out = draw(accordion, {
      items: [
        { title: 'A', text: 'a' },
        { title: 'B', text: 'b', open: true },
      ],
    });
    expect(out?.match(/<details( open)?>/g)).toEqual(['<details>', '<details open>']);
  });

  it('draws an image with no caption bare, and nothing while it has no URL', () => {
    expect(draw(image, { uploadId: UPLOAD, alt: '' })).not.toContain('figcaption');
    expect(draw(image, { uploadId: UPLOAD, alt: 'A' }, { mediaUrl: () => null })).toBeNull();
  });
});
