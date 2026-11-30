import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { WorkPage } from './DrawnWorkPage.tsx';
import type { WorkView } from './types.ts';

const view: WorkView = {
  milestone: 'Example',
  stage: 'building',
  coder: 'codex',
  validator: 'claude',
  lanes: [{ id: 'work', label: 'M1' }],
  waiting: [],
  cards: [{ id: 'C-777', name: 'A change', lane: 'work', col: 'checks' }],
  banners: [{ kind: 'paused' }, { kind: 'hotfix', ref: 'v1.2', facts: { back: 'v1.1' } }],
  first: {
    clashes: [{ a: 'C-001', b: 'C-002', shared: ['notes'] }],
    worktrees: [],
  },
};

function draw(props: Partial<Parameters<typeof WorkPage>[0]> = {}) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  return render(
    <I18nProvider translator={translator}>
      <WorkPage view={view} where="Computer" {...props} />
    </I18nProvider>,
  );
}

it('sends the drawn page its grouping, banner and clash actions through one callback', () => {
  const onAction = vi.fn();
  draw({ onAction } as never);
  for (const name of [
    'Milestones',
    'Agents',
    'Resume merges',
    'Go back to v1.1',
    'See the issue',
    'Run both anyway',
  ] as const)
    fireEvent.click(screen.getByRole('button', { name }));
  expect(onAction.mock.calls.map(([action]) => action)).toEqual([
    'work.byMilestone',
    'work.byAgent',
    'banner.resume',
    'banner.hotfix.back',
    'banner.hotfix.issue',
    'clash.both',
  ]);
});

it('sends the chosen grouping and the clash change to the page that owns them', () => {
  const onGroup = vi.fn();
  const onClash = vi.fn();
  draw({ onGroup, onClash, group: 'agent' });
  expect(screen.getByRole('button', { name: 'Agents' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Milestones' }));
  fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
  fireEvent.click(screen.getByRole('button', { name: 'Run both anyway' }));
  expect(onGroup.mock.calls).toEqual([['milestone'], ['agent']]);
  expect(onClash).toHaveBeenCalledExactlyOnceWith('C-002', 'Run both anyway');
});
