// The top bar's mark and level pill: the pill shows the level alone, its menu gives each level a
// plain line and marks the one in effect, says so plainly when the level in effect could not be
// read, keeps a save's answer in view, and opens the full sheet from More options.
import { workbenchApi } from '@buffcore/contracts/workbench';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { ModePill } from './ModePill.tsx';
import { ProductMark } from './ProductMark.tsx';

afterEach(cleanup);

const saved: LevelChoice = {
  proposed: 'auto',
  committed: 'auto',
  effective: 'auto',
  status: 'saved',
};

function Pill({
  choice,
  onLevel,
  compact = false,
}: {
  choice: LevelChoice;
  onLevel?: (level: 'auto' | 'review' | 'guide' | 'lead') => void;
  compact?: boolean;
}) {
  const [sheet, setSheet] = useState(false);
  return (
    <LoopLocale>
      <LevelChoiceContext value={choice}>
        <ModePill
          level="guide"
          onLevel={onLevel}
          agent="Claude Code"
          compact={compact}
          sheet={sheet}
          onSheet={setSheet}
        />
      </LevelChoiceContext>
    </LoopLocale>
  );
}

const pill = () => screen.getByRole('button', { name: /^Development level: / });
const menu = () => screen.getByRole('dialog', { name: 'Development level' });

