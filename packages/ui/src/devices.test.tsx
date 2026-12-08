import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BigChoice, DeviceCode, formatWait, ProfilePicker } from './index.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('BigChoice', () => {
  it('is one button named by its title and line, and answers a press', () => {
    const onPress = vi.fn();
    render(
      <BigChoice
        icon="users"
        title="Set up for the family"
        sub="Each person picks their profile"
        onPress={onPress}
      />,
    );
    const choice = screen.getByRole('button', { name: /Set up for the family/ });
    expect(choice.textContent).toContain('Each person picks their profile');
    fireEvent.click(choice);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('without a line, shows the title alone', () => {
    render(<BigChoice icon="user" title="Just me" />);
    expect(screen.getByRole('button').textContent).toBe('Just me');
  });
});

describe('DeviceCode, shown', () => {
  const show = (expiresAt: number, onExpired = vi.fn()) =>
    render(
      <DeviceCode
        mode="show"
        code="482917"
        expiresAt={expiresAt}
        codeLabel={(digits) => `Code ${digits}`}
        expiresLabel={(time, seconds) => `Expires in ${time} (${seconds})`}
        expiredLabel="This code has expired"
        onExpired={onExpired}
        locale="en"
      />,
    );

  it('shows the code in halves, says each digit, and counts down through Intl', () => {
    vi.useFakeTimers({ now: 0 });
    show(10 * 60_000);
    expect(screen.getByText('482 917')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Code 4 8 2 9 1 7' })).toBeTruthy();
    expect(screen.getByText('Expires in 10:00 (600)')).toBeTruthy();
    act(() => vi.advanceTimersByTime(61_000));
    expect(screen.getByText('Expires in 8:59 (539)')).toBeTruthy();
  });

  it('expires: says so, greys the code, and tells the caller once', () => {
    vi.useFakeTimers({ now: 0 });
    const onExpired = vi.fn();
    show(3000, onExpired);
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText('This code has expired')).toBeTruthy();
    expect(screen.getByText('482 917').style.textDecorationLine).toBe('line-through');
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it('a code already past its time shows expired at once', () => {
    vi.useFakeTimers({ now: 10_000 });
    const onExpired = vi.fn();
    show(5000, onExpired);
    expect(screen.getByText('This code has expired')).toBeTruthy();
    act(() => vi.advanceTimersByTime(5000));
    expect(onExpired).not.toHaveBeenCalled();
  });

  it('reads a wait as people do through Intl, 0:30 and 9:59, with hours past an hour', () => {
    expect(formatWait(30, 'en')).toBe('0:30');
    expect(formatWait(599, 'es')).toBe('9:59');
    expect(formatWait(3600 + 61, 'en')).toBe('1:01:01');
    expect(formatWait(30, 'ar-EG')).toMatch(/^[٠-٩]:[٠-٩]{2}$/);
  });

  it('falls back to a clock, 00:30, where the platform has no DurationFormat', () => {
    const intl = Intl as { DurationFormat?: unknown };
    const real = intl.DurationFormat;
    intl.DurationFormat = undefined;
    try {
      expect(formatWait(30, 'en')).toBe('00:30');
      expect(formatWait(3600 + 61, 'en')).toBe('01:01:01');
    } finally {
      intl.DurationFormat = real;
    }
  });
});

describe('DeviceCode, entered', () => {
  const enter = (value: string, extra: { error?: string } = {}) => {
    const onChange = vi.fn();
    const onComplete = vi.fn();
    render(
      <DeviceCode
        mode="enter"
        length={6}
        value={value}
        onChange={onChange}
        onComplete={onComplete}
        label="Code from the other device"
        help="Six digits"
        {...extra}
      />,
    );
    return { onChange, onComplete, field: screen.getByLabelText('Code from the other device') };
  };

  it('keeps digits only, no more than the length', () => {
    const { onChange, onComplete, field } = enter('');
    fireEvent.change(field, { target: { value: '48-29 17 55' } });
    expect(onChange).toHaveBeenLastCalledWith('482917');
    expect(onComplete).toHaveBeenCalledWith('482917');
    expect(field.getAttribute('inputmode')).toBe('numeric');
    expect(field.getAttribute('autocomplete')).toBe('one-time-code');
  });

  it('a partial code is not complete', () => {
    const { onChange, onComplete, field } = enter('48');
    fireEvent.change(field, { target: { value: '482' } });
    expect(onChange).toHaveBeenLastCalledWith('482');
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('a wrong or expired code shows why', () => {
    const { field } = enter('482917', { error: 'That code didn’t work' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('That code didn’t work')).toBeTruthy();
  });
});

describe('ProfilePicker', () => {
  const profiles = [
    { id: 'p1', name: 'Ada' },
    { id: 'p2', name: 'élodie' },
    { id: 'p3', name: 'Kai' },
  ];

  it('a card per profile, named and lettered; a tap picks it', () => {
    const onPick = vi.fn();
    render(
      <ProfilePicker
        locale="en"
        title="Who’s using this device?"
        profiles={profiles}
        onPick={onPick}
        gateLabel="Family settings"
        onGate={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Who’s using this device?' }),
    ).toBeTruthy();
    expect(screen.getByText('É')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kai' }));
    expect(onPick).toHaveBeenCalledWith('p3');
  });

  it('without a locale, it still renders each initial in the device language', () => {
    render(
      <ProfilePicker
        title="Who?"
        profiles={[{ id: 'p1', name: 'kai' }]}
        onPick={vi.fn()}
        gateLabel="Gate"
        onGate={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'kai' })).toBeTruthy();
    expect(screen.getByText('K')).toBeTruthy();
  });

  it("capitalises each initial in the reader's language: Turkish ilker is İ", () => {
    render(
      <ProfilePicker
        locale="tr"
        title="Kim?"
        profiles={[{ id: 'p1', name: 'ilker' }]}
        onPick={vi.fn()}
        gateLabel="Üyeler"
        onGate={vi.fn()}
      />,
    );
    expect(screen.getByText('İ')).toBeTruthy();
    expect(screen.queryByText('I')).toBeNull();
  });

  it('neighbours get different tones', () => {
    render(
      <ProfilePicker
        locale="en"
        title="Who?"
        profiles={profiles}
        onPick={vi.fn()}
        gateLabel="Gate"
        onGate={vi.fn()}
      />,
    );
    const [a, b] = ['A', 'É'].map((letter) => screen.getByText(letter).style.color);
    expect(a).not.toBe(b);
  });

  it('the gate button carries the product name and opens the gate', () => {
    const onGate = vi.fn();
    render(
      <ProfilePicker
        locale="en"
        title="Who?"
        profiles={[]}
        onPick={vi.fn()}
        gateLabel="Family settings"
        onGate={onGate}
        art={<span>art</span>}
      />,
    );
    expect(screen.getByText('art')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Family settings' }));
    expect(onGate).toHaveBeenCalledOnce();
  });
});
