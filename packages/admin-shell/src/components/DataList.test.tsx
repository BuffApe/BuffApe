import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { DataList, type DataListProps, STACK_BELOW } from './DataList.tsx';

const cols = [{ k: 'Name' }, { k: 'State' }, { k: 'Count', end: true }];
const rows = [
  { id: 'b', cells: [{ v: 'Beta' }, { el: <b>Degraded</b> }, { v: 2 }] },
  { id: 'a', cells: [{ v: 'Alpha' }, { v: 'Healthy' }, { v: 10 }] },
];

/** The list's own width, as the browser would report it, and a watcher that tells of changes. */
let width = 0;
const watchers: (() => void)[] = [];
beforeEach(() => {
  width = 0;
  watchers.length = 0;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      read: () => void;
      constructor(read: () => void) {
        this.read = read;
      }
      observe() {
        watchers.push(this.read);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (props: Partial<DataListProps> = {}, at = 390) => {
  width = at;
  return renderIn(<DataList label="Things" cols={cols} rows={rows} {...props} />);
};

describe('DataList at a narrow width', () => {
  it.each([false, true])(
    'gives adjacent sort headings large wrapping targets (dense=%s)',
    (dense) => {
      show({ narrow: 'scroll', dense });
      const headers = screen.getAllByRole('columnheader');
      const headerRow = headers[0]?.parentElement as HTMLElement;
      expect(headerRow.style.gap).toBe('var(--space-3)');
      expect(headerRow.style.paddingBlock).toBe('0px');
      expect(headerRow.style.paddingInline).toBe('var(--space-4)');
      for (const header of headers) {
        const button = within(header).getByRole('button');
        expect(button.style.minBlockSize).toBe('var(--control-lg)');
        expect(button.style.minInlineSize).toBe('var(--control-lg)');
        expect(button.style.inlineSize).toBe('calc(100% + var(--space-3))');
        expect(button.style.paddingInline).toBe('calc(var(--space-3) / 2)');
        expect(button.style.marginInline).toBe('calc(var(--space-3) / -2)');
        expect(button.style.overflowWrap).toBe('anywhere');
        expect(button.style.whiteSpace).toBe('normal');
      }
    },
  );

  it('toggles sort direction from the enlarged headers and starts a new column ascending', () => {
    show({ narrow: 'scroll' });
    const name = screen.getByRole('button', { name: 'Name' });
    expect(name.style.minBlockSize).toBe('var(--control-lg)');
    expect(name.style.minInlineSize).toBe('var(--control-lg)');
    const order = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.firstChild?.textContent);
    fireEvent.click(name);
    expect(order()).toEqual(['Alpha', 'Beta']);
    expect(name.parentElement?.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(name);
    expect(order()).toEqual(['Beta', 'Alpha']);
    expect(name.parentElement?.getAttribute('aria-sort')).toBe('descending');
    fireEvent.click(screen.getByRole('button', { name: 'Count' }));
    expect(order()).toEqual(['Beta', 'Alpha']);
    expect(screen.getAllByRole('columnheader')[2]?.getAttribute('aria-sort')).toBe('ascending');
  });

  it('stacks below its container width: the first cell the title, a labelled line for each other', () => {
    show();
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    const [beta, alpha] = screen.getAllByRole('row');
    const cells = within(beta as HTMLElement).getAllByRole('cell');
    expect(cells).toHaveLength(3);
    expect(cells[0]?.textContent).toBe('Beta');
    expect(within(cells[1] as HTMLElement).getByText('State')).toBeTruthy();
    expect(within(cells[1] as HTMLElement).getByText('Degraded')).toBeTruthy();
    expect(within(cells[2] as HTMLElement).getByText('Count')).toBeTruthy();
    expect(within(alpha as HTMLElement).getAllByRole('cell')).toHaveLength(3);
  });

  it('follows the list’s own width, not the window’s', () => {
    show({}, STACK_BELOW);
    expect(screen.getAllByRole('columnheader')).toHaveLength(3); // 480 is not below 480
    cleanup();
    show({}, STACK_BELOW - 1);
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
  });

  it('stacks when the container shrinks, and is a table again when it grows', () => {
    show({}, 900);
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    width = 300;
    act(() => {
      for (const read of watchers) read();
    });
    expect(screen.queryAllByRole('columnheader')).toHaveLength(0);
    width = 900;
    act(() => {
      for (const read of watchers) read();
    });
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
  });

  it('keeps end columns’ emphasis in a card', () => {
    show();
    const count = within(screen.getAllByRole('row')[1] as HTMLElement).getByText('10');
    const state = within(screen.getAllByRole('row')[1] as HTMLElement).getByText('Healthy');
    expect(count.style.fontWeight).toBe('var(--weight-semibold)');
    expect(state.style.fontWeight).toBe('var(--weight-regular)');
  });

  it('sorts from a select above the cards', () => {
    show();
    const order = () => screen.getAllByRole('row').map((r) => r.firstChild?.textContent);
    expect(order()).toEqual(['Beta', 'Alpha']);
    const select = screen.getByRole('combobox', { name: 'Sort by' }) as HTMLSelectElement;
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([
      'Default order',
      'Name (ascending)',
      'Name (descending)',
      'State (ascending)',
      'State (descending)',
      'Count (ascending)',
      'Count (descending)',
    ]);
    fireEvent.change(select, { target: { value: '0:1' } });
    expect(order()).toEqual(['Alpha', 'Beta']);
    fireEvent.change(select, { target: { value: '2:-1' } });
    expect(order()).toEqual(['Alpha', 'Beta']); // 10 before 2
    fireEvent.change(select, { target: { value: '2:1' } });
    expect(order()).toEqual(['Beta', 'Alpha']);
    fireEvent.change(select, { target: { value: '' } });
    expect(order()).toEqual(['Beta', 'Alpha']);
  });

  it('opens a record from a card, and says so when empty', () => {
    const onRow = vi.fn();
    show({ onRow, selected: 'a' });
    const alpha = screen.getAllByRole('row')[1] as HTMLElement;
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(alpha);
    fireEvent.keyDown(alpha, { key: 'Enter' });
    expect(onRow).toHaveBeenCalledTimes(2);
    cleanup();
    show({ rows: [], empty: 'Nothing yet.' });
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
  });

  it('keeps the table with narrow="scroll", scrolling inside its panel', () => {
    show({ narrow: 'scroll' });
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    const panel = screen.getByRole('table', { name: 'Things' });
    expect(panel.style.overflowX).toBe('auto');
    expect(panel.getAttribute('tabindex')).toBe('0'); // the keyboard can scroll it
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('stays a table, clipping nothing new, when wide or not yet measured', () => {
    show({}, 0);
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getByRole('table', { name: 'Things' }).style.overflowX).toBe('hidden');
  });
});
