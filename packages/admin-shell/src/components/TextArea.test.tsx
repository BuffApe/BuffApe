import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TextArea } from './TextArea.tsx';

afterEach(() => vi.restoreAllMocks());

function measure() {
  vi.spyOn(HTMLTextAreaElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
  vi.spyOn(HTMLTextAreaElement.prototype, 'offsetHeight', 'get').mockReturnValue(44);
  vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLTextAreaElement,
  ) {
    return this.value.length * 40;
  });
}

it('grows only on opt-in, stops at a third of the panel and shrinks back to its rows', () => {
  measure();
  const view = (value: string) => (
    <aside>
      <TextArea label="Message" value={value} autoGrow rows={2} />
    </aside>
  );
  const ui = render(view(''));
  const input = screen.getByRole('textbox') as HTMLTextAreaElement;
  vi.spyOn(input.closest('aside') as HTMLElement, 'clientHeight', 'get').mockReturnValue(600);
  expect(input.style.blockSize).toBe('');
  ui.rerender(view('abc'));
  expect(input.style.blockSize).toBe('124px');
  expect(input.style.overflowY).toBe('hidden');
  ui.rerender(view('abcdefgh'));
  expect(input.style.blockSize).toBe('200px');
  expect(input.style.overflowY).toBe('auto');
  ui.rerender(view('ab'));
  expect(input.style.blockSize).toBe('84px');
  ui.rerender(view(''));
  expect(input.style.blockSize).toBe('');
  expect(input.style.overflowY).toBe('');
});

it('keeps default textarea sizing and manual resizing even with long text', () => {
  measure();
  const ui = render(<TextArea label="Note" value="abcdefgh" />);
  const input = screen.getByRole('textbox') as HTMLTextAreaElement;
  expect(input.rows).toBe(4);
  expect(input.style.blockSize).toBe('');
  expect(input.style.overflowY).toBe('');
  expect(input.style.resize).toBe('vertical');
  ui.rerender(<TextArea label="Note" value="abcdefghijk" />);
  expect(input.style.blockSize).toBe('');
});
