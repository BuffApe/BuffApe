import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys } from './journeys.ts';
import { seed } from './seeds.ts';
import { act, canConfirm, canRecord, excluded, files, fingerprint, type Store } from './store.ts';
import { SaveView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s reviewed file save', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <SaveView store={store} onAction={() => {}} onReload={() => {}} />
      </I18nProvider>,
    );
  it('lists modified, new and deleted files separately from untouched excluded work', () => {
    const html = render(seed('preview'));
    for (const file of [...files, ...excluded]) expect(html).toContain(file.path);
    for (const key of ['modify', 'add', 'delete', 'scratch', 'unrelated', 'excludeNote']) {
      expect(html).toContain(words[`fu35.${key}` as keyof typeof words]);
    }
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(html).not.toContain(words['fu35.state.saved']);
  });
  it('saves exactly the reviewed subset, including a new view and a deletion', () => {
    const chosen = act(seed('preview'), { type: 'toggle', id: 'theme' });
    const reviewed = act(chosen, { type: 'review' });
    const pending = act(reviewed, { type: 'confirm' });
    expect(reviewed.reviewed?.files).toEqual(['view', 'old']);
    expect(pending.saved).toBeUndefined();
    const saved = act(pending, { type: 'finish', outcome: 'ok' });
    expect(saved.saved).toEqual(reviewed.reviewed);
    expect(saved.saved?.files).not.toContain('theme');
    expect(saved.saved?.fingerprint).toBe(fingerprint(chosen));
    expect(saved.state).toBe('stale'); // A different file set also needs a fresh snapshot.
    expect(render(pending)).not.toContain(words['fu35.savedFiles']);
    expect(render(saved)).toContain(words['fu35.savedFiles']);
  });
  it('invalidates review on a source edit, a selection edit, or mismatched confirmation', () => {
    const reviewed = seed('reviewed');
    const changed = act(reviewed, { type: 'sourceChanged' });
    expect(fingerprint(changed)).not.toBe(reviewed.reviewed?.fingerprint);
    expect(changed.reviewed).toBeUndefined();
    expect(act(changed, { type: 'confirm' })).toBe(changed);
    expect(render(changed)).toContain(words['fu35.state.changed']);
    expect(canConfirm(act(reviewed, { type: 'toggle', id: 'view' }))).toBe(false);
    const mismatch = { ...reviewed, revision: 3 };
    expect(canConfirm(mismatch)).toBe(false);
    expect(act(mismatch, { type: 'confirm' })).toBe(mismatch);
    const rereviewed = act(changed, { type: 'review' });
    expect(canConfirm(rereviewed)).toBe(true);
    expect(render(rereviewed)).toContain(fingerprint(changed));
  });
  it('rejects a late old-source result and never claims an unconfirmed commit', () => {
    const pending = seed('saving');
    expect(render(pending)).toContain(words['fu35.state.saving']);
    expect(render(pending)).not.toContain(words['fu35.state.saved']);
    const changed = act(pending, { type: 'sourceChanged' });
    expect(act(changed, { type: 'finish', outcome: 'ok' })).toBe(changed);
    expect(changed.saved).toBeUndefined();
    expect(
      act({ ...pending, revision: 9 }, { type: 'finish', outcome: 'ok' }).saved,
    ).toBeUndefined();
  });
  it('shows a safe offending file and reason, retains files and retries without bypass', () => {
    const before = JSON.stringify({ files, excluded });
    const refused = act(seed('saving'), { type: 'finish', outcome: 'refused' });
    expect(refused.saved).toBeUndefined();
    expect(render(refused)).toContain(files[1].path);
    expect(render(refused)).toContain(words['fu35.hookReason']);
    expect(render(refused)).toContain(words['fu35.retry']);
    const retry = act(refused, { type: 'retry' });
    expect(render(retry)).toContain(words['fu35.retrySave']);
    expect(retry.reviewed).toEqual(refused.reviewed);
    const pending = act(retry, { type: 'confirm' });
    expect(pending.saved).toBeUndefined();
    expect(act(pending, { type: 'finish', outcome: 'ok' }).state).toBe('saved');
    expect(JSON.stringify({ files, excluded })).toBe(before);
    expect(refused.selected).toEqual(seed('preview').selected);
  });
  it('does not ask to review an unavailable list or imply a zero count', () => {
    const unknown = seed('unknown');
    const html = render(unknown);
    expect(html).toContain(words['fu35.unknownNote']);
    expect(html).toContain(words['fu35.reload']);
    for (const key of ['lead', 'proposed', 'review', 'confirm', 'excluded']) {
      expect(html).not.toContain(words[`fu35.${key}` as keyof typeof words]);
    }
    for (const file of files) expect(html).not.toContain(file.path);
    expect(html).not.toContain('type="checkbox"');
    expect(act(unknown, { type: 'review' })).toBe(unknown);
    expect(act(unknown, { type: 'confirm' })).toBe(unknown);
  });
  it('blocks stale proof until the snapshot door refreshes it; approval is still separate', () => {
    const stale = seed('stale');
    expect(canRecord(stale)).toBe(false);
    expect(act(stale, { type: 'record' })).toBe(stale);
    expect(render(stale)).toContain(words['fu35.staleNote']);
    expect(render(stale)).toContain(words['fu35.snapshotDoor']);
    expect(render(stale)).toMatch(/disabled=""[^>]*aria-describedby="fu35-version-reason"/);
    const door = act(stale, { type: 'openSnapshot' });
    expect(render(door)).toContain(words['fu35.snapshotLead']);
    const fresh = act(door, { type: 'snapshot' });
    expect(canRecord(fresh)).toBe(true);
    const recorded = act(fresh, { type: 'record' });
    expect(recorded.recorded).toBe(true);
    expect(render(recorded)).toContain(words['fu35.recorded']);
    expect(act(recorded, { type: 'sourceChanged' }).recorded).toBe(false);
  });
  it('requires at least one chosen file, and never treats an unsaved snapshot as proof', () => {
    const empty = files.reduce(
      (store, file) => act(store, { type: 'toggle', id: file.id }),
      seed('preview'),
    );
    expect(render(empty)).toContain(words['fu35.empty']);
    const one = act(empty, { type: 'toggle', id: 'view' });
    expect(render(one)).toContain(words['fu35.count.one'].replace('{count}', '1'));
    expect(render(empty)).toContain(words['fu35.count.other'].replace('{count}', '0'));
    expect(render(seed('preview'))).toContain(words['fu35.count.other'].replace('{count}', '3'));
    expect(act(empty, { type: 'review' })).toBe(empty);
    expect(act(seed('preview'), { type: 'snapshot' })).toEqual(seed('preview'));
    expect(act(seed('saved'), { type: 'toggle', id: 'theme' })).toEqual(seed('saved'));
  });
  it('replays the saved, refusal/retry and fresh-snapshot journeys from independent seeds', () => {
    for (const journey of journeys) {
      const base = seed(journey.base);
      const initial = structuredClone(base);
      const end = journey.steps.reduce(act, base);
      expect(end.state).toBe('saved');
      expect(end.saved).toBeDefined();
      expect(end.recorded).toBe(journey.key === 'snapshot');
      expect(base).toEqual(initial);
    }
  });
});
