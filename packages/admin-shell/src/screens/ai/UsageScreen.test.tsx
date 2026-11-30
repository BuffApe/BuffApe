// AI › Usage and costs in the console, against the usage route: the last 30 days, this month's
// groups (read for the days since the 1st) and today's spend by purpose beside its cap; the
// grouping in the address; a failed read said plainly.
import type { AiUsage } from '@buffcore/contracts/ai';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Handlers } from '../../test/helpers.tsx';
import { query, startConsole, urls } from '../../test/people.tsx';

const ZERO = { calls: 0, costMicroUsd: 0, tokensIn: 0, tokensOut: 0 };
const sums = (calls: number, costMicroUsd: number) => ({
  calls,
  costMicroUsd,
  tokensIn: calls * 100,
  tokensOut: calls * 10,
});

/** 30 days ending on the 12th: a quiet day each, then today. */
const byDay = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 9, 12 - 29 + i));
  return { day: d.toISOString().slice(0, 10), ...(i === 29 ? sums(3, 2_100_000) : ZERO) };
});

const usage = (fields: Partial<AiUsage>): AiUsage => ({
  today: sums(3, 2_100_000),
  thisMonth: sums(40, 9_000_000),
  byDay,
  byPurpose: [],
  byClass: [],
  byProvider: [],
  byModel: [],
  caps: [{ purpose: 'notes.ask', capMicroUsd: 2_000_000, spentTodayMicroUsd: 2_000_000 }],
  ...fields,
});

/** What the route answers for each period; anything else is a mistake. */
const periods: Record<string, AiUsage> = {
  // The last 30 days: the bars, today, this month, the caps. Its groups cover 30 days: unused.
  '30': usage({ byPurpose: [{ purpose: 'wrong.period', class: 'x', ...sums(1, 1) }] }),
  // The 1st to the 12th: this month's groups.
  '12': usage({
    byPurpose: [
      { purpose: 'notes.ask', class: 'personal', ...sums(30, 6_000_000) },
      { purpose: 'notes.title', class: 'authoring', ...sums(10, 3_000_000) },
    ],
    byClass: [
      { class: 'personal', ...sums(30, 6_000_000) },
      { class: '', ...sums(10, 3_000_000) },
    ],
    byProvider: [{ provider: 'anthropic', ...sums(40, 9_000_000) }],
    byModel: [{ provider: 'anthropic', model: 'claude-haiku-5-5', ...sums(40, 9_000_000) }],
  }),
  // Today: each purpose's spend.
  '1': usage({
    byPurpose: [
      { purpose: 'notes.ask', class: 'personal', ...sums(2, 2_000_000) },
      { purpose: 'notes.title', class: 'authoring', ...sums(1, 100_000) },
    ],
  }),
};

const handlers: Handlers = {
  'GET /v1/admin/ai/usage': () => {
    const body = periods[query('days') ?? ''];
    return body ? { body } : { status: 500, body: { code: 'internal' } };
  },
};
const options = { features: ['ai'] };

describe('AI › Usage and costs', () => {
  it('shows this month by purpose, with today beside each cap, and names a capped purpose', async () => {
    startConsole(handlers, '/ai/usage', options);
    const list = await screen.findByRole('table', { name: 'This month’s spend, By purpose' });
    const days = urls
      .filter((u) => u.includes('/v1/admin/ai/usage'))
      .map((u) => new URL(u).searchParams.get('days'));
    expect(new Set(days)).toEqual(new Set(['30', '12', '1']));
    expect(within(list).queryByText('wrong.period')).toBeNull();
    expect(within(list).getByText('$6.00')).toBeTruthy();
    expect(within(list).getByText('66.7%')).toBeTruthy();
    // notes.ask is at its cap; notes.title has none, with today's spend.
    expect(within(list).getByText('At its cap')).toBeTruthy();
    expect(within(list).getByText('No daily cap')).toBeTruthy();
    expect(within(list).getByText('$0.10')).toBeTruthy();
    expect(screen.getByText('A purpose reached its daily cap')).toBeTruthy();
  });

  it('keeps the grouping in the address, and a class no module declares reads "None"', async () => {
    startConsole(handlers, '/ai/usage?by=class', options);
    const list = await screen.findByRole('table', { name: 'This month’s spend, By class' });
    expect(within(list).getByText('None')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'By model' }));
    const models = await screen.findByRole('table', { name: 'This month’s spend, By model' });
    expect(within(models).getByText('claude-haiku-5-5')).toBeTruthy();
    expect(window.location.search).toBe('?by=model');
  });

  it('says when the usage can’t be read', async () => {
    startConsole(
      { 'GET /v1/admin/ai/usage': () => ({ status: 500, body: { code: 'internal' } }) },
      '/ai/usage',
      options,
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
