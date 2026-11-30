import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { type SaveResult, studioActions } from './actions.ts';
import type { SnapshotReply } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { studioPost } from './studio-post.ts';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const source = { change: 'C-001', checkout: 'sample/notes', commit: 'a'.repeat(40), dirty: false };
function mount(
  locale: string,
  initial: SnapshotReply = { status: 'idle', source },
  saves: SaveResult[] = [],
) {
  let reply = initial;
  let recorded = false;
  let branch: string | undefined;
  const post = vi.fn(async (path: string, request: unknown) => {
    if (path === '/api/prototype/snapshot') {
      const { action } = request as { action: string };
      if (action === 'start') reply = { ...reply, status: 'running' };
      if (action === 'stop') reply = { ...reply, status: 'stopped', proof: undefined };
      return reply;
    }
    return saves.shift() ?? { ok: true, files: [] };
  });
  const actions = studioActions(post);
  const view = () => {
    const state = loopFacts();
    if (branch) state.product.branch = branch;
    if (recorded) {
      state.runs['version:C-001'] = { state: 'passed' };
      const record = state.versions?.[0];
      const last = record?.versions.at(-1);
      if (record && last) record.versions.push({ ...last, version: last.version + 1 });
    }
    return (
      <LoopLocale locale={locale}>
        <ServedPrototype state={state} actions={actions} every={25} />
      </LoopLocale>
    );
  };
  const rendered = render(view());
  return {
    ...rendered,
    actions,
    post,
    server: (next: SnapshotReply) => {
      reply = next;
    },
    complete: () => {
      recorded = true;
      rendered.rerender(view());
    },
    poll: (next: SnapshotReply, nextBranch?: string) => {
      reply = next;
      branch = nextBranch;
      rendered.rerender(view());
    },
  };
}

