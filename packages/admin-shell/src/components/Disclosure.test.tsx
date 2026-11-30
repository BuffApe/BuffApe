import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Disclosure } from './Disclosure.tsx';

describe('Disclosure', () => {
  it('starts closed with a native summary button controlling a hidden, named region', () => {
    render(<Disclosure summary="Details">The detail</Disclosure>);
    const button = screen.getByRole('button', { name: 'Details' });
    const region = document.getElementById(button.getAttribute('aria-controls') as string);
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(region?.hidden).toBe(true);
    expect(region?.tagName).toBe('SECTION');
    expect(region?.getAttribute('aria-labelledby')).toBe(button.id);
    expect(screen.queryByRole('region')).toBeNull();
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.querySelector('svg')?.classList.contains('ac-mirror')).toBe(true);
  });

  it('opens and closes without moving focus, notifying the caller once per activation', () => {
    const changed = vi.fn();
    render(
      <Disclosure summary="Details" onOpenChange={changed}>
        The detail
      </Disclosure>,
    );
    const button = screen.getByRole('button');
    button.focus();
    fireEvent.click(button);
    const region = screen.getByRole('region', { name: 'Details' });
    expect(region.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(button);
    expect(button.querySelector('svg')?.classList.contains('ac-mirror')).toBe(false);
    fireEvent.click(button);
    expect(region.hidden).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it('uses defaultOpen only for its initial uncontrolled state', () => {
    const { rerender } = render(
      <Disclosure summary="Details" defaultOpen>
        Detail
      </Disclosure>,
    );
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button'));
    rerender(
      <Disclosure summary="Details" defaultOpen>
        Detail
      </Disclosure>,
    );
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('requests controlled changes and waits for the parent, including explicit false', () => {
    const changed = vi.fn();
    const { rerender } = render(
      <Disclosure summary="Details" open={false} defaultOpen onOpenChange={changed}>
        Detail
      </Disclosure>,
    );
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(changed).toHaveBeenLastCalledWith(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    rerender(
      <Disclosure summary="Details" open onOpenChange={changed}>
        Detail
      </Disclosure>,
    );
    expect(screen.getByRole('region', { name: 'Details' })).toBeTruthy();
    fireEvent.click(button);
    expect(changed.mock.calls).toEqual([[true], [false]]);
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps separate disclosures linked to their own regions and preserves hidden content', () => {
    render(
      <>
        <Disclosure summary="First">
          <input aria-label="Note" />
        </Disclosure>
        <Disclosure summary="Second">Second detail</Disclosure>
      </>,
    );
    const [first, second] = screen.getAllByRole('button');
    expect(first?.getAttribute('aria-controls')).not.toBe(second?.getAttribute('aria-controls'));
    fireEvent.click(first as HTMLElement);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Draft' } });
    fireEvent.click(first as HTMLElement);
    fireEvent.click(first as HTMLElement);
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Draft');
    expect(second?.getAttribute('aria-expanded')).toBe('false');
  });
});
