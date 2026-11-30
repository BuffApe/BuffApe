import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys, replay } from './journeys.ts';
import { type SavedState, seed, states } from './seeds.ts';
import { act, canAssign } from './store.ts';
import { AgentSetupView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s agent setup drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  const render = (state: SavedState) =>
    renderToStaticMarkup(
      <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale, pseudo: true })}>
        <AgentSetupView
          store={seed(state)}
          onAction={() => {
            throw new Error('Render cannot act');
          }}
        />
      </I18nProvider>,
    );
  it('distinguishes a missing CLI from a desktop report without inventing discovery', () => {
    const missing = render('missing');
    const desktop = render('desktop');
    expect(missing).toContain(words['fu43.missingBody']);
    expect(missing).not.toContain(words['fu43.desktopBody']);
    expect(desktop).toContain(words['fu43.desktopBody']);
    expect(desktop).not.toContain(words['fu43.missingBody']);
    expect(act(seed('missing'), { type: 'desktopReport' })).toEqual(seed('desktop'));
    for (const s of states) expect(render(s)).toContain(words['fu43.desktop']);
  });
  it('explains the external administrator step, return and WSL environment boundary', () => {
    expect(render('native')).toContain(words['fu43.nativeStep']);
    expect(render('native')).toContain(words['fu43.boundary']);
    expect(render('wsl')).toContain(words['fu43.wslBody']);
    expect(render('wsl')).not.toContain('data-admin-step');
  });
  it('opens native guidance from missing or desktop-only without implying readiness', () => {
    for (const state of ['missing', 'desktop'] as const) {
      const setup = act(seed(state), { type: 'path', value: 'native' });
      expect(setup).toMatchObject({ readiness: 'setup', path: 'native', savedChoice: 'codex' });
      expect(canAssign(setup)).toBe(false);
      expect(setup.desktopReported).toBe(seed(state).desktopReported);
    }
    expect(act(seed('ready'), { type: 'path', value: 'native' })).toEqual(seed('ready'));
  });
  it('cannot assign setup, missing, checking or failed agents as ready', () => {
    for (const s of states.filter((s) => s !== 'ready')) {
      expect(canAssign(seed(s))).toBe(false);
      expect(act(seed(s), { type: 'assign' })).toEqual(seed(s));
      expect(render(s)).toContain(words['fu43.unavailable']);
      expect(render(s)).toMatch(
        /<button(?=[^>]*disabled="")(?=[^>]*aria-describedby="assignment-reason")[^>]*>/,
      );
    }
    expect(act(seed('ready'), { type: 'assign' }).assigned).toBe(true);
    expect(render('ready')).toContain(words['fu43.readyBody']);
  });
  it('failure keeps saved choice, blocks assignment and permits a retry', () => {
    const pending = act(seed('ready'), { type: 'recheck' });
    expect(canAssign(pending)).toBe(false);
    const failed = act(pending, { type: 'result', ready: false });
    expect(failed.check).toBe('failed');
    expect(failed.savedChoice).toBe('codex');
    expect(canAssign(failed)).toBe(false);
    expect(render('pending')).toContain(words['fu43.pending']);
    expect(render('failed')).toContain(words['fu43.failed']);
    expect(render('failed')).toContain(words['fu43.saved']);
    const ready = act(act(failed, { type: 'recheck' }), { type: 'result', ready: true });
    expect(canAssign(ready)).toBe(true);
    expect(ready.savedChoice).toBe('codex');
  });
  it('switching environment invalidates readiness without losing the choice', () => {
    const changed = act(act(seed('ready'), { type: 'assign' }), { type: 'path', value: 'wsl' });
    expect(changed).toMatchObject({
      readiness: 'setup',
      path: 'wsl',
      assigned: false,
      savedChoice: 'codex',
    });
    expect(canAssign(changed)).toBe(false);
    expect(act(changed, { type: 'result', ready: true })).toEqual(changed);
  });
  it('replays both setup paths including native failure without running anything', () => {
    for (const [i, j] of journeys.entries()) {
      expect(replay(i, 0)).toEqual(seed(j.base));
      expect(replay(i, j.steps.length)).toMatchObject({
        readiness: 'ready',
        assigned: true,
        savedChoice: 'codex',
      });
    }
    expect(replay(0, 2)).toMatchObject({ check: 'failed', assigned: false });
  });
});
