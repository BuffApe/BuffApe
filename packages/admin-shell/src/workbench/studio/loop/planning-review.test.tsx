import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';

it.each(['en', 'es'])(
  'Brief uses the shared collapsed review with every path and explicit confirmation (%s)',
  async (locale) => {
    const files = Array.from({ length: 47 }, (_, i) => `plan/changes/C-${i + 1}.md`);
    const old = 'prototype/snapshots/old/report.json';
    const own = ['plan/brief.md'];
    const candidates = [...own, ...files, old];
    const post = vi.fn(async (_path: string, body: unknown) => {
      const request = body as { files?: string[]; fingerprint?: string };
      return request.fingerprint
        ? { ok: true, commit: 'abc1234', files: request.files }
        : {
            ok: false,
            preview: request.files ?? own,
            candidates,
            earlierSnapshots: [old],
            fingerprint: 'reviewed',
          };
    });
    const state = loopFacts();
    state.product.branch = 'main';
    if (!state.plan) throw new Error('Missing planning facts');
    state.plan.unsaved = [...own, ...files];
    render(
      <LoopLocale locale={locale}>
        <StudioPages state={state} page="brief" actions={studioActions(post)} />
      </LoopLocale>,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: locale === 'es' ? 'Guardar este paso' : 'Save this step',
      }),
    );
    const card = await screen.findByRole('region', {
      name: locale === 'es' ? 'Archivos para este guardado' : 'Files for this save',
    });
    const details = card.querySelector('details');
    expect(details).toBeTruthy();
    expect(details?.open).toBe(false);
    expect(
      within(card).getByText(locale === 'es' ? '49 archivos propuestos' : '49 proposed files'),
    ).toBeTruthy();
    expect(card.querySelectorAll('input[type=checkbox]')).toHaveLength(49);
    const summary = details?.querySelector('summary');
    if (!details || !summary) throw new Error('Missing file disclosure');
    fireEvent.click(summary);
    expect(details?.open).toBe(true);
    expect(within(card).getByRole('checkbox', { name: 'plan/brief.md' })).toHaveProperty(
      'checked',
      true,
    );
    const last = within(card).getByRole('checkbox', { name: files[46] });
    expect(last).toHaveProperty('checked', false);
    expect(
      within(card).getByRole('checkbox', { name: /prototype\/snapshots\/old\/report.json/ }),
    ).toHaveProperty('checked', false);
    expect(
      within(card).getByText(
        locale === 'es' ? 'de una captura anterior' : 'from an earlier snapshot',
      ),
    ).toBeTruthy();
    fireEvent.click(last);
    fireEvent.click(
      screen.getByRole('button', {
        name:
          locale === 'es' ? 'He revisado este conjunto de archivos' : 'I reviewed this file set',
      }),
    );
    const confirm = await screen.findByRole('button', {
      name: locale === 'es' ? 'Guardar este conjunto revisado' : 'Save this reviewed set',
    });
    expect(post).toHaveBeenCalledTimes(2);
    await act(async () => fireEvent.click(confirm));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/save', {
        step: 'brief',
        files: [...own, files[46]],
        fingerprint: 'reviewed',
      }),
    );
  },
);
