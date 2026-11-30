// Content › Translations (v0.6, version P2): coverage per language for strings and content, the
// source marked and not opened, and one language's missing words and content behind its source.
// English and en-XA.
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { LanguageGapsView, TranslationsView } from './TranslationsView.tsx';
import type { LanguageCoverage, LanguageGaps } from './translations-types.ts';

const en: LanguageCoverage = {
  locale: 'en',
  source: true,
  strings: { total: 100, missing: 0 },
  content: { total: 10, missing: 0, outdated: 0 },
};
const es: LanguageCoverage = {
  locale: 'es',
  source: false,
  strings: { total: 100, missing: 3 },
  content: { total: 10, missing: 1, outdated: 2 },
};

const gaps: LanguageGaps = {
  coverage: es,
  strings: [
    { key: 'app.notes.archive', english: 'Archive' },
    { key: 'app.notes.share', english: null },
  ],
  content: [
    { id: 'i1', key: 'welcome', kind: 'Tip', state: 'outdated' },
    { id: 'i2', key: 'focus', kind: 'Tip', state: 'missing' },
  ],
};

describe('Translations', () => {
  it('shows each language’s coverage, with what is missing or behind', () => {
    renderIn(<TranslationsView languages={[en, es]} onOpen={() => {}} />);
    expect(screen.getByText('Source')).toBeTruthy();
    expect(screen.getAllByText('Complete (100)')).toHaveLength(1);
    expect(screen.getByText('97 of 100: 3 missing')).toBeTruthy();
    expect(screen.getByText('7 of 10: 1 missing and 2 out of date')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: '97 of 100: 3 missing' });
    expect(meter.getAttribute('aria-valuenow')).toBe('97');
  });

  it('opens a translated language, never the source', () => {
    const onOpen = vi.fn();
    renderIn(<TranslationsView languages={[en, es]} onOpen={onOpen} />);
    fireEvent.click(screen.getByText('English'));
    fireEvent.click(screen.getByText('Spanish'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith('es');
  });

  it('lists one language’s missing words and its content behind, and opens an item', () => {
    const onOpenItem = vi.fn();
    renderIn(<LanguageGapsView {...gaps} onBack={() => {}} onOpenItem={onOpenItem} />);
    expect(screen.getByText('app.notes.archive')).toBeTruthy();
    expect(screen.getByText('Archive')).toBeTruthy();
    // A string whose catalog the console doesn't have shows its key, without English.
    expect(screen.getByText('app.notes.share')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('Out of date')).toBeTruthy();
    expect(screen.getByText('Missing')).toBeTruthy();
    expect(screen.getByText(/ape i18n translate es/)).toBeTruthy();
    fireEvent.click(screen.getByText('welcome'));
    expect(onOpenItem).toHaveBeenCalledWith('i1');
  });

  it('says when no language but the source is offered', () => {
    renderIn(<TranslationsView languages={[]} onOpen={() => {}} />);
    expect(screen.getByText('No language but the source is offered yet.')).toBeTruthy();
  });

  it('says when nothing is missing', () => {
    renderIn(
      <LanguageGapsView
        {...gaps}
        strings={[]}
        content={[]}
        onBack={() => {}}
        onOpenItem={() => {}}
      />,
    );
    expect(screen.getByText('Every word is translated into Spanish.')).toBeTruthy();
    expect(screen.getByText('All content is in Spanish, and up to date.')).toBeTruthy();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const list = renderIn(<TranslationsView languages={[en, es]} onOpen={() => {}} />, 'en-XA');
    const words = ['English', 'Spanish', 'and'];
    expect(plainEnglish(list.container, words)).toEqual([]);
    list.unmount();
    const one = renderIn(
      <LanguageGapsView {...gaps} onBack={() => {}} onOpenItem={() => {}} />,
      'en-XA',
    );
    expect(plainEnglish(one.container, [...words, 'Archive', 'Tip', ' es '])).toEqual([]);
  });
});
