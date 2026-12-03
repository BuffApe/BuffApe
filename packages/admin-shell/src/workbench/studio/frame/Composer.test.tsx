import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { Composer } from './Composer.tsx';

function composer(send = vi.fn(), running?: boolean) {
  render(
    <I18nProvider
      translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' })}
    >
      <Composer agent={{ name: 'Codex', about: 'Brief', messages: [], running }} onSend={send} />
    </I18nProvider>,
  );
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '  My brief  ' } });
  return { input, send };
}

describe('composer keyboard', () => {
  it('clears the box at once, blocks double sends, and puts failed words back before words typed meanwhile', async () => {
    let resolve!: (result: boolean) => void;
    const send = vi.fn(
      () =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    const { input } = composer(send);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(send).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { value: 'More words' } });
    await act(async () => resolve(false));
    expect(input).toHaveProperty('value', '  My brief  \n\nMore words');
  });

  it.each([false, true])(
    'gives the words back on refusal (rejected promise: %s)',
    async (reject) => {
      let settle!: () => void;
      const send = vi.fn(
        () =>
          new Promise<boolean>((done, fail) => {
            settle = () => (reject ? fail(new Error('refused')) : done(false));
          }),
      );
      const { input } = composer(send);
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(input).toHaveProperty('value', '');
      await act(async () => settle());
      expect(input).toHaveProperty('value', '  My brief  ');
    },
  );

  it('stays clear after an asynchronous success', async () => {
    const { input } = composer(vi.fn(async () => true));
    await act(async () => fireEvent.keyDown(input, { key: 'Enter' }));
    expect(input).toHaveProperty('value', '');
  });

  it('disables Send during a turn and keeps Enter in the draft without a newline', () => {
    const { input, send } = composer(vi.fn(), true);
    const button = screen.getByRole('button', { name: 'Send' });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.click(button);
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
    expect(input).toHaveProperty('value', '  My brief  ');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends trimmed text on Enter, prevents the newline and clears the draft', () => {
    const { input, send } = composer();
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
    expect(send).toHaveBeenCalledExactlyOnceWith('My brief');
    expect(input).toHaveProperty('value', '');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(send).toHaveBeenCalledOnce();
    expect(screen.getByText('Enter to send · it works on a branch, never on main')).toBeTruthy();
  });

  it('leaves Shift+Enter to the textarea for a newline', () => {
    const { input, send } = composer();
    expect(fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'My brief\nAnother line' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(send).toHaveBeenCalledWith('My brief\nAnother line');
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])(
    'does not send during composition: %j',
    (event) => {
      const { input, send } = composer();
      expect(fireEvent.keyDown(input, { key: 'Enter', ...event })).toBe(true);
      expect(send).not.toHaveBeenCalled();
      expect(input).toHaveProperty('value', '  My brief  ');
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(send).toHaveBeenCalledWith('My brief');
    },
  );
});
