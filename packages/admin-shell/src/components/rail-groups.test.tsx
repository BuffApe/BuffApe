// The grouped rail (a prototype): a group's heading once above its sections, ungrouped sections as
// before, and a line in place of the heading when the rail is folded.
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { Rail, type RailSection } from './Rail.tsx';

const sections: RailSection[] = [
  { key: 'overview', items: [{ id: 'overview', label: 'Overview', icon: 'eye' }] },
  {
    key: 'workers',
    group: 'Infrastructure',
    items: [{ id: 'w', label: 'Workers', icon: 'layers' }],
  },
  { key: 'queue', group: 'Infrastructure', items: [{ id: 'q', label: 'Queue', icon: 'layers' }] },
  {
    key: 'operations',
    group: 'System',
    title: 'Operations',
    items: [{ id: 's', label: 'Status', icon: 'circle-check' }],
  },
];

const show = (collapsed = false) =>
  renderIn(
    <Rail sections={sections} current="s" onGo={() => {}} label="Console" collapsed={collapsed} />,
  );

describe('The grouped rail', () => {
  it('shows each group’s heading once, above its sections', () => {
    show();
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings).toEqual(['Infrastructure', 'System']);
    expect(screen.getByText('Operations')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Console' });
    expect(nav.textContent).toBe('OverviewInfrastructureWorkersQueueSystemOperationsStatus');
  });

  it('draws a line for each group when folded, and no words', () => {
    const { container } = show(true);
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(2);
  });
});
