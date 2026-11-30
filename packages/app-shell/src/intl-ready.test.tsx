import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useIntlReady } from './intl-ready.ts';

it('is ready at the first render when there is nothing to wait for', () => {
  expect(renderHook(() => useIntlReady(undefined)).result.current).toBe(true);
});

it('is ready at the first render of a remount once the load settled', async () => {
  const load = Promise.resolve();
  const first = renderHook(() => useIntlReady(load));
  expect(first.result.current).toBe(false);
  await act(async () => load);
  first.unmount();
  expect(renderHook(() => useIntlReady(load)).result.current).toBe(true);
});
