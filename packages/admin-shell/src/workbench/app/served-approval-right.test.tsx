import type { StudioState, Viewer } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { ServedBrand } from '../studio/loop/ServedBrand.tsx';
import type { Level } from '../studio/types.ts';
import { type StudioActions, studioActions } from './actions.ts';
import { type LevelChoice, LevelChoiceContext } from './level-choice.tsx';
import { ServedPrototype } from './ServedPrototype.tsx';
import { loopFacts } from './test/loop-fixture.tsx';

// The approve routes need approve:brand and approve:prototype. A hosted viewer without them is
// never told "You approve", whatever the level is.
describe.each(['en', 'es'])("%s: the served seal follows the viewer's approve right", (locale) => {
  const translator = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale,
  });
  const t = (key: string) => translator.t(locale, key);
  const hosted = (rights: Viewer['rights']) => {
    const state = loopFacts();
    state.viewer = { name: 'Rae', role: 'reviewer', rights };
    // The level in effect is the server's, served in the state.
    state.committedLevel = 'guide';
    state.effectiveLevel = 'guide';
    return state;
  };
  const wrap = (page: React.ReactNode, choice: LevelChoice | null = null) =>
    render(
      <I18nProvider translator={translator}>
        <LevelChoiceContext value={choice}>{page}</LevelChoiceContext>
      </I18nProvider>,
    );
  const actions = () => {
    const made = studioActions(vi.fn());
    made.run = vi.fn();
    return made;
  };
  const brand = (state: StudioState, choice?: LevelChoice) =>
    wrap(<ServedBrand state={state} actions={actions() as StudioActions} />, choice);
  const prototype = (state: StudioState, choice?: LevelChoice) =>
    wrap(<ServedPrototype state={state} actions={actions()} />, choice);

  it.each([
    ['Brand', brand],
    ['Prototype', prototype],
  ])('%s: a viewer with settings only reads Person only, not You approve', (_page, draw) => {
    draw(hosted(['settings']));
    expect(screen.getAllByText(t('studio.level.only')).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('studio.level.youSeal'))).toBeNull();
  });

  // The missing right replaces only the You approve seal. Autopilot and an unknown level keep
  // their own: at Autopilot the agent approves for any person who holds the right.
  const levelled = (level: Level) => {
    const state = hosted(['settings']);
    if (state.agents.file) state.agents.file.level = level;
    state.committedLevel = level;
    state.effectiveLevel = level;
    return state;
  };
  it.each([
    ['Brand', brand],
    ['Prototype', prototype],
  ])(
    '%s: at Autopilot a viewer without the right reads the agent seal, not Person only',
    (_p, draw) => {
      draw(levelled('auto'));
      expect(screen.getAllByText(t('studio.level.agentSeal')).length).toBeGreaterThan(0);
      expect(screen.getAllByText(t('studio.level.design.auto')).length).toBeGreaterThan(0);
      expect(screen.queryByText(t('studio.level.only'))).toBeNull();
      expect(screen.queryByText(t('studio.level.boundary'))).toBeNull();
    },
  );

  it.each([
    ['Brand', brand],
    ['Prototype', prototype],
  ])(
    '%s: with the level not reported a viewer without the right reads Not confirmed, not Person only',
    (_p, draw) => {
      const state = levelled('guide');
      state.committedLevel = undefined;
      state.effectiveLevel = undefined;
      draw(state);
      expect(screen.getAllByText(t('studio.level.sealUnknown')).length).toBeGreaterThan(0);
      expect(screen.getAllByText(t('studio.level.design.unknown')).length).toBeGreaterThan(0);
      expect(screen.queryByText(t('studio.level.only'))).toBeNull();
      expect(screen.queryByText(t('studio.level.youSeal'))).toBeNull();
    },
  );

  it.each([
    ['Brand', brand],
    ['Prototype', prototype],
  ])(
    '%s: the level in effect is the one in the state, not the file (main was reset after an Autopilot save)',
    (_p, draw) => {
      const state = hosted('all');
      if (state.agents.file) state.agents.file.level = 'auto';
      state.committedLevel = 'guide';
      state.effectiveLevel = 'guide';
      draw(state);
      expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
      expect(screen.queryByText(t('studio.level.design.auto'))).toBeNull();
      expect(screen.getAllByText(t('studio.level.youSeal')).length).toBeGreaterThan(0);
    },
  );

  it.each([
    ['Brand', brand, 'approve:brand' as const],
    ['Prototype', prototype, 'approve:prototype' as const],
  ])('%s: the right it needs is the only one that counts', (_page, draw, right) => {
    const { unmount } = draw(hosted([right, 'settings']));
    expect(screen.getAllByText(t('studio.level.youSeal')).length).toBeGreaterThan(0);
    unmount();
    draw(hosted(['approve:release']));
    expect(screen.queryByText(t('studio.level.youSeal'))).toBeNull();
  });

  it.each([
    ['Brand', brand],
    ['Prototype', prototype],
  ])('%s: the local owner and an all-rights viewer still read You approve', (_page, draw) => {
    const { unmount } = draw(hosted('all'));
    expect(screen.getAllByText(t('studio.level.youSeal')).length).toBeGreaterThan(0);
    unmount();
    const local = loopFacts();
    local.committedLevel = 'guide';
    local.effectiveLevel = 'guide';
    draw(local);
    expect(screen.getAllByText(t('studio.level.youSeal')).length).toBeGreaterThan(0);
  });
});
