// Where the 0.8.42 pieces sit: Skip permission prompts as its own row while Autopilot is chosen, the
// page's primary going quiet while a permission card waits, the card's answer folding, the phone's
// sheet naming the level, and a reply's scene links as buttons.
import type { Chat } from '@buffcore/contracts/workbench';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../../components/Button.tsx';
import { QuietPrimary } from '../../../components/look.ts';
import type { StudioActions } from '../../app/actions.ts';
import { useAskCard } from '../../app/ask-card.ts';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { LevelChoices } from './LevelChoices.tsx';
import { ModePill } from './ModePill.tsx';
import { PanelEnd } from './PanelNotice.tsx';
import { SettingsSheet } from './SettingsSheet.tsx';

afterEach(cleanup);

const asking = {
  id: '6f1d3c2e-0b1a-4c5d-8e9f-0a1b2c3d4e5f',
  tool: 'Bash',
  command: 'pnpm ape prototype snapshot --scene x | head',
  parts: ['head'],
  at: '2026-12-01T12:00:00.000Z',
};

describe('Skip permission prompts in the level choices', () => {
  const choices = (store: LevelChoice) =>
    render(
      <LoopLocale>
        <LevelChoices store={store} onLevel={() => {}} />
      </LoopLocale>,
    );

  it('is its own row under the four levels on Autopilot, its warning only once on', () => {
    choices({ proposed: 'auto', status: 'saved', onNeverAsk: vi.fn() });
    const levels = screen.getByRole('group', { name: 'Development level' });
    const row = document.querySelector('[data-never-ask]') as HTMLElement;
    expect(within(levels).queryByRole('switch')).toBeNull();
    expect(within(row).getByRole('switch', { name: 'Skip permission prompts' })).toBeTruthy();
    expect(levels.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.queryByText(/won’t stop for your OK/)).toBeNull();
    cleanup();
    choices({ proposed: 'auto', status: 'saved', neverAsk: true, onNeverAsk: vi.fn() });
    expect(
      screen.getByText('Your agent won’t stop for your OK before it runs commands or edits files.'),
    ).toBeTruthy();
  });

  it('is its own row under every other level too, on or off, and its press reaches the store', () => {
    for (const proposed of ['guide', 'review', 'lead'] as const) {
      const onNeverAsk = vi.fn();
      choices({ proposed, status: 'saved', neverAsk: true, onNeverAsk });
      const row = document.querySelector('[data-never-ask]') as HTMLElement;
      expect(row.getAttribute('data-never-ask')).toBe('on');
      const toggle = within(row).getByRole('switch', { name: 'Skip permission prompts' });
      expect(toggle.getAttribute('aria-checked')).toBe('true');
      expect(screen.getByText(/won’t stop for your OK/)).toBeTruthy();
      expect(
        within(screen.getByRole('group', { name: 'Development level' })).getAllByRole('button'),
      ).toHaveLength(4);
      fireEvent.click(toggle);
      expect(onNeverAsk).toHaveBeenCalledWith(false);
      cleanup();
      choices({ proposed, status: 'saved', onNeverAsk: vi.fn() });
      expect(document.querySelector('[data-never-ask="off"]')).toBeTruthy();
      expect(screen.queryByText(/won’t stop for your OK/)).toBeNull();
      cleanup();
    }
  });
});

describe("the page's primary while a card waits", () => {
  it('draws a primary button as secondary, and only inside the quiet part', () => {
    render(
      <>
        <Button>Allow once</Button>
        <QuietPrimary value>
          <Button>Approve</Button>
        </QuietPrimary>
        <QuietPrimary value={false}>
          <Button>Save</Button>
        </QuietPrimary>
      </>,
    );
    const look = (name: string) => screen.getByRole('button', { name }).style.background;
    expect(look('Allow once')).toBe('var(--brand-solid)');
    expect(look('Approve')).not.toBe('var(--brand-solid)');
    expect(look('Save')).toBe('var(--brand-solid)');
  });
});

