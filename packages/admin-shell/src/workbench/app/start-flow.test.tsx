import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioRoot } from './mount.tsx';
import { at, loopApi, loopFacts } from './test/loop-fixture.tsx';

function fresh() {
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing fixture plan');
  state.plan.brief = { sections: { 'The idea': '  ' } };
  state.committedLevel = 'guide';
  state.effectiveLevel = 'guide';
  return state;
}

function change(name: string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}

it.each([
  ['', 'Collect notes in one place'],
  ['Notebook', 'Collect notes in one place\n\nUse Notebook as the name in the brief title.'],
])('starts the Brief chat with its first message (name %j)', async (name, first) => {
  window.history.replaceState(null, '', window.location.pathname);
  const api = loopApi(fresh());
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('heading', { name: 'What are we building?' });
  expect(screen.queryByRole('heading', { name: /the brief/i })).toBeNull();
  expect(api.chats.size).toBe(0);
  if (name) {
    fireEvent.click(screen.getByRole('button', { name: 'Name: Loop product' }));
    change('Name', name);
  }
  change('Your idea', 'Collect notes in one place');
  fireEvent.click(screen.getByRole('button', { name: 'Start the brief' }));
  await waitFor(() =>
    expect(api.chats.get('chat-0')?.messages).toEqual([{ from: 'you', text: first, at }]),
  );
  expect(api.chats.get('chat-0')).toMatchObject({ page: 'brief', work: 'planning' });
  expect(api.chats.size).toBe(1);
  await screen.findByRole('heading', { name: 'Loop product: the brief' });
});

it('uses the saved involvement chooser on the start page', async () => {
  const api = loopApi(fresh());
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/level') {
      api.initial.committedLevel = 'lead';
      api.initial.effectiveLevel = 'lead';
      if (api.initial.agents.file) api.initial.agents.file.level = 'lead';
      return Response.json({ ok: true });
    }
    return api.fetch(path, init);
  });
  render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} locale="en" />);
  const heading = await screen.findByRole('heading', { name: 'What are we building?' });
  const main = heading.closest('main');
  if (!main) throw new Error('Missing start page');
  const page = within(main);
  fireEvent.click(page.getByRole('button', { name: /Involvement: / }));
  fireEvent.click(page.getByRole('button', { name: 'Lead' }));
  await page.findByRole('button', { name: 'Involvement: Lead' });
  expect(
    fetch.mock.calls
      .filter(([path]) => path === '/api/level')
      .map(([, init]) => JSON.parse(String(init?.body))),
  ).toEqual([{ level: 'lead' }]);
});

it('shows an authored Brief and its Not this project lines, and sends additions to the Brief chat', async () => {
  window.history.replaceState(null, '', '#/brief');
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing fixture plan');
  state.plan.notThis = ['No advertising', 'No public profiles'];
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('heading', { name: 'Loop product: the brief' });
  expect(screen.queryByRole('heading', { name: 'What are we building?' })).toBeNull();
  expect(screen.getByText('No advertising')).toBeTruthy();
  expect(screen.getByText('No public profiles')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
  change('Add a line', 'No sale of notes');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() =>
    expect(api.chats.get('chat-0')?.messages[0]?.text).toBe(
      'Add this line to plan/not-this.md: No sale of notes',
    ),
  );
  expect(api.chats.get('chat-0')?.page).toBe('brief');
  expect(
    api.fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path),
  ).toEqual(['/api/chats', '/api/chats/chat-0/send']);
});

it('sends an edit of a Not this project line to the Brief chat as a request', async () => {
  window.history.replaceState(null, '', '#/brief');
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing fixture plan');
  state.plan.notThis = ['No advertising'];
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('heading', { name: 'Loop product: the brief' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit: No advertising' }));
  change('The line, as it should read', 'No advertising of any kind');
  fireEvent.click(screen.getByRole('button', { name: 'Ask for the change' }));
  await waitFor(() =>
    expect(api.chats.get('chat-0')?.messages[0]?.text).toBe(
      'In plan/not-this.md, change the line “No advertising” to: No advertising of any kind',
    ),
  );
});

it('keeps an empty Brief with a prior chat and draws its empty Not this project card', async () => {
  window.history.replaceState(null, '', '#/brief');
  const state = fresh();
  state.chats?.push({ id: 'previous', title: 'plan', agent: 'claude', state: 'idle' });
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('heading', { name: 'Loop product: the brief' });
  expect(screen.getByRole('heading', { name: 'Not this project' })).toBeTruthy();
  expect(screen.getByText('Nothing yet. Add a line for anything you never want.')).toBeTruthy();
});

it('does not read unreadable chats as none: without the chats fact an empty Brief stays the Brief', async () => {
  window.history.replaceState(null, '', '#/brief');
  const state = fresh();
  state.chats = undefined;
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  await screen.findByRole('heading', { name: 'Loop product: the brief' });
  expect(screen.queryByRole('heading', { name: 'What are we building?' })).toBeNull();
});
