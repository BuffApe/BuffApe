import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journey, replay } from './journeys.ts';
import { seed } from './seeds.ts';
import { act, sortedRows } from './store.ts';
import { TargetsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s sample targets', (locale) => {
  const words = locale === 'es' ? es : en;
  function render(state: 'default' | 'long' | 'disabled') {
    return renderToStaticMarkup(
      <I18nProvider translator={createI18n({ locale, catalogs: [{ en, es }], pseudo: true })}>
        <TargetsView store={seed(state)} dispatch={() => {}} />
      </I18nProvider>,
    );
  }
  it('names all three tab lists and Work sort actions', () => {
    const html = render('default');
    for (const name of ['prototype', 'agents', 'phone', 'name', 'status'] as const)
      expect(html).toContain(words[`fu48.${name}`]);
    expect(html.match(/role="tab"/g)).toHaveLength(8);
    expect(html.match(/role="tablist"/g)).toHaveLength(3);
    expect(html.match(/role="tabpanel"/g)).toHaveLength(3);
    expect(html).toContain('aria-sort="ascending"');
  });
  it('keeps long labels and both table headings', () => {
    const html = render('long');
    for (const name of [
      'app',
      'console',
      'data',
      'setup',
      'chats',
      'history',
      'preview',
      'comments',
      'name',
      'status',
    ] as const)
      expect(html).toContain(words[`fu48.long.${name}`]);
  });
  it('unavailable tabs retain selection and do not mutate', () => {
    const store = seed('disabled');
    expect(act(store, { type: 'select', group: 'prototype', tab: 'console' })).toBe(store);
    expect(render('disabled').match(/disabled=""/g)).toHaveLength(8);
    expect(render('disabled')).toContain(words['fu48.disabledReason']);
    const normal = seed('default');
    expect(act(normal, { type: 'select', group: 'agents', tab: 'history' })).toBe(normal);
    expect(act(normal, { type: 'select', group: 'phone', tab: 'unknown' })).toBe(normal);
  });
  it('sort toggles order and changing a column starts ascending', () => {
    const initial = seed('default');
    const label = (key: string) => words[`fu48.row.${key}` as keyof typeof words];
    const ascending = locale === 'es' ? ['changes', 'brief'] : ['brief', 'changes'];
    expect(sortedRows(initial, locale, label).map((r) => r.id)).toEqual(ascending);
    const reversed = act(initial, { type: 'sort', column: 'name' });
    expect(sortedRows(reversed, locale, label).map((r) => r.id)).toEqual([...ascending].reverse());
    const other = act(reversed, { type: 'sort', column: 'status' });
    expect(other.ascending).toBe(true);
    expect(other.sort).toBe('status');
  });
  it('replays tab changes and sort without losing other selections', () => {
    const result = replay(journey.steps.length);
    expect(result.selected).toEqual({ prototype: 'console', agents: 'chats', phone: 'comments' });
    expect(result.ascending).toBe(false);
    expect(replay(0)).toEqual(seed('default'));
  });
});