describe('the card for the chat', () => {
  const chat = (over: Partial<Chat> = {}) =>
    ({
      id: 'c1',
      page: 'prototype',
      state: 'running',
      messages: [{ from: 'you', text: 'go', at: asking.at }],
      asking,
      ...over,
    }) as Chat;
  const actions = (answer = vi.fn(async (): Promise<true | string> => true)) =>
    ({ answerPermission: answer }) as unknown as StudioActions;

  it('folds an answer the studio passed on, until another card or the turn ends', async () => {
    const answer = vi.fn(async (): Promise<true | string> => true);
    const hook = renderHook(({ c }) => useAskCard(c, undefined, actions(answer)), {
      initialProps: { c: chat() },
    });
    expect(hook.result.current?.asking?.id).toBe(asking.id);
    await act(() => hook.result.current?.onAnswer('always'));
    expect(answer).toHaveBeenCalledWith('c1', asking.id, 'always');
    hook.rerender({ c: chat({ asking: undefined }) });
    expect(hook.result.current?.answered).toMatchObject({ answer: 'always', after: 1 });
    hook.rerender({
      c: chat({ asking: { ...asking, id: '7f1d3c2e-0b1a-4c5d-8e9f-0a1b2c3d4e5f' } }),
    });
    expect(hook.result.current?.answered).toBeUndefined();
    hook.rerender({ c: chat({ asking: undefined, state: 'idle' }) });
    expect(hook.result.current).toBeUndefined();
  });

  it('keeps the card when the studio refused the answer', async () => {
    const hook = renderHook(() =>
      useAskCard(chat(), undefined, actions(vi.fn(async () => 'Not waiting.'))),
    );
    expect(await hook.result.current?.onAnswer('once')).toBe('Not waiting.');
    expect(hook.result.current?.answered).toBeUndefined();
  });

  it('is absent without the settings right', () => {
    const state = { viewer: { rights: ['build'] } } as never;
    const hook = renderHook(() => useAskCard(chat(), state, actions()));
    expect(hook.result.current).toBeUndefined();
  });
});

describe('the phone and the reply', () => {
  it('names the level in words in the settings sheet, permissions included', () => {
    render(
      <LoopLocale>
        <LevelChoiceContext value={{ proposed: 'auto', status: 'saved', neverAsk: true }}>
          <SettingsSheet
            level="auto"
            product={{ name: 'Notes', branch: 'main' } as never}
            onClose={() => {}}
            onLevel={() => {}}
          />
        </LevelChoiceContext>
      </LoopLocale>,
    );
    expect(screen.getByRole('button', { name: 'Autopilot · Skip permissions' })).toBeTruthy();
  });

  it('ends a reply that changed scenes with buttons that open them', () => {
    render(
      <LoopLocale>
        <ul>
          <PanelEnd
            agent="Claude Code"
            end={{ seconds: 4, scenes: [{ key: 'home', title: 'Home' }] }}
          />
        </ul>
      </LoopLocale>,
    );
    expect(screen.getByText('Changed, open in preview:')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Open Home in the preview' });
    expect(link.textContent).toBe('Home');
    expect(link.style.minBlockSize).toBe('var(--control-lg)');
  });
});

describe('the pill, its menu and the sheet with permissions skipped', () => {
  it('keep the pill to the level, say it in the foot of the menu, and keep the switch in the sheet', () => {
    const pill = (sheet: boolean) => (
      <LoopLocale>
        <LevelChoiceContext
          value={{
            proposed: 'auto',
            effective: 'auto',
            status: 'saved',
            neverAsk: true,
            onNeverAsk: vi.fn(),
          }}
        >
          <ModePill
            level="auto"
            compact={false}
            sheet={sheet}
            onSheet={() => {}}
            agent="Claude Code"
          />
        </LevelChoiceContext>
      </LoopLocale>
    );
    const { rerender } = render(pill(false));
    const button = screen.getByRole('button', { name: 'Development level: Autopilot' });
    expect(button.textContent).toBe('Autopilot');
    fireEvent.click(button);
    const menu = screen.getByRole('dialog', { name: 'Development level' });
    expect(within(menu).getByText('Never stops to ask for permission')).toBeTruthy();
    expect(within(menu).getByText('You always approve going live and money.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/never ask|skip permissions/i);
    fireEvent.keyDown(menu, { key: 'Escape' });
    rerender(pill(true));
    expect(screen.getByRole('switch', { name: 'Skip permission prompts' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/never ask/i);
  });

  it('say nothing about permissions in the foot while they are asked for', () => {
    render(
      <LoopLocale>
        <LevelChoiceContext value={{ proposed: 'auto', effective: 'auto', status: 'saved' }}>
          <ModePill level="auto" compact={false} sheet={false} onSheet={() => {}} />
        </LevelChoiceContext>
      </LoopLocale>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Development level: Autopilot' }));
    expect(screen.queryByText('Never stops to ask for permission')).toBeNull();
  });
});
