import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import type { PlanChange, PlanMilestone } from '../types.ts';
import { Milestones } from './PlanMilestones.tsx';
import { PlanPage, type PlanSample } from './PlanPage.tsx';

const renderIn = (ui: React.ReactElement) =>
  render(
    <I18nProvider translator={createI18n({ catalogs: [adminCatalog, studioCatalog] })}>
      {ui}
    </I18nProvider>,
  );

const change = (id: string, state?: PlanChange['state'], more: Partial<PlanChange> = {}) =>
  ({ id, name: `Do ${id}`, touches: ['notes'], state, ...more }) as PlanChange;
const milestone = (id: string, name: string, changes: PlanChange[], done?: string) =>
  ({ id, name, changes, ...(done ? { done } : {}) }) as PlanMilestone;

const uses = new Map();

describe('the plan’s milestones', () => {
  const first = milestone('m1', 'M1 Write and keep', [
    change('C-001', 'merged'),
    change('C-002', 'merged'),
  ]);
  const second = milestone('m2', 'M2 Find things', [
    change('C-003', 'merged'),
    change('C-004', 'started', { money: true }),
    change('C-005', 'planned'),
  ]);
  const third = milestone('m3', 'Later on', [change('C-006', 'planned')]);

  it('opens the current milestone: the first with an unmerged change', () => {
    renderIn(<Milestones milestones={[first, second, third]} uses={uses} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /M2/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Do C-005')).toBeTruthy();
    expect(screen.queryByText('Do C-001')).toBeNull();
    expect(screen.queryByText('Do C-006')).toBeNull();
  });

  it('shows the quiet id, the name and the progress, and splits a name with no id', () => {
    renderIn(<Milestones milestones={[first, second, third]} uses={uses} />);
    const row = screen.getByRole('button', { name: /M2/ });
    expect(row.textContent).toContain('M2');
    expect(row.textContent).toContain('Find things');
    expect(row.textContent).toContain('1 of 3 done');
    expect(screen.getByRole('button', { name: /M1/ }).textContent).toContain('2 of 2 done');
    expect(screen.getByRole('button', { name: /Later on/ }).textContent).toContain('0 of 1 done');
  });

  it('toggles a milestone open and closed', () => {
    renderIn(<Milestones milestones={[first, second, third]} uses={uses} />);
    const row = screen.getByRole('button', { name: /M1/ });
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Do C-001')).toBeTruthy();
    fireEvent.click(row);
    expect(screen.queryByText('Do C-001')).toBeNull();
  });

  it('says Done on a merged change only, with its touches', () => {
    renderIn(<Milestones milestones={[first, second]} uses={uses} />);
    fireEvent.click(screen.getByRole('button', { name: /M1/ }));
    const merged = screen.getByText('Do C-001').closest('li') as HTMLElement;
    expect(within(merged).getByText('Done')).toBeTruthy();
    expect(within(merged).getByText('notes')).toBeTruthy();
    const open = screen.getByText('Do C-005').closest('li') as HTMLElement;
    expect(within(open).queryByText('Done')).toBeNull();
    expect(within(open).getByText('C-005')).toBeTruthy();
  });

  it('counts changes when git has said nothing of their state', () => {
    renderIn(<Milestones milestones={[milestone('m9', 'Plain', [change('C-009')])]} uses={uses} />);
    expect(screen.getByRole('button', { name: /Plain/ }).textContent).toContain('1 change');
  });

  it('opens the first milestone when every change is merged, and shows its closing line', () => {
    renderIn(<Milestones milestones={[{ ...first, done: 'Shipped in May' }]} uses={uses} />);
    expect(screen.getByText('Shipped in May')).toBeTruthy();
    expect(screen.getByRole('button', { name: /M1/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('names an extension a change uses, by name, or by id when unknown', () => {
    renderIn(
      <Milestones
        milestones={[
          milestone('m1', 'M1 A', [change('C-001', 'planned', { uses: ['ext-a', 'zzz'] })]),
        ]}
        uses={new Map([['ext-a', { id: 'ext-a', name: 'Payments' }]]) as never}
      />,
    );
    expect(screen.getByText('Payments')).toBeTruthy();
    expect(screen.getByText('zzz')).toBeTruthy();
  });

  it('turns a change into one row button that opens its detail below it', () => {
    const onOpen = vi.fn();
    renderIn(
      <Milestones
        milestones={[second]}
        uses={uses}
        onOpen={onOpen}
        open={{ id: 'C-004' } as never}
        readable={['C-004', 'C-005']}
      />,
    );
    const open = screen.getByRole('button', { name: 'Close C-004' });
    expect(open.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Read C-005' }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('C-005');
  });

  it('leaves a change that cannot be read as plain text', () => {
    renderIn(
      <Milestones milestones={[second]} uses={uses} onOpen={() => {}} readable={['C-005']} />,
    );
    expect(screen.queryByRole('button', { name: /C-004/ })).toBeNull();
    expect(screen.getByText('Do C-004')).toBeTruthy();
  });
});

describe('the plan page', () => {
  const sample = (milestones: PlanMilestone[], choices?: PlanSample['choices']): PlanSample => ({
    milestones,
    extensions: [],
    product: { agent: { name: 'Claude Code' } },
    choices,
  });

  it('with no milestones, says nothing is planned, hides Next and folds the reference folder', () => {
    renderIn(<PlanPage sample={sample([])} onNext={() => {}} />);
    expect(screen.getByText('Nothing planned yet')).toBeTruthy();
    expect(screen.getAllByText(/Claude Code/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Looks right/ })).toBeNull();
    const summary = screen.getByRole('button', { name: 'Notes in another folder?' });
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(summary);
    expect(summary.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/additionalDirectories/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Milestones, changes, extensions');
  });

  it('with milestones, counts them in the title, names the folder and drops the reference note', () => {
    renderIn(
      <PlanPage
        sample={sample([milestone('m1', 'M1 One', [change('C-001', 'planned')])])}
        onNext={() => {}}
      />,
    );
    expect(screen.getByRole('heading', { name: '1 milestone, 1 change' })).toBeTruthy();
    expect(screen.getByText('plan/changes/')).toBeTruthy();
    expect(screen.queryByText('Notes in another folder?')).toBeNull();
  });
});
