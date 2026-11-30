import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { type SaveResult, type StudioActions, studioActions } from './actions.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

function fixture(results: SaveResult[], locale = 'en') {
  const post = vi.fn(async () => results.shift());
  const actions = studioActions(post);
  actions.run = vi.fn();
  actions.snapshot = async () => ({
    status: 'passed',
    recordable: true,
    source: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false },
    proof: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false },
  });
  const rendered = render(
    <LoopLocale locale={locale}>
      <ServedPrototype state={loopFacts()} actions={actions} />
    </LoopLocale>,
  );
  const click = async () => {
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: locale === 'es' ? 'Registrar versión' : 'Record version',
        }),
      ).toHaveProperty('disabled', false),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: locale === 'es' ? 'Registrar versión' : 'Record version',
      }),
    );
  };
  return { ...rendered, post, actions, click };
}

describe('Record version checks the reviewed file set first', () => {
  it.each(['en', 'es'])(
    'shows the preview, confirms its fingerprint and only then records (%s)',
    async (locale) => {
      const f = fixture(
        [
          {
            ok: false,
            preview: [],
            candidates: ['prototype/home.tsx', 'scratch/notes.md'],
            fingerprint: 'initial',
          },
          {
            ok: false,
            preview: ['prototype/home.tsx'],
            candidates: ['prototype/home.tsx', 'scratch/notes.md'],
            fingerprint: 'first',
          },
          {
            ok: true,
            commit: 'a'.repeat(40),
            files: ['prototype/home.tsx'],
            other: ['scratch/notes.md'],
          },
        ],
        locale,
      );
      await f.click();
      const checkbox = await screen.findByRole('checkbox', { name: 'prototype/home.tsx' });
      expect(checkbox).toHaveProperty('checked', false);
      fireEvent.click(checkbox);
      fireEvent.click(
        screen.getByRole('button', {
          name:
            locale === 'es' ? 'He revisado este conjunto de archivos' : 'I reviewed this file set',
        }),
      );
      const confirm = await screen.findByRole('button', {
        name: locale === 'es' ? 'Guardar este conjunto revisado' : 'Save this reviewed set',
      });
      expect(f.actions.run).not.toHaveBeenCalled();
      expect(f.post).toHaveBeenLastCalledWith('/api/save', {
        step: 'prototype',
        change: 'C-001',
        files: ['prototype/home.tsx'],
      });
      fireEvent.click(confirm);
      await waitFor(() => expect(f.actions.run).toHaveBeenCalledExactlyOnceWith('version:C-001'));
      expect(f.post).toHaveBeenLastCalledWith('/api/save', {
        step: 'prototype',
        change: 'C-001',
        fingerprint: 'first',
        files: ['prototype/home.tsx'],
      });
      expect(
        await screen.findByText(
          locale === 'es'
            ? 'No se guardó 1 archivo modificado más'
            : "1 other changed file wasn't saved",
        ),
      ).toBeTruthy();
      expect(screen.getByText('scratch/notes.md', { selector: 'li' })).toBeTruthy();
      f.unmount();
    },
  );

  it('requires confirmation again when the server replaces the source fingerprint', async () => {
    const f = fixture([
      { ok: false, preview: ['view.ts'], fingerprint: 'first' },
      { ok: false, preview: ['view.ts'], fingerprint: 'first' },
      { ok: false, preview: ['view.ts'], fingerprint: 'second' },
      { ok: false, preview: ['view.ts'], fingerprint: 'second' },
      { ok: true, files: ['view.ts'] },
    ]);
    await f.click();
    fireEvent.click(await screen.findByRole('button', { name: 'I reviewed this file set' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save this reviewed set' }));
    await screen.findByText('The source changed. Review this new set.');
    expect(f.actions.run).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save this reviewed set' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'I reviewed this file set' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save this reviewed set' }));
    await waitFor(() => expect(f.actions.run).toHaveBeenCalledOnce());
    expect(f.post).toHaveBeenLastCalledWith('/api/save', {
      step: 'prototype',
      change: 'C-001',
      fingerprint: 'second',
      files: ['view.ts'],
    });
    f.unmount();
  });

  it('shows a save refusal and never runs version', async () => {
    const f = fixture([{ ok: false, detail: 'Wait for the loop chat to finish.' }]);
    await f.click();
    await screen.findByText('Wait for the loop chat to finish.');
    expect(f.actions.run).not.toHaveBeenCalled();
    f.unmount();
  });

  it('keeps the committed-file recovery warning visible and waits before recording', async () => {
    const detail =
      'Saved: "prototype/home.tsx". Commit abc exists, but refreshing the index failed. Run git reset HEAD -- "prototype/home.tsx".';
    const f = fixture([{ ok: false, commit: 'abc', files: ['prototype/home.tsx'], detail }]);
    await f.click();
    await screen.findByText(detail);
    expect(f.actions.run).not.toHaveBeenCalled();
    f.unmount();
  });

  it.each(['en', 'es'])('uses the plural for multiple unsaved files in %s', async (locale) => {
    const f = fixture([{ ok: true, files: ['prototype.ts'], other: ['a.ts', 'b.ts'] }], locale);
    await f.click();
    await screen.findByText(
      locale === 'es'
        ? /No se guardaron otros 2 archivos modificados/
        : /2 other changed files weren't saved/,
    );
    f.unmount();
  });

  it('waits for a successful save even when there is no commit', async () => {
    let saved: (value: unknown) => void = () => {};
    const post = vi.fn(
      () =>
        new Promise((resolve) => {
          saved = resolve;
        }),
    );
    const actions = studioActions(post);
    actions.run = vi.fn();
    actions.snapshot = async () => ({
      status: 'passed',
      recordable: true,
      source: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false },
      proof: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false },
    });
    const f = render(
      <LoopLocale>
        <ServedPrototype state={loopFacts()} actions={actions} />
      </LoopLocale>,
    );
    const button = await screen.findByRole('button', { name: 'Record version' });
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(actions.run).not.toHaveBeenCalled();
    saved({ ok: true, files: [] });
    await waitFor(() => expect(actions.run).toHaveBeenCalledExactlyOnceWith('version:C-001'));
    f.unmount();
  });

  it('does not treat an unavailable or malformed save response as success', async () => {
    const f = fixture([]);
    await f.click();
    await screen.findByText('The file list could not be read. Load it again before reviewing.');
    expect(f.actions.run).not.toHaveBeenCalled();
    f.unmount();
  });
});

