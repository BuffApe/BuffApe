import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { StudioFrame } from './StudioFrame.tsx';

function chat(count: number) {
  const agent = {
    name: 'Agent',
    about: 'Prototype',
    messages: Array.from({ length: count }, (_, index) => ({
      from: 'you' as const,
      text: `Message ${index + 1}`,
    })),
  };
  return (open: boolean) => (
    <LoopLocale>
      <StudioFrame
        page="prototype"
        layout="wide"
        product={{ name: 'Example', branch: 'main', agent: { name: 'Agent', line: '' } }}
        level="guide"
        rail={{ form: 'places' }}
        dark={false}
        agent={agent}
        panelOpen={open}
      >
        <h1>Prototype</h1>
      </StudioFrame>
    </LoopLocale>
  );
}

it('does not render the hidden Prototype chat and keeps the draft when reopened', () => {
  const view = chat(8000);
  const { container, rerender } = render(view(false));
  const hidden = container.querySelector('[data-studio-pane="agent"]');
  expect(hidden?.childElementCount).toBe(0);
  expect(container.querySelectorAll('*').length).toBeLessThan(500);
  rerender(view(true));
  const composer = screen.getByRole('textbox');
  fireEvent.change(composer, { target: { value: 'Draft to keep' } });
  rerender(view(false));
  expect(hidden?.childElementCount).toBe(0);
  rerender(view(true));
  expect(screen.getByRole('textbox')).toHaveProperty('value', 'Draft to keep');
});

it('shows the most recent 200 messages and adds the previous page on request', () => {
  render(chat(5000)(true));
  const list = within(screen.getByRole('complementary', { name: 'Your agent' })).getByRole('list');
  const count = () => list.querySelectorAll(':scope > li').length - 1;
  const last = within(list).getByText('Message 5000');
  expect(count()).toBe(200);
  expect(within(list).getByText('Message 4801')).toBeTruthy();
  expect(within(list).queryByText('Message 4800')).toBeNull();
  fireEvent.click(within(list).getByRole('button', { name: 'Show earlier' }));
  expect(count()).toBe(400);
  expect(within(list).getByText('Message 4601')).toBeTruthy();
  expect(within(list).queryByText('Message 4600')).toBeNull();
  expect(within(list).getByText('Message 5000')).toBe(last);
});
