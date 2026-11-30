import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys, replay } from './journeys.ts';
import { seed } from './seeds.ts';
import { act, type Store } from './store.ts';
import { RecoveryView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s refused operation recovery', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <RecoveryView store={store} onAction={() => {}} />
      </I18nProvider>,
    );
  it('identifies the refused command and cannot claim it completed', () => {
    const s = seed('command');
    const html = render(s);
    expect(html).toContain('pnpm ape prototype data --json');
    expect(html).toContain(words['fu40.reason.command']);
    expect(html).toContain(words['fu40.status.refused']);
    expect(html).toContain(words['fu40.retry']);
    expect(html).not.toContain(words['fu40.status.succeeded']);
    expect(act(s, { type: 'result', id: s.operation.id, attempt: 0, ok: true })).toEqual(s);
  });
  it('retries the identical operation once and waits for its exact result', () => {
    const s = seed('command');
    const pending = act(s, { type: 'retry', id: s.operation.id });
    expect(pending.status).toBe('retrying');
    expect(pending.retried).toEqual(s.operation);
    expect(render(pending)).toContain(words['fu40.pending']);
    expect(render(pending)).not.toContain(words['fu40.retry']);
    expect(act(pending, { type: 'retry', id: s.operation.id })).toEqual(pending);
    expect(act(pending, { type: 'result', id: 'another-operation', attempt: 1, ok: true })).toEqual(
      pending,
    );
    expect(act(pending, { type: 'result', id: s.operation.id, attempt: 0, ok: true })).toEqual(
      pending,
    );
    const success = act(pending, { type: 'result', id: s.operation.id, attempt: 1, ok: true });
    expect(render(success)).toContain(words['fu40.success']);
  });
  it('keeps a refused retry unfinished and rejects a late prior-attempt result', () => {
    const s = seed('retrying');
    const refused = act(s, { type: 'result', id: s.operation.id, attempt: 1, ok: false });
    expect(refused.status).toBe('refused');
    expect(render(refused)).toContain(words['fu40.status.refused']);
    const next = act(refused, { type: 'retry', id: s.operation.id });
    expect(next.attempt).toBe(2);
    expect(next.retried).toEqual(s.operation);
    expect(act(next, { type: 'result', id: s.operation.id, attempt: 1, ok: true })).toEqual(next);
  });
  it('records continue as skipped, never successful, and ignores unrelated or late actions', () => {
    const s = seed('command');
    expect(act(s, { type: 'continue', id: 'other' })).toEqual(s);
    const skipped = act(s, { type: 'continue', id: s.operation.id });
    expect(skipped.status).toBe('skipped');
    expect(skipped.operation).toEqual(s.operation);
    expect(render(skipped)).toContain(words['fu40.skipped']);
    expect(render(skipped)).not.toContain(words['fu40.status.succeeded']);
    expect(act(skipped, { type: 'result', id: s.operation.id, attempt: 0, ok: true })).toEqual(
      skipped,
    );
    expect(act(skipped, { type: 'retry', id: s.operation.id })).toEqual(skipped);
  });
  it('offers external setup guidance with an unchanged read retry, never a setup action', () => {
    const s = seed('setup');
    expect(render(s)).toContain(words['fu40.help.setup']);
    expect(render(s)).toContain(words['fu40.retry']);
    const pending = act(s, { type: 'retry', id: s.operation.id });
    expect(pending.retried).toEqual(s.operation);
    expect(pending.status).toBe('retrying');
  });
  it('keeps private settings hidden and offers no grant, secret-copy or shell action', () => {
    const s = seed('secret');
    const html = render({ ...s, operation: { ...s.operation, target: 'PRIVATE-SENTINEL' } });
    expect(html).toContain('[redacted]');
    expect(html).not.toContain('PRIVATE-SENTINEL');
    expect(html).toContain(words['fu40.help.secret']);
    expect(html).not.toContain(words['fu40.retry']);
    expect((html.match(/<button/g) ?? []).length).toBe(1);
    expect(html).toContain(words['fu40.continue']);
    expect(act(s, { type: 'retry', id: s.operation.id })).toEqual(s);
  });
  it('file-scope and unknown refusals do not invent retry authority or a fix', () => {
    for (const kind of ['file', 'unknown'] as const) {
      const s = seed(kind);
      const html = render(s);
      expect(html).toContain(s.operation.target);
      expect(html).toContain(words[`fu40.reason.${kind}`]);
      expect(html).toContain(words[`fu40.help.${kind}`]);
      expect(html).not.toContain(words['fu40.retry']);
      expect((html.match(/<button/g) ?? []).length).toBe(1);
      expect(act(s, { type: 'retry', id: s.operation.id })).toEqual(s);
      expect(act(s, { type: 'continue', id: s.operation.id }).status).toBe('skipped');
    }
  });
  it('replays refusal/retry, secret skipping and return from setup without a process', () => {
    expect(journeys.map((j) => replay(j, j.steps.length).status)).toEqual([
      'succeeded',
      'skipped',
      'succeeded',
    ]);
    const retry = journeys.find((j) => j.key === 'retry');
    if (!retry) throw new Error('Missing retry journey');
    expect(replay(retry, 2).status).toBe('refused');
    expect(replay(retry, 3).status).toBe('retrying');
    expect(render(seed('succeeded'))).toContain(words['fu40.success']);
  });
});