it('offers the real snapshot door after stale version proof is refused', async () => {
  const state = loopFacts();
  state.runs['version:C-001'] = {
    state: 'failed',
    output: 'The snapshot is stale: source changed.',
    summary: { key: 'refused' },
  };
  const actions = studioActions(vi.fn());
  actions.run = vi.fn();
  const source = { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false };
  const snapshot = vi.fn<NonNullable<StudioActions['snapshot']>>(async (request) => ({
    status: request.action === 'start' ? 'running' : 'idle',
    source,
  }));
  actions.snapshot = snapshot;
  render(
    <LoopLocale>
      <ServedPrototype state={state} actions={actions} />
    </LoopLocale>,
  );
  expect(
    await screen.findByText(
      'The version was not recorded. Take a new snapshot of the saved source before retrying.',
    ),
  ).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Take snapshot' })).toHaveProperty('disabled', false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Go to snapshot' }));
  await waitFor(() =>
    expect(actions.snapshot).toHaveBeenCalledWith({ action: 'start', change: 'C-001', source }),
  );
  expect(snapshot.mock.calls.filter(([request]) => request.action === 'start')).toHaveLength(1);
  expect(actions.run).not.toHaveBeenCalledWith('snapshot');
  expect(actions.run).not.toHaveBeenCalledWith('version:C-001');
});

it.each([
  'Permission denied.',
  'Permission denied: snapshot is stale.',
  '{"error":"Permission denied."}',
])('does not offer snapshot for permission refusal: %s', (output) => {
  const state = loopFacts();
  state.runs['version:C-001'] = { state: 'failed', output, summary: { key: 'refused' } };
  const actions = studioActions(vi.fn());
  actions.run = vi.fn();
  render(
    <LoopLocale>
      <ServedPrototype state={state} actions={actions} />
    </LoopLocale>,
  );
  expect(screen.queryByRole('button', { name: 'Go to snapshot' })).toBeNull();
  expect(actions.run).not.toHaveBeenCalled();
});