describe.each(['en', 'es'])('%s served manual snapshot', (locale) => {
  const take = locale === 'es' ? 'Tomar instantánea' : 'Take snapshot';
  const stop = locale === 'es' ? 'Detener instantánea' : 'Stop snapshot';
  const retry = locale === 'es' ? 'Reintentar instantánea' : 'Retry snapshot';
  const record = locale === 'es' ? 'Registrar versión' : 'Record version';
  it.each([
    [37, 151],
    [1, 1],
  ])(
    'shows progress (%i of %i) and the completed result before the separate save instruction',
    async (done, total) => {
      const f = mount(locale, { status: 'running', source });
      await screen.findByText(locale === 'es' ? 'Tomando la instantánea…' : 'Taking the snapshot…');
      f.server({ status: 'running', source, progress: { done, total } });
      await screen.findByText(
        locale === 'es'
          ? `Tomando la instantánea: ${done} de ${total} ${total === 1 ? 'escena' : 'escenas'}`
          : `Taking the snapshot: ${done} of ${total} ${total === 1 ? 'scene' : 'scenes'}`,
      );
      f.server({
        status: 'passed',
        source,
        proof: source,
        recordable: false,
        result: { scenes: total },
      });
      const result = await screen.findByText(
        locale === 'es'
          ? `Pasó: ${total} ${total === 1 ? 'escena' : 'escenas'}, sin problemas`
          : `Passed: ${total} ${total === 1 ? 'scene' : 'scenes'}, no problems`,
      );
      const next = screen.getByText(
        locale === 'es' ? /Guarda los archivos de la instantánea/ : /Save the snapshot files/,
      );
      expect(result.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
      f.unmount();
    },
  );
  it.each(['stopped', 'failed', 'running'] as const)(
    'does not show a previous passing result while %s',
    async (status) => {
      const f = mount(locale, { status: 'passed', source, result: { scenes: 151 } });
      await screen.findByText(
        locale === 'es' ? 'Pasó: 151 escenas, sin problemas' : 'Passed: 151 scenes, no problems',
      );
      f.server({ status, source, result: { scenes: 151 } });
      await screen.findByRole('button', { name: status === 'running' ? stop : retry });
      expect(screen.queryByText(/Passed:|Pasó:/)).toBeNull();
      expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
      f.unmount();
    },
  );
  it('keeps Save available until the reviewed snapshot files are committed, then enables Record', async () => {
    const path = 'prototype/snapshots/aaaaaaa/report.json';
    const f = mount(locale, { status: 'passed', source, proof: source, recordable: false }, [
      { ok: false, candidates: [path], preview: [], fingerprint: 'initial' },
      { ok: false, preview: [path], fingerprint: 'reviewed' },
      { ok: true, files: [path], commit: 'b'.repeat(40) },
    ]);
    const save = locale === 'es' ? 'Guardar este paso' : 'Save this step';
    await screen.findByText(
      locale === 'es' ? /Guarda los archivos de la instantánea/ : /Save the snapshot files/,
    );
    expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: save })).toHaveProperty('disabled', false);
    expect(
      screen.getByText(
        locale === 'es'
          ? /El registro usa los archivos guardados de la instantánea\./
          : /Recording uses the saved snapshot files\./,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: save }));
    fireEvent.click(await screen.findByRole('checkbox', { name: path }));
    fireEvent.click(
      screen.getByRole('button', {
        name:
          locale === 'es' ? 'He revisado este conjunto de archivos' : 'I reviewed this file set',
      }),
    );
    f.server({
      status: 'passed',
      source: { ...source, commit: 'b'.repeat(40) },
      proof: source,
      recordable: true,
    });
    fireEvent.click(
      await screen.findByRole('button', {
        name: locale === 'es' ? 'Guardar este conjunto revisado' : 'Save this reviewed set',
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', false),
    );
    expect(f.post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: record }));
    await waitFor(() => expect(f.post).toHaveBeenCalledWith('/api/run', { id: 'version:C-001' }));
    f.unmount();
  });
  it('one click starts one run and stopping cannot unlock Record', async () => {
    const f = mount(locale);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', false),
    );
    const button = screen.getByRole('button', { name: take });
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByRole('button', { name: stop });
    expect(
      f.post.mock.calls.filter(([, body]) => (body as { action?: string }).action === 'start'),
    ).toEqual([['/api/prototype/snapshot', { action: 'start', change: 'C-001', source }]]);
    expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: stop }));
    await screen.findByRole('button', { name: retry });
    expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
    f.unmount();
  });
  it.each([
    ['clean', false, false],
    ['unsaved', true, false],
    ['clean, in this studio’s folder,', false, true],
  ])(
    'gives a %s change in its own checkout its own snapshot, Save and the record step',
    async (_n, dirty, here) => {
      const f = mount(locale, {
        status: dirty ? 'idle' : 'passed',
        source: { ...source, dirty },
        proof: dirty ? undefined : source,
        linked: true,
        ...(here ? { here: true } : {}),
      });
      const es = locale === 'es';
      const words = (
        await screen.findByText(
          /pnpm ape prototype version C-001 --why|pnpm ape prototype version C-001 --why/,
        )
      ).textContent;
      // The snapshot is taken there with its own servers; only the version is recorded in a terminal.
      expect(words).toContain(
        es
          ? 'Tomar instantánea la dibuja allí con sus propios servidores, y Guardar conserva los archivos de su instantánea en la rama del cambio.'
          : 'Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch.',
      );
      expect(words).not.toMatch(/\.env|port block|bloque de puertos|pnpm ape dev/);
      expect(words).not.toContain('pnpm ape prototype snapshot');
      if (here) {
        expect(words).toContain(es ? 'en esta carpeta' : 'in this folder');
        expect(words).not.toContain('sample/notes');
      } else {
        expect(words).toContain(es ? 'en esa carpeta' : 'in that folder');
        expect(words).toContain(
          es
            ? 'C-001 está en la copia de trabajo sample/notes'
            : 'C-001 is checked out in sample/notes',
        );
      }
      expect(words).not.toContain('ape ui');
      const save = es ? 'Guardar este paso' : 'Save this step';
      // Take waits for a clean checkout; Save is offered once a full run passed; Record is never here.
      expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', dirty);
      expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
      if (dirty) expect(screen.queryByRole('button', { name: save })).toBeNull();
      else expect(screen.getByRole('button', { name: save })).toHaveProperty('disabled', false);
      fireEvent.click(screen.getByRole('button', { name: record }));
      await act(async () => {});
      const sent = () =>
        f.post.mock.calls.filter(
          ([path, body]) =>
            !(
              path === '/api/prototype/snapshot' && (body as { action?: string }).action === 'read'
            ),
        );
      expect(sent()).toEqual([]);
      if (!dirty) {
        fireEvent.click(screen.getByRole('button', { name: take }));
        await act(async () => {});
        expect(sent()).toEqual([
          [
            '/api/prototype/snapshot',
            { action: 'start', change: 'C-001', source: { ...source, dirty } },
          ],
        ]);
      }
      f.unmount();
    },
  );
  it('sends Save for a change in its own checkout, with its change, once a full run passed', async () => {
    const f = mount(locale, { status: 'passed', source, proof: source, linked: true }, [
      {
        ok: false,
        preview: ['prototype/snapshots/aaaaaaa/report.json'],
        fingerprint: 'f'.repeat(64),
      },
    ]);
    const save = locale === 'es' ? 'Guardar este paso' : 'Save this step';
    fireEvent.click(await screen.findByRole('button', { name: save }));
    await waitFor(() =>
      expect(f.post).toHaveBeenCalledWith('/api/save', { step: 'prototype', change: 'C-001' }),
    );
    f.unmount();
  });
  it.each([false, true])(
    'says a change in the coding checkout is built from main’s approval (here: %s)',
    async (here) => {
      const f = mount(locale, {
        status: 'idle',
        source: { ...source, dirty: true },
        linked: true,
        coding: true,
        ...(here ? { here: true } : {}),
      });
      const es = locale === 'es';
      const words = (
        await screen.findByText(es ? /Su prototipo aprobado está en main/ : /approved prototype/)
      ).textContent;
      expect(words).toBe(
        `${
          here
            ? es
              ? 'Este estudio está abierto en la copia de trabajo donde se está construyendo C-001'
              : 'This studio is open in the checkout where C-001 is being built'
            : es
              ? 'C-001 se está construyendo en su propia copia de trabajo'
              : 'C-001 is being built in its own checkout'
        }${
          es
            ? '. Su prototipo aprobado está en main, así que no hay nada que registrar desde esa copia de trabajo. Tomar instantánea la dibuja allí con sus propios servidores, y Guardar conserva los archivos de su instantánea en la rama del cambio.'
            : '. Its approved prototype is on main, so there is nothing to record from that checkout. Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch.'
        }`,
      );
      const save = es ? 'Guardar este paso' : 'Save this step';
      // A dirty checkout is not taken; Record never applies; Save waits for a passing run.
      for (const name of [take, record])
        expect(screen.getByRole('button', { name })).toHaveProperty('disabled', true);
      expect(screen.queryByRole('button', { name: save })).toBeNull();
      f.unmount();
    },
  );
  it('lists only the structured problems of a failed snapshot, singular and plural', async () => {
    const problems = [{ path: 'prototype/scenes.ts', line: 12, message: 'notes-empty: contrast' }];
    const f = mount(locale, {
      source,
      status: 'failed',
      problems,
      problemCount: 1,
      output: 'private raw stderr',
    });
    await screen.findByText(
      locale === 'es' ? '1 problema necesita atención.' : '1 problem needs attention.',
    );
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'prototype/scenes.ts:12  notes-empty: contrast',
    ]);
    f.poll({
      source,
      status: 'failed',
      problems: [
        ...problems,
        { path: 'prototype/scenes.ts', line: 18, message: 'notes-long: overflow' },
      ],
      problemCount: 2,
    });
    await screen.findByText(
      locale === 'es' ? '2 problemas necesitan atención.' : '2 problems need attention.',
    );
    f.unmount();
  });
  it('explains prerequisites, lists failed scenes and offers retry without recording', async () => {
    const f = mount(locale, { source, status: 'serversNeeded' });
    await screen.findByText(
      locale === 'es' ? /Se necesitan los servidores/ : /The development servers are needed/,
    );
    expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
    f.poll({
      source,
      status: 'failed',
      problems: [
        { path: 'prototype/scenes.ts', line: 12, message: 'notes-empty: contrast' },
        { path: 'prototype/scenes.ts', line: 18, message: 'notes-long: overflow' },
      ],
      problemCount: 2,
    });
    await screen.findByText(/prototype\/scenes.ts:12\s+notes-empty: contrast/);
    expect(screen.getByText(/prototype\/scenes.ts:18\s+notes-long: overflow/).tagName).toBe('LI');
    expect(screen.getByRole('button', { name: retry })).toHaveProperty('disabled', false);
    expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
    f.unmount();
  });
  it('requires matching proof, rechecks before recording and saves source independently', async () => {
    const f = mount(locale, { source: { ...source, dirty: true }, status: 'idle' }, [
      { ok: false, preview: [], candidates: ['source.ts'], fingerprint: 'initial' },
      { ok: false, preview: ['source.ts'], fingerprint: 'reviewed' },
      { ok: true, files: ['source.ts'] },
    ]);
    const save = locale === 'es' ? 'Guardar este paso' : 'Save this step';
    await screen.findAllByText(
      locale === 'es' ? /Hay cambios sin guardar/ : /You have unsaved changes/,
    );
    expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: save }));
    await waitFor(() =>
      expect(f.post).toHaveBeenCalledWith('/api/save', { step: 'prototype', change: 'C-001' }),
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: 'source.ts' }));
    fireEvent.click(
      screen.getByRole('button', {
        name:
          locale === 'es' ? 'He revisado este conjunto de archivos' : 'I reviewed this file set',
      }),
    );
    expect(f.post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
    fireEvent.click(
      await screen.findByRole('button', {
        name: locale === 'es' ? 'Guardar este conjunto revisado' : 'Save this reviewed set',
      }),
    );
    await waitFor(() =>
      expect(f.post).toHaveBeenCalledWith('/api/save', {
        step: 'prototype',
        change: 'C-001',
        fingerprint: 'reviewed',
        files: ['source.ts'],
      }),
    );
    await screen.findByText(locale === 'es' ? 'Guardado completo' : 'Save complete');
    expect(f.post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
    for (const proof of [
      undefined,
      { ...source, commit: 'b'.repeat(40) },
      { ...source, checkout: 'other' },
    ]) {
      f.poll({ source, proof, status: 'passed' });
      await act(async () => {});
      expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', true);
    }
    f.poll({ source, proof: source, recordable: true, status: 'passed' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: record })).toHaveProperty('disabled', false),
    );
    fireEvent.click(screen.getByRole('button', { name: record }));
    await waitFor(() => expect(f.post).toHaveBeenCalledWith('/api/run', { id: 'version:C-001' }));
    // FU36 fix 13: at Autopilot the agent may approve the look, so the panel names no approver.
    expect(
      screen.getByText(
        locale === 'es'
          ? 'Registrar la prueba no aprueba el diseño.'
          : 'Recording proof does not approve the look.',
      ),
    ).toBeTruthy();
    f.unmount();
  });
});

