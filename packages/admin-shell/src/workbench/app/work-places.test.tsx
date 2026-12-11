import type { ChangePlaces } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { StudioApp } from './StudioApp.tsx';
import { studioPost } from './studio-post.ts';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';

const revision = 'a'.repeat(64);
const places: ChangePlaces = {
  revision,
  grants: [
    {
      extension: 'notes',
      package: '@sample/notes',
      host: 'api.sign.example',
      reads: ['title', 'status'],
      approved: false,
    },
    {
      extension: 'review',
      package: '@sample/review',
      host: 'api.review.example',
      reads: [],
      approved: false,
    },
    {
      extension: 'hidden',
      package: '@sample/hidden',
      host: 'api.archived.example',
      reads: [],
      approved: true,
    },
  ],
};

function fixture(waiting = true) {
  const state = loopFacts();
  state.viewer = { name: 'Owner', role: 'owner', rights: ['approve:data'], own: true };
  const change = state.plan?.changes[0];
  if (!change) throw new Error('Missing change fixture');
  if (waiting) change.places = structuredClone(places);
  return { state, change };
}

it('shows one action for the change and refreshes away an approved card', async () => {
  const { state, change } = fixture();
  const api = loopApi(state);
  const post = vi.fn(async (_init?: RequestInit) => {
    for (const grant of change.places?.grants ?? []) grant.approved = true;
    return Response.json({ kind: 'places', signatures: [] });
  });
  const fetch = (path: string, init?: RequestInit) =>
    path === '/api/approve' ? post(init) : api.fetch(path, init);
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        every={100000}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  const waiting = within(await screen.findByRole('region', { name: 'Waiting on you' }));
  expect(waiting.getByText(/Places for/).textContent).toBe('Places for C-001 · Notes');
  expect(waiting.getAllByText(/sends people’s data to/).map((row) => row.textContent)).toEqual([
    'notes sends people’s data to api.sign.example.',
    'review sends people’s data to api.review.example.',
  ]);
  expect(waiting.getByText('@sample/notes')).toBeTruthy();
  expect(waiting.queryByText(/Unavailable from the installed manifest/)).toBeNull();
  expect(waiting.getByText('Extension reads:')).toBeTruthy();
  expect(waiting.getByText('title')).toBeTruthy();
  expect(waiting.getByText('status')).toBeTruthy();
  expect(waiting.getByText('Extension reads are unspecified')).toBeTruthy();
  expect(waiting.queryByText('api.archived.example')).toBeNull();
  const button = waiting.getByRole('button', { name: 'Approve places' });
  expect(waiting.getAllByRole('button')).toEqual([button]);
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull());
  expect(post).toHaveBeenCalledTimes(1);
  const init = post.mock.calls[0]?.[0];
  expect(JSON.parse(String(init?.body))).toEqual({ kind: 'places', change: 'C-001' });
  expect(new Headers(init?.headers).get('if-match')).toBe(`"${revision}"`);
});

it('localizes the disabled action and its reason for a viewer without the right', () => {
  const { state } = fixture();
  state.viewer = { name: 'Owner', role: 'owner', rights: ['approve:prototype'], own: true };
  const post = vi.fn();
  render(
    <LoopLocale locale="es">
      <StudioPages page="work" state={state} actions={studioActions(post)} />
    </LoopLocale>,
  );
  expect(screen.getByText(/Destinos de/).textContent).toBe('Destinos de C-001 · Notes');
  expect(screen.getAllByText(/envía datos personales a/)[0]?.textContent).toBe(
    'notes envía datos personales a api.sign.example.',
  );
  expect(screen.queryByText(/No disponible en el manifiesto instalado/)).toBeNull();
  expect(screen.getByText('Lecturas de la extensión:')).toBeTruthy();
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Aprobar destinos' });
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'Solo la persona que inició sesión y tiene permiso para aprobar destinos puede aprobarlos.',
  );
  fireEvent.click(button);
  expect(post).not.toHaveBeenCalled();
});

it('explains when the places rule excludes the viewer', () => {
  const { state, change } = fixture();
  change.places = { ...places, signerAllowed: false };
  render(
    <LoopLocale>
      <StudioPages page="work" state={state} actions={studioActions(vi.fn())} />
    </LoopLocale>,
  );
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Approve places' });
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'The places approval rule does not allow you to sign now.',
  );
});

it('renders old facts without places', () => {
  const { state } = fixture(false);
  render(
    <LoopLocale>
      <StudioPages page="work" state={state} actions={studioActions(vi.fn())} />
    </LoopLocale>,
  );
  expect(screen.getByRole('heading', { name: 'Work' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Approve places' })).toBeNull();
});

it('reports a failed background refresh after a post that does not wait for it', async () => {
  const trouble = vi.fn();
  const post = studioPost(
    vi.fn(async () => Response.json({ ok: true })),
    {},
    vi.fn(async () => {
      throw new Error('Offline');
    }),
    vi.fn(),
    trouble,
    'Offline',
    'no answer yet',
  );
  await expect(post('/api/chats', {}, undefined, false)).resolves.toEqual({ ok: true });
  await waitFor(() => expect(trouble).toHaveBeenCalledWith('offline'));
});
