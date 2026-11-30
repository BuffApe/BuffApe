import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys, replay } from './journeys.ts';
import { seed } from './seeds.ts';
import { act, type Store } from './store.ts';
import { PreviewView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s console preview drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <PreviewView store={store} onAction={() => {}} />
      </I18nProvider>,
    );
  it('explains absent console without a source, frame or viewer', () => {
    const html = render(seed('missing'));
    expect(html).toContain(words['fu38.status.missing']);
    expect(html).toContain(words['fu38.reason.missing']);
    expect(html).not.toContain('data-console-frame');
    expect(html).not.toContain(words['fu38.open']);
    expect(html).not.toContain('cedar-console-overview');
    expect(act(seed('missing'), { type: 'viewer', open: true }).viewer).toBe(false);
  });
  it('renders the known scene and offers its viewer', () => {
    const s = seed('ready');
    const html = render(s);
    expect(html).toContain('data-console-frame="cedar-console-overview"');
    expect(html).toContain(words['fu38.open']);
    const viewer = act(s, { type: 'viewer', open: true });
    expect(viewer.viewer).toBe(true);
    expect(render(viewer)).toContain(words['fu38.viewer']);
    expect(render(viewer)).toContain('data-console-frame="cedar-console-overview"');
    expect(act(viewer, { type: 'viewer', open: false }).viewer).toBe(false);
  });
  it('loading and failed loading never appear ready or show an empty frame', () => {
    const loading = seed('loading');
    expect(render(loading)).toContain('aria-busy="true"');
    expect(render(loading)).toContain(words['fu38.status.loading']);
    const failed = act(loading, { type: 'result', ok: false });
    const html = render(failed);
    expect(html).toContain(words['fu38.status.unreachable']);
    expect(html).toContain(words['fu38.reason.unreachable']);
    expect(html).toContain('role="alert"');
    expect(html).toContain(words['fu38.retry']);
    for (const s of [loading, failed]) {
      expect(render(s)).not.toContain(words['fu38.status.ready']);
      expect(render(s)).not.toContain('data-console-frame');
      expect(render(s)).not.toContain(words['fu38.open']);
      expect(act(s, { type: 'viewer', open: true }).viewer).toBe(false);
    }
    const retried = act(failed, { type: 'retry' });
    expect(retried.console.kind).toBe('loading');
    expect(act(retried, { type: 'result', ok: true }).console.kind).toBe('ready');
  });
  it('returning from every console state preserves the selected app screen', () => {
    for (const state of ['missing', 'ready', 'loading', 'unreachable'] as const) {
      const app = act(seed(state), { type: 'focus', focus: 'app' });
      const selected = act(app, { type: 'screen', screen: 'welcome' });
      const back = act(act(selected, { type: 'focus', focus: 'console' }), {
        type: 'focus',
        focus: 'app',
      });
      expect(back.appScreen).toBe('welcome');
      expect(render(back)).toContain('data-app-screen="welcome"');
      expect(back.console).toEqual(seed(state).console);
    }
  });
  it('replays failure, recovery, viewer and app return without live effects', () => {
    const recover = journeys[0];
    const returning = journeys[1];
    expect(recover && returning).toBeTruthy();
    if (!recover || !returning) throw new Error('Missing journeys');
    expect(replay(recover, 2).console.kind).toBe('unreachable');
    expect(replay(recover, 4).console.kind).toBe('ready');
    expect(replay(recover, 5).viewer).toBe(true);
    expect(replay(recover, 6).viewer).toBe(false);
    expect(replay(returning, 3).appScreen).toBe('welcome');
    expect(replay(returning, 3).focus).toBe('app');
  });
});
