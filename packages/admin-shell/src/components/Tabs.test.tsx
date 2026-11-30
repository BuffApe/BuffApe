import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';
import { Tabs } from './Tabs.tsx';

const tabs = [
  ['first', 'First'],
  ['second', 'Second'],
] as const;

describe('tab states', () => {
  it('keeps disabled labels readable, disables each tab, and ignores presses', () => {
    const onChange = vi.fn();
    render(
      <>
        <Tabs disabled tabs={tabs} value="first" onChange={onChange} />
        <Button disabled>Reference</Button>
      </>,
    );
    const reference = screen.getByRole('button', { name: 'Reference' });
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveProperty('disabled', true);
      expect(tab.getAttribute('aria-disabled')).toBe('true');
      for (const property of ['background', 'fontWeight', 'cursor'] as const) {
        expect(tab.style[property]).toBe(reference.style[property]);
      }
      expect(tab.style.color).toBe('var(--text-muted)');
      expect(tab.style.borderBlockEnd).toContain('var(--border-control)');
      fireEvent.click(tab);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('wraps labels within a large target in both dimensions', () => {
    render(<Tabs tabs={tabs} value="first" />);
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.style.minBlockSize).toBe('var(--control-lg)');
      expect(tab.style.minInlineSize).toBe('var(--control-lg)');
      expect(tab.style.maxInlineSize).toBe('100%');
      expect(tab.style.overflowWrap).toBe('anywhere');
      expect(tab.style.whiteSpace).toBe('normal');
    }
  });

  it('moves selection and focus with arrows, Home and End, with one tab stop', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Tabs tabs={tabs} value="first" onChange={onChange} />);
    const [first, second] = screen.getAllByRole('tab') as [HTMLButtonElement, HTMLButtonElement];
    expect(first.tabIndex).toBe(0);
    expect(second.tabIndex).toBe(-1);
    first.focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'End']) {
      fireEvent.keyDown(first, { key });
      expect(onChange).toHaveBeenLastCalledWith('second');
      expect(document.activeElement).toBe(second);
    }
    fireEvent.keyDown(second, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('first');
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(second, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('first');
    rerender(<Tabs tabs={tabs} value="second" onChange={onChange} />);
    expect(first.tabIndex).toBe(-1);
    expect(second.tabIndex).toBe(0);
  });

  it('follows RTL direction and ignores other keys or disabled keyboard presses', () => {
    const onChange = vi.fn();
    const three = [...tabs, ['third', 'Third']] as const;
    const { rerender } = render(<Tabs tabs={three} value="first" onChange={onChange} />);
    const first = screen.getAllByRole('tab')[0] as HTMLButtonElement;
    first.style.direction = 'rtl';
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('third');
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('second');
    onChange.mockClear();
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(onChange).not.toHaveBeenCalled();
    rerender(<Tabs disabled tabs={three} value="first" onChange={onChange} />);
    fireEvent.keyDown(first, { key: 'End' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps enabled tabs interactive without disabled attributes', () => {
    const onChange = vi.fn();
    render(<Tabs tabs={tabs} value="first" onChange={onChange} />);
    const second = screen.getByRole('tab', { name: 'Second' });
    expect(second).toHaveProperty('disabled', false);
    expect(second.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(second);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('second');
  });

  it('keeps the enabled drawing unchanged', () => {
    expect(
      renderToStaticMarkup(<Tabs tabs={tabs} value="first" label="Views" onChange={() => {}} />),
    ).toMatchInlineSnapshot(
      `"<div role="tablist" aria-label="Views" style="display:flex;gap:var(--space-1);flex-wrap:wrap;border-block-end:var(--border-width-hairline) solid var(--border-hairline)"><button role="tab" type="button" aria-selected="true" tabindex="0" style="border:0;background:transparent;padding:var(--space-2) var(--space-3);min-block-size:var(--control-lg);min-inline-size:var(--control-lg);max-inline-size:100%;box-sizing:border-box;overflow-wrap:anywhere;white-space:normal;line-height:var(--line-height-body-sm);font-family:var(--font-body);font-size:var(--font-size-label);font-weight:var(--weight-semibold);color:var(--brand-ink);border-block-end:var(--border-width-selected) solid var(--brand-solid);margin-block-end:-1px;cursor:pointer">First</button><button role="tab" type="button" aria-selected="false" tabindex="-1" style="border:0;background:transparent;padding:var(--space-2) var(--space-3);min-block-size:var(--control-lg);min-inline-size:var(--control-lg);max-inline-size:100%;box-sizing:border-box;overflow-wrap:anywhere;white-space:normal;line-height:var(--line-height-body-sm);font-family:var(--font-body);font-size:var(--font-size-label);font-weight:var(--weight-semibold);color:var(--text-muted);border-block-end:var(--border-width-selected) solid transparent;margin-block-end:-1px;cursor:pointer">Second</button></div>"`,
    );
  });
});
