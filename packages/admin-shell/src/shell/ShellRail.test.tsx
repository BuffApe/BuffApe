// Callback and lifecycle checks; pointer targeting, sizing and native modality run in Chromium.
import { fireEvent, screen, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { ShellRail } from './ShellRail.tsx';

const prototype = HTMLDialogElement.prototype;
const originalShowModal = Object.getOwnPropertyDescriptor(prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(prototype, 'close');
const showModal = vi.fn(function (this: HTMLDialogElement) {
  this.open = true;
});
const closeModal = vi.fn(function (this: HTMLDialogElement) {
  this.open = false;
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(prototype, 'showModal', { configurable: true, value: showModal });
  Object.defineProperty(prototype, 'close', { configurable: true, value: closeModal });
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalShowModal) Object.defineProperty(prototype, 'showModal', originalShowModal);
  else Reflect.deleteProperty(prototype, 'showModal');
  if (originalClose) Object.defineProperty(prototype, 'close', originalClose);
  else Reflect.deleteProperty(prototype, 'close');
});

function draw(narrow = true, initiallyCollapsed = false) {
  vi.stubGlobal('matchMedia', () => ({
    matches: narrow,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const onClose = vi.fn();
  const onGo = vi.fn();
  function Frame() {
    const [collapsed, setCollapsed] = useState(initiallyCollapsed);
    return (
      <>
        <button id="ac-rail-toggle" type="button" aria-label="Menu" />
        <ShellRail
          label="Console"
          collapsed={collapsed}
          onClose={() => {
            onClose();
            setCollapsed(true);
          }}
          onGo={onGo}
          sections={[
            {
              key: 'people',
              items: [
                { id: 'accounts', label: 'Accounts', icon: 'users' },
                { id: 'profiles', label: 'Profiles', icon: 'user' },
              ],
            },
          ]}
        />
      </>
    );
  }
  renderIn(
    <StrictMode>
      <Frame />
    </StrictMode>,
  );
  return { onClose, onGo };
}

describe('the shell rail', () => {
  it('removes the closed phone rail from keyboard navigation', () => {
    draw(true, true);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(showModal).not.toHaveBeenCalled();
  });

  it('keeps desktop navigation in place when a screen is selected', () => {
    const { onClose, onGo } = draw(false);
    fireEvent.click(screen.getByRole('button', { name: 'Accounts' }));
    expect(onGo).toHaveBeenCalledWith('accounts');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('navigation', { name: 'Console' })).toBeTruthy();
    expect(showModal).not.toHaveBeenCalled();
  });

  it.each(['backdrop', 'close', 'navigation'])(
    'dismisses from %s and restores the toggle',
    (door) => {
      const { onClose, onGo } = draw();
      const dialog = screen.getByRole('dialog', { name: 'Console' });
      expect(showModal).toHaveBeenCalled();
      // An ordinary click inside the drawer never dismisses it.
      fireEvent.click(within(dialog).getByText('Console'));
      expect(onClose).not.toHaveBeenCalled();
      if (door === 'backdrop') fireEvent.click(dialog);
      else
        fireEvent.click(
          within(dialog).getByRole('button', {
            name: door === 'close' ? 'Collapse the menu' : 'Accounts',
          }),
        );
      expect(onClose).toHaveBeenCalledOnce();
      expect(onGo.mock.calls).toEqual(door === 'navigation' ? [['accounts']] : []);
      expect(closeModal).toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menu' }));
    },
  );

  it('turns native cancellation into a saved closed choice and restores focus', () => {
    const { onClose } = draw();
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menu' }));
  });

  it('wraps Tab at the drawer edges and leaves other keys and middle buttons alone', () => {
    draw();
    const dialog = screen.getByRole('dialog');
    const [first, middle, last] = within(dialog).getAllByRole('button');
    first?.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    middle?.focus();
    expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(dialog, { key: 'ArrowDown' })).toBe(true);
    expect(document.activeElement).toBe(middle);
  });
});
