import { createI18n } from '@buffcore/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { ServedPrototype } from '../../app/ServedPrototype.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';

it.each(['en', 'es'])(
  '%s: mounted Prototype pages its pre-ticked sources and saves the person’s set',
  async (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    const state = loopFacts();
    state.product.branch = 'main';
    if (state.versions?.[0]) delete state.versions[0].approved;
    const files = Array.from({ length: 205 }, (_, index) => `data/source-${index}.ts`);
    files.push('prototype/snapshots/current/report.json');
    const kinds = Object.fromEntries(
      files.map((file, index) => [file, index === 0 ? 'delete' : 'add']),
    );
    const selected = files.filter((file) => file !== files[0]);
    const answers = [
      { ok: false, preview: files, candidates: files, kinds, fingerprint: 'first' },
      { ok: false, preview: selected, candidates: files, kinds, fingerprint: 'reviewed' },
      { ok: true, files: selected, other: [files[0]], commit: 'saved' },
    ];
    const source = { change: 'C-001', checkout: 'fixture', commit: 'a'.repeat(40), dirty: true };
    const post = vi.fn(async (path: string) =>
      path === '/api/save'
        ? answers.shift()
        : path === '/api/prototype/snapshot'
          ? { status: 'passed', source, proof: source, recordable: false }
          : undefined,
    );
    const mounted = render(
      <LoopLocale locale={locale}>
        <ServedPrototype state={state} actions={studioActions(post)} />
      </LoopLocale>,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.loop.planning.save.button') }),
    );
    fireEvent.click(
      await screen.findByText(t('studio.save.proposedCount', { count: files.length })),
    );
    const first = await screen.findByLabelText(new RegExp(`^${files[0]}`));
    expect(first).toHaveProperty('checked', true);
    expect(screen.getByText(t('studio.save.prototypeSelectionRule'))).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(100);
    fireEvent.click(first);
    expect(first).toHaveProperty('checked', false);
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.more', { count: 106 }) }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(100);
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.more', { count: 6 }) }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(6);
    expect(screen.getByLabelText(new RegExp(`^${files.at(-1)}`))).toHaveProperty('checked', true);
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.previous') }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.previous') }));
    expect(screen.getByLabelText(new RegExp(`^${files[0]}`))).toHaveProperty('checked', false);
    expect(post.mock.calls.filter(([path]) => path === '/api/save')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.review') }));
    fireEvent.click(await screen.findByRole('button', { name: t('studio.save.confirm') }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/save', {
        step: 'prototype',
        change: 'C-001',
        files: selected,
        fingerprint: 'reviewed',
      }),
    );
    expect(post.mock.calls.some(([path]) => path === '/api/approve' || path === '/api/run')).toBe(
      false,
    );
    mounted.unmount();
    await smallLists(locale);
  },
);

async function smallLists(locale: string) {
  const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
  for (const files of [[], ['data/only.ts']]) {
    const state = loopFacts();
    state.product.branch = 'main';
    if (state.versions?.[0]) delete state.versions[0].approved;
    const source = { change: 'C-001', checkout: 'fixture', commit: 'a'.repeat(40), dirty: true };
    const post = vi.fn(async (path: string) =>
      path === '/api/prototype/snapshot'
        ? { status: 'passed', source, proof: source, recordable: false }
        : { ok: false, preview: files, candidates: files, fingerprint: 'empty' },
    );
    const mounted = render(
      <LoopLocale locale={locale}>
        <ServedPrototype state={state} actions={studioActions(post)} />
      </LoopLocale>,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: t('studio.loop.planning.save.button') }),
    );
    await screen.findByText(t('studio.save.proposedCount', { count: files.length }));
    expect(screen.queryByRole('button', { name: t('studio.save.previous') })).toBeNull();
    expect(screen.queryByRole('button', { name: t('studio.save.more', { count: 0 }) })).toBeNull();
    expect(screen.queryByText(t('studio.save.earlierSnapshot'))).toBeNull();
    mounted.unmount();
  }
}
