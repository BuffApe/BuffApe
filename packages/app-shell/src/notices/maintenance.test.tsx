import { getMe } from '@buffcore/contracts/identity';
import { getMaintenance } from '@buffcore/contracts/ops';
import { themes } from '@buffcore/tokens';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ME, routeApi, showScreen } from '../../test/route-api.tsx';
import { useMe } from '../context.ts';
import { configureThemes } from '../themes.ts';
import { MAINTENANCE_CHECK_MS } from './maintenance.tsx';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const BACK_BY = '2026-10-14T18:30:00.000Z';
const closed = (backBy?: string) => ({
  status: 503,
  body: {
    code: 'maintenance',
    messageKey: 'ops.errors.maintenance',
    ...(backBy ? { details: { backBy } } : {}),
  },
});

function Home() {
  return <p>Hello {useMe().user.name}</p>;
}

/** The apps are off until `open()`; `GET /v1/maintenance` says so, with no time. */
function setup(backBy?: string) {
  let off = true;
  const api = routeApi([
    [getMe, () => (off ? closed(backBy) : { body: ME })],
    [getMaintenance, () => ({ body: { maintenance: off, backBy: null } })],
  ]);
  showScreen(api, <Home />);
  return { api, open: () => (off = false) };
}

describe('maintenance mode in the app', () => {
  it('shows the notice with the back-by time when a call meets 503 maintenance', async () => {
    const { api } = setup(BACK_BY);
    expect(await screen.findByText("We're doing some maintenance")).toBeTruthy();
    expect(screen.getByText(/We'll be back by .*Oct/)).toBeTruthy();
    // Asked once (the notice takes the app's place, so nothing retries), and nothing else.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(api.called(getMe)).toHaveLength(1);
    expect(api.called(getMaintenance)).toHaveLength(0);
  });

  it('Try again asks the public route, and the app comes back once the apps are on', async () => {
    const { api, open } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    // Still off: the notice stays, now saying "soon" (no time given).
    await vi.waitFor(() => expect(api.called(getMaintenance)).toHaveLength(1), { timeout: 5000 });
    expect(screen.getByText('Please try again soon.')).toBeTruthy();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(`Hello ${ME.user.name}`)).toBeTruthy();
  });

  it(`checks by itself every ${MAINTENANCE_CHECK_MS / 1000} seconds while the notice shows`, async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { api, open } = setup();
    await screen.findByText("We're doing some maintenance");
    await act(() => vi.advanceTimersByTime(MAINTENANCE_CHECK_MS - 1));
    expect(api.called(getMaintenance)).toHaveLength(0);
    open();
    await act(() => vi.advanceTimersByTime(1));
    expect(await screen.findByText(`Hello ${ME.user.name}`)).toBeTruthy();
    expect(api.called(getMaintenance)).toHaveLength(1);
    // Back on: no more checks.
    await act(() => vi.advanceTimersByTime(MAINTENANCE_CHECK_MS * 3));
    expect(api.called(getMaintenance)).toHaveLength(1);
  });
});
