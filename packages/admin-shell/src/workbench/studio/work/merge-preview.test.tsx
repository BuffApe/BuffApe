import type { MergePreview } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { mergePreviewRead } from '../../app/merge-preview.ts';
import { StudioPages } from '../../app/pages.tsx';
import { StudioApp } from '../../app/StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from '../../app/test/loop-fixture.tsx';

const path = '/api/merge/preview/C-001';
const fixture: MergePreview = {
  change: 'C-001',
  filesChanged: 1_024,
  behind: 1,
  merge: 'clean',
  held: true,
  busy: true,
  checks: {
    before: { commands: ['pnpm test'], more: 2 },
    after: { commands: ['ape prototype snapshot'], more: 0 },
  },
};

it('merges from the card in one click, keeps the preview in detail and saves both switch positions', async () => {
  const state = loopFacts();
  if (!state.work) throw new Error('Missing work fixture');
  const work = state.work;
  work.autopilotMergeHeld = true;
  if (work.worktrees[0]) work.worktrees[0].behind = 1;
  state.effectiveLevel = state.committedLevel = 'auto';
  state.viewer = { name: 'Owner', role: 'owner', own: true, rights: 'all' };
  const api = loopApi(state);
  const confirm = Promise.withResolvers<Response>();
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === path) return Response.json({ ...fixture, held: work.autopilotMergeHeld });
    if (url === '/api/merge/hold') {
      work.autopilotMergeHeld = JSON.parse(String(init?.body)).held;
      return Response.json({ held: work.autopilotMergeHeld });
    }
    if (url === '/api/merge') return confirm.promise;
    return api.fetch(url, init);
  });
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
  const toggle = await screen.findByRole('switch', { name: 'Hold Autopilot merges' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
  expect(
    fetch.mock.calls.filter(([url]) => url === '/api/merge/hold').map(([, init]) => init?.body),
  ).toEqual([JSON.stringify({ held: false }), JSON.stringify({ held: true })]);
  const row = screen.getByRole('article', { name: 'C-001 Notes' });
  expect(within(row).getByText('Main has 1 newer change than this change’s checks.')).toBeTruthy();
  fireEvent.click(within(row).getByRole('button', { name: 'Merge' }));
  expect(fetch.mock.calls.filter(([url]) => url === '/api/merge')).toMatchObject([
    ['/api/merge', { method: 'POST', body: JSON.stringify({ change: 'C-001' }) }],
  ]);
  expect(screen.queryByText('Merge preview')).toBeNull();
  await act(async () => confirm.resolve(Response.json({ ok: true })));
  fireEvent.click(within(row).getByRole('button', { name: 'Choose C-001 Notes' }));
  await screen.findByText('1,024 changed files');
  expect(fetch).toHaveBeenCalledWith(
    path,
    expect.objectContaining({
      headers: expect.objectContaining({ 'x-ape-token': 'test' }),
      signal: expect.any(AbortSignal),
    }),
  );
  for (const text of [
    'Merge preview',
    '1,024 changed files',
    '1 commit behind main',
    'Git found no conflicts.',
    'A merge is running or waiting for the host.',
    'Autopilot merges are held by a person.',
    'pnpm test',
    'ape prototype snapshot',
    'and 2 more checks',
  ])
    expect(screen.getByText(text)).toBeTruthy();
  expect(fetch.mock.calls.filter(([url]) => url === '/api/merge')).toHaveLength(1);
});

it('shows conflicts and hold status to a Spanish Work viewer with no write controls', async () => {
  const state = loopFacts();
  if (!state.work) throw new Error('Missing work fixture');
  state.work.autopilotMergeHeld = true;
  state.effectiveLevel = 'auto';
  state.viewer = { name: 'Viewer', role: 'reviewer', rights: ['read:runs'] };
  const read = vi.fn(
    async (): Promise<MergePreview> => ({ ...fixture, merge: 'conflict', checks: null }),
  );
  const post = vi.fn();
  render(
    <LoopLocale locale="es">
      <StudioPages
        state={state}
        page="work"
        actions={studioActions(post, undefined, undefined, read)}
      />
    </LoopLocale>,
  );
  const toggle = screen.getByRole('switch', { name: 'Pausar las integraciones de Autopilot' });
  expect((toggle as HTMLButtonElement).disabled).toBe(true);
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Elegir C-001 Notes' }));
  expect(screen.getByText('Leyendo la vista previa de la integración…')).toBeTruthy();
  expect(await screen.findByText('Git encontró conflictos.')).toBeTruthy();
  expect(screen.getByText('Las comprobaciones declaradas no están disponibles.')).toBeTruthy();
  expect(screen.getByText('Una persona ha pausado las integraciones de Autopilot.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Integrar cambio' })).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it('clears a closed preview and rejects a mismatched, invalid or failed response', async () => {
  const state = loopFacts();
  if (!state.work) throw new Error('Missing work fixture');
  state.work.autopilotMergeHeld = false;
  const calls = vi.fn<(input: unknown, init?: RequestInit) => Promise<Response>>();
  const read = mergePreviewRead(calls, {});
  const signal = new AbortController().signal;
  calls.mockResolvedValueOnce(Response.json({ ...fixture, change: 'C-002' }));
  await expect(read('C-001', signal)).resolves.toBeUndefined();
  calls.mockRejectedValueOnce(new Error('offline'));
  await expect(read('C-001', signal)).resolves.toBeUndefined();
  calls.mockResolvedValueOnce(Response.json({ ...fixture, behind: -1 }));
  await expect(read('C-001', signal)).resolves.toBeUndefined();
  calls.mockResolvedValueOnce(Response.json({}, { status: 409 }));
  const post = vi.fn();
  render(
    <LoopLocale>
      <StudioPages
        state={state}
        page="work"
        actions={studioActions(post, undefined, undefined, read)}
      />
    </LoopLocale>,
  );
  const row = screen.getByRole('article', { name: 'C-001 Notes' });
  fireEvent.click(within(row).getByRole('button', { name: 'Choose C-001 Notes' }));
  expect(await screen.findByText('The merge preview is unavailable.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Merge change' }) as HTMLButtonElement).disabled).toBe(
    false,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(screen.queryByText('Merge preview')).toBeNull();
  expect(calls.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true);
  expect(post).not.toHaveBeenCalled();
});

