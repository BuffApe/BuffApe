// The chat's two cards: one click to allow a refused folder, and the platforms the Plan step can't change.
import type { StudioState } from '@buffcore/contracts/workbench';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { withPanelCards } from '../../app/panel-cards.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanel } from './AgentPanel.tsx';
import { isPlatformCommand } from './PlatformsCard.tsx';
import type { TurnControls } from './panelControls.ts';
import type { PanelMessage } from './panelLines.ts';

afterEach(cleanup);

const path = 'C:\\Users\\you\\Documents\\plans\\smash';
const notice = (allowed?: boolean): PanelMessage => ({
  from: 'system',
  text: '',
  agent: 'Claude Code',
  permission: {
    path,
    setting: 'permissions.additionalDirectories',
    file: '.claude/settings.local.json',
    ...(allowed ? { allowed } : {}),
  },
});
const asked: PanelMessage = { from: 'you', text: 'Read my plans' };

function panel(messages: PanelMessage[], turn: TurnControls, locale = 'en') {
  return render(
    <LoopLocale locale={locale}>
      <AgentPanel where="" agent={{ name: 'Claude Code', about: '', messages, turn }} />
    </LoopLocale>,
  );
}

describe('Allow this folder', () => {
  it.each([
    ['en', 'Allow this folder', 'Not now', 'Folder allowed. Claude Code is trying again.'],
    [
      'es',
      'Permitir esta carpeta',
      'Ahora no',
      'Carpeta permitida. Claude Code lo intenta de nuevo.',
    ],
  ])(
    'in %s, allows the notice at its place in the chat, then tries again',
    async (locale, allow, notNow, done) => {
      const onAllowFolder = vi.fn(async () => true as const);
      const onRetry = vi.fn();
      const onSkip = vi.fn();
      panel([asked, notice()], { onAllowFolder, onRetry, onSkip }, locale);
      expect(screen.getByText(path)).toBeTruthy();
      expect(screen.getByRole('button', { name: notNow })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: allow }));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(done));
      // The page names only the notice; the folder stays the server's to read.
      expect(onAllowFolder).toHaveBeenCalledWith(1);
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onSkip).not.toHaveBeenCalled();
    },
  );

  it('Not now changes nothing: it goes on without the folder and never allows it', () => {
    const onAllowFolder = vi.fn(async () => true as const);
    const onSkip = vi.fn();
    panel([asked, notice()], { onAllowFolder, onSkip, onRetry: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onAllowFolder).not.toHaveBeenCalled();
  });

  it('shows the server refusal, does not try again, and keeps both buttons', async () => {
    const onRetry = vi.fn();
    panel([asked, notice()], {
      onAllowFolder: async () =>
        'The studio never allows your home folder or a folder that holds it.',
      onRetry,
      onSkip: vi.fn(),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Allow this folder' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/home folder/);
    expect(onRetry).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: 'Allow this folder' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('says to ask again when no retry is ready', async () => {
    panel([asked, notice()], { onAllowFolder: async () => true });
    fireEvent.click(screen.getByRole('button', { name: 'Allow this folder' }));
    expect((await screen.findByRole('status')).textContent).toBe(
      'Folder allowed. Ask again when you’re ready.',
    );
  });

  it('a notice already allowed shows only that', () => {
    panel([asked, notice(true)], { onRetry: vi.fn() });
    expect(screen.getByRole('status').textContent).toBe('Folder allowed.');
    expect(screen.queryByRole('button', { name: 'Allow this folder' })).toBeNull();
  });

  it('without the settings right the panel keeps the written steps and offers no click', () => {
    const { container } = panel([asked, notice()], { onRetry: vi.fn(), onSkip: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Allow this folder' })).toBeNull();
    expect(container.querySelector('pre')?.textContent).toContain('additionalDirectories');
  });
});

describe('withPanelCards', () => {
  const state = (rights?: 'all' | string[]) =>
    ({
      ...(rights ? { viewer: { name: 'Pat', role: 'builder', rights } } : {}),
      platforms: { ios: { on: true }, android: { on: false } },
    }) as unknown as StudioState;
  const agent = { name: 'Claude Code', about: '', messages: [], turn: {} };

  it('offers the click only to a person with the settings right, for this chat', async () => {
    const allowFolder = vi.fn(async () => true as const);
    const actions = { allowFolder } as never;
    const go = vi.fn();
    expect(
      withPanelCards(agent, state(['build']), 'chat-1', actions, go, {}).turn?.onAllowFolder,
    ).toBeUndefined();
    expect(
      withPanelCards(agent, state(['settings']), '', actions, go, {}).turn?.onAllowFolder,
    ).toBeUndefined();
    for (const rights of [undefined, 'all' as const, ['settings']]) {
      const turn = withPanelCards(agent, state(rights), 'chat-1', actions, go, {}).turn;
      await turn?.onAllowFolder?.(4);
    }
    expect(allowFolder).toHaveBeenCalledTimes(3);
    expect(allowFolder).toHaveBeenLastCalledWith('chat-1', 4);
  });

  it('opens Setup with the chosen platforms and reads them from the studio facts', () => {
    const actions: { platformsWanted?: unknown } = {};
    const held: { current?: { ios: boolean; android: boolean } } = {};
    const go = vi.fn();
    const turn = withPanelCards(agent, state(), 'chat-1', actions as never, go, held).turn;
    expect(turn?.platforms).toEqual({ ios: true, android: false });
    turn?.onPlatforms?.({ ios: true, android: true });
    expect(held.current).toEqual({ ios: true, android: true });
    expect(actions.platformsWanted).toBe(held);
    expect(go).toHaveBeenCalledWith('setup');
  });

  it('posts only the notice place to the chat route', async () => {
    const post = vi.fn(async () => ({ ok: true, path }));
    const actions = studioActions(post as never);
    expect(await actions.allowFolder?.('chat-1', 3)).toBe(true);
    expect(post).toHaveBeenCalledWith(
      '/api/chats/chat-1/allow-folder',
      { at: 3 },
      undefined,
      false,
    );
    post.mockResolvedValueOnce({ error: 'Not there.' } as never);
    expect(await actions.allowFolder?.('chat-1', 3)).toBe('Not there.');
  });
});

describe('the platforms card', () => {
  const ran = (command: string): PanelMessage => ({
    from: 'system',
    text: `Ran ${command}`,
    agent: 'Claude Code',
    tool: { verb: 'ran', targets: [command], refused: true },
  });
  const ask: PanelMessage = { from: 'you', text: 'Make it iPhone and Android too, not just web.' };

  it.each([
    ['pnpm ape enable ios --id com.acme.notes', true],
    ['pnpm exec ape disable android --json', true],
    ['cd app && npx ape enable android --id com.acme.notes', true],
    ['ape disable ios', true],
    ['echo "ape enable ios"', false],
    ['pnpm ape change new', false],
    ['pnpm ape enabled ios', false],
  ])('knows %s from the recorded command: %s', (command, platform) => {
    expect(isPlatformCommand({ verb: 'ran', targets: [command], refused: true })).toBe(platform);
  });

  it('never matches the prose of a read or a reply', () => {
    expect(isPlatformCommand({ verb: 'read', targets: ['ape enable ios'], refused: true })).toBe(
      false,
    );
  });

  it('shows the switches from the studio facts and opens Setup with the chosen ones', () => {
    const onPlatforms = vi.fn();
    // The turn went on and ended: the card still answers the refused change.
    const end: PanelMessage = { from: 'system', text: '', end: { seconds: 3, refused: 1 } };
    panel([ask, ran('pnpm ape enable ios --id com.acme.notes'), end], {
      platforms: { ios: false, android: true },
      onPlatforms,
      onSay: vi.fn(),
    });
    const web = screen.getByRole('switch', { name: 'Web' }) as HTMLButtonElement;
    expect(web.getAttribute('aria-checked')).toBe('true');
    expect(web.disabled).toBe(true);
    expect(screen.getByRole('switch', { name: 'Android' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('switch', { name: 'iOS' }));
    expect(onPlatforms).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Change in Setup' }));
    expect(onPlatforms).toHaveBeenCalledWith({ ios: true, android: true });
    // The card replaces the refusal's two answers; it changes nothing by itself.
    expect(screen.queryByRole('button', { name: 'Go on without it' })).toBeNull();
  });

  it('keeps the ordinary refusal for any other refused command', () => {
    panel([ask, ran('pnpm ape change new')], { onPlatforms: vi.fn(), onSay: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Change in Setup' })).toBeNull();
  });
});
