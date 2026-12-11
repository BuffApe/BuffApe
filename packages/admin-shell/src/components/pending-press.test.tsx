import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';
import { IconButton } from './IconButton.tsx';

function deferred() {
  let resolve!: () => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

it.each(['resolve', 'reject'] as const)(
  'Button: a promise from onClick shows loading at once, ignores a second press, and ends on %s',
  async (end) => {
    const work = deferred();
    const onClick = vi.fn(() => work.promise);
    render(<Button onClick={onClick}>Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement;
    fireEvent.click(button);
    // Synchronously after the press: no await between the click and the busy look.
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    // Not the disabled attribute, which would drop focus to the page.
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    await act(async () => {
      if (end === 'resolve') work.resolve();
      else work.reject(new Error('refused'));
      await work.promise.catch(() => undefined);
    });
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(2);
  },
);

it('Button: a plain onClick stays as it was, and loading and disabled still hold', () => {
  const onClick = vi.fn();
  const { rerender } = render(<Button onClick={onClick}>Go</Button>);
  const button = screen.getByRole('button', { name: 'Go' }) as HTMLButtonElement;
  fireEvent.click(button);
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(2);
  expect(button.getAttribute('aria-busy')).toBeNull();
  rerender(
    <Button loading onClick={onClick}>
      Go
    </Button>,
  );
  expect(button.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(button);
  rerender(
    <Button disabled onClick={onClick}>
      Go
    </Button>,
  );
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(2);
});

it('IconButton: a promise from onClick turns it off until it settles', async () => {
  const work = deferred();
  const onClick = vi.fn(() => work.promise);
  render(<IconButton icon="play" label="Play" onClick={onClick} />);
  const button = screen.getByRole('button', { name: 'Play' }) as HTMLButtonElement;
  fireEvent.click(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(button.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
  await act(async () => {
    work.resolve();
    await work.promise;
  });
  expect(button.getAttribute('aria-disabled')).toBeNull();
});

function Form({ onSubmit, work }: { onSubmit: () => void; work: () => Promise<void> }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <input aria-label="Name" />
      <Button type="submit" onClick={work}>
        Save
      </Button>
    </form>
  );
}

it('a pending submit Button cancels another submit, from a click or from Enter in a field', async () => {
  const work = deferred();
  const onSubmit = vi.fn();
  render(<Form onSubmit={onSubmit} work={() => work.promise} />);
  const button = screen.getByRole('button', { name: 'Save' });
  fireEvent.click(button);
  expect(onSubmit).toHaveBeenCalledTimes(1);
  // A second click: its default (the submit) is cancelled.
  expect(fireEvent.click(button)).toBe(false);
  // Enter in a field: jsdom has no implicit submission, so the click the browser sends to the
  // form's default button is sent here, after the key.
  const field = screen.getByRole('textbox', { name: 'Name' });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(fireEvent.click(button)).toBe(false);
  expect(onSubmit).toHaveBeenCalledTimes(1);
  await act(async () => {
    work.resolve();
    await work.promise;
  });
  fireEvent.click(button);
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

it.each(['Enter', ' '])(
  'keyboard %j on a focused pending Button does nothing and keeps focus',
  async (key) => {
    const work = deferred();
    const onClick = vi.fn(() => work.promise);
    render(<Button onClick={onClick}>Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' });
    button.focus();
    fireEvent.click(button);
    // A browser turns Enter (key down) and Space (key up) on a button into a click; jsdom does not,
    // so the activation click follows the key here.
    fireEvent.keyDown(button, { key });
    fireEvent.keyUp(button, { key });
    expect(fireEvent.click(button)).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
    await act(async () => {
      work.resolve();
      await work.promise;
    });
  },
);

it("pending wins over a caller's aria-disabled, which holds again once the work settles", async () => {
  const work = deferred();
  render(
    <Button aria-disabled={false} onClick={() => work.promise}>
      Go
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Go' });
  expect(button.getAttribute('aria-disabled')).toBe('false');
  fireEvent.click(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  await act(async () => {
    work.resolve();
    await work.promise;
  });
  expect(button.getAttribute('aria-disabled')).toBe('false');
});
