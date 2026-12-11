import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StudioRoot } from './mount.tsx';
import { loopApi, loopFacts } from './test/loop-fixture.tsx';

function fresh() {
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing fixture plan');
  state.plan.brief = { sections: { 'The idea': '  ' } };
  return state;
}

it('Start the brief is busy from the press until the brief opens, and a second press starts nothing', async () => {
  window.history.replaceState(null, '', window.location.pathname);
  const api = loopApi(fresh());
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const created: string[] = [];
  const fetch = async (path: string, init?: RequestInit) => {
    if (path === '/api/chats' && init?.method === 'POST') {
      created.push(String(init.body));
      await gate;
    }
    return api.fetch(path, init);
  };
  render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('heading', { name: 'What are we building?' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Your idea' }), {
    target: { value: 'Collect notes in one place' },
  });
  const start = screen.getByRole('button', { name: 'Start the brief' }) as HTMLButtonElement;
  fireEvent.click(start);
  // Before any answer from the server: the press already shows.
  expect(start.getAttribute('aria-busy')).toBe('true');
  expect(start.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(start);
  await act(async () => {
    await Promise.resolve();
  });
  expect(created).toHaveLength(1);
  expect(start.getAttribute('aria-busy')).toBe('true');
  open();
  await screen.findByRole('heading', { name: 'Loop product: the brief' });
  expect(api.chats.size).toBe(1);
});