describe('the level pill', () => {
  it('shows the level in effect alone, and opens a menu of the four levels with a plain line each', () => {
    render(<Pill choice={saved} onLevel={vi.fn()} />);
    expect(pill().textContent).toBe('Autopilot');
    expect(pill().getAttribute('aria-label')).toBe('Development level: Autopilot');
    expect(pill().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(pill());
    expect(pill().getAttribute('aria-expanded')).toBe('true');
    const rows = within(menu()).getAllByRole('button', { pressed: undefined });
    const names = rows.map((row) => row.getAttribute('aria-label')).filter(Boolean);
    expect(names.slice(0, 4)).toEqual(['Autopilot', 'Review', 'You drive', 'Lead']);
    expect(within(menu()).getByText('How much should Claude Code do on its own?')).toBeTruthy();
    expect(
      within(menu()).getByText('Claude Code finishes a step, then you approve it.'),
    ).toBeTruthy();
    const auto = within(menu()).getByRole('button', { name: 'Autopilot' });
    expect(auto.getAttribute('aria-pressed')).toBe('true');
    expect(within(auto).getByText('On now')).toBeTruthy();
    expect(within(menu()).getAllByText('On now')).toHaveLength(1);
    expect(within(menu()).getByText('You always approve going live and money.')).toBeTruthy();
  });

  it('says in plain words when the level in effect could not be read, and never "On now"', () => {
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...location, reload },
    });
    try {
      render(<Pill choice={{ proposed: 'auto', status: 'unknown' }} onLevel={vi.fn()} />);
      // The pill says the level alone; its name and tooltip carry the rest.
      expect(pill().textContent).toBe('Autopilot');
      expect(pill().getAttribute('title')).toBe(
        'Development level: Autopilot · couldn’t load whether it’s on',
      );
      expect(document.body.textContent).not.toMatch(/not confirmed|couldn’t check/);
      fireEvent.click(pill());
      expect(
        within(menu()).getByText(
          'You picked Autopilot, but the studio couldn’t load whether it’s on.',
        ),
      ).toBeTruthy();
      expect(within(menu()).queryByText('On now')).toBeNull();
      fireEvent.click(within(menu()).getByRole('button', { name: 'Reload the page' }));
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
    }
  });

  it('saves a pick, closes on the selected level, and Escape hands focus back to the pill', () => {
    const onLevel = vi.fn();
    render(<Pill choice={saved} onLevel={onLevel} />);
    fireEvent.click(pill());
    fireEvent.click(within(menu()).getByRole('button', { name: 'Lead' }));
    expect(onLevel).toHaveBeenCalledWith('lead');
    fireEvent.click(within(menu()).getByRole('button', { name: 'Autopilot' }));
    expect(onLevel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => pill().focus());
    fireEvent.click(pill());
    expect(document.activeElement).toBe(menu());
    fireEvent.keyDown(menu(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(pill());
  });

  it('keeps a save in view: saving, then closed once saved, or open with the refusal', () => {
    const onLevel = vi.fn();
    const before = { proposed: 'guide', committed: 'guide', effective: 'guide' } as const;
    const view = render(<Pill choice={{ ...before, proposed: 'lead', status: 'pending' }} />);
    fireEvent.click(pill());
    expect(within(menu()).getByRole('status').textContent).toContain('Saving…');
    view.rerender(
      <Pill choice={{ ...saved, proposed: 'lead', effective: 'lead', committed: 'lead' }} />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    view.unmount();
    // A refusal arrives while the menu is open: it stays open and says so.
    const refused = render(
      <Pill choice={{ ...before, proposed: 'auto', status: 'pending' }} onLevel={onLevel} />,
    );
    fireEvent.click(pill());
    refused.rerender(
      <Pill choice={{ ...before, proposed: 'auto', status: 'refused' }} onLevel={onLevel} />,
    );
    expect(within(menu()).getByRole('alert').textContent).toBe(
      'Couldn’t save. You’re still on You drive.',
    );
    expect(pill().textContent).toBe('You drive');
    expect(pill().getAttribute('aria-label')).toBe(
      'Development level: You drive · last save refused',
    );
    expect(pill().querySelector('[data-flag]')).not.toBeNull();
    // The refused pick, still selected, saves again rather than closing.
    fireEvent.click(within(menu()).getByRole('button', { name: 'Autopilot' }));
    expect(onLevel).toHaveBeenCalledWith('auto');
    expect(menu()).toBeTruthy();
    refused.unmount();
  });

  it('says "On now" to a screen reader with the level in effect, and only with it', () => {
    render(<Pill choice={{ ...saved, proposed: 'lead', status: 'refused' }} onLevel={vi.fn()} />);
    fireEvent.click(pill());
    const now = within(menu()).getByText('On now');
    const auto = within(menu()).getByRole('button', { name: 'Autopilot' });
    const lead = within(menu()).getByRole('button', { name: 'Lead' });
    expect(auto.getAttribute('aria-describedby')?.split(' ')).toContain(now.id);
    expect(lead.getAttribute('aria-describedby')?.split(' ')).not.toContain(now.id);
    expect(lead.getAttribute('aria-pressed')).toBe('true');
  });

  it('says plainly when no level could be read at all, with a way to read again', () => {
    render(<Pill choice={{ status: 'unknown' }} onLevel={vi.fn()} />);
    expect(pill().textContent).toBe('Reading…');
    fireEvent.click(pill());
    expect(within(menu()).getByText('The studio couldn’t load which level is on.')).toBeTruthy();
    expect(within(menu()).getByRole('button', { name: 'Reload the page' })).toBeTruthy();
    expect(within(menu()).queryByText('On now')).toBeNull();
    expect(menu().querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });

  it('hands focus back to the pill once the full sheet from More options closes', () => {
    render(<Pill choice={saved} onLevel={vi.fn()} />);
    act(() => pill().focus());
    fireEvent.click(pill());
    fireEvent.click(within(menu()).getByRole('button', { name: 'More options' }));
    const sheet = screen.getByRole('dialog', { name: 'How involved do you want to be?' });
    expect(sheet.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(pill());
  });

  it('opens the full sheet from More options, and says Never ask at any level while it is on', () => {
    const view = render(<Pill choice={{ ...saved, neverAsk: true }} onLevel={vi.fn()} />);
    fireEvent.click(pill());
    expect(within(menu()).getByText('Never stops to ask for permission')).toBeTruthy();
    fireEvent.click(within(menu()).getByRole('button', { name: 'More options' }));
    expect(screen.queryByRole('dialog', { name: 'Development level' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'How involved do you want to be?' })).toBeTruthy();
    view.unmount();
    const view2 = render(
      <Pill
        choice={{ ...saved, proposed: 'guide', effective: 'guide', neverAsk: true }}
        onLevel={vi.fn()}
      />,
    );
    fireEvent.click(pill());
    expect(within(menu()).getByText('Never stops to ask for permission')).toBeTruthy();
    view2.unmount();
    render(<Pill choice={{ ...saved, proposed: 'guide', effective: 'guide' }} onLevel={vi.fn()} />);
    fireEvent.click(pill());
    expect(within(menu()).queryByText('Never stops to ask for permission')).toBeNull();
  });

  it('says why the levels are locked to a viewer without the right, and locks them', () => {
    render(<Pill choice={saved} />);
    fireEvent.click(pill());
    const why = within(menu()).getByText(
      'Changing the development level requires the settings right.',
    );
    for (const name of ['Autopilot', 'Review', 'You drive', 'Lead']) {
      const row = within(menu()).getByRole('button', { name });
      expect(row).toHaveProperty('disabled', true);
      expect(row.getAttribute('aria-describedby')).toContain(why.id);
    }
  });

  it('on a phone: the picture alone, the words kept for a screen reader, a sheet from the bottom', () => {
    render(<Pill choice={saved} onLevel={vi.fn()} compact />);
    const words = pill().querySelector('[data-chrome-line]') as HTMLElement;
    expect(words.textContent).toBe('Autopilot');
    expect(words.style.position).toBe('absolute');
    fireEvent.click(pill());
    expect(menu().getAttribute('aria-modal')).toBe('true');
    expect(menu().style.position).toBe('fixed');
    fireEvent.click(document.querySelector('[data-menu-catcher]') as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the mark', () => {
  const product = { name: 'Notes', branch: 'main' } as never;
  it('shows the served mark on a tile, decorative, asked for with no referrer', () => {
    render(
      <LoopLocale>
        <ProductMark product={product} compact={false} />
      </LoopLocale>,
    );
    const mark = document.querySelector('img') as HTMLImageElement;
    expect(mark.getAttribute('src')).toBe(workbenchApi.mark);
    expect(mark.getAttribute('alt')).toBe('');
    expect(mark.getAttribute('referrerPolicy')).toBe('no-referrer');
    expect(screen.getByText('Studio')).toBeTruthy();
    expect(screen.getByText('Notes')).toBeTruthy();
    fireEvent.error(mark);
    expect(mark.style.visibility).toBe('hidden');
  });

  it('keeps the product name alone on a phone', () => {
    render(
      <LoopLocale>
        <ProductMark product={product} compact />
      </LoopLocale>,
    );
    expect(screen.queryByText('Studio')).toBeNull();
    expect(screen.getByText('Notes')).toBeTruthy();
  });
});
