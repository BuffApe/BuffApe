import { createI18n } from '@buffcore/i18n';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { StepNotes } from './SaveStep.tsx';
import { ServedBrand } from './ServedBrand.tsx';
import { usePlanningSave } from './usePlanningSave.ts';

it.each(['en', 'es'])(
  '%s: Brand can save its unticked file without reopening the page',
  async (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    const state = loopFacts();
    if (!state.plan) throw new Error('Missing plan');
    state.product.branch = 'main';
    state.plan.theme = 'neutral';
    state.plan.brand = null;
    state.plan.brandChanged = true;
    const left = 'design/voice.md';
    const kept = 'design/theme.ts';
    const candidates = [left, kept];
    const partial = {
      ok: false,
      preview: [kept],
      candidates,
      other: [left],
      fingerprint: 'partial',
    };
    const rest = { ok: false, preview: [left], candidates: [left], other: [], fingerprint: 'rest' };
    const post = vi
      .fn()
      .mockResolvedValueOnce({ ...partial, preview: candidates, other: [] })
      .mockResolvedValueOnce(partial)
      .mockResolvedValueOnce({ ok: true, commit: 'first', files: [kept], other: [left] })
      .mockResolvedValueOnce(rest)
      .mockResolvedValueOnce(rest)
      .mockResolvedValueOnce({ ok: true, commit: 'second', files: [left], other: [] })
      .mockResolvedValue({ ok: true });
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(post)} />
      </LoopLocale>,
    );
    const approve = () => screen.getByRole('button', { name: t('studio.loop.brand.approve') });
    expect(approve()).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: t('studio.loop.planning.save.button') }));
    fireEvent.click(await screen.findByRole('checkbox', { name: left }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.review') }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.save.confirm') }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: t('studio.save.confirm') })).toBeNull(),
    );
    expect(post).toHaveBeenNthCalledWith(3, '/api/save', {
      step: 'brand',
      files: [kept],
      fingerprint: 'partial',
    });
    expect(
      screen.getByRole('button', { name: t('studio.loop.planning.save.button') }),
    ).toHaveProperty('disabled', false);
    expect(screen.queryByText(t('studio.save.state.saved'))).toBeNull();
    expect(approve()).toHaveProperty('disabled', true);
    fireEvent.click(approve());
    expect(post).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole('button', { name: t('studio.loop.planning.save.button') }));
    expect(await screen.findByRole('checkbox', { name: left })).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.review') }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.save.confirm') }));
    await screen.findByText(t('studio.save.state.saved'));
    expect(post).toHaveBeenNthCalledWith(6, '/api/save', {
      step: 'brand',
      files: [left],
      fingerprint: 'rest',
    });
    expect(approve()).toHaveProperty('disabled', false);
    fireEvent.click(approve());
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/approve', {
        kind: 'brand',
        direction: 'neutral',
        fingerprint: state.plan?.themeFingerprint,
      }),
    );
  },
);

it.each(['en', 'es'])(
  '%s: every other artifact step restores Save after a partial save',
  async (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    const rows = [
      ['brief', 'plan/brief.md'],
      ['plan', 'plan/roadmap.md'],
      ['journeys', 'plan/journeys.md'],
      ['prototype', 'prototype/source.ts'],
    ] as const;
    for (const [step, own] of rows) {
      const kept = 'friction.md';
      const candidates = [own, kept];
      const partial = {
        ok: false,
        preview: [kept],
        candidates,
        other: [own],
        fingerprint: 'partial',
      };
      const actions = studioActions(vi.fn());
      const save = vi
        .spyOn(actions, 'save')
        .mockResolvedValueOnce({ ...partial, preview: [own], other: [kept] })
        .mockResolvedValueOnce(partial)
        .mockResolvedValueOnce({ ok: true, commit: 'partial', files: [kept], other: [own] });
      const state = loopFacts();
      if (!state.plan) throw new Error('Missing plan');
      state.plan.unsaved = [own];
      const Wrapper = ({ children }: { children: ReactNode }) => (
        <LoopLocale locale={locale}>{children}</LoopLocale>
      );
      const hook = renderHook(({ state }) => usePlanningSave(state, step, actions, false), {
        initialProps: { state },
        wrapper: Wrapper,
      });
      await act(async () => hook.result.current.onSave?.());
      act(() => hook.result.current.review?.toggle(own));
      act(() => hook.result.current.review?.toggle(kept));
      await act(async () => hook.result.current.review?.review());
      await act(async () => hook.result.current.review?.confirm());
      expect(hook.result.current.save?.state, step).toBe('unknown');
      expect(hook.result.current.review, step).toBeUndefined();
      const ui = render(<StepNotes draft={hook.result.current} agent="Synthetic agent" />, {
        wrapper: Wrapper,
      });
      expect(
        screen.getByRole('button', { name: t('studio.loop.planning.save.button') }),
      ).toHaveProperty('disabled', false);
      if (step === 'prototype') {
        const rest = {
          ok: false,
          preview: [own],
          candidates: [own],
          other: [],
          fingerprint: 'rest',
        };
        save
          .mockResolvedValueOnce(rest)
          .mockResolvedValueOnce(rest)
          .mockResolvedValueOnce({ ok: true, files: [own], other: [], commit: 'rest' });
        await act(async () =>
          screen.getByRole('button', { name: t('studio.loop.planning.save.button') }).click(),
        );
        await act(async () => hook.result.current.review?.review());
        await act(async () => hook.result.current.review?.confirm());
        expect(hook.result.current.save?.state).toBe('saved');
        ui.rerender(<StepNotes draft={hook.result.current} agent="Synthetic agent" />);
        expect(screen.getByText(t('studio.save.state.saved'))).toBeTruthy();
      } else {
        hook.rerender({ state: { ...state, plan: { ...state.plan, unsaved: [own] } } });
        expect(hook.result.current.save?.state).toBe('unknown');
        hook.rerender({ state: { ...state, plan: { ...state.plan, unsaved: [kept] } } });
        expect(hook.result.current.save?.state).toBe('saved');
        ui.rerender(<StepNotes draft={hook.result.current} agent="Synthetic agent" />);
        expect(screen.getByText(t('studio.loop.planning.save.clean'))).toBeTruthy();
      }
      ui.unmount();
      hook.unmount();
    }
  },
);
