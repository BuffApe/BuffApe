import { themes, toNative } from '@buffcore/tokens';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, PinPad, type PinPadProps, ProfileGate } from './index.ts';
import { fadeIn } from './test/modal.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const color = toNative(themes.neutral).light.color;
const rgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

const labels: PinPadProps['labels'] = {
  entered: (count, length) => `${count} of ${length} digits entered`,
  delete: 'Delete',
  wrong: 'That’s not it. Try again.',
  locked: (time, seconds) => `Too many tries. Try again in ${time} (${seconds}).`,
};

const pad = (props: Partial<PinPadProps> = {}) => {
  const onChange = vi.fn();
  render(<PinPad length={4} value="" onChange={onChange} labels={labels} locale="en" {...props} />);
  return onChange;
};

describe('PinPad', () => {
  it('ready: a key adds its digit; the dots say how many are in', () => {
    const onChange = pad({ value: '12' });
    expect(screen.getByRole('img', { name: '2 of 4 digits entered' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '7' }));
    expect(onChange).toHaveBeenCalledWith('127');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('delete takes the last digit off', () => {
    const onChange = pad({ value: '123' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onChange).toHaveBeenCalledWith('12');
  });

  it('a full PIN takes no more digits', () => {
    const onChange = pad({ value: '1234' });
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ten digit keys and a delete key, numbered in the reader’s digits', () => {
    pad({ locale: 'ar-EG' });
    const keys = screen.getAllByRole('button');
    expect(keys).toHaveLength(11);
    expect(screen.getByRole('button', { name: '٧' }).textContent).toBe('٧');
  });

  it('checking: the keys wait', () => {
    const onChange = pad({ value: '1234', state: 'checking' });
    const one = screen.getByRole('button', { name: '1' });
    expect(one.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(one);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('wrong: a gentle note as an alert, never red, and the keys still work', () => {
    const onChange = pad({ state: 'wrong' });
    const note = screen.getByRole('alert');
    expect(note.textContent).toBe('That’s not it. Try again.');
    expect(note.style.color).toBe(rgb(color['attention-ink']));
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    expect(onChange).toHaveBeenCalledWith('3');
  });

  it('locked: the keys wait, the note counts down through Intl, and unlocking tells the caller', () => {
    vi.useFakeTimers({ now: 0 });
    const onUnlocked = vi.fn();
    const onChange = pad({ state: 'locked', lockedUntil: 30_000, onUnlocked });
    expect(screen.getByRole('alert').textContent).toBe('Too many tries. Try again in 0:30 (30).');
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByRole('alert').textContent).toBe('Too many tries. Try again in 0:20 (20).');
    act(() => vi.advanceTimersByTime(20_000));
    expect(onUnlocked).toHaveBeenCalledOnce();
  });
});

describe('ProfileGate', () => {
  it('one dialog named by the product label, with its line, the keypad and the other ways through', () => {
    const onClose = vi.fn();
    const onForgot = vi.fn();
    render(
      <ProfileGate
        title="Family settings"
        message="Enter the family PIN."
        onClose={onClose}
        closeLabel="Close"
        actions={
          <Button variant="ghost" onPress={onForgot}>
            Forgot PIN?
          </Button>
        }
        length={4}
        value="1"
        onChange={vi.fn()}
        state="wrong"
        labels={labels}
        locale="en"
      />,
    );
    fadeIn(screen.getByText('Enter the family PIN.'));
    const dialog = screen.getByRole('dialog', { name: 'Family settings' });
    expect(within(dialog).getByRole('img', { name: '1 of 4 digits entered' })).toBeTruthy();
    expect(within(dialog).getByRole('alert').textContent).toBe('That’s not it. Try again.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Forgot PIN?' }));
    expect(onForgot).toHaveBeenCalledOnce();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
    expect(onClose).toHaveBeenCalled();
  });

  it('closed, it shows nothing', () => {
    render(
      <ProfileGate
        open={false}
        title="Family settings"
        onClose={vi.fn()}
        closeLabel="Close"
        length={4}
        value=""
        onChange={vi.fn()}
        labels={labels}
        locale="en"
      />,
    );
    expect(screen.queryByText('Family settings')).toBeNull();
  });
});
