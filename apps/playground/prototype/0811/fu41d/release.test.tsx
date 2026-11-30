import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys, replay } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { act, firstReason, prerequisites, type Store } from './store.ts';
import { ReleaseView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s release prerequisites', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <ReleaseView
          store={store}
          onAction={() => {
            throw new Error('Render must not run an action');
          }}
        />
      </I18nProvider>,
    );
  it('blocks destination alone and exposes all missing prerequisites', () => {
    const s = seed('destination-only');
    expect(firstReason(s)).toBe('missing');
    expect(render(s)).toContain(words['fu41.reason.missing']);
    expect(render(s)).toContain(words['fu41.reason.unknown']);
    expect(render(s)).toContain(words['fu41.reason.owed']);
    expect(render(s).match(/data-prerequisite=/g)).toHaveLength(6);
    expect(act(s, { type: 'decide' })).toEqual(s);
  });
  it.each([
    'checks-unknown',
    'checks-failed',
    'snapshot-owed',
    'snapshot-failed',
    'no-right',
  ] as const)('%s cannot record a release decision even with a valid address', (state) => {
    const s = seed(state);
    expect(firstReason(s)).toBeTruthy();
    const reason = firstReason(s);
    expect(render(s)).toContain(words[`fu41.reason.${reason}` as keyof typeof words]);
    expect(act(s, { type: 'decide' })).toEqual(s);
  });
  it('requires proof for the exact current main and distinguishes running, unknown and failure', () => {
    const s = seed('ready');
    expect(firstReason({ ...s, checks: { commit: 'old', state: 'passed' } })).toBe('unknown');
    expect(firstReason({ ...s, checks: { commit: s.main, state: 'running' } })).toBe('running');
    expect(firstReason({ ...s, snapshot: undefined })).toBe('owed');
    expect(firstReason({ ...s, snapshot: { commit: s.main, state: 'running' } })).toBe(
      'snapshotRunning',
    );
    expect(firstReason({ ...s, main: 'new-main' })).toBe('unknown');
  });
  it('enables a person-only decision with all passing facts but does not claim a deployment', () => {
    const s = seed('ready');
    expect(prerequisites(s).every((p) => p.reason === 'passed')).toBe(true);
    expect(s.decided).toBe(false);
    expect(render(s)).toContain(words['fu41.ready']);
    const decided = act(s, { type: 'decide' });
    expect(decided).toEqual({ ...s, decided: true });
    expect(render(decided)).toContain(words['fu41.decided']);
    expect(act(decided, { type: 'decide' })).toEqual(decided);
  });
  it.each(['address', 'destination'] as const)(
    'editing %s invalidates readiness and any prior decision',
    (type) => {
      const s = act(seed('ready'), { type: 'decide' });
      const changed = act(s, {
        type,
        value: type === 'address' ? 'new.example.test' : 'other-demo',
      });
      expect(changed.reviewed).toBeUndefined();
      expect(changed.decided).toBe(false);
      expect(firstReason(changed)).toBe('review');
      expect(act(changed, { type: 'decide' })).toEqual(changed);
      expect(firstReason(act(changed, { type: 'review' }))).toBeUndefined();
    },
  );
  it('invalid forms cannot be reviewed or bypassed by a previous review', () => {
    for (const address of ['', 'https://notes.example.test', 'bad host', '-a.test', 'a..test']) {
      const s = act(seed('ready'), { type: 'address', value: address });
      expect(firstReason(s)).toBe(address ? 'invalid' : 'missing');
      expect(act(s, { type: 'review' })).toEqual(s);
      expect(act(s, { type: 'decide' })).toEqual(s);
    }
    for (const value of ['', '-target', 'x;run']) {
      const s = act(seed('ready'), { type: 'destination', value });
      expect(firstReason(s)).toBe('destination');
      expect(act(s, { type: 'review' })).toEqual(s);
    }
  });
  it('renders every saved state and replays both branches without running any callback', () => {
    for (const state of states) expect(render(seed(state))).toContain(words['fu41.prerequisites']);
    const edit = journeys[0];
    const blocked = journeys[1];
    expect(firstReason(replay(edit, 1))).toBe('review');
    expect(replay(edit, edit.steps.length).decided).toBe(true);
    expect(replay(blocked, blocked.steps.length).decided).toBe(false);
    expect(firstReason(replay(blocked, blocked.steps.length))).toBe('unknown');
  });
});
