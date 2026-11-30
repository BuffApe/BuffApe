import { createI18n } from '@buffcore/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { ServedPrototype } from '../../app/ServedPrototype.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';

it.each(['en', 'es'])(
  '%s: served Prototype keeps Save this step after a partial save',
  async (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    const state = loopFacts();
    state.product.branch = 'main';
    const version = state.versions?.[0];
    if (!version) throw new Error('Missing version');
    delete version.approved;
    const own = 'prototype/notes.tsx';
    const kept = 'prototype/data.json';
    const candidates = [own, kept];
    const partial = {
      ok: false,
      preview: [kept],
      candidates,
      other: [own],
      fingerprint: 'partial',
    };
    const rest = { ok: false, preview: [own], candidates: [own], other: [], fingerprint: 'rest' };
    const answers = [
      { ...partial, preview: candidates, other: [] },
      partial,
      { ok: true, files: [kept], other: [own], commit: 'first' },
      rest,
      rest,
      { ok: true, files: [own], other: [], commit: 'second' },
    ];
    let saves = 0;
    const post = vi.fn(async (path: string) => {
      if (path === '/api/prototype/snapshot') {
        const source = {
          change: 'C-001',
          checkout: 'fixture',
          commit: 'a'.repeat(40),
          dirty: saves === 0,
        };
        return { status: 'passed', source, proof: source, recordable: true };
      }
      if (path === '/api/save') return answers[saves++];
      return { ok: true };
    });
    render(
      <LoopLocale locale={locale}>
        <ServedPrototype state={state} actions={studioActions(post)} />
      </LoopLocale>,
    );
    const save = () => screen.getByRole('button', { name: t('studio.loop.planning.save.button') });
    const approve = () =>
      screen.getByRole('button', { name: t('studio.loop.proto.approve', { version: 'v2' }) });
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.loop.planning.save.button') }),
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: own }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.review') }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.save.confirm') }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: t('studio.save.confirm') })).toBeNull(),
    );
    await waitFor(() => expect(save()).toHaveProperty('disabled', false));
    expect(screen.queryByText(t('studio.save.state.saved'))).toBeNull();
    expect(approve()).toHaveProperty('disabled', true);
    fireEvent.click(approve());
    expect(post.mock.calls.some(([path]) => path === '/api/approve')).toBe(false);
    fireEvent.click(save());
    expect(await screen.findByRole('checkbox', { name: own })).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.review') }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.save.confirm') }));
    await screen.findByText(t('studio.save.state.saved'));
    await waitFor(() => expect(approve()).toHaveProperty('disabled', false));
    expect(post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
    fireEvent.click(approve());
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/approve', {
        kind: 'prototype',
        change: 'C-001',
        version: 2,
      }),
    );
  },
);
