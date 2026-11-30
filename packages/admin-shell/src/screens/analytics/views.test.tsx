// Analytics (v0.6, version P2): people active with their daily bars, live sessions only with
// `realtime`, use by language as shares, and the way to AI costs only with `ai`. English and en-XA.
import { formatDate } from '@buffcore/i18n';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AnalyticsView } from './AnalyticsView.tsx';
import type { AnalyticsData } from './types.ts';

const daily = [
  { day: '2026-10-12', value: 20 },
  { day: '2026-10-13', value: 31 },
];

const data: AnalyticsData = {
  from: '2026-10-12',
  to: '2026-10-13',
  activity: ['app_opened'],
  active: { day: 31, week: 58, month: 86, daily },
  sessions: { count: 40, minutes: 600, daily, dailyMinutes: daily },
  languages: [
    { locale: 'en', people: 60 },
    { locale: 'es', people: 20 },
  ],
};

describe('Analytics', () => {
  it('shows people active today, this week and this month, with a bar a day', () => {
    renderIn(<AnalyticsView {...data} />);
    expect(screen.getByText('86')).toBeTruthy();
    expect(screen.getByRole('figure', { name: 'People active each day' })).toBeTruthy();
    expect(screen.getAllByText('Oct 13: 31').length).toBeGreaterThan(0);
    expect(screen.getByText('app_opened')).toBeTruthy();
  });

  it('shows sessions and their minutes, and the average', () => {
    renderIn(<AnalyticsView {...data} />);
    expect(screen.getByText('Live sessions')).toBeTruthy();
    expect(screen.getByText('15 min each')).toBeTruthy();
  });

  it('leaves out sessions without realtime, and AI costs without ai', () => {
    renderIn(<AnalyticsView {...data} sessions={null} />);
    expect(screen.queryByText('Live sessions')).toBeNull();
    expect(screen.queryByRole('button', { name: 'AI usage and costs' })).toBeNull();
  });

  it('shows each language’s share, and leads to AI costs', () => {
    const onAiUsage = vi.fn();
    renderIn(<AnalyticsView {...data} onAiUsage={onAiUsage} />);
    expect(screen.getByText('English')).toBeTruthy();
    expect(screen.getAllByText('75%').length).toBeGreaterThan(0);
    expect(screen.getByRole('meter', { name: '25%' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'AI usage and costs' }));
    expect(onAiUsage).toHaveBeenCalled();
  });

  it('says so when no one was active', () => {
    renderIn(<AnalyticsView {...data} languages={[]} />);
    expect(screen.getByText('No one was active in the last 30 days.')).toBeTruthy();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(<AnalyticsView {...data} onAiUsage={() => {}} />, 'en-XA');
    const day = (d: string, o: Intl.DateTimeFormatOptions) =>
      formatDate('en-XA', `${d}T00:00:00Z`, { ...o, timeZone: 'UTC' });
    const words = [
      ...['12', '13'].flatMap((d) => [
        day(`2026-10-${d}`, { dateStyle: 'medium' }),
        day(`2026-10-${d}`, { month: 'short', day: 'numeric' }),
      ]),
      'app_opened',
      'English',
      'Spanish',
    ];
    expect(plainEnglish(container, words)).toEqual([]);
  });
});
