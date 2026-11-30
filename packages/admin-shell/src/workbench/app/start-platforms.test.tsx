import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import { StudioRoot } from './mount.tsx';
import { StudioPages } from './pages.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';

function platforms() {
  const state = loopFacts();
  state.platforms = { ios: { on: false }, android: { on: true, id: 'org.notes.app' } };
  return state;
}

it('uses the domain typed in Release and offers a filled Turn on with a plain Cancel', () => {
  const state = platforms();
  const actions = studioActions(vi.fn());
  const view = (page: 'release' | 'setup') => (
    <LoopLocale>
      <StudioPages page={page} state={state} actions={actions} />
    </LoopLocale>
  );
  const { rerender } = render(view('release'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Address' }), {
    target: { value: 'notes.com' },
  });
  rerender(view('setup'));
  fireEvent.click(screen.getByRole('switch', { name: 'iOS builds' }));
  const sheet = within(screen.getByRole('dialog'));
  expect(sheet.getByRole('textbox', { name: 'Store ID' })).toHaveProperty(
    'value',
    'com.notes.loopproduct',
  );
  const turnOn = sheet.getByRole('button', { name: 'Turn on' });
  expect(turnOn.style.background).toBe('var(--brand-solid)');
  expect(turnOn.style.color).toBe('var(--brand-on-solid)');
  expect(sheet.getByRole('button', { name: 'Cancel' }).style.background).toBe('transparent');
});

it('sends exact run IDs, refreshes through the running result, and shows the refusal under its row', async () => {
  window.history.replaceState(null, '', '#/setup');
  const state = platforms();
  const api = loopApi(state);
  const enable = 'enable:ios:com.notes.app';
  const disable = 'disable:android';
  const refusal = 'The store ID cannot change after a store release.';
  const sent: string[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path !== '/api/run') return api.fetch(path, init);
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({ id: sent.length ? disable : enable });
    sent.push(body.id);
    state.runs[body.id] = { state: 'running' };
    return Response.json({ ok: true }, { status: 202 });
  });
  render(
    <StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} every={25} locale="en" />,
  );
  const ios = await screen.findByRole('switch', { name: 'iOS builds' });
  const android = screen.getByRole('switch', { name: 'Android builds' });
  expect(screen.getByRole('switch', { name: 'Web builds' })).toHaveProperty('disabled', true);
  fireEvent.click(ios);
  const field = screen.getByRole('textbox', { name: 'Store ID' });
  expect(field).toHaveProperty('value', '');
  expect(field.getAttribute('placeholder')).toBe('com.yourdomain.name');
  fireEvent.change(field, { target: { value: 'com.notes.app' } });
  fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
  await waitFor(() => expect(sent).toEqual([enable]));
  const before = api.fetch.mock.calls.length;
  await waitFor(() => expect(api.fetch.mock.calls.length).toBeGreaterThan(before));
  expect(ios).toHaveProperty('disabled', true);
  expect(ios.getAttribute('aria-checked')).toBe('false');
  state.runs[enable] = { state: 'failed', output: `${refusal}\n${refusal}` };
  expect((await screen.findByText(refusal)).closest('li')).toBe(ios.closest('li'));
  expect(android).toHaveProperty('disabled', false);

  fireEvent.click(android);
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  await waitFor(() => expect(sent).toEqual([enable, disable]));
  state.runs[disable] = { state: 'passed' };
  if (state.platforms) state.platforms.android.on = false;
  await waitFor(() => expect(android.getAttribute('aria-checked')).toBe('false'));
  expect(screen.queryByText(refusal)).toBeNull();
});

it('shows a rejected run request under the platform and leaves its switch available', async () => {
  window.history.replaceState(null, '', '#/setup');
  const api = loopApi(platforms());
  const refusal = 'The platform change is already running.';
  const fetch = vi.fn((path: string, init?: RequestInit) =>
    path === '/api/run'
      ? Promise.resolve(Response.json({ error: refusal }, { status: 409 }))
      : api.fetch(path, init),
  );
  render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} locale="en" />);
  const android = await screen.findByRole('switch', { name: 'Android builds' });
  fireEvent.click(android);
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  expect((await screen.findByText(refusal)).closest('li')).toBe(android.closest('li'));
  expect(android).toHaveProperty('disabled', false);
});

it.each([
  ['a body without an error sentence', () => Response.json({ message: 'boom' }, { status: 500 })],
  ['a body that is not JSON', () => new Response('<html>', { status: 502 })],
])('words a failed run request with %s as a failure, never as success', async (_name, answer) => {
  window.history.replaceState(null, '', '#/setup');
  const api = loopApi(platforms());
  const fetch = vi.fn((path: string, init?: RequestInit) =>
    path === '/api/run' ? Promise.resolve(answer()) : api.fetch(path, init),
  );
  render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} locale="en" />);
  const android = await screen.findByRole('switch', { name: 'Android builds' });
  fireEvent.click(android);
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  const text = await screen.findByText('The platform change could not be completed.');
  expect(text.closest('li')).toBe(android.closest('li'));
  expect(android).toHaveProperty('disabled', false);
});

it('keeps phone switches read-only for a viewer without build rights', async () => {
  window.history.replaceState(null, '', '#/setup');
  const state = platforms();
  state.viewer = { name: 'Reader', role: 'viewer', rights: ['read:runs'], own: false };
  const api = loopApi(state);
  render(<StudioRoot token="local" fetch={api.fetch as typeof globalThis.fetch} locale="en" />);
  expect(await screen.findByRole('switch', { name: 'iOS builds' })).toHaveProperty(
    'disabled',
    true,
  );
  expect(screen.getByRole('switch', { name: 'Android builds' })).toHaveProperty('disabled', true);
});
