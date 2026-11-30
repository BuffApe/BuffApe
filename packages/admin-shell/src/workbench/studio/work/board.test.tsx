import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { Board } from './Board.tsx';
import { columnOf } from './BoardCell.tsx';
import type { Card, WorkChange, WorkNext, WorkPlan, WorkState, WorkUi } from './types.ts';
import { WorkToolbar } from './WorkToolbar.tsx';

const card = (id: string, name = `Change ${id}`): Card => ({
  id,
  name,
  lane: 'm',
  col: 'planned',
});
const change = (
  id: string,
  state: WorkState,
  extra: Partial<WorkChange> = {},
  milestone = 'Alpha',
  journey = 'Find notes',
): WorkChange => ({ card: card(id), milestone, journey, state, ...extra });

const empty: WorkUi = {
  mode: 'board',
  filters: { query: '' },
  open: {},
  full: {},
};

function Harness({
  changes,
  plan,
  narrow = false,
  ui: initial = empty,
  onSelect,
  onUi,
}: {
  changes: readonly WorkChange[];
  plan?: Partial<WorkPlan>;
  narrow?: boolean;
  ui?: WorkUi;
  onSelect?: (id: string) => void;
  onUi?: (ui: WorkUi) => void;
}) {
  const [ui, setUi] = useState(initial);
  const full: WorkPlan = {
    changes,
    milestones: ['Alpha', 'Beta'],
    journeys: ['Find notes'],
    currentMilestone: 'Alpha',
    ...plan,
  };
  return (
    <LoopLocale>
      <Board
        plan={full}
        changes={changes}
        ui={ui}
        onUi={(next) => {
          setUi(next);
          onUi?.(next);
        }}
        narrow={narrow}
        titles={new Map(changes.map((c) => [c.card.id, c.card.name]))}
        onSelect={onSelect}
      />
    </LoopLocale>
  );
}

describe('columnOf', () => {
  it.each<[WorkState, WorkNext | undefined, string]>([
    ['waiting', 'approve', 'waiting'],
    ['ready', undefined, 'ready'],
    ['done', 'merged', 'done'],
    ['building', 'building', 'building'],
    ['building', undefined, 'building'],
    ['building', 'running', 'checking'],
    ['building', 'failed', 'checking'],
    ['finished', 'passed', 'checking'],
    ['finished', 'merging', 'checking'],
    ['finished', 'host', 'checking'],
    ['finished', 'ready', 'building'],
    ['blocked', undefined, 'planned'],
    ['later', 'later', 'planned'],
  ])('puts %s with next %s in %s', (state, next, col) => {
    expect(columnOf(change('C-001', state, { next }))).toBe(col);
  });
});

