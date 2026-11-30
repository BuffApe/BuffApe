import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ActionBar,
  Button,
  IconButton,
  OptionList,
  SettingRow,
  Sheet,
  Switch,
  Text,
} from './index.ts';
import { fadeIn } from './test/modal.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('The focus ring shows for the keyboard only', () => {
  /**
   * What the browser says about `:focus-visible`: true after Tab, false after a tap or click.
   * (jsdom only guesses from the events it saw, so the tests answer as a browser does.)
   */
  const browserSays = (visible: boolean) => {
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return selector === ':focus-visible' ? visible : matches.call(this, selector);
    });
  };
  const ring = (el: HTMLElement) => el.style.outlineWidth !== '0px';

  const controls: [string, ReactElement, () => HTMLElement][] = [
    ['Button', <Button key="b">Check</Button>, () => screen.getByRole('button')],
    ['IconButton', <IconButton key="i" icon="x" label="Close" />, () => screen.getByRole('button')],
    ['Switch', <Switch key="s" label="Sounds" />, () => screen.getByRole('switch')],
    [
      'SettingRow',
      <SettingRow key="r" label="Language" onPress={() => undefined} />,
      () => screen.getByRole('button'),
    ],
    [
      'OptionList',
      <OptionList key="o" label="Language" options={[{ id: 'en', label: 'English' }]} />,
      () => screen.getByRole('radio'),
    ],
  ];

  it.each(controls)('%s: a tap or click leaves no ring', (_, ui, find) => {
    render(ui);
    const control = find();
    browserSays(false);
    fireEvent.pointerDown(control);
    act(() => control.focus());
    fireEvent.pointerUp(control);
    expect(document.activeElement).toBe(control);
    expect(ring(control)).toBe(false);
  });

  it.each(controls)('%s: keyboard focus shows the ring, and blur takes it away', (_, ui, find) => {
    render(ui);
    const control = find();
    browserSays(true);
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => control.focus());
    expect(ring(control)).toBe(true);
    act(() => control.blur());
    expect(ring(control)).toBe(false);
  });

  it('a tapped Check that turns off while it waits shows no ring', () => {
    const { rerender } = render(<Button>Check</Button>);
    const check = screen.getByRole('button', { name: 'Check' });
    browserSays(false);
    act(() => check.focus());
    rerender(<Button loading>Check</Button>);
    expect(ring(check)).toBe(false);
  });

  it('an engine without `:focus-visible` shows every focus', () => {
    render(<Button>Check</Button>);
    const check = screen.getByRole('button', { name: 'Check' });
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      if (selector === ':focus-visible') throw new SyntaxError(selector);
      return matches.call(this, selector);
    });
    act(() => check.focus());
    expect(ring(check)).toBe(true);
  });
});

describe('Feedback is announced once', () => {
  /** A product's feedback: its own status, as a tutoring app's Feedback is. */
  const feedback = (
    <View role="status" aria-live="polite">
      <Text>Not yet. Count the hops again.</Text>
    </View>
  );

  it("a toned bar doesn't wrap a product's status in a second live region", () => {
    const { container } = render(
      <ActionBar tone="attention" status={feedback} primary={<Button>Check</Button>} />,
    );
    const [only, ...more] = screen.getAllByRole('status');
    expect(more).toHaveLength(0);
    expect(only?.textContent).toBe('Not yet. Count the hops again.');
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
    // The buttons are never inside a live region.
    expect(only?.contains(screen.getByRole('button', { name: 'Check' }))).toBe(false);
  });

  it('status words are one polite status, toned or not, and the buttons stay outside it', () => {
    for (const tone of ['success', undefined] as const) {
      const { container } = render(
        <ActionBar
          {...(tone ? { tone } : {})}
          status="Saved"
          primary={<Button>Save note</Button>}
        />,
      );
      const status = screen.getByRole('status');
      expect(status.textContent).toBe('Saved');
      expect(status.getAttribute('aria-live')).toBe('polite');
      expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
      expect(within(status).queryByRole('button')).toBeNull();
      cleanup();
    }
  });

  it('a bar with no status has no live region', () => {
    const { container } = render(<ActionBar tone="success" primary={<Button>Next</Button>} />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.querySelector('[aria-live]')).toBeNull();
  });
});

describe('One dialog per sheet', () => {
  it('once it has appeared, a sheet is one dialog, named by its title', () => {
    render(
      <Sheet title="Paused" onClose={vi.fn()} closeLabel="Close">
        <Text>Your place is saved.</Text>
      </Sheet>,
    );
    fadeIn(screen.getByText('Your place is saved.'));
    const [dialog, ...more] = screen.getAllByRole('dialog');
    expect(more).toHaveLength(0);
    expect(dialog?.getAttribute('aria-label')).toBe('Paused');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Paused' })).toBe(dialog);
    expect(within(dialog as HTMLElement).getByText('Your place is saved.')).toBeTruthy();
    expect(within(dialog as HTMLElement).getByRole('heading', { name: 'Paused' })).toBeTruthy();
  });

  it('a sheet over a sheet: only the top one is a dialog', () => {
    render(
      <>
        <Sheet title="Paused">
          <Text>Under</Text>
        </Sheet>
        <Sheet title="Conversation">
          <Text>Over</Text>
        </Sheet>
      </>,
    );
    fadeIn(screen.getByText('Under'));
    fadeIn(screen.getByText('Over'));
    const [dialog, ...more] = screen.getAllByRole('dialog');
    expect(more).toHaveLength(0);
    expect(dialog?.getAttribute('aria-label')).toBe('Conversation');
  });
});
