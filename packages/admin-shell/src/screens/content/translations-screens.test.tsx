// Content › Translations wired to the coverage route (v0.6 S20), answers checked against the
// route's schema: counts per language with the source first, one language's gaps in the address,
// a missing string's English only when the console has its catalog, and a gap opening its item.
import { readTranslationCoverage, type TranslationCoverage } from '@buffcore/contracts/content';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { query, startConsole } from '../../test/people.tsx';
import { answer, key } from '../../test/queue.tsx';

const SOURCE_ITEM = '01928c6e-0000-7000-8000-000000000501';
const ES_ITEM = '01928c6e-0000-7000-8000-000000000502';

const coverage = (gaps: boolean): TranslationCoverage => ({
  source: 'en',
  languages: [
    {
      locale: 'es',
      strings: {
        total: 100,
        missing: 2,
        broken: 1,
        unused: 0,
        problems: gaps
          ? [
              // The console's own string: its English is known here.
              { key: 'admin.ops.status.refresh', problem: 'missing' },
              // The app's: the console hasn't its catalog, so only the key shows.
              { key: 'playground.notes.archive', problem: 'missing' },
              { key: 'admin.rail.analytics', problem: 'placeholders', detail: 'count' },
            ]
          : [],
      },
      content: {
        kinds: [
          { kind: 'tip', total: 6, missing: 1, outdated: 1 },
          { kind: 'faq', total: 4, missing: 0, outdated: 0 },
        ],
        gaps: gaps
          ? [
              {
                kind: 'tip',
                key: 'focus',
                state: 'missing',
                sourceItemId: SOURCE_ITEM,
                itemId: null,
              },
              {
                kind: 'tip',
                key: 'welcome',
                state: 'outdated',
                sourceItemId: SOURCE_ITEM,
                itemId: ES_ITEM,
              },
            ]
          : [],
      },
    },
  ],
});

const route = key(readTranslationCoverage);
const options = {
  contentKinds: { tip: { label: 'test.kinds.tip' } },
  catalogs: [{ en: { 'test.kinds.tip': 'Tip' } }],
};

describe('Content › Translations', () => {
  it('lists the source and each language’s counts, then opens one in the address', async () => {
    startConsole(
      { [route]: () => answer(readTranslationCoverage, coverage(query('locale') === 'es')) },
      '/content/translations',
      options,
    );
    expect(await screen.findByText('Source')).toBeTruthy();
    expect(query('limit')).toBe('0');
    expect(screen.getByText('Complete (100)')).toBeTruthy();
    expect(screen.getByText('Complete (10)')).toBeTruthy();
    expect(screen.getByText('98 of 100: 2 missing')).toBeTruthy();
    expect(screen.getByText('8 of 10: 1 missing and 1 out of date')).toBeTruthy();

    fireEvent.click(screen.getByText('Spanish'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Spanish' })).toBeTruthy();
    expect(window.location.search).toBe('?language=es');
    expect(query('locale')).toBe('es');
    // Missing strings only: broken placeholders are `ape i18n check`'s to show.
    expect(screen.getByText('admin.ops.status.refresh')).toBeTruthy();
    expect(screen.getByText('Check again')).toBeTruthy();
    expect(screen.getByText('playground.notes.archive')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('admin.rail.analytics')).toBeNull();
    expect(screen.getAllByText('Tip')).toHaveLength(2);

    fireEvent.click(screen.getByText('welcome'));
    await waitFor(() => expect(window.location.pathname).toBe('/content/items'));
    expect(window.location.search).toBe(`?item=${ES_ITEM}`);
  });

  it('opens a missing item’s English source', async () => {
    startConsole(
      { [route]: () => answer(readTranslationCoverage, coverage(query('locale') === 'es')) },
      '/content/translations?language=es',
      options,
    );
    fireEvent.click(await screen.findByText('focus'));
    await waitFor(() => expect(window.location.pathname).toBe('/content/items'));
    expect(window.location.search).toBe(`?item=${SOURCE_ITEM}`);
  });

  it('goes back to every language', async () => {
    startConsole(
      { [route]: () => answer(readTranslationCoverage, coverage(query('locale') === 'es')) },
      '/content/translations?language=es',
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'All languages' }));
    expect(await screen.findByText('Source')).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('says when no language but the source is offered', async () => {
    startConsole(
      { [route]: () => answer(readTranslationCoverage, { source: 'en', languages: [] }) },
      '/content/translations',
    );
    expect(await screen.findByText('No language but the source is offered yet.')).toBeTruthy();
  });
});
