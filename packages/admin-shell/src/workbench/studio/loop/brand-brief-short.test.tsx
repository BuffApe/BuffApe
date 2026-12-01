import { createI18n } from '@buffcore/i18n';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { brandProps } from '../../app/loop.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BrandPage } from './BrandPage.tsx';
import { BriefDocument } from './BriefDocument.tsx';
import { cornerShape } from './corners.ts';
import type { BriefDoc } from './types.ts';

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

const brief: BriefDoc = {
  what: 'A quiet place to write something down before it is forgotten.',
  who: [
    { role: 'A member', where: 'app', note: 'A phone or a browser.' },
    { role: 'A support operator', where: 'console', note: 'Answers questions.' },
  ],
  kind: 'B2C',
  earns: 'It does not earn yet.',
  must: ['Write a note and keep it', 'A suggested title', 'The list, newest first'],
  later: ['Sharing'],
  questions: [],
};

describe('the brief', () => {
  it('leads with a summary and folds every section, the words as written', () => {
    const view = render(
      <LoopLocale locale="en">
        <BriefDocument brief={brief} />
      </LoopLocale>,
    );
    expect(screen.getByText(brief.what)).toBeTruthy();
    expect(screen.getByText('A member and A support operator')).toBeTruthy();
    expect(screen.getByText('Write a note and keep it, and 2 more')).toBeTruthy();
    const folds = [...view.container.querySelectorAll('details')];
    expect(folds.map((fold) => fold.querySelector('h2')?.textContent)).toEqual([
      'Who uses it',
      'Kind B2C',
      'How it earns Money: a person approves',
      'Must have',
      'Not now',
    ]);
    expect(folds.every((fold) => !fold.open)).toBe(true);
    // Each fold's line previews what it holds; the whole words are inside.
    expect(within(folds[3] as HTMLElement).getByText('The list, newest first')).toBeTruthy();
    expect(folds[3]?.querySelector('summary')?.textContent).toContain(
      'Write a note and keep it · A suggested title · The list, newest first',
    );
  });

  it('opens and folds the whole brief at once', () => {
    const view = render(
      <LoopLocale locale="en">
        <BriefDocument brief={brief} />
      </LoopLocale>,
    );
    const all = screen.getByRole('button', { name: 'Read the whole brief' });
    expect(all.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(all);
    const fold = screen.getByRole('button', { name: 'Fold the brief' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect([...view.container.querySelectorAll('details')].every((d) => d.open)).toBe(true);
    fireEvent.click(fold);
    expect([...view.container.querySelectorAll('details')].some((d) => d.open)).toBe(false);
  });
});
