import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../test/helpers.tsx';
import { Button } from './Button.tsx';
import { Sheet } from './Sheet.tsx';

describe('Sheet body', () => {
  it('shows border-token dividers for overflow and scroll position, with none for short content', () => {
    renderIn(
      <Sheet title="Review" onClose={vi.fn()} footer={<Button>Approve</Button>}>
        <p>Details</p>
      </Sheet>,
    );
    const body = sheetBody();
    const footer = 'inset 0 calc(-1 * var(--border-width-hairline)) 0 var(--border-hairline)';
    const header = 'inset 0 var(--border-width-hairline) 0 var(--border-hairline)';
    expect(body.style.boxShadow).toBe('');
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 300 });
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe(footer);
    body.scrollTop = 25;
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe(`${header}, ${footer}`);
    body.scrollTop = 200;
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe(`${header}, ${footer}`);
    body.scrollTop = 0;
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe(footer);
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 100 });
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe('');
  });

  it('does not draw an action-row divider without actions', () => {
    renderIn(
      <Sheet title="Details" onClose={vi.fn()}>
        <p>Details</p>
      </Sheet>,
    );
    const body = sheetBody();
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 300 });
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe('');
    body.scrollTop = 25;
    fireEvent.scroll(body);
    expect(body.style.boxShadow).toBe(
      'inset 0 var(--border-width-hairline) 0 var(--border-hairline)',
    );
  });

  it('keeps the body in the named dialog without adding a landmark or short-body tab stop', () => {
    renderIn(
      <Sheet title="Review" onClose={vi.fn()} footer={<Button>Approve</Button>}>
        <p>Details</p>
        <input aria-label="Note" />
      </Sheet>,
    );
    const body = sheetBody();
    expect(body.tagName).toBe('DIV');
    expect(body.hasAttribute('role')).toBe(false);
    expect(body.hasAttribute('aria-label')).toBe(false);
    expect(screen.queryByRole('region', { name: 'Review' })).toBeNull();
    expect(body.contains(screen.getByText('Details'))).toBe(true);
    expect(body.contains(screen.getByRole('textbox'))).toBe(true);
    expect(body.contains(screen.getByRole('heading'))).toBe(false);
    expect(body.contains(screen.getByRole('button', { name: 'Approve' }))).toBe(false);
    body.focus();
    expect(document.activeElement).toBe(body);
    expect(body.tabIndex).toBe(-1);
    expect(screen.getByRole('button', { name: 'Approve' }).tabIndex).toBe(0);
  });

  it('keeps a body without footer actions readable', () => {
    renderIn(
      <Sheet title="Details" onClose={vi.fn()}>
        <p>Short content</p>
      </Sheet>,
    );
    expect(sheetBody().textContent).toBe('Short content');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('observes the body and its content, updating overflow and cleaning up on close', () => {
    let resize = () => {};
    const observed: Element[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe(el: Element) {
          observed.push(el);
        }
        disconnect = disconnect;
      },
    );
    try {
      const { unmount } = renderIn(
        <Sheet title="Review" onClose={vi.fn()}>
          <p>Details</p>
        </Sheet>,
      );
      const body = sheetBody();
      expect(observed).toEqual([body, body.firstElementChild]);
      Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
      Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 200 });
      act(resize);
      expect(body.tabIndex).toBe(0);
      Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 100 });
      act(resize);
      expect(body.tabIndex).toBe(-1);
      unmount();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function sheetBody(): HTMLElement {
  const body = screen.getByRole('dialog').children[1];
  if (!(body instanceof HTMLElement)) throw new Error('Expected the scrolling body');
  return body;
}
