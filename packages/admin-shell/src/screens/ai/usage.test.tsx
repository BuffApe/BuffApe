// AI › Usage and costs: spend today and this month, by day, grouped this month, each purpose
// beside its daily cap, and a purpose at its cap named at the top. English, Spanish and en-XA.
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AiUsageView, type AiUsageViewProps } from './AiUsageView.tsx';
import type { UsageSummary } from './profile-types.ts';

const noop = () => undefined;

const days = Array.from({ length: 30 }, (_, i) => ({
  day: new Date(Date.UTC(2026, 8, 13 + i)).toISOString().slice(0, 10),
  costMicroUsd: i === 29 ? 600_000 : 400_000,
}));

const usage: UsageSummary = {
  today: { calls: 812, costMicroUsd: 600_000 },
  month: { calls: 1_000, costMicroUsd: 4_000_000, tokensIn: 900_000, tokensOut: 100_000 },
  days,
  groups: {
    purpose: [
      {
        key: 'notes.ask',
        calls: 400,
        tokensIn: 600_000,
        tokensOut: 60_000,
        costMicroUsd: 3_000_000,
      },
      {
        key: 'notes.title',
        calls: 600,
        tokensIn: 300_000,
        tokensOut: 40_000,
        costMicroUsd: 1_000_000,
      },
      { key: 'content.qa', calls: 0, tokensIn: 0, tokensOut: 0, costMicroUsd: 0 },
    ],
    class: [
      {
        key: 'authoring',
        calls: 1_000,
        tokensIn: 900_000,
        tokensOut: 100_000,
        costMicroUsd: 4_000_000,
      },
    ],
    provider: [
      {
        key: 'anthropic',
        calls: 1_000,
        tokensIn: 900_000,
        tokensOut: 100_000,
        costMicroUsd: 4_000_000,
      },
    ],
    model: [
      {
        key: 'claude-haiku-5-5',
        provider: 'anthropic',
        calls: 1_000,
        tokensIn: 900_000,
        tokensOut: 100_000,
        costMicroUsd: 4_000_000,
      },
    ],
  },
  purposes: [
    { purpose: 'notes.ask', todayMicroUsd: 500_000, dailyCapMicroUsd: 500_000 },
    { purpose: 'notes.title', todayMicroUsd: 100_000, dailyCapMicroUsd: 2_000_000 },
    { purpose: 'content.qa', todayMicroUsd: 0, dailyCapMicroUsd: null },
  ],
};

const view = (props: Partial<AiUsageViewProps> = {}) => (
  <AiUsageView usage={usage} by="purpose" onBy={noop} {...props} />
);

describe('AiUsageView', () => {
  it('shows spend today and this month, with calls and tokens', () => {
    renderIn(view());
    const spend = screen.getByRole('region', { name: 'Spend' });
    const value = (label: string) =>
      within(spend).getByText(label).parentElement?.querySelector('dd')?.textContent;
    expect(value('Today')).toBe('$0.60');
    expect(value('This month')).toBe('$4.00');
    expect(value('Tokens this month')).toBe('1,000,000');
    expect(within(spend).getByText('812 calls')).toBeTruthy();
    expect(within(spend).getByText('900,000 in, 100,000 out')).toBeTruthy();
  });

  it('draws 30 days of spend, each day read out, with the highest day', () => {
    renderIn(view());
    const chart = screen.getByRole('region', { name: 'Spend by day, last 30 days' });
    expect(within(chart).getAllByRole('listitem')).toHaveLength(30);
    expect(within(chart).getByText('Oct 12: $0.60')).toBeTruthy();
    expect(within(chart).getByText('Highest day: $0.60')).toBeTruthy();
    // A tick a week apart, counted back from today.
    expect(within(chart).getByText('Oct 12')).toBeTruthy();
    expect(within(chart).getByText('Oct 5')).toBeTruthy();
  });

  it('names a purpose at its daily cap, and shows each purpose beside its cap', () => {
    renderIn(view());
    expect(screen.getByRole('alert').textContent).toContain(
      'notes.ask gets the product’s fallback instead of AI until the day ends (UTC).',
    );
    const table = screen.getByRole('table', { name: 'This month’s spend, By purpose' });
    const [ask, title, qa] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    expect(within(ask as HTMLElement).getByText('At its cap')).toBeTruthy();
    expect(within(ask as HTMLElement).getByRole('meter', { name: '$0.50 of $0.50' })).toBeTruthy();
    expect(within(ask as HTMLElement).getByText('75%')).toBeTruthy();
    expect(within(title as HTMLElement).queryByText('At its cap')).toBeNull();
    expect(within(title as HTMLElement).getByText('$0.10 of $2.00')).toBeTruthy();
    expect(within(qa as HTMLElement).getByText('No daily cap')).toBeTruthy();
  });

  it('groups this month by class, provider or model', () => {
    const onBy = vi.fn();
    const { unmount } = renderIn(view({ onBy }));
    fireEvent.click(screen.getByRole('tab', { name: 'By model' }));
    expect(onBy).toHaveBeenCalledWith('model');
    unmount();
    renderIn(view({ by: 'model' }));
    const table = screen.getByRole('table', { name: 'This month’s spend, By model' });
    expect(within(table).getByText('claude-haiku-5-5')).toBeTruthy();
    expect(within(table).getByText('anthropic')).toBeTruthy();
    expect(within(table).queryByText('Today and the daily cap')).toBeNull();
    expect(screen.getByRole('meter', { name: '100% of this month’s spend' })).toBeTruthy();
  });

  it('shows a state instead of the numbers, and no banner when nothing is capped', () => {
    const { unmount } = renderIn(view({ state: <p>Loading</p> }));
    expect(screen.queryByRole('region', { name: 'Spend' })).toBeNull();
    unmount();
    renderIn(
      view({
        usage: { ...usage, purposes: [], groups: { ...usage.groups, class: [] } },
        by: 'class',
      }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('No AI calls this month.')).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(view(), 'es');
    expect(screen.getByRole('region', { name: 'Gasto por día, últimos 30 días' })).toBeTruthy();
    expect(screen.getByText('En su límite')).toBeTruthy();
    unmount();
    const { container } = renderIn(view(), 'en-XA');
    expect(
      plainEnglish(container, [
        'notes.ask',
        'notes.title',
        'content.qa',
        'Sep',
        'Oct',
        'UTC',
        'AI',
      ]),
    ).toEqual([]);
  });
});