describe('the Work board', () => {
  const changes = [
    change('C-001', 'done'),
    change('C-002', 'building', { card: { ...card('C-002'), agent: 'Codex' } }),
    change('C-003', 'building', { next: 'failed' }),
    change('C-004', 'waiting', { next: 'approve' }),
    change('C-005', 'ready'),
    change('C-006', 'blocked', { blockers: ['C-002'] }),
    change('C-007', 'later', {}, 'Beta'),
    change('C-008', 'done', {}, 'Beta'),
  ];

  it('is read-only: a card is plain text without a select handler', () => {
    render(<Harness changes={changes} />);
    expect(screen.queryByRole('button', { name: /C-002/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'Board of changes' })).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('draws a column per state with counts, and a card in its own column', () => {
    render(<Harness changes={changes} />);
    const board = screen.getByRole('region', { name: 'Board of changes' });
    const heads = board.firstElementChild as HTMLElement;
    expect(heads.textContent).toBe('Planned 2Next up 1Building 1Checking 1Waiting for you 1Done 2');
    const building = within(board).getAllByRole('list', { name: 'Building: 1 change' });
    expect(within(building[0] as HTMLElement).getByText('Change C-002')).toBeTruthy();
    expect(within(building[0] as HTMLElement).getByText('Codex')).toBeTruthy();
    expect(within(board).getByRole('list', { name: 'Checking: 1 change' })).toBeTruthy();
    expect(within(board).getByRole('list', { name: 'Waiting for you: 1 change' })).toBeTruthy();
  });

  it('lanes by milestone: the current and the moving fold open, a quiet one folds', () => {
    render(<Harness changes={changes} />);
    const alpha = screen.getByRole('button', { name: /^Alpha/ });
    const beta = screen.getByRole('button', { name: /^Beta/ });
    expect(alpha.getAttribute('aria-expanded')).toBe('true');
    expect(alpha.textContent).toContain('1 of 6 done');
    expect(beta.getAttribute('aria-expanded')).toBe('false');
    expect(beta.textContent).toContain('1 of 2 done');
    expect(screen.queryByText('Change C-007')).toBeNull();
    fireEvent.click(beta);
    expect(beta.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Change C-007')).toBeTruthy();
    fireEvent.click(alpha);
    expect(alpha.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Change C-002')).toBeNull();
  });

  it('summarises a lane: all done is a count, none done is a change count', () => {
    render(
      <Harness
        changes={[
          change('C-010', 'done'),
          change('C-011', 'done'),
          change('C-012', 'later', {}, 'Beta'),
        ]}
        plan={{ currentMilestone: undefined }}
      />,
    );
    expect(screen.getByRole('button', { name: /^Alpha/ }).textContent).toContain('2 done');
    expect(screen.getByRole('button', { name: /^Beta/ }).textContent).toContain('1 change');
  });

  it('opens a lane that has moving work, even when it is not the current milestone', () => {
    render(
      <Harness
        changes={[change('C-020', 'done'), change('C-021', 'building', {}, 'Beta')]}
        plan={{ currentMilestone: 'Alpha' }}
      />,
    );
    expect(screen.getByRole('button', { name: /^Beta/ }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('opens every lane with matching cards while a search is on', () => {
    const ui = { ...empty, filters: { query: 'seven' } };
    render(<Harness changes={changes} ui={ui} />);
    expect(screen.getByRole('button', { name: /^Beta/ }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('has no lane buttons with lanes none, and one open row', () => {
    render(<Harness changes={changes} ui={{ ...empty, lanes: 'none' }} />);
    expect(screen.queryByRole('button', { name: /^Alpha/ })).toBeNull();
    expect(screen.getByText('Change C-007')).toBeTruthy();
    expect(screen.getAllByText('Change C-002').length).toBeGreaterThan(0);
  });

  it('lanes by journey, and names a change with none under No journey', () => {
    render(
      <Harness
        changes={[
          change('C-030', 'building', {}, 'Alpha', 'Find notes'),
          change('C-031', 'building', {}, 'Alpha', ''),
        ]}
        plan={{ journeys: ['Find notes', ''] }}
        ui={{ ...empty, lanes: 'journey' }}
      />,
    );
    expect(screen.getByRole('button', { name: /^Find notes/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^No journey/ })).toBeTruthy();
  });

  it('shows four planned cards, then Show all N, then Show fewer', () => {
    const many = Array.from({ length: 6 }, (_, i) => change(`C-04${i}`, 'later'));
    render(<Harness changes={many} ui={{ ...empty, lanes: 'none' }} />);
    expect(screen.getAllByText(/^Change C-04/)).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 6' }));
    expect(screen.getAllByText(/^Change C-04/)).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.getAllByText(/^Change C-04/)).toHaveLength(4);
  });

  it('does not cap Planned at four or fewer', () => {
    const few = Array.from({ length: 4 }, (_, i) => change(`C-05${i}`, 'later'));
    render(<Harness changes={few} ui={{ ...empty, lanes: 'none' }} />);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });

  it('shows Done as a count, never as cards', () => {
    render(<Harness changes={changes} ui={{ ...empty, lanes: 'none' }} />);
    expect(screen.getByText('2 done')).toBeTruthy();
    expect(screen.queryByText('Change C-001')).toBeNull();
  });

  it('selects a change from its card when the page can', () => {
    const onSelect = vi.fn();
    render(<Harness changes={changes} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: /C-004/ }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('C-004');
    expect(screen.getByRole('button', { name: /C-004/ }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('gives each card one cue: waiting, failed checks, finished, blocked', () => {
    render(
      <Harness
        changes={[
          change('C-060', 'waiting', { next: 'approve' }),
          change('C-061', 'building', { next: 'failed' }),
          change('C-062', 'building', { next: 'running' }),
          change('C-063', 'finished', { next: 'passed' }),
          change('C-064', 'finished'),
          change('C-065', 'blocked', { blockers: ['C-060'] }),
        ]}
        ui={{ ...empty, lanes: 'none' }}
      />,
    );
    expect(screen.getByText('Approve the prototype')).toBeTruthy();
    expect(screen.getByText('Tests running')).toBeTruthy();
    expect(screen.getByText('Turn finished')).toBeTruthy();
    expect(screen.getByText(/Waits for/)).toBeTruthy();
  });

  it('on a phone, opens on the first column that needs the person', () => {
    render(<Harness changes={changes} narrow />);
    const picker = screen.getByRole('radiogroup', { name: 'Column' });
    expect(within(picker).getByRole('radio', { name: 'Waiting for you 1' })).toHaveProperty(
      'checked',
      true,
    );
    expect(screen.getByText('Change C-004')).toBeTruthy();
    expect(screen.queryByText('Change C-002')).toBeNull();
  });

  it('on a phone, falls through building, checking, ready, planned and done in turn', () => {
    const first = (items: WorkChange[]) => {
      const { unmount } = render(<Harness changes={items} narrow />);
      const checked = screen
        .getAllByRole('radio')
        .find((radio) => (radio as HTMLInputElement).checked)?.parentElement?.textContent;
      unmount();
      return checked;
    };
    expect(first([change('C-070', 'building'), change('C-071', 'ready')])).toBe('Building 1');
    expect(first([change('C-072', 'building', { next: 'running' })])).toBe('Checking 1');
    expect(first([change('C-073', 'ready'), change('C-074', 'later')])).toBe('Next up 1');
    expect(first([change('C-075', 'later')])).toBe('Planned 1');
    expect(first([change('C-076', 'done')])).toBe('Done 1');
    expect(first([])).toBe('Planned 0');
  });

  it('on a phone, switches the column and groups cards under their lane', () => {
    render(<Harness changes={changes} narrow />);
    fireEvent.click(screen.getByRole('radio', { name: 'Building 1' }));
    expect(screen.getByText('Change C-002')).toBeTruthy();
    expect(screen.queryByText('Change C-004')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Alpha' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Done 2' }));
    expect(screen.getAllByText('1 done')).toHaveLength(2);
  });

  it('on a phone with lanes none, shows no lane headings', () => {
    render(<Harness changes={changes} narrow ui={{ ...empty, lanes: 'none' }} />);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('keeps list, milestone and journey modes off the board', () => {
    render(<Harness changes={changes} ui={{ ...empty, mode: 'list' }} />);
    expect(screen.queryByRole('region', { name: 'Board of changes' })).toBeNull();
  });
});

describe('the Work toolbar on the board', () => {
  const plan: WorkPlan = {
    changes: [],
    milestones: ['Alpha'],
    journeys: ['Find notes'],
  };
  const bar = (ui: WorkUi, narrow = false, onUi = vi.fn()) => {
    render(
      <LoopLocale>
        <WorkToolbar plan={plan} ui={ui} onUi={onUi} narrow={narrow} searchId="s" />
      </LoopLocale>,
    );
    return onUi;
  };

  it('offers a lanes select only in board mode', () => {
    bar({ ...empty, mode: 'list' });
    expect(screen.queryByRole('combobox', { name: 'Swim lanes' })).toBeNull();
  });

  it('shows the lanes select in board mode, defaulting to a lane per milestone', () => {
    const onUi = bar(empty);
    const lanes = screen.getByRole('combobox', { name: 'Swim lanes' });
    expect(lanes).toHaveProperty('value', 'milestone');
    fireEvent.change(lanes, { target: { value: 'journey' } });
    expect(onUi).toHaveBeenCalledWith({ ...empty, lanes: 'journey' });
  });

  it('chooses the Board view through the radio chips', () => {
    const onUi = bar({ ...empty, mode: 'list' });
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    fireEvent.click(screen.getByRole('radio', { name: 'Board' }));
    expect(onUi).toHaveBeenCalledWith({ ...empty, mode: 'board' });
  });

  it('puts the lanes select in the phone filter sheet', () => {
    bar(empty, true);
    expect(screen.queryByRole('combobox', { name: 'Swim lanes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(
      within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Swim lanes' }),
    ).toBeTruthy();
  });
});
