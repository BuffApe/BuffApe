import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  window.history.replaceState(null, '', '#');
});
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const pickFiles = 'Choose the files to save first';

function mount(page: string, read: () => Promise<Response>) {
  window.history.replaceState(null, '', page ? `#/${page}` : '#');
  const fetch = vi.fn((path: RequestInfo | URL) => {
    if (path === '/api/studio') return read();
    return Promise.resolve(Response.json({ status: 'empty', change: 'C-001' }));
  });
  const result = render(
    <LoopLocale>
      <StudioApp token="fixture" dark={false} onDark={vi.fn()} fetch={fetch} />
    </LoopLocale>,
  );
  return { ...result, fetch };
}

it.each(['brief', 'setup', 'brand', 'prototype', 'work', 'plan', 'agents'])(
  'loads %s only after the first studio answer',
  async (page) => {
    let resolve: (response: Response) => void = () => {};
    const first = new Promise<Response>((done) => {
      resolve = done;
    });
    const { container, fetch } = mount(page, () => first);
    await tick(9000);
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    expect(container.querySelector('#studio-page')).toBeNull();
    expect(screen.queryByText(pickFiles, { exact: false })).toBeNull();
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/studio']);
    await act(async () => resolve(Response.json(loopFacts())));
    expect(container.querySelector('#studio-page')).toBeTruthy();
    expect(window.location.hash).toBe(`#/${page}`);
  },
);

it('keeps the Brief loading while a cold studio answer lacks the plan', async () => {
  const facts = loopFacts();
  facts.chats = [{ id: 'brief', title: 'brief', agent: 'claude', state: 'idle' }];
  const read = vi
    .fn(async () => Response.json(facts))
    .mockResolvedValueOnce(Response.json({ ...facts, plan: undefined }));
  const { container } = mount('brief', read);
  await tick();
  const page = container.querySelector<HTMLElement>('#studio-page');
  if (!page) throw new Error('Fixture did not show the studio frame');
  expect(within(page).getByText('Loading…')).toBeTruthy();
  expect(within(page).queryByText(pickFiles, { exact: false })).toBeNull();
  await tick(5000);
  expect(within(page).queryByText('Loading…')).toBeNull();
  expect(within(page).getByText('Write notes')).toBeTruthy();
});

it('waits for the plan before restoring the current step without a page address', async () => {
  const facts = loopFacts();
  const read = vi
    .fn(async () => Response.json(facts))
    .mockResolvedValueOnce(Response.json({ ...facts, plan: undefined }));
  mount('', read);
  await tick();
  expect(window.location.hash).toBe('');
  await tick(5000);
  expect(window.location.hash).toBe('#/prototype');
});
