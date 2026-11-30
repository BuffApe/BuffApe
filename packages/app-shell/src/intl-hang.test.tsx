import { themes } from '@buffcore/tokens';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { routeApi } from '../test/route-api.tsx';
import { createAppShell } from './shell.tsx';
import { configureThemes } from './themes.ts';

// The native polyfill import never settles, as when a stalled dev server holds a lazy chunk.
vi.mock('../../i18n/src/intl-platform', () => new Promise(() => {}));

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Intl', { NumberFormat: Intl.NumberFormat, DateTimeFormat: Intl.DateTimeFormat });
  vi.stubGlobal('navigator', { product: 'ReactNative' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('draws the app after the wait when the Intl polyfills never load, with one warning', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { AppShell, PrototypeFonts } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: routeApi([]).fetch },
    product: { name: 'test', locales: ['en', 'es'] },
    dev: true,
  });
  render(
    <AppShell open>
      <p>Home</p>
    </AppShell>,
  );
  render(
    <PrototypeFonts>
      <p>Scene</p>
    </PrototypeFonts>,
  );
  await act(async () => vi.advanceTimersByTimeAsync(7_000));
  expect(screen.queryByText('Home')).toBeNull();
  expect(screen.queryByText('Scene')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(1_500));
  expect(screen.getByText('Home')).toBeTruthy();
  expect(screen.getByText('Scene')).toBeTruthy();
  expect(warn.mock.calls.filter(([m]) => String(m).includes('Intl polyfills'))).toHaveLength(1);
});
