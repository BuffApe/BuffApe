import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journey, replay } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { act, cause, controls, policies } from './store.ts';
import { UnavailableView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s unavailable controls', (locale) => {
  const words = locale === 'es' ? es : en;
  it.each(states)('%s facts explain every disabled control accessibly', (state) => {
    const html = renderToStaticMarkup(
      <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale })}>
        <UnavailableView store={seed(state)} onRead={() => {}} />
      </I18nProvider>,
    );
    expect(html.match(/data-control=/g)).toHaveLength(controls.length);
    expect(html.match(/data-explain=/g)).toHaveLength(controls.length);
    expect(html.match(/aria-describedby=/g)).toHaveLength(controls.length * 2);
    expect(html.match(/disabled=""/g)).toHaveLength(controls.length);
    expect(html.match(/role="switch"/g)).toHaveLength(2);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(2);
    for (const key of ['project', 'help', 'chats', 'validation', 'fallback', state])
      expect(html).toContain(words[`fu47.reason.${key}` as keyof typeof words]);
    expect(html).toContain(words['fu47.boundary']);
    expect(html).not.toContain('title=');
  });
  it('keeps setup, rights, unknown, future and policy causes distinct', () => {
    expect(states.map((s) => cause(seed(s), 'live'))).toEqual(['setup', 'rights', 'unknown']);
    expect(cause(seed('setup'), 'help')).toBe('notBuilt');
    expect(cause(seed('setup'), 'validation')).toBe('external');
    expect(
      new Set(
        ['setup', 'rights', 'unknown', 'notBuilt', 'external'].map(
          (s) => words[`fu47.cause.${s}` as keyof typeof words],
        ),
      ).size,
    ).toBe(5);
  });
});
it.each(controls)('%s has no activation or permission mutation', (control) => {
  for (const state of states) {
    const before = seed(state);
    expect(act(before, { type: 'activate', control })).toBe(before);
    expect(policies).toEqual({ validation: true, fallback: true });
  }
});
it('replays every explanation and allows taking over without changing facts', () => {
  expect(replay(0)).toEqual(seed(journey.base));
  controls.forEach((control, at) => {
    expect(replay(at + 1)).toEqual({ live: 'setup', reading: control });
  });
  expect(act(replay(6), { type: 'read', control: 'project' })).toEqual({
    live: 'setup',
    reading: 'project',
  });
});
