import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { journeys, play } from './journeys.ts';
import { failedScenes, seed, states } from './seeds.ts';
import { act, canRecord, type Store } from './store.ts';
import { SnapshotView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s manual snapshot drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <SnapshotView store={store} onAction={() => {}} />
      </I18nProvider>,
    );
  const recordDisabled = (s: Store) =>
    /<button[^>]*disabled=""[^>]*aria-describedby="fu37-record-reason"/.test(render(s));

  it('one start creates one run; repeated starts cannot replace it', () => {
    const s = act(seed('idle'), { type: 'snapshot' });
    expect(s.status).toBe('running');
    expect(s.operation).toBe(1);
    expect(s.run).toEqual(s.source);
    expect(act(s, { type: 'snapshot' })).toBe(s);
    expect(render(s)).toContain(words['fu37.stop']);
    expect(recordDisabled(s)).toBe(true);
  });
  it('names the server prerequisite and retries only after sample servers are ready', () => {
    const s = seed('serversNeeded');
    expect(s.run).toBeUndefined();
    const html = render(s);
    expect(html).toContain(words['fu37.status.serversNeeded']);
    expect(html).toContain(words['fu37.retry']);
    expect(canRecord(s)).toBe(false);
    expect(act(s, { type: 'snapshot' }).status).toBe('serversNeeded');
    expect(act(act(s, { type: 'servers', ready: true }), { type: 'snapshot' }).status).toBe(
      'running',
    );
  });
  it('unsaved source blocks a snapshot and offers save first', () => {
    const s = seed('unsaved');
    expect(act(s, { type: 'snapshot' })).toBe(s);
    expect(render(s)).toContain(words['fu37.unsaved']);
    expect(render(s)).not.toContain(words['fu37.status.idle']);
    expect(render(s)).toContain(words['fu37.save']);
    const saved = act(s, { type: 'save' });
    expect(saved.dirty).toBe(false);
    expect(act(saved, { type: 'snapshot' }).run).toEqual(saved.source);
  });
  it('stopped and failed runs never unlock recording, even after late success', () => {
    for (const state of ['stopped', 'failed'] as const) {
      const s = seed(state);
      expect(canRecord(s)).toBe(false);
      expect(recordDisabled(s)).toBe(true);
      expect(act(s, { type: 'record' })).toBe(s);
      expect(act(s, { type: 'finish', operation: s.operation, failedScenes: [] })).toBe(s);
      expect(render(s)).toContain(words[`fu37.status.${state}`]);
    }
    const html = render(seed('failed'));
    for (const scene of failedScenes) expect(html).toContain(scene);
    expect(html).toContain(
      words['fu37.count'].replace('{count}', new Intl.NumberFormat(locale).format(2)),
    );
    expect(html).toContain(words['fu37.retry']);
  });
  it('rejects stale and cross-checkout proof in both the view and the action', () => {
    for (const state of ['stale', 'otherCheckout'] as const) {
      const s = seed(state);
      expect(canRecord(s)).toBe(false);
      expect(recordDisabled(s)).toBe(true);
      expect(render(s)).toContain(words['fu37.mismatch']);
      expect(act(s, { type: 'record' })).toBe(s);
    }
    expect(canRecord({ ...seed('passed'), proof: undefined })).toBe(false);
    expect(canRecord({ ...seed('passed'), dirty: true })).toBe(false);
  });
  it('records matching proof once and leaves approval waiting', () => {
    const s = seed('passed');
    expect(canRecord(s)).toBe(true);
    expect(recordDisabled(s)).toBe(false);
    const recorded = act(s, { type: 'record' });
    expect(recorded.status).toBe('recorded');
    expect(recorded.proof).toEqual(s.source);
    expect(act(recorded, { type: 'record' })).toBe(recorded);
    expect(recordDisabled(recorded)).toBe(true);
    expect(render(recorded)).toContain(words['fu37.status.recorded']);
    expect(render(recorded)).toContain(words['fu37.approval']);
  });
  // FU36 fix 13: at Autopilot the agent may approve the look, so neither line names a person, and
  // the drawing says what the product's panel says.
  it('says what the product says about approval, naming no approver', () => {
    const product = studioCatalog[locale] ?? {};
    expect(words['fu37.approval']).toBe(product['studio.loop.snapshot.approval']);
    expect(words['fu37.status.recorded']).toBe(product['studio.loop.snapshot.recorded']);
    expect(`${words['fu37.approval']} ${words['fu37.status.recorded']}`).not.toMatch(
      /person|persona/i,
    );
  });
  it('invalidates proof on edits and ignores old run results after retry', () => {
    const edited = act(seed('passed'), { type: 'edit' });
    expect(edited.proof).toBeUndefined();
    expect(canRecord(edited)).toBe(false);
    const old = seed('running');
    const retry = act(act(old, { type: 'stop' }), { type: 'snapshot' });
    expect(act(retry, { type: 'finish', operation: old.operation, failedScenes: [] })).toBe(retry);
    const moved = { ...old, source: { ...old.source, commit: 'sample-b' } };
    expect(act(moved, { type: 'finish', operation: old.operation, failedScenes: [] })).toBe(moved);
    expect(act(old, { type: 'servers', ready: false }).status).toBe('stopped');
  });
  it('replays every journey from its seed to recorded proof without approval', () => {
    for (const journey of journeys) {
      let s = seed(journey.base);
      for (const step of journey.steps) s = play(s, step);
      expect(s.status).toBe('recorded');
      expect(s.proof).toEqual(s.source);
      expect(render(s)).toContain(words['fu37.approval']);
    }
    for (const state of states) {
      const html = render(seed(state));
      expect(html).not.toContain('fu37.');
      expect(html).toContain(words['fu37.drawn']);
    }
  });
});
