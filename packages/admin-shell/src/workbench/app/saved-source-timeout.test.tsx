import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PrototypeSnapshot } from '../studio/loop/PrototypeSnapshot.tsx';
import type { SnapshotRead, SnapshotRequest } from './prototype-snapshot.ts';
import { LoopLocale } from './test/loop-fixture.tsx';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';

afterEach(() => vi.useRealTimers());
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));

it('keeps a superseded proof loading, and holds the latest answer through a later timeout', async () => {
  vi.useFakeTimers();
  const source = { change: 'C-001', checkout: 'test', commit: 'a'.repeat(40), dirty: false };
  const held: Array<(answer: SnapshotRead) => void> = [];
  const snapshot = vi.fn(async (_request: SnapshotRequest, signal?: AbortSignal) => {
    if (snapshot.mock.calls.length === 1) return { status: 'idle' as const, source };
    return new Promise<SnapshotRead>((resolve, reject) => {
      held.push(resolve);
      signal?.addEventListener('abort', () => reject(new Error('fixture timeout')), { once: true });
    });
  });
  let check = async () => false;
  function Panel({ poll }: { poll: number }) {
    const model = usePrototypeSnapshot({ snapshot }, poll, 'C-001');
    check = model.check;
    return (
      <LoopLocale>
        <PrototypeSnapshot
          {...model}
          record={{}}
          onSave={vi.fn()}
          onStart={model.start}
          onStop={model.stop}
          onRecord={vi.fn()}
        />
      </LoopLocale>
    );
  }
  const page = render(<Panel poll={0} />);
  await tick();
  act(() => {
    void check();
  });
  await tick();
  page.rerender(<Panel poll={1} />);
  await tick(10_000);
  expect(held).toHaveLength(2);
  expect(page.queryByRole('alert')).toBeNull();
  expect(page.getByText('Checking saved source…')).toBeTruthy();
  expect(page.getByRole('button', { name: 'Take snapshot' })).toHaveProperty('disabled', true);
  await act(async () =>
    held[1]?.({ status: 'idle', source: { ...source, commit: 'b'.repeat(40) } }),
  );
  expect(page.getByText('b'.repeat(40), { selector: 'dd' })).toBeTruthy();
  act(() => {
    void check();
  });
  await tick(10_000);
  expect(page.getByText('Checking saved source…')).toBeTruthy();
  expect(page.getByText('b'.repeat(40), { selector: 'dd' })).toBeTruthy();
  expect(page.queryByRole('alert')).toBeNull();
  await tick(170_000);
  expect(page.getByRole('alert').textContent).toBe(
    'The saved source has not been read for 3 minutes.',
  );
  expect(page.queryByText('Loading…')).toBeNull();
  page.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
