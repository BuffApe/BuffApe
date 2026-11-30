import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useExpiredRetry } from './prototype-retry.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const visible = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
};

it('retries once without a visibility event, with a fresh allowance for the next show and navigation', () => {
  const retry = vi.fn();
  const { rerender } = renderHook(
    ({ navigation }) => useExpiredRetry(true, navigation, true, retry),
    { initialProps: { navigation: 'one' } },
  );
  act(() => vi.advanceTimersByTime(29_999));
  expect(retry).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(retry).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(60_000));
  visible(false); // A duplicate visible event is not a new show.
  act(() => vi.advanceTimersByTime(60_000));
  expect(retry).toHaveBeenCalledTimes(1);
  visible(true);
  visible(false);
  act(() => vi.advanceTimersByTime(2_999));
  expect(retry).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(1));
  expect(retry).toHaveBeenCalledTimes(2);
  rerender({ navigation: 'two' });
  act(() => vi.advanceTimersByTime(30_000));
  expect(retry).toHaveBeenCalledTimes(3);
});
it('allows a live document to answer during the show grace, cancels on recovery and cleans up on unmount', () => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const retry = vi.fn();
  const { rerender, unmount } = renderHook(
    ({ expired }) => useExpiredRetry(expired, 'one', true, retry),
    { initialProps: { expired: true } },
  );
  act(() => vi.advanceTimersByTime(60_000));
  expect(retry).not.toHaveBeenCalled();
  visible(false);
  act(() => vi.advanceTimersByTime(1_000));
  rerender({ expired: false });
  act(() => vi.advanceTimersByTime(60_000));
  expect(retry).not.toHaveBeenCalled();
  rerender({ expired: true });
  visible(true); // Hiding cancels the fallback too.
  act(() => vi.advanceTimersByTime(60_000));
  expect(retry).not.toHaveBeenCalled();
  visible(false);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
it.each([false, undefined])('does not retry without a confirmed running app (%s)', (running) => {
  const retry = vi.fn();
  renderHook(() => useExpiredRetry(true, 'one', running, retry));
  visible(true);
  visible(false);
  act(() => vi.advanceTimersByTime(60_000));
  expect(retry).not.toHaveBeenCalled();
});
