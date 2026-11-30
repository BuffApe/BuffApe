import { createI18n } from '@buffcore/i18n';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { ReviewedSaveView } from './ReviewedSave.tsx';

it.each(['en', 'es'])(
  '%s: a saved Brief stays clean beside an unsaved Plan; Plan reviews its own files',
  async (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    const state = loopFacts();
    state.product.branch = 'main';
    if (!state.plan) throw new Error('Missing plan');
    state.plan.unsaved = ['plan/Roadmap.md'];
    const post = vi.fn(async () => ({
      ok: false,
      preview: ['plan/Roadmap.md'],
      candidates: ['plan/Roadmap.md'],
      fingerprint: 'plan',
    }));
    const actions = studioActions(post);
    const onStep = vi.fn();
    const view = (page: 'brief' | 'plan') => (
      <LoopLocale locale={locale}>
        <StudioPages state={state} page={page} actions={actions} onStep={onStep} />
      </LoopLocale>
    );
    const ui = render(view('brief'));
    const next = screen.getByRole('button', { name: t('studio.loop.brief.next') });
    expect(next).toHaveProperty('disabled', false);
    fireEvent.click(next);
    expect(onStep).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
    ui.rerender(view('plan'));
    fireEvent.click(screen.getByRole('button', { name: t('studio.loop.planning.save.button') }));
    expect(await screen.findByRole('checkbox', { name: 'plan/Roadmap.md' })).toHaveProperty(
      'checked',
      true,
    );
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/save', { step: 'plan' });
  },
);

it.each(['en', 'es'])(
  '%s: an empty server review for a clean Brief releases Next without a review card',
  async (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    const state = loopFacts();
    state.product.branch = 'main';
    if (!state.plan) throw new Error('Missing plan');
    state.plan.unsaved = ['plan/brief.md'];
    const post = vi.fn(async () => ({
      ok: false,
      preview: [],
      candidates: ['plan/roadmap.md'],
      fingerprint: 'empty',
    }));
    const view = (facts: typeof state) => (
      <LoopLocale locale={locale}>
        <StudioPages state={facts} page="brief" actions={studioActions(post)} onStep={vi.fn()} />
      </LoopLocale>
    );
    const ui = render(view(state));
    fireEvent.click(screen.getByRole('button', { name: t('studio.loop.planning.save.button') }));
    await screen.findByText(t('studio.loop.planning.save.clean'));
    expect(screen.getByRole('button', { name: t('studio.loop.brief.next') })).toHaveProperty(
      'disabled',
      false,
    );
    expect(screen.queryByRole('region', { name: t('studio.save.title') })).toBeNull();
    ui.rerender(view({ ...state, plan: { ...state.plan, unsaved: ['plan/brief.md'] } }));
    expect(screen.getByRole('button', { name: t('studio.loop.brief.next') })).toHaveProperty(
      'disabled',
      true,
    );
    expect(
      screen.getByRole('button', { name: t('studio.loop.planning.save.button') }),
    ).toBeTruthy();
  },
);

it.each(['en', 'es'])('%s: completed file lists name saved files', (locale) => {
  const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
  render(
    <LoopLocale locale={locale}>
      <ReviewedSaveView
        save={{
          phase: 'saved',
          files: ['plan/brief.md'],
          candidates: [],
          toggle: vi.fn(),
          review: vi.fn(),
          confirm: vi.fn(),
          reload: vi.fn(),
        }}
      />
    </LoopLocale>,
  );
  expect(screen.getByText(locale === 'es' ? '1 archivo guardado' : '1 saved file')).toBeTruthy();
  expect(screen.getByText('plan/brief.md')).toBeTruthy();
  expect(screen.queryByText(t('studio.save.proposedCount', { count: 1 }))).toBeNull();
});