it('shows the stored hold switch only at the effective Autopilot level', () => {
  const state = loopFacts();
  if (!state.work) throw new Error('Missing work fixture');
  state.work.autopilotMergeHeld = true;
  state.viewer = { name: 'Owner', role: 'owner', own: true, rights: 'all' };
  const post = vi.fn();
  const draw = (level: 'guide' | 'auto') => (
    <LoopLocale>
      <StudioPages
        page="work"
        state={{ ...state, effectiveLevel: level }}
        actions={studioActions(post)}
      />
    </LoopLocale>
  );
  const { rerender } = render(draw('guide'));
  expect(screen.queryByRole('switch', { name: 'Hold Autopilot merges' })).toBeNull();
  rerender(draw('auto'));
  expect(
    screen.getByRole('switch', { name: 'Hold Autopilot merges' }).getAttribute('aria-checked'),
  ).toBe('true');
  expect(post).not.toHaveBeenCalled();
});

it('refreshes only changed preview facts and disables the detail merge while they are stale', async () => {
  const state = loopFacts();
  const work = state.work;
  const tree = work?.worktrees[0];
  if (!work || !tree) throw new Error('Missing work fixture');
  tree.behind = 2;
  tree.revision = 'first';
  work.autopilotMergeHeld = false;
  work.merges = [
    {
      change: 'C-002',
      head: 'other',
      kind: 'waiting',
      at: '2026-11-21T10:00:00Z',
      detail: 'Waiting',
    },
  ];
  const pending = Promise.withResolvers<MergePreview>();
  const read = vi.fn().mockResolvedValueOnce(fixture).mockReturnValueOnce(pending.promise);
  const post = vi.fn().mockResolvedValue({ ok: true });
  const actions = studioActions(post, undefined, undefined, read);
  const draw = (next: typeof work) => (
    <LoopLocale locale="es">
      <StudioPages page="work" state={{ ...state, work: next }} actions={actions} />
    </LoopLocale>
  );
  const { rerender } = render(draw(work));
  expect(
    screen.getByText('Main tiene 2 cambios posteriores a las comprobaciones de este cambio.'),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Elegir C-001 Notes' }));
  const button = (await screen.findByRole('button', {
    name: 'Integrar cambio',
  })) as HTMLButtonElement;
  rerender(draw({ ...work, worktrees: [{ ...tree }] }));
  expect(read).toHaveBeenCalledTimes(1);
  rerender(draw({ ...work, worktrees: [{ ...tree, revision: 'second' }] }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Esta vista previa está desactualizada. Actualizándola…')).toBeTruthy();
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(post).not.toHaveBeenCalled();
  await act(async () => pending.resolve({ ...fixture, filesChanged: 2, limited: true }));
  expect(
    screen.getByText('Algunos detalles son demasiado grandes para la vista previa.'),
  ).toBeTruthy();
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  await waitFor(() =>
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/merge', { change: 'C-001' }),
  );
});

it("offers a build viewer Withdraw on Autopilot's wait for the host, and posts it", async () => {
  const state = loopFacts();
  const work = state.work;
  if (!work) throw new Error('Missing work fixture');
  work.autopilotMergeHeld = false;
  state.viewer = { name: 'Owner', role: 'owner', own: true, rights: 'all' };
  const waiting = {
    change: 'C-001',
    head: 'a'.repeat(40),
    kind: 'waiting' as const,
    automatic: true as const,
    at: '2026-12-04T10:00:00.000Z',
    detail: 'Waiting for the host to merge. Asked today, 3 hours ago.',
  };
  const read = vi.fn().mockResolvedValue(fixture);
  const post = vi.fn().mockResolvedValue({ ok: true });
  const actions = studioActions(post, undefined, undefined, read);
  const draw = (next: typeof work) => (
    <LoopLocale>
      <StudioPages page="work" state={{ ...state, work: next }} actions={actions} />
    </LoopLocale>
  );
  const { rerender } = render(draw({ ...work, merges: [waiting] }));
  fireEvent.click(screen.getByRole('button', { name: 'Choose C-001 Notes' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw merge request' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/api/merge/withdraw', { change: 'C-001' }),
  );
  rerender(draw({ ...work, merges: [] }));
  expect(screen.queryByRole('button', { name: 'Withdraw merge request' })).toBeNull();
  rerender(draw({ ...work, merges: [{ ...waiting, kind: 'merged' }] }));
  expect(screen.queryByRole('button', { name: 'Withdraw merge request' })).toBeNull();
  // A person's own merge request is theirs: no Withdraw.
  const { automatic: _, ...own } = waiting;
  rerender(draw({ ...work, merges: [own] }));
  expect(screen.queryByRole('button', { name: 'Withdraw merge request' })).toBeNull();
});
