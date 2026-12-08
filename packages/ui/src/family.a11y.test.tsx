import type { NativeTheme } from '@buffcore/tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  BigChoice,
  DeviceCode,
  NotificationList,
  PinPad,
  type PinPadProps,
  ProfileGate,
  ProfilePicker,
  TimeSelect,
} from './index.ts';
import { drawIn, everyMode, resetMode, unreadable } from './test/readable.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
afterAll(resetMode);

const labels: PinPadProps['labels'] = {
  entered: (count, length) => `${count} of ${length}`,
  delete: 'Delete',
  wrong: 'Not that one',
  locked: (time) => `Wait ${time}`,
};
const now = Date.UTC(2026, 9, 12, 12);

/** Every component in every state, on one screen. */
function Gallery() {
  return (
    <>
      <BigChoice icon="users" title="Family device" sub="Each person picks a profile" />
      <DeviceCode
        mode="show"
        code="482917"
        expiresAt={now + 600_000}
        codeLabel={(d) => d}
        expiresLabel={(time) => `Expires in ${time}`}
        expiredLabel="Expired"
        locale="en"
      />
      <DeviceCode
        mode="show"
        code="111222"
        expiresAt={now - 1}
        codeLabel={(d) => d}
        expiresLabel={(time) => time}
        expiredLabel="Expired"
        locale="en"
      />
      <DeviceCode
        mode="enter"
        length={6}
        value="48"
        onChange={vi.fn()}
        label="Code"
        error="Didn’t work"
      />
      <ProfilePicker
        title="Who?"
        profiles={['Ada', 'Bo', 'Cy', 'Di', 'Ed'].map((name) => ({ id: name, name }))}
        onPick={vi.fn()}
        gateLabel="Gate"
        onGate={vi.fn()}
        locale="en"
      />
      {(['ready', 'checking', 'wrong'] as const).map((state) => (
        <PinPad
          key={state}
          length={4}
          value="12"
          onChange={vi.fn()}
          state={state}
          labels={labels}
          locale="en"
        />
      ))}
      <PinPad
        length={4}
        value=""
        onChange={vi.fn()}
        state="locked"
        lockedUntil={now + 30_000}
        labels={labels}
        locale="en"
      />
      <TimeSelect label="Start" value="20:00" onChange={vi.fn()} closeLabel="Close" locale="en" />
      <TimeSelect
        label="End"
        value="07:00"
        onChange={vi.fn()}
        closeLabel="Close"
        locale="en"
        disabled
      />
      <NotificationList
        items={[
          { id: 'a', title: 'Unread one', body: 'Body', at: now - 60_000, read: false },
          { id: 'b', title: 'Read one', at: now - 86_400_000, read: true },
        ]}
        onOpen={vi.fn()}
        empty="None"
        unreadLabel="Unread"
        locale="en"
        now={now}
      />
      <NotificationList items={[]} empty="None" unreadLabel="Unread" locale="en" />
      <ProfileGate
        title="Gate"
        message="Enter the PIN"
        onClose={vi.fn()}
        closeLabel="Close"
        length={4}
        value=""
        onChange={vi.fn()}
        labels={labels}
        locale="en"
      />
    </>
  );
}

describe('The app components read well and are easy to hit, in every theme and mode', () => {
  it.each(everyMode())('%s: every word and icon has its contrast', (name, theme) => {
    vi.useFakeTimers({ now });
    drawIn(name, theme);
    render(<Gallery />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(unreadable(document.body, theme)).toEqual([]);
  });

  it.each(everyMode())('%s: every control is at least the touch target', (name, theme) => {
    vi.useFakeTimers({ now });
    drawIn(name, theme);
    render(<Gallery />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    const small = [...document.querySelectorAll<HTMLElement>('[role="button"], [role="radio"]')]
      .filter((el) => {
        const tall = Math.max(
          Number.parseFloat(el.style.minHeight) || 0,
          Number.parseFloat(el.style.height) || 0,
        );
        const wide = Number.parseFloat(el.style.width);
        // A width in % or none stretches with its row; one in points must be a target too.
        return (
          tall < theme.size.target || (el.style.width.endsWith('px') && wide < theme.size.target)
        );
      })
      .map((el) => el.getAttribute('aria-label') ?? el.textContent);
    expect(small).toEqual([]);
  });
});

describe('The readability check itself', () => {
  it('catches words too faint for their ground', () => {
    const [name, theme] = everyMode()[0] as [string, NativeTheme];
    drawIn(name, theme);
    render(
      <div style={{ backgroundColor: theme.color['surface-page'] }}>
        <span style={{ color: theme.color['surface-hover'] }}>faint</span>
        <svg stroke={theme.color['surface-page']} />
      </div>,
    );
    expect(unreadable(document.body, theme)).toHaveLength(2);
  });
});
