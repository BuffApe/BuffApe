import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { act, type Store } from './store.ts';
import { QuestionsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

function render(store: Store, locale: string) {
  return renderToStaticMarkup(
    <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale, pseudo: true })}>
      <QuestionsView store={store} onAnswer={() => {}} onChoose={() => {}} onDraft={() => {}} />
    </I18nProvider>,
  );
}

describe.each(['en', 'es'])('%s one-choice drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  it('empty prose has no answer or delegation target', () => {
    for (const prose of [
      '',
      'None at the moment',
      'None at the moment.',
      'Ninguna por el momento.',
    ]) {
      const html = render(seed('empty', prose), locale);
      expect(html).toContain(words['fu32.empty']);
      expect(html).not.toContain('<button');
    }
  });
  it('real and free-text questions offer chat; free text cannot be delegated', () => {
    expect(render(seed('choice'), locale)).toContain(words['fu32.choose']);
    const state = seed('text');
    const html = render(state, locale);
    expect(html).toContain(words['fu32.answer']);
    expect(html).not.toContain(`>${words['fu32.choose']}</button>`);
    expect(act(state, { type: 'choose', id: 'success' })).toBe(state);
    const answer = act(state, { type: 'answer', id: 'success' });
    expect(answer.composer).toBe('success');
    expect(render(answer, locale)).toContain('<textarea');
  });
  it('answering the selected question again preserves its unsent draft', () => {
    const draft = locale === 'es' ? 'Conservar mi respuesta' : 'Keep my answer';
    for (const state of ['choice', 'text'] as const) {
      const initial = seed(state);
      const id = state === 'choice' ? 'pilot' : 'success';
      const answering = act(initial, { type: 'answer', id });
      const typing = act(answering, { type: 'draft', value: draft });
      const again = act(typing, { type: 'answer', id });
      expect(again.composer).toBe(id);
      expect(again.draft).toBe(draft);
      expect(render(again, locale)).toContain(draft);
      expect(again.questions).toEqual(initial.questions);
      expect(again.requests).toEqual([]);
      expect(again.level).toBe('guide');
    }
  });
  it('answering a different question does not reuse the previous answer', () => {
    const answering = act(seed('choice'), { type: 'answer', id: 'pilot' });
    const typing = act(answering, { type: 'draft', value: 'Pilot answer' });
    const other = act(typing, { type: 'answer', id: 'invite' });
    expect(other.composer).toBe('invite');
    expect(other.draft).toBe('');
  });
  it('double activation delegates exactly one choice once and leaves the other open', () => {
    const pending = act(seed('choice'), { type: 'choose', id: 'pilot' });
    expect(act(pending, { type: 'choose', id: 'pilot' })).toBe(pending);
    expect(pending.requests).toEqual([{ id: 'request-1', questionId: 'pilot' }]);
    expect(render(pending, locale)).toContain(words['fu32.pending']);
    const result = act(pending, { type: 'settle', requestId: 'request-1', ok: true });
    expect(result.questions.map((q) => q.status)).toEqual(['delegated', 'open']);
    expect(render(result, locale)).toContain(words['fu32.change']);
    expect(act(result, { type: 'choose', id: 'pilot' })).toBe(result);
    expect(act(result, { type: 'answer', id: 'pilot' }).composer).toBe('pilot');
    expect(result.level).toBe('guide');
  });
  it('a failed choice preserves its question and retry; stale completions cannot finish a retry', () => {
    const failed = seed('failed');
    expect(render(failed, locale)).toContain(words['fu32.failed']);
    expect(render(failed, locale)).toContain(words['fu32.retry']);
    const retry = act(failed, { type: 'choose', id: 'pilot' });
    expect(act(retry, { type: 'settle', requestId: 'request-1', ok: true })).toBe(retry);
    const done = act(retry, { type: 'settle', requestId: 'request-2', ok: true });
    expect(done.questions[0]?.status).toBe('delegated');
    expect(done.questions[1]).toEqual(failed.questions[1]);
    expect(done.level).toBe('guide');
  });
  it('all saved states and replayable journeys preserve the level and visible boundary', () => {
    for (const state of states) {
      const html = render(seed(state), locale);
      expect(html).toContain(words['fu32.level']);
      expect(html).toContain(words['fu32.boundary']);
      expect(html).not.toContain('fu32.');
    }
    for (const journey of Object.values(journeys)) {
      const end = journey.steps.reduce(act, seed(journey.base));
      expect(end.level).toBe('guide');
      expect(end.questions[0]?.status).toBe('delegated');
      expect(end.questions[1]?.status).toBe('open');
    }
  });
});

it.each(['en-XA', 'ar-XB'])('%s translates local copy', (locale) => {
  expect(render(seed('choice'), locale)).not.toContain('>Choose for me<');
  expect(render(seed('choice'), locale)).not.toContain('>Brief · open questions<');
});
