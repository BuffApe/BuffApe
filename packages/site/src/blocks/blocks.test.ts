// Each site section, rendered alone: an XSS probe in every text field comes out as text, links keep
// only paths, fragments, http and https (others are refused on save, and dropped if one ever
// reaches a renderer), pictures come from the library's public URL, every variant P4 draws
// renders, and each settings schema becomes the editor's form.
import type { BlockContext, Html } from '@buffcore/publish';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { band, cards, faq, features, hero, plans, quote, siteBlockList, steps } from './index.ts';
import type { SiteBlock } from './parts.ts';

const UPLOAD = '01900000-0000-7000-8000-000000000001';
const NO_URL = '01900000-0000-7000-8000-000000000000';
const X = `<script>x</script>"'&<img src=x>`;

const context = (locale = 'en'): BlockContext => ({
  index: 0,
  anchors: new Map(),
  mediaUrl: (id) => (id === NO_URL ? null : `/media/${id}`),
  locale,
  t: (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key),
});

/** The block's settings checked as on save, then rendered. */
function draw(block: SiteBlock, settings: Record<string, unknown>, locale = 'en'): string {
  const parsed = block.definition.settings.parse(settings);
  return (block.renderer.render(parsed as never, context(locale)) as Html).html;
}

/** Rendered as given, without the check: a renderer's own defence. */
const raw = (block: SiteBlock, settings: Record<string, unknown>) =>
  (block.renderer.render(settings as never, context()) as Html).html;

const inert = (out: string) => {
  expect(out).not.toMatch(/<script|<img src=x/);
  expect(out).toContain('&lt;script&gt;x&lt;/script&gt;&quot;&#39;&amp;&lt;img src=x&gt;');
};

const probes: [SiteBlock, Record<string, unknown>][] = [
  [hero, { title: X, text: X, primaryLabel: X, primaryLink: '/a', imageAlt: X, image: UPLOAD }],
  [features, { title: X, text: X, items: [{ title: X, text: X, icon: 'lock' }] }],
  [steps, { title: X, items: [{ title: X, text: X }] }],
  [quote, { text: X, name: X, role: X }],
  [faq, { title: X, items: [{ question: X, answer: X }] }],
  [
    cards,
    { title: X, items: [{ title: X, text: X, label: X, link: '/x', imageAlt: X, image: UPLOAD }] },
  ],
  [band, { title: X, text: X, actionLabel: X, actionLink: '/x' }],
  [
    plans,
    {
      plans: [{ name: X, price: 1, text: X, points: [X], actionLabel: X, actionLink: '/x' }],
      compare: [{ label: X, cells: [X] }],
    },
  ],
];

const BAD = [
  'javascript:alert(1)',
  ' JavaScript:alert(1)',
  'data:text/html,x',
  'vbscript:x',
  '//evil.example',
];

const withLink = (block: SiteBlock, link: string): Record<string, unknown> => {
  const [, base] = probes.find(([b]) => b === block) as [SiteBlock, Record<string, unknown>];
  if (block === hero)
    return { ...base, primaryLink: link, secondaryLabel: 'b', secondaryLink: link };
  if (block === cards) return { items: [{ title: 'a', link }] };
  if (block === band) return { ...base, actionLink: link };
  return {
    currency: 'USD',
    plans: [{ name: 'a', price: 0, points: [], actionLabel: 'a', actionLink: link }],
    compare: [],
  };
};

