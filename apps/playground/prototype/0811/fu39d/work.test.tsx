import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { journeys, replay } from './journeys.ts';
import { seed } from './seeds.ts';
import { act, prerequisite, type Store } from './store.ts';
import { WorkView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s Work prerequisites drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <WorkView store={store} onAction={() => {}} />
      </I18nProvider>,
    );
  const request = { type: 'code', change: 'C-101', version: 2 } as const;
  it('explains no selection in Work and composer; cannot queue or route a missing change', () => {
    for (const name of ['no-change', 'composer-empty'] as const) {
      const s = seed(name);
      expect(render(s)).toContain(words['fu39.reason.no-change']);
      expect(render(s)).not.toContain(words['fu39.open']);
      expect(act({ ...s, draft: 'Build' }, request).queued).toBeNull();
      expect(act(s, { type: 'prototype' }).page).toBe('work');
    }
    expect(render(seed('composer-empty'))).toContain('data-composer-change=""');
    const absent = { ...seed('composer-ready'), selected: 'C-absent' };
    expect(prerequisite(absent)).toBe('no-change');
    expect(act(absent, request).queued).toBeNull();
  });
  it('routes a missing prototype to exactly the selected change', () => {
    const s = seed('missing');
    expect(render(s)).toContain(words['fu39.reason.missing']);
    expect(render(s)).toContain(words['fu39.open']);
    const next = act(s, { type: 'prototype' });
    expect(next.page).toBe('prototype');
    expect(next.selected).toBe('C-101');
    expect(render(next)).toContain('data-selected-change="C-101"');
    expect(render(next)).toContain(words['fu39.back']);
    expect(act(next, { type: 'back' }).selected).toBe('C-101');
  });
  it('unapproved and older approvals explain review and never queue coding', () => {
    for (const name of ['unapproved', 'old-version'] as const) {
      const s = { ...seed(name), composer: true, draft: 'Build' };
      expect(prerequisite(s)).toBe('unapproved');
      expect(render(s)).toContain(words['fu39.reason.unapproved']);
      expect(render(s)).toContain(words['fu39.open']);
      expect(render(s)).toContain('disabled=""');
      expect(act(s, request).queued).toBeNull();
    }
  });
  it('unknown facts never claim readiness or dispatch', () => {
    const s = { ...seed('unknown'), composer: true, draft: 'Build' };
    expect(render(s)).toContain(words['fu39.reason.unknown']);
    expect(render(s)).not.toContain(words['fu39.status.ready']);
    expect(render(s)).toContain(words['fu39.open']);
    expect(act(s, request).queued).toBeNull();
  });
  it('approved composer identifies its exact change and queues only that version', () => {
    const s = act(seed('composer-ready'), { type: 'draft', text: '  Build this version  ' });
    const html = render(s);
    expect(html).toContain('data-composer-change="C-101"');
    expect(html).toContain(words['fu39.status.ready']);
    expect(html).toContain(words['fu39.message']);
    expect(html).not.toContain('disabled=""');
    const queued = act(s, request);
    expect(queued.queued).toEqual({ change: 'C-101', version: 2, text: 'Build this version' });
    expect(render(queued)).toContain('data-queued-change="C-101"');
    expect(act(s, { ...request, change: 'C-102' }).queued).toBeNull();
    expect(act(s, { ...request, version: 1 }).queued).toBeNull();
    expect(act(seed('composer-ready'), request).queued).toBeNull();
    expect(act({ ...s, page: 'prototype' }, request).queued).toBeNull();
    expect(act({ ...s, composer: false }, request).queued).toBeNull();
  });
  it('changing selection clears old draft and result; late old-change requests are rejected', () => {
    const s = act(act(seed('composer-ready'), { type: 'draft', text: 'Build' }), request);
    expect(s.queued?.change).toBe('C-101');
    const changed = act(s, { type: 'select', id: 'C-102' });
    expect(changed.draft).toBe('');
    expect(changed.queued).toBeNull();
    expect(prerequisite(changed)).toBe('missing');
    expect(act(changed, request).queued).toBeNull();
    expect(render(changed)).toContain('data-composer-change="C-102"');
  });
  it('opening the composer preserves its selected prerequisite and never dispatches', () => {
    for (const name of ['missing', 'ready', 'unknown'] as const) {
      const s = act(seed(name), { type: 'compose' });
      expect(s.composer).toBe(true);
      expect(s.queued).toBeNull();
      expect(render(s)).toContain('data-composer-change="C-101"');
      expect(render(s)).toContain(words[`fu39.reason.${name}`]);
    }
  });
  it('replays selecting, preparing and queuing, and rejects stale selection in an alternate path', () => {
    const [prepare, change] = journeys;
    if (!prepare || !change) throw new Error('Missing journeys');
    expect(replay(prepare, 2).page).toBe('prototype');
    expect(replay(prepare, 2).selected).toBe('C-102');
    expect(replay(prepare, 6).queued).toEqual({
      change: 'C-102',
      version: 2,
      text: 'Build the approved sample.',
    });
    expect(replay(change, 3).queued).toBeNull();
    expect(replay(change, 4).selected).toBe('C-102');
    expect(replay(change, 4).page).toBe('prototype');
  });
  // the drawing says what the product says about an unapproved version, naming no reviewer: at
  // Autopilot nobody reviews it.
  it('says what the product says when the version is not approved, naming no person', () => {
    const product = studioCatalog[locale] ?? {};
    expect(words['fu39.reason.unapproved']).toBe(product['studio.work.reason.unapproved']);
    expect(words['fu39.reason.unapproved']).not.toMatch(/person|persona/i);
  });
});