it('snapshot polling does not recursively refresh studio state', async () => {
  const refresh = vi.fn();
  const fetch = vi.fn(async () =>
    Response.json({ source, status: 'idle' }),
  ) as unknown as typeof globalThis.fetch;
  const post = studioPost(fetch, {}, refresh, vi.fn(), vi.fn(), 'offline');
  await post('/api/prototype/snapshot', { action: 'read' });
  expect(refresh).not.toHaveBeenCalled();
});

it('rechecks snapshot proof after saving the reviewed set before writing a version', async () => {
  const f = mount('en', { status: 'passed', source, proof: source, recordable: true }, [
    { ok: false, preview: [], candidates: ['source.ts'], fingerprint: 'initial' },
    { ok: false, preview: ['source.ts'], fingerprint: 'reviewed' },
    { ok: true, files: ['source.ts'] },
  ]);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Record version' })).toHaveProperty(
      'disabled',
      false,
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'source.ts' }));
  fireEvent.click(screen.getByRole('button', { name: 'I reviewed this file set' }));
  const confirm = await screen.findByRole('button', { name: 'Save this reviewed set' });
  f.server({ status: 'idle', source: { ...source, commit: 'b'.repeat(40) } });
  fireEvent.click(confirm);
  await screen.findByText('Save complete');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Record version' })).toHaveProperty('disabled', true),
  );
  expect(f.post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
  expect(screen.queryByRole('button', { name: 'Go to snapshot' })).toBeNull();
  f.unmount();
});

