import type { StudioState, Viewer } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../studio/i18n/index.ts';
import { ServedBrand } from '../studio/loop/ServedBrand.tsx';
import { ServedPlanning } from '../studio/loop/ServedPlanning.tsx';
import { studioActions } from './actions.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

// The save route lists a step's files only for a viewer with the `build` right. A hosted viewer
// without it asks for nothing on arrival, so the page never shows "File list unavailable".
describe.each(['en', 'es'])("%s: a step's files list themselves only for a builder", (locale) => {
  const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
  const source = { change: 'C-001', checkout: 'fixture', commit: 'a'.repeat(40), dirty: true };
  const listing = { ok: false, preview: ['x'], candidates: ['x'], fingerprint: 'listed' };
  const post = () =>
    vi.fn(async (path: string) =>
      path === '/api/prototype/snapshot'
        ? { status: 'passed', source, proof: source, recordable: false }
        : path === '/api/save'
          ? listing
          : undefined,
    );
  const viewer = (state: StudioState, rights: Viewer['rights']) => {
    state.product.branch = 'main';
    state.viewer = { name: 'Rae', role: 'member', rights, own: true };
    return state;
  };
  const pages = {
    Brief: (rights: Viewer['rights'], calls: ReturnType<typeof post>) => {
      const state = viewer(loopFacts(), rights);
      if (state.plan) state.plan.unsaved = ['plan/brief.md'];
      return (
        <ServedPlanning
          state={state}
          page="brief"
          actions={studioActions(calls)}
          onRole={() => undefined}
        />
      );
    },
    Brand: (rights: Viewer['rights'], calls: ReturnType<typeof post>) => {
      const state = viewer(loopFacts(), rights);
      if (state.plan) {
        state.plan.theme = 'neutral';
        state.plan.brand = null;
        state.plan.brandChanged = true;
      }
      return <ServedBrand state={state} actions={studioActions(calls)} />;
    },
    Prototype: (rights: Viewer['rights'], calls: ReturnType<typeof post>) => {
      const state = viewer(loopFacts(), rights);
      if (state.versions?.[0]) delete state.versions[0].approved;
      return <ServedPrototype state={state} actions={studioActions(calls)} />;
    },
  };
  const saves = (calls: ReturnType<typeof post>) =>
    calls.mock.calls.filter(([path]) => path === '/api/save').length;

  it.each(Object.entries(pages))('%s: a builder gets the list on arrival', async (_name, page) => {
    const calls = post();
    render(<LoopLocale locale={locale}>{page(['build'], calls)}</LoopLocale>);
    await waitFor(() => expect(saves(calls)).toBe(1));
  });

  it.each(Object.entries(pages))(
    '%s: a viewer without build asks for nothing and sees no error',
    async (_name, page) => {
      const calls = post();
      render(<LoopLocale locale={locale}>{page(['settings', 'approve:brand'], calls)}</LoopLocale>);
      // Let the page settle: the Prototype page still reads its snapshot.
      await new Promise((done) => setTimeout(done, 50));
      expect(saves(calls)).toBe(0);
      expect(screen.queryByText(t('studio.save.state.unknown'))).toBeNull();
      expect(screen.queryByRole('button', { name: t('studio.save.reload') })).toBeNull();
    },
  );
});