describe('site sections', () => {
  it('are eight blocks at version 1, named for the picker under one group', () => {
    expect(siteBlockList.map((b) => b.definition)).toHaveLength(8);
    for (const { definition, renderer } of siteBlockList) {
      expect(definition).toMatchObject({ version: 1, group: 'site.blocks.group' });
      expect(definition.labelKey).toBe(`site.blocks.${definition.type.slice(5)}`);
      expect(renderer).toMatchObject({ type: definition.type, version: 1 });
      expect(renderer.css).not.toContain('</');
    }
    expect(hero.definition.uploads).toEqual(['image']);
    expect(cards.definition.uploads).toEqual(['items.*.image']);
  });

  it.each(probes.map(([b, s]) => [b.definition.type, b, s] as const))(
    '%s escapes every text it shows',
    (_type, block, settings) => inert(draw(block, settings)),
  );

  it.each([hero, cards, band, plans].map((b) => [b.definition.type, b] as const))(
    '%s refuses a link that is not a path, http or https, and drops one that slips through',
    (_type, block) => {
      for (const link of BAD) {
        expect(block.definition.settings.safeParse(withLink(block, link)).success, link).toBe(
          false,
        );
        expect(raw(block, withLink(block, link))).not.toMatch(
          /href="(javascript|data|vbscript|\/\/)/i,
        );
      }
      for (const link of ['/pricing', 'pricing', '#faq', '?plan=team', 'https://example.com/a']) {
        expect(draw(block, withLink(block, link))).toContain(`href="${link}"`);
      }
    },
  );

  it('draws a hero beside its picture, or centered without one', () => {
    const split = draw(hero, { title: 'T', image: UPLOAD, imageAlt: 'A desk' });
    expect(split).toContain('class="st st-hero st-split"');
    expect(split).toContain(`<img src="/media/${UPLOAD}" alt="A desk" loading="lazy"`);
    for (const image of [NO_URL, undefined]) {
      const centered = draw(hero, { title: 'T', ...(image ? { image } : {}) });
      expect(centered).toContain('class="st st-hero st-centered"');
      expect(centered).not.toMatch(/<img|st-buttons|<p /);
    }
    expect(draw(hero, { title: 'T', primaryLabel: 'Go' })).not.toContain('st-button');
    expect(draw(hero, { title: 'T', primaryLink: '/go' })).not.toContain('st-button');
    // The page's h1 only when it opens the page.
    expect(draw(hero, { title: 'T' })).toContain('<h1 translate="no">T</h1>');
    const later = hero.renderer.render(
      { title: 'T', text: '', primaryLabel: '', secondaryLabel: '', imageAlt: '' } as never,
      { ...context(), index: 2 },
    ) as Html;
    expect(later.html).toContain('<h2 translate="no">T</h2>');
    expect(later.html).not.toContain('<h1');
  });

  it('draws features three, two or one across, with or without icons', () => {
    const item = (n: number, icon?: string) => ({ title: `F${n}`, ...(icon ? { icon } : {}) });
    expect(draw(features, { items: [1, 2, 3].map((n) => item(n, 'zap')) })).toContain('st-cols-3');
    expect(draw(features, { items: [1, 2, 3, 4].map((n) => item(n)) })).toContain('st-cols-2');
    const one = draw(features, { items: [item(1)] });
    expect(one).toContain('st-cols-1');
    expect(one).not.toMatch(/st-feature-icon|<header|<p /);
    expect(draw(features, { items: [item(1, 'zap')] })).toContain('st-feature-icon');
    expect(draw(features, { text: 'Only a line', items: [item(1)] })).toContain(
      '<header class="st-head"><p translate="no">Only a line</p></header>',
    );
    expect(
      features.definition.settings.safeParse({ items: [{ title: 'a', icon: 'nope' }] }).success,
    ).toBe(false);
  });

  it('numbers steps in the reader’s language', () => {
    const out = draw(steps, { items: [{ title: 'One' }, { title: 'Two', text: 'More' }] }, 'ar-EG');
    expect(out).toContain('--st-steps:2');
    expect(out).toContain('>١</span>');
    expect(out).toContain('<p translate="no">More</p>');
  });

  it('draws a quote with or without a role, its initial from the name', () => {
    expect(draw(quote, { text: 'Q', name: 'Émile' })).toContain(
      'aria-hidden="true" translate="no">É</span>',
    );
    expect(draw(quote, { text: 'Q', name: 'Émile' })).not.toContain('<span translate="no">');
    expect(draw(quote, { text: 'Q', name: 'A', role: 'Lead' })).toContain(
      '<span translate="no">Lead</span>',
    );
  });

  it('opens the first answer, each a details element, answers in safe Markdown', () => {
    const out = draw(faq, {
      items: [
        { question: 'One', answer: 'See [the docs](/docs) or [this](javascript:alert(1)).' },
        { question: 'Two', answer: 'No.' },
      ],
    });
    expect(out.match(/<details open>/g)).toHaveLength(1);
    expect(out.match(/<details>/g)).toHaveLength(1);
    expect(out).toContain('<a href="/docs">the docs</a>');
    expect(out).not.toContain('href="javascript:');
  });

  it('draws cards with or without pictures and labels', () => {
    const out = draw(cards, {
      items: [
        { title: 'A', link: '/a', image: UPLOAD, imageAlt: 'Hills', label: 'Guides', text: 'More' },
        { title: 'B', link: '/b', image: NO_URL },
        { title: 'C', link: '/c' },
      ],
    });
    expect(out).toContain(
      `<a class="st-card st-card-pictured" href="/a"><div class="st-picture st-wide"><img src="/media/${UPLOAD}" alt="Hills"`,
    );
    expect(out).toContain(
      '<a class="st-card" href="/b"><span class="st-card-words"><span class="st-card-title" translate="no">B</span></span></a>',
    );
    expect(
      raw(cards, {
        title: '',
        items: [{ title: 'D', text: '', label: '', link: 'javascript:x', imageAlt: '' }],
      }),
    ).toContain('<div class="st-card">');
  });

  it('draws the band on the brand’s colour or quiet, its button the other look', () => {
    expect(draw(band, { title: 'T', actionLabel: 'Go', actionLink: '/go' })).toContain(
      '<div class="st-band-box st-brand"><div class="st-band-words"><h2 translate="no">T</h2></div><a class="st-button st-secondary"',
    );
    const quiet = draw(band, {
      title: 'T',
      text: 'More',
      actionLabel: 'Go',
      actionLink: '/go',
      tone: 'quiet',
    });
    expect(quiet).toContain('st-band-box st-quiet');
    expect(quiet).toContain('st-button st-primary');
  });

  it('draws plans with prices in the currency, and the comparison only when given', () => {
    const plan = { name: 'Pro', price: 12, actionLabel: 'Buy', actionLink: '/buy' };
    const one = draw(plans, { currency: 'EUR', plans: [plan] });
    expect(one).toContain('<strong>€12</strong></p><span></span>');
    expect(one).toContain('<a class="st-button st-secondary" href="/buy"');
    expect(one).not.toMatch(/st-compare|st-badge|st-price"><strong>[^<]*<\/strong><span>/);
    const two = draw(plans, {
      plans: [{ ...plan, per: 'month', popular: true, text: 'Most teams' }, plan],
      compare: [{ label: 'Seats', cells: [true] }],
    });
    expect(two).toContain('<span>site.plans.per:{&quot;per&quot;:&quot;month&quot;}</span>');
    expect(two).toContain('aria-label="site.compare.yes"');
    expect(two).toMatch(/<td><span class="st-mark st-yes"[\s\S]*?<\/td><td><\/td>/);
    expect(plans.definition.settings.safeParse({ currency: 'usd', plans: [plan] }).success).toBe(
      false,
    );
    expect(
      plans.definition.settings.safeParse({ plans: [plan, plan, plan, plan, plan] }).success,
    ).toBe(false);
    // Cents when given, none on a whole price.
    const cents = draw(plans, { plans: [{ ...plan, price: 9.99 }, { ...plan, price: 9.5 }, plan] });
    expect(cents).toContain('<strong>$9.99</strong>');
    expect(cents).toContain('<strong>$9.50</strong>');
    expect(cents).toContain('<strong>$12</strong>');
    expect(draw(plans, { plans: [plan], compare: [{ label: 'S', cells: [false] }] })).toContain(
      'st-mark st-no',
    );
  });

  it.each(siteBlockList.map((b) => [b.definition.type, b] as const))(
    '%s gives the editor a JSON Schema form, its plain settings at the top level',
    (_type, block) => {
      const schema = z.toJSONSchema(block.definition.settings, { io: 'input' }) as {
        type: string;
        properties: Record<string, { type?: string }>;
        additionalProperties: boolean;
      };
      expect(schema.type).toBe('object');
      expect(schema.additionalProperties).toBe(false);
      for (const [name, field] of Object.entries(schema.properties)) {
        expect(['string', 'number', 'boolean', 'array'], name).toContain(field.type);
      }
    },
  );
});