it('rechecks unseen edits and marks a recorded version as waiting for approval', async () => {
  const f = mount('en', { source, proof: source, recordable: true, status: 'passed' });
  const record = () => screen.getByRole('button', { name: 'Record version' });
  await waitFor(() => expect(record()).toHaveProperty('disabled', false));
  f.server({ source: { ...source, dirty: true }, status: 'idle' });
  fireEvent.click(record());
  await waitFor(() => expect(record()).toHaveProperty('disabled', true));
  expect(f.post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
  f.poll({ source, proof: source, recordable: true, status: 'passed' });
  await waitFor(() => expect(record()).toHaveProperty('disabled', false));
  fireEvent.click(record());
  await waitFor(() => expect(f.post).toHaveBeenCalledWith('/api/run', { id: 'version:C-001' }));
  f.complete();
  await screen.findByText(
    'Version recorded with this snapshot. It is ready for review; approval is still waiting.',
  );
  expect(record()).toHaveProperty('disabled', true);
  f.unmount();
});

it('ignores a late passing recheck after a newer poll invalidates proof', async () => {
  const passed: SnapshotReply = { source, proof: source, recordable: true, status: 'passed' };
  const f = mount('en', passed);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Record version' })).toHaveProperty(
      'disabled',
      false,
    ),
  );
  let finish: (reply: SnapshotReply) => void = () => {};
  const original = f.actions.snapshot;
  if (!original) throw new Error('Missing snapshot fixture');
  f.actions.snapshot = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<SnapshotReply>((resolve) => {
          finish = resolve;
        }),
    )
    .mockImplementation(original);
  fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
  f.poll({ source: { ...source, dirty: true }, status: 'idle' });
  // An identical studio payload does not invalidate a recheck or start another request.
  expect(screen.getByRole('button', { name: 'Record version' })).toHaveProperty('disabled', false);
  // A changed checkout is new evidence: withdraw the proof and queue one fresh answer.
  f.poll({ source: { ...source, dirty: true }, status: 'idle' }, 'changed-source');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Record version' })).toHaveProperty('disabled', true),
  );
  await act(async () => finish(passed));
  expect(f.post.mock.calls.some(([path]) => path === '/api/run')).toBe(false);
  f.unmount();
});

