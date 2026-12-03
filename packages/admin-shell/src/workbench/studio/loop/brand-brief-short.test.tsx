import { createI18n } from '@buffcore/i18n';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { brandProps } from '../../app/loop.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BrandPage } from './BrandPage.tsx';
import { cornerShape } from './corners.ts';

const sampleFor = (locale: string) => {
  const translator = createI18n({ catalogs: [studioCatalog], locale });
  return brandProps(loopFacts(), (key, values) => translator.t(locale, key, values));
};

it('says a control radius in words, a pill from 20 px', () => {
  expect([0, 2, 4, 8, 12, 16, 19, 20, 999].map(cornerShape)).toEqual([
    'square',
    'slight',
    'slight',
    'rounded',
    'rounded',
    'very',
    'very',
    'round',
    'round',
  ]);
});

describe.each([
  ['en', 'Public Sans · rounded corners', 'Public Sans · round buttons', 'More about this voice'],
  [
    'es',
    'Public Sans · esquinas redondeadas',
    'Public Sans · botones redondos',
    'Más sobre esta voz',
  ],
])('%s direction cards', (locale, calm, warm, more) => {
  it('name the corners in words, never a raw radius', () => {
    const view = render(
      <LoopLocale locale={locale}>
        <BrandPage sample={sampleFor(locale)} level="guide" />
      </LoopLocale>,
    );
    expect(screen.getAllByText(calm).length).toBeGreaterThan(0);
    expect(screen.getByText(warm)).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/\d\s*px/);
    // A serif over a sans names both faces.
    expect(screen.getByText(/^Georgia \/ Public Sans · /)).toBeTruthy();
    // The offered starters' voices are one sentence each; only the product's Neutral base has more.
    expect(screen.getAllByText(more)).toHaveLength(1);
  });

  it('show a long voice guide by its first sentence, the whole guide behind More', () => {
    const sample = sampleFor(locale);
    const direction = sample.directions.find((d) => d.id === 'clear');
    if (!direction) throw new Error('Missing direction');
    direction.voice = [
      '- Plain words, like a colleague who knows the work. Never a sales pitch.',
      '- Short sentences.',
      '- Errors say what happened and what to do next.',
    ].join('\n');
    render(
      <LoopLocale locale={locale}>
        <BrandPage sample={sample} level="guide" />
      </LoopLocale>,
    );
    const lead = screen.getByText('Plain words, like a colleague who knows the work.');
    const fold = lead.parentElement?.querySelector('details');
    if (!fold) throw new Error('No fold for the voice guide');
    expect(fold.open).toBe(false);
    expect(
      within(fold)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Plain words, like a colleague who knows the work. Never a sales pitch.',
      'Short sentences.',
      'Errors say what happened and what to do next.',
    ]);
  });
});
