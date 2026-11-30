import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { Composer } from './Composer.tsx';
import { useTurnDraft } from './useTurnDraft.ts';

function FocusComposer({ send }: { send: (text: string) => Promise<boolean> }) {
  const draft = useTurnDraft('brief', 'idle', send);
  return (
    <>
      <button type="button" onClick={() => draft.answer('Who will use this?')}>
        Answer in chat
      </button>
      <Composer
        agent={{
          name: 'Claude Code',
          about: 'Brief',
          messages: [],
          turn: { composer: draft.composer },
        }}
        onSend={draft.send}
      />
    </>
  );
}

it('focuses the box with question context and sends nothing until the person answers', async () => {
  const send = vi.fn(async () => true);
  render(
    <LoopLocale>
      <FocusComposer send={send} />
    </LoopLocale>,
  );
  const box = screen.getByRole('textbox');
  fireEvent.change(box, { target: { value: 'Small teams' } });
  fireEvent.click(screen.getByRole('button', { name: 'Answer in chat' }));
  expect(document.activeElement).toBe(box);
  expect(screen.getByText('Who will use this?')).toBeTruthy();
  expect(box).toHaveProperty('value', 'Small teams');
  expect(send).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })));
  expect(send).toHaveBeenCalledExactlyOnceWith('Who will use this?\n\nSmall teams');
  expect(box).toHaveProperty('value', '');
});
