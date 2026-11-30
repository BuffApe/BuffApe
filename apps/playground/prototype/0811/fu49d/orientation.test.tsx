import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journey, replay } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { act, dimensions, type Orientation } from './store.ts';
import { OrientationView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s tablet preview', (locale) => {
  const words = locale === 'es' ? es : en;
  const html = (state: ReturnType<typeof seed>) =>
    renderToStaticMarkup(
      <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale })}>
        <OrientationView store={state} onAction={() => {}} />
      </I18nProvider>,
    );
  it.each(['portrait', 'landscape'] as Orientation[])(
    '%s changes geometry without changing scene or step',
    (value) => {
      const before = {
        ...seed('portrait'),
        scene: 'long' as const,
        surface: 'console' as const,
        step: 2,
      };
      const rotated = act(before, { type: 'rotate', value });
      expect(rotated).toEqual({ ...before, orientation: value });
      expect(dimensions(rotated)).toEqual(value === 'portrait' ? [768, 1024] : [1024, 768]);
      expect(html(rotated)).toContain(`data-width="${dimensions(rotated)[0]}"`);
      expect(html(rotated)).toContain(`data-height="${dimensions(rotated)[1]}"`);
      expect(html(rotated)).toContain(words[`fu49.${value}`]);
    },
  );
  it('retains orientation across scenes, surfaces and devices', () => {
    const before = { ...seed('landscape'), step: 2 };
    let store = before;
    for (const scene of ['long', 'empty', 'welcome'] as const) {
      store = act(store, { type: 'scene', value: scene });
      store = act(store, { type: 'surface', value: 'console' });
      expect(store).toEqual({ ...before, scene, surface: 'console' });
    }
    const desktop = act(store, { type: 'device', value: 'desktop' });
    expect(desktop.step).toBe(store.step);
    expect(desktop.scene).toBe(store.scene);
    expect(dimensions(desktop)).toEqual([1280, 800]);
    expect(act(desktop, { type: 'rotate', value: 'portrait' })).toBe(desktop);
    expect(html(desktop)).toContain(words['fu49.desktopHelp']);
    expect(html(desktop)).not.toContain(words['fu49.orientation']);
    expect(act(desktop, { type: 'device', value: 'tablet' })).toEqual(store);
  });
  it.each(states)('%s renders the selected scene and truthful frame context', (state) => {
    const store = seed(state);
    const markup = html(store);
    expect(markup).toContain(`data-scene="${store.scene}"`);
    expect(markup).toContain(`data-surface="${store.surface}"`);
    expect(markup).toContain(words[`fu49.${store.scene}`]);
    expect(markup).toContain(words['fu49.fit']);
    expect(markup.match(/<article /g)?.length ?? 0).toBe(
      store.scene === 'long' ? 8 : store.scene === 'empty' ? 0 : 1,
    );
    expect(markup).not.toContain('<iframe');
  });
});
it('replays orientation, scene, surface and desktop without moving the journey step', () => {
  expect(replay(1).orientation).toBe('landscape');
  expect(replay(2).scene).toBe('long');
  expect(replay(3).surface).toBe('console');
  expect(replay(4).device).toBe('desktop');
  expect(replay(5).orientation).toBe('landscape');
  expect(replay(6).scene).toBe('empty');
  expect(replay(journey.steps.length)).toEqual({
    ...seed('portrait'),
    surface: 'console',
    scene: 'empty',
  });
  expect(act(seed('portrait'), { type: 'next' }).step).toBe(2);
});
