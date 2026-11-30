// Analytics wired to its route (v0.6 S20), the answer checked against the route's schema: the
// counts as the server gives them, and a way to AI › Usage and costs only with `ai` on.
import { type AnalyticsCounts, getAnalyticsCounts } from '@buffcore/contracts/analytics';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { startConsole } from '../../test/people.tsx';
import { answer, key } from '../../test/queue.tsx';

const days = (values: number[]) =>
  values.map((value, i) => ({ day: `2026-10-${String(11 + i).padStart(2, '0')}`, value }));

const counts: AnalyticsCounts = {
  from: '2026-10-11',
  to: '2026-10-13',
  activity: ['app_opened', 'note_saved'],
  active: { day: 4, week: 9, month: 1_234, daily: days([2, 3, 4]) },
  sessions: null,
  languages: [
    { locale: 'en', people: 3 },
    { locale: 'es', people: 1 },
  ],
};

const handlers = { [key(getAnalyticsCounts)]: () => answer(getAnalyticsCounts, counts) };

describe('Analytics', () => {
  it('shows the server’s counts, no live sessions without them, and no AI link without ai', async () => {
    startConsole(handlers, '/analytics', { features: ['analytics'] });
    expect(await screen.findByText('1,234')).toBeTruthy();
    expect(screen.getByText('app_opened, note_saved')).toBeTruthy();
    expect(screen.getByText('Spanish')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.queryByText('Live sessions')).toBeNull();
    expect(screen.queryByRole('button', { name: 'AI usage and costs' })).toBeNull();
  });

  it('opens AI › Usage and costs with ai on', async () => {
    startConsole({ ...handlers, 'GET /v1/admin/ai/usage': () => ({ status: 404 }) }, '/analytics', {
      features: ['analytics', 'ai'],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'AI usage and costs' }));
    await waitFor(() => expect(window.location.pathname).toBe('/ai/usage'));
  });

  it('says so when the counts can’t be read', async () => {
    startConsole(
      { [key(getAnalyticsCounts)]: () => ({ status: 500, body: { code: 'internal' } }) },
      '/analytics',
      { features: ['analytics'] },
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('People active')).toBeNull();
  });
});
