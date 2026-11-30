import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeSnapshot } from '../studio/loop/PrototypeSnapshot.tsx';
import type { StudioActions } from './actions.ts';
import { type SnapshotReply, snapshotReply } from './prototype-snapshot.ts';
import { LoopLocale } from './test/loop-fixture.tsx';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';

const proof = { change: 'C-001', checkout: 'sample/notes', commit: 'a'.repeat(40) };
const passed: SnapshotReply = {
  status: 'passed',
  source: { ...proof, dirty: false },
  proof,
};
const cases = [
  ...[
    { name: 'source A', commit: 'a' },
    { name: 'snapshot files saved at B', commit: 'b' },
    { name: 'source changed at C', commit: 'c' },
    { name: 'file beside snapshots changed', commit: 'c' },
    { name: 'another product snapshot changed', commit: 'c' },
  ].flatMap((state) => [
    { ...state, recordable: true },
    { ...state, recordable: false },
  ]),
  { name: 'older server with matching commits', commit: 'a', recordable: undefined },
];
const replyFor = (state: (typeof cases)[number]) =>
  snapshotReply.parse({
    ...passed,
    source: { ...passed.source, commit: state.commit.repeat(40) },
    // Each explicit flag contradicts the former client commit comparison.
    proof: { ...proof, commit: (state.recordable ? 'd' : state.commit).repeat(40) },
    ...(state.recordable === undefined ? {} : { recordable: state.recordable }),
  });

describe.each(['en', 'es'])('%s server recordability', (locale) => {
  it('marks each reused scene on the snapshot approval panel', () => {
    const view = render(
      <LoopLocale locale={locale}>
        <PrototypeSnapshot
          reply={snapshotReply.parse({
            ...passed,
            result: {
              scenes: 3,
              reused: [
                { scene: 'settings', commit: 'abc0123' },
                { scene: 'profile', commit: 'abc0123' },
              ],
            },
          })}
          pending={false}
          record={{}}
          onSave={vi.fn()}
          onStart={vi.fn()}
          onStop={vi.fn()}
          onRecord={vi.fn()}
        />
      </LoopLocale>,
    );
    expect(screen.getByText('settings')).toBeTruthy();
    expect(screen.getByText('profile')).toBeTruthy();
    expect(
      screen.getAllByText(locale === 'es' ? 'reutilizada de abc0123' : 'reused from abc0123'),
    ).toHaveLength(2);
    view.unmount();
  });

  it.each(cases)('Record follows the field for $name ($recordable)', (state) => {
    const reply = replyFor(state);
    expect(reply.recordable).toBe(state.recordable);
    const view = render(
      <LoopLocale locale={locale}>
        <PrototypeSnapshot
          reply={reply}
          pending={false}
          record={{}}
          onSave={vi.fn()}
          onStart={vi.fn()}
          onStop={vi.fn()}
          onRecord={vi.fn()}
        />
      </LoopLocale>,
    );
    expect(
      screen.getByRole('button', {
        name: locale === 'es' ? 'Registrar versión' : 'Record version',
      }),
    ).toHaveProperty('disabled', state.recordable !== true);
    if (state.recordable !== true)
      expect(screen.getByRole('alert').textContent).toContain(
        locale === 'es' ? 'Guarda los archivos de la instantánea' : 'Save the snapshot files',
      );
    view.unmount();
  });
});

it('rechecks only the server field after saving moves HEAD and fails closed on an older reply', async () => {
  const snapshot = vi
    .fn()
    .mockResolvedValue(replyFor({ name: 'saved', commit: 'b', recordable: true }));
  const { result } = renderHook(() =>
    usePrototypeSnapshot({ snapshot } as unknown as StudioActions, 0, 'C-001'),
  );
  await waitFor(() => expect(result.current.reply?.recordable).toBe(true));
  let ready: boolean | undefined;
  await act(async () => {
    ready = await result.current.check();
  });
  expect(ready).toBe(true);
  snapshot.mockResolvedValue(passed);
  await act(async () => {
    ready = await result.current.check();
  });
  expect(ready).toBe(false);
});

it('keeps the scenes drawn without an API in the reply, and only plain scene keys', () => {
  expect(
    snapshotReply.parse({ ...passed, result: { scenes: 2, withoutApi: ['inbox'] } }).result,
  ).toEqual({ scenes: 2, withoutApi: ['inbox'] });
  expect(
    snapshotReply.safeParse({ ...passed, result: { scenes: 2, withoutApi: [''] } }).success,
  ).toBe(false);
});
