import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatTime,
  formatWhen,
  type NotificationItem,
  NotificationList,
  TimeSelect,
  type TimeSelectProps,
  timesOfDay,
} from './index.ts';
import { fadeIn } from './test/modal.ts';

afterEach(cleanup);

describe('TimeSelect', () => {
  const select = (props: Partial<TimeSelectProps> = {}) => {
    const onChange = vi.fn();
    render(
      <TimeSelect
        label="Quiet hours start"
        value="20:15"
        onChange={onChange}
        closeLabel="Close"
        locale="en"
        {...props}
      />,
    );
    return onChange;
  };

  it('shows the time in the reader’s clock, named by its label', () => {
    select();
    expect(screen.getByRole('button', { name: 'Quiet hours start, 8:15 PM' })).toBeTruthy();
    cleanup();
    select({ locale: 'es' });
    expect(screen.getByText('20:15')).toBeTruthy();
  });

  it('opens a sheet of times with the current one chosen; a choice closes it', () => {
    const onChange = select();
    fireEvent.click(screen.getByRole('button', { name: /Quiet hours start/ }));
    fadeIn(screen.getByRole('radiogroup'));
    const dialog = screen.getByRole('dialog', { name: 'Quiet hours start' });
    const chosen = within(dialog).getByRole('radio', { checked: true });
    expect(chosen.textContent).toBe('8:15 PM');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(96);
    fireEvent.click(within(dialog).getByRole('radio', { name: '9:30 PM' }));
    expect(onChange).toHaveBeenCalledWith('21:30');
    expect(screen.queryByRole('radiogroup')).toBeNull();
    // 96 times to draw and query: slow when the machine is busy.
  }, 15_000);

  it('the sheet closes without a change', () => {
    const onChange = select();
    fireEvent.click(screen.getByRole('button', { name: /Quiet hours start/ }));
    fadeIn(screen.getByRole('radiogroup'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers only choices within inclusive min and max, and selects an endpoint', () => {
    const onChange = select({ min: '07:00', max: '20:00', value: '07:00' });
    fireEvent.click(screen.getByRole('button', { name: /Quiet hours start/ }));
    fadeIn(screen.getByRole('radiogroup'));
    const dialog = screen.getByRole('dialog', { name: 'Quiet hours start' });
    expect(within(dialog).getAllByRole('radio')).toHaveLength(53);
    expect(within(dialog).getByRole('radio', { checked: true }).textContent).toBe('7:00 AM');
    expect(within(dialog).queryByRole('radio', { name: '6:45 AM' })).toBeNull();
    expect(within(dialog).queryByRole('radio', { name: '8:15 PM' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('radio', { name: '8:00 PM' }));
    expect(onChange).toHaveBeenCalledWith('20:00');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  }, 15_000);

  it.each([
    [{ min: '23:30' }, ['11:30 PM', '11:45 PM']],
    [{ max: '00:30' }, ['12:00 AM', '12:15 AM', '12:30 AM']],
    [{ min: '07:05', max: '07:45', step: 30 }, ['7:30 AM']],
    [{ min: '07:00', max: '07:00' }, ['7:00 AM']],
  ])('respects a single bound and the step grid: %j', (props, labels) => {
    select(props);
    fireEvent.click(screen.getByRole('button', { name: /Quiet hours start/ }));
    fadeIn(screen.getByRole('radiogroup'));
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(labels);
  });

  it('disabled: says so and opens nothing', () => {
    select({ disabled: true });
    const control = screen.getByRole('button', { name: /Quiet hours start/ });
    expect(control.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(control);
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('shows an out-of-range stored value without selecting or changing it until a choice', () => {
    const onChange = select({ value: '06:00', min: '07:00', max: '07:15' });
    fireEvent.click(screen.getByRole('button', { name: 'Quiet hours start, 6:00 AM' }));
    fadeIn(screen.getByRole('radiogroup'));
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['7:00 AM', '7:15 AM']);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: '7:00 AM' }));
    expect(onChange).toHaveBeenCalledWith('07:00');
  });

  it('compares unpadded min and max in minutes on the same step grid', () => {
    select({ value: '07:15', min: '7:00', max: '7:30' });
    fireEvent.click(screen.getByRole('button', { name: /Quiet hours start/ }));
    fadeIn(screen.getByRole('radiogroup'));
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      '7:00 AM',
      '7:15 AM',
      '7:30 AM',
    ]);
    expect(screen.getByRole('radio', { checked: true }).textContent).toBe('7:15 AM');
  });

  it('offers no times when min is after max and never changes the stored value', () => {
    const onChange = select({ min: '20:00', max: '07:00' });
    fireEvent.click(screen.getByRole('button', { name: 'Quiet hours start, 8:15 PM' }));
    fadeIn(screen.getByRole('radiogroup'));
    expect(screen.queryAllByRole('radio')).toEqual([]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('times of day by the step, as HH:MM; formatted through Intl', () => {
    expect(timesOfDay(30)).toHaveLength(48);
    expect(timesOfDay(60).slice(0, 2)).toEqual(['00:00', '01:00']);
    expect(formatTime('07:05', 'en')).toBe('7:05 AM');
    expect(formatTime('19:05', 'de')).toBe('19:05');
  });
});

describe('NotificationList', () => {
  const now = Date.UTC(2026, 9, 12, 12, 0);
  const items: NotificationItem[] = [
    {
      id: 'n1',
      title: 'A note is ready',
      body: 'Open it to read.',
      at: now - 5 * 60_000,
      read: false,
    },
    {
      id: 'n2',
      title: 'Your export is ready',
      at: now - 26 * 3_600_000,
      read: true,
      icon: 'download',
    },
  ];

  it('none: says so', () => {
    render(<NotificationList items={[]} empty="Nothing new" unreadLabel="Unread" locale="en" />);
    expect(screen.getByText('Nothing new')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('a list, newest first as given; unread ones carry a labelled dot and a bolder title', () => {
    render(
      <NotificationList
        items={items}
        empty="Nothing new"
        unreadLabel="Unread"
        locale="en"
        now={now}
      />,
    );
    const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(within(first).getByRole('img', { name: 'Unread' })).toBeTruthy();
    expect(within(first).getByText('A note is ready').style.fontWeight).toBe('600');
    expect(within(first).getByText('5 minutes ago')).toBeTruthy();
    expect(within(second).queryByRole('img', { name: 'Unread' })).toBeNull();
    expect(within(second).getByText('Your export is ready').style.fontWeight).toBe('400');
    expect(within(second).getByText('yesterday')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('with onOpen, each is a button that opens it', () => {
    const onOpen = vi.fn();
    render(
      <NotificationList
        items={items}
        onOpen={onOpen}
        empty="Nothing new"
        unreadLabel="Unread"
        locale="en"
        now={now}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Your export is ready/ }));
    expect(onOpen).toHaveBeenCalledWith('n2');
  });

  it('when, through Intl: now, minutes, hours, days, then the date', () => {
    expect(formatWhen(now - 10_000, now, 'en')).toBe('now');
    expect(formatWhen(now + 10_000, now, 'en')).toBe('now');
    expect(formatWhen(now - 3 * 3_600_000, now, 'en')).toBe('3 hours ago');
    expect(formatWhen(now - 3 * 86_400_000, now, 'es')).toBe('hace 3 días');
    expect(formatWhen(now - 30 * 86_400_000, now, 'en')).toBe('Sep 12, 2026');
  });
});
