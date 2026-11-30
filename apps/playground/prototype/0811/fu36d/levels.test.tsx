import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journeys, play } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { act, agentChoosesDesign, effective, levels, type Store } from './store.ts';
import { LevelsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s development level drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  const translator = createI18n({ catalogs: [{ en, es }], locale, pseudo: true });
  const render = (store: Store) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <LevelsView store={store} onAction={() => {}} />
      </I18nProvider>,
    );
  const seal = (html: string, step: 'brand' | 'prototype') =>
    html.match(new RegExp(`data-design-seal="${step}">(.*?)</strong>`))?.[1];

  it('names and describes all four choices, with a single selected level', () => {
    for (const level of levels) {
      const html = render(seed(level));
      for (const choice of levels) {
        expect(html).toContain(words[`fu36.level.${choice}`]);
        expect(html).toContain(words[`fu36.description.${choice}`]);
      }
      expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
      expect(html).toContain(words['fu36.scope']);
    }
  });
  it('allows agent Brand and Prototype choices only at effective Autopilot', () => {
    for (const level of levels) {
      const html = render(seed(level));
      expect(agentChoosesDesign(seed(level))).toBe(level === 'auto');
      for (const step of ['brand', 'prototype'] as const) {
        expect(seal(html, step)).toBe(
          words[level === 'auto' ? 'fu36.agentSeal' : 'fu36.personSeal'],
        );
      }
      expect(html).toContain(words[`fu36.design.${level}`]);
    }
  });
  it('keeps release, money and named-person seals at every saved and transitional state', () => {
    for (const state of states) {
      const html = render(seed(state));
      for (const door of ['release', 'money', 'people']) {
        expect(html).toContain(`data-person-door="${door}"`);
        expect(html).toContain(words[`fu36.${door}` as keyof typeof words]);
      }
      expect(html.match(new RegExp(words['fu36.only'], 'g'))).toHaveLength(3);
      expect(html).toContain(words['fu36.boundary']);
      expect(html.match(new RegExp(words['fu36.named'], 'g'))).toHaveLength(2);
    }
  });
  it('shows the proposed upgrade immediately while the saved level and person approvals hold', () => {
    const pending = act(seed('guide'), { type: 'choose', level: 'auto' });
    const html = render(pending);
    expect(pending.proposed).toBe('auto');
    expect(pending.committed).toBe('guide');
    expect(effective(pending)).toBe('guide');
    expect(html).toMatch(
      new RegExp(`data-level="proposed"[\\s\\S]*?<strong>${words['fu36.level.auto']}</strong>`),
    );
    expect(html).toContain(words['fu36.status.pending']);
    expect(html).toContain(words['fu36.upgrade']);
    expect(html).not.toContain(words['fu36.status.saved']);
    expect(seal(html, 'brand')).toBe(words['fu36.personSeal']);
    expect(html.match(/disabled=""/g)).toHaveLength(4);
    expect(html).toContain(words['fu36.hold']);
  });
  it('confirms an upgrade and changes design promises only after successful commit', () => {
    const pending = seed('upgrade');
    const saved = act(pending, { type: 'finish', operation: pending.operation, ok: true });
    expect(saved.committed).toBe('auto');
    expect(effective(saved)).toBe('auto');
    const html = render(saved);
    expect(html).toContain(words['fu36.status.saved']);
    expect(html).not.toContain(words['fu36.upgrade']);
    expect(seal(html, 'prototype')).toBe(words['fu36.agentSeal']);
  });
  it('never shows a refused upgrade as confirmed and keeps a retry available', () => {
    const pending = seed('upgrade');
    const refused = act(pending, { type: 'finish', operation: pending.operation, ok: false });
    expect(refused.status).toBe('refused');
    expect(refused.committed).toBe('guide');
    expect(effective(refused)).toBe('guide');
    const html = render(refused);
    expect(html).toContain(words['fu36.status.refused']);
    expect(html).toContain(words['fu36.retry']);
    expect(html).not.toContain(words['fu36.status.saved']);
    expect(seal(html, 'brand')).toBe(words['fu36.personSeal']);
    expect(seal(html, 'prototype')).toBe(words['fu36.personSeal']);
  });
  it('applies a downgrade immediately and retains it when saving is refused', () => {
    const pending = act(seed('auto'), { type: 'choose', level: 'guide' });
    const refused = act(pending, { type: 'finish', operation: pending.operation, ok: false });
    for (const store of [pending, refused]) {
      expect(store.committed).toBe('auto');
      expect(effective(store)).toBe('guide');
      expect(render(store)).toContain(words['fu36.downgrade']);
      expect(seal(render(store), 'brand')).toBe(words['fu36.personSeal']);
    }
  });
  it('keeps the less autonomous choice across every pair of levels until commit', () => {
    for (const [fromIndex, from] of levels.entries()) {
      for (const [toIndex, to] of levels.entries()) {
        const pending = act(seed(from), { type: 'choose', level: to });
        expect(effective(pending)).toBe(levels[Math.max(fromIndex, toIndex)]);
        expect(
          effective(act(pending, { type: 'finish', operation: pending.operation, ok: false })),
        ).toBe(levels[Math.max(fromIndex, toIndex)]);
      }
    }
  });
  it('rejects late results and preserves the pending selection until its save finishes', () => {
    const pending = seed('upgrade');
    expect(act(pending, { type: 'choose', level: 'lead' })).toBe(pending);
    const refused = act(pending, { type: 'finish', operation: pending.operation, ok: false });
    const retry = act(refused, { type: 'retry' });
    expect(retry.operation).toBeGreaterThan(pending.operation);
    expect(act(retry, { type: 'finish', operation: pending.operation, ok: true })).toBe(retry);
    expect(act(refused, { type: 'finish', operation: refused.operation, ok: true })).toBe(refused);
    expect(act(seed('guide'), { type: 'retry' })).toEqual(seed('guide'));
    expect(act(seed('guide'), { type: 'choose', level: 'guide' })).toEqual(seed('guide'));
  });
  it('retries the same level-only choice without confirming before completion', () => {
    const retry = act(seed('refused'), { type: 'retry' });
    expect(retry.proposed).toBe('auto');
    expect(retry.status).toBe('pending');
    expect(effective(retry)).toBe('guide');
    expect(render(retry)).not.toContain(words['fu36.status.saved']);
    expect(effective(act(retry, { type: 'finish', operation: retry.operation, ok: true }))).toBe(
      'auto',
    );
  });
  it('replays upgrade, refusal/retry and immediate downgrade without mutating their seeds', () => {
    for (const journey of journeys) {
      const base = seed(journey.base);
      const original = structuredClone(base);
      const end = journey.steps.reduce(play, base);
      expect(end.status).toBe('saved');
      expect(end.committed).toBe(journey.key === 'downgrade' ? 'guide' : 'auto');
      expect(base).toEqual(original);
    }
  });
});
