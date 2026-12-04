import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import en from '../studio/i18n/work.en.ts';
import es from '../studio/i18n/work.es.json';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';
import { settle } from './test/settle.ts';

function mount(locale: 'en' | 'es' = 'en', clash = false) {
  const state = loopFacts();
  const first = state.plan?.changes[0];
  const version = state.versions?.[0];
  if (!first || !version || !state.work) throw new Error('fixture');
  if (clash) {
    state.plan?.changes.push({ ...first, id: 'C-002', title: 'Second' });
    state.versions?.push({ ...version, change: 'C-002' });
    state.work.clashes = [{ a: 'C-001', b: 'C-002', shared: ['notes'] }];
  }
  const api = loopApi(state);
  let failed = false;
  const fetch = vi.fn((path: string, init?: RequestInit) =>
    path === '/api/studio' && failed
      ? Promise.resolve(Response.json({}, { status: 503 }))
      : api.fetch(path, init),
  );
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale locale={locale}>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        every={25}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  return {
    fetch,
    fail: () => {
      failed = true;
    },
    recover: () => {
      failed = false;
    },
  };
}

it.each(['en', 'es'] as const)(
  'blocks both coding composers after a failed poll and restores them after a good poll (%s)',
  async (locale) => {
    const words = locale === 'en' ? en : es;
    const f = mount(locale);
    fireEvent.click(await screen.findByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
    expect(screen.getByText(words['studio.work.status.ready'])).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: words['studio.work.compose'] }));
    fireEvent.change(screen.getByRole('textbox', { name: words['studio.work.message'] }), {
      target: { value: 'Build Notes' },
    });
    fireEvent.click(screen.getByRole('button', { name: words['studio.work.send'] }));
    const box = await screen.findByRole('textbox', { name: /C-001/ });
    fireEvent.change(box, { target: { value: 'Keep these words' } });
    f.fail();
    await waitFor(() => expect(screen.queryByText(words['studio.work.status.ready'])).toBeNull());
    expect(screen.getAllByText(words['studio.work.reason.unknown']).length).toBeGreaterThanOrEqual(
      2,
    );
    expect(box).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: words['studio.work.send'] })).toHaveProperty(
      'disabled',
      true,
    );
    const sent = f.fetch.mock.calls.filter(([path]) => path.endsWith('/send')).length;
    await settle(async () => {
      fireEvent.keyDown(box, { key: 'Enter' });
    });
    expect(f.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(sent);
    f.recover();
    await screen.findByText(words['studio.work.status.ready']);
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /C-001/ })).toHaveProperty('disabled', false),
    );
    expect(screen.getByRole('textbox', { name: words['studio.work.message'] })).toBeTruthy();
    expect(f.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(sent);
  },
);

it('keeps the clash shortcut and unopened coding composer unavailable until a fresh good poll', async () => {
  const f = mount('en', true);
  fireEvent.click(await screen.findByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
  expect(screen.getByRole('button', { name: en['studio.work.compose'] })).toHaveProperty(
    'disabled',
    false,
  );
  f.fail();
  await screen.findByText(en['studio.work.reason.unknown']);
  fireEvent.click(screen.getByRole('button', { name: 'Run both anyway' }));
  expect(screen.queryByText(en['studio.work.composer'])).toBeNull();
  expect(screen.getByRole('button', { name: en['studio.work.compose'] })).toHaveProperty(
    'disabled',
    true,
  );
  expect(
    screen.getByRole('button', { name: /^(?:Choose|Elegir) C-002 / }).getAttribute('aria-pressed'),
  ).toBe('true');
  f.recover();
  await screen.findByText(en['studio.work.status.ready']);
  expect(screen.getByRole('button', { name: en['studio.work.compose'] })).toHaveProperty(
    'disabled',
    false,
  );
});
