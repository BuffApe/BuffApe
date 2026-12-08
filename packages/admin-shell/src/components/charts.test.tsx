// Choice, Meter and DayBars: the pieces AI › Profiles and AI › Usage and costs added to the system.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Choice } from './Choice.tsx';
import { DayBars } from './DayBars.tsx';
import { Meter } from './Meter.tsx';

describe('Choice', () => {
  const options = [
    { value: 'a', label: 'First', help: 'The first one.' },
    { value: 'b', label: 'Second' },
  ] as const;

  it('is a group of radios, one checked, each with its help', () => {
    const onChange = vi.fn();
    render(<Choice label="Pick one" value="a" options={options} onChange={onChange} />);
    const group = screen.getByRole('group', { name: 'Pick one' });
    const [first, second] = within(group).getAllByRole('radio') as HTMLInputElement[];
    expect(first?.checked).toBe(true);
    expect(within(group).getByText('The first one.')).toBeTruthy();
    fireEvent.click(second as HTMLInputElement);
    expect(onChange).toHaveBeenCalledWith('b');
    fireEvent.focus(second as HTMLInputElement);
    fireEvent.pointerEnter(screen.getByText('Second'));
    fireEvent.blur(second as HTMLInputElement);
  });

  it('can be disabled', () => {
    render(<Choice label="Pick one" value="a" options={options} onChange={() => {}} disabled />);
    for (const radio of screen.getAllByRole('radio')) {
      expect((radio as HTMLInputElement).disabled).toBe(true);
    }
  });
});

describe('Meter', () => {
  it('is a meter with its value, filled to its share and no further', () => {
    const { container } = render(<Meter value={3} max={2} label="Over" tone="attention" />);
    const meter = screen.getByRole('meter', { name: 'Over' });
    expect(meter.getAttribute('aria-valuenow')).toBe('3');
    expect(meter.getAttribute('aria-valuemax')).toBe('2');
    expect((container.querySelector('[role=meter] > span') as HTMLElement).style.width).toBe(
      '100%',
    );
  });

  it('is empty when there is nothing to measure against', () => {
    const { container } = render(<Meter value={1} max={0} label="Nothing" />);
    expect((container.querySelector('[role=meter] > span') as HTMLElement).style.width).toBe('0%');
  });

  it('takes a neutral tone, so a plain amount carries no accent mark', () => {
    const { container } = render(<Meter value={1} max={4} label="Files" tone="neutral" />);
    const fill = container.querySelector('[role=meter] > span') as HTMLElement;
    expect(fill.style.background).toBe('var(--text-subtle)');
    expect(fill.style.width).toBe('25%');
  });
});

describe('DayBars', () => {
  it('reads out each day, labels the ticked ones, and scales to the highest', () => {
    const { container } = render(
      <DayBars
        label="Spend by day"
        maxText="Highest: 4"
        bars={[
          { key: '1', value: 2, day: 'Mon', text: '2', tick: true },
          { key: '2', value: 0, day: 'Tue', text: '0' },
          { key: '3', value: 4, day: 'Wed', text: '4', tick: true },
        ]}
      />,
    );
    const chart = screen.getByRole('region', { name: 'Spend by day' });
    expect(within(chart).getAllByRole('listitem')).toHaveLength(3);
    expect(within(chart).getByText('Tue: 0')).toBeTruthy();
    const bars = container.querySelectorAll<HTMLElement>('li > span[aria-hidden]');
    expect([...bars].map((b) => b.style.height)).toEqual(['50%', '0%', '100%']);
    const ticks = container.querySelectorAll<HTMLElement>('div[aria-hidden] > span');
    expect([...ticks].map((t) => [t.textContent, t.style.gridColumn])).toEqual([
      ['Mon', '1 / 2'],
      ['Wed', '2 / 4'],
    ]);
  });

  it('draws nothing tall when every day is zero', () => {
    const { container } = render(
      <DayBars label="Empty" maxText="0" bars={[{ key: '1', value: 0, day: 'Mon', text: '0' }]} />,
    );
    expect(container.querySelector<HTMLElement>('li > span[aria-hidden]')?.style.height).toBe(
      '0px',
    );
  });
});