it('records after the reviewed save when the studio refreshes while the recheck is still reading', async () => {
  const passed: SnapshotReply = { status: 'passed', source, proof: source, recordable: true };
  const f = mount('en', passed, [
    { ok: false, preview: [], candidates: ['source.ts'], fingerprint: 'initial' },
    { ok: false, preview: ['source.ts'], fingerprint: 'reviewed' },
    { ok: true, files: ['source.ts'] },
  ]);
  const original = f.actions.snapshot;
  if (!original) throw new Error('Missing snapshot fixture');
  // A real read takes a few hundred ms, and the refresh after a save starts another one.
  f.actions.snapshot = (request) =>
    new Promise((resolve) => setTimeout(() => resolve(original(request)), 300));
  const record = () => screen.getByRole('button', { name: 'Record version' });
  await waitFor(() => expect(record()).toHaveProperty('disabled', false), { timeout: 5000 });
  fireEvent.click(record());
  fireEvent.click(await screen.findByRole('checkbox', { name: 'source.ts' }, { timeout: 5000 }));
  fireEvent.click(screen.getByRole('button', { name: 'I reviewed this file set' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save this reviewed set' }));
  await waitFor(() =>
    expect(f.post).toHaveBeenCalledWith('/api/save', {
      step: 'prototype',
      change: 'C-001',
      fingerprint: 'reviewed',
      files: ['source.ts'],
    }),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  f.poll(passed);
  await waitFor(() => expect(f.post).toHaveBeenCalledWith('/api/run', { id: 'version:C-001' }), {
    timeout: 5000,
  });
  f.unmount();
});

it('shows invisible path characters of the saved files as escapes', async () => {
  const passed: SnapshotReply = { status: 'passed', source, proof: source, recordable: true };
  const hidden = ['a\u202eb.ts', 'c\u2028d.ts', 'e\u007ff.ts', 'g\u0085h.ts'];
  const f = mount('en', passed, [
    { ok: false, preview: [], candidates: hidden, fingerprint: 'initial' },
    { ok: false, preview: hidden, fingerprint: 'reviewed' },
    { ok: true, files: hidden },
  ]);
  const record = () => screen.getByRole('button', { name: 'Record version' });
  await waitFor(() => expect(record()).toHaveProperty('disabled', false));
  fireEvent.click(record());
  for (const box of await screen.findAllByRole('checkbox')) fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'I reviewed this file set' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save this reviewed set' }));
  await waitFor(() => expect(f.post).toHaveBeenCalledWith('/api/run', { id: 'version:C-001' }));
  const text = document.body.textContent ?? '';
  for (const char of ['\u202e', '\u2028', '\u007f', '\u0085']) expect(text).not.toContain(char);
  // The saved set is the card's list, one escaped label per path.
  for (const label of ['a\\u202eb.ts', 'c\\u2028d.ts', 'e\\u007ff.ts', 'g\\u0085h.ts'])
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  f.unmount();
});
