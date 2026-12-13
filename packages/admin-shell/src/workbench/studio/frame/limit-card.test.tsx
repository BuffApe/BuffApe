// A command a limit refused: the chat's card says the agent was stopped, shows the command, says
// in plain words what it tried and who does that instead, and that nothing is asked of the person.
// Only a package or a release, published from the person's own terminal, offers Copy the command;
// never Allow.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanel } from './AgentPanel.tsx';
import type { ControlledAgent, TurnControls, TurnMessage } from './panelControls.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Tool = NonNullable<TurnMessage['tool']>;
const COMMAND = 'npm publish --access public';
const call = (tool: Tool): TurnMessage => ({
  from: 'system',
  text: `Ran ${tool.targets[0]} · refused`,
  agent: 'claude',
  tool,
});
const limited = (limit: NonNullable<Tool['limit']> = 'publish', command = COMMAND) =>
  call({ verb: 'ran', targets: [command], refused: true, limit });

async function panel(messages: TurnMessage[], locale = 'en', turn: TurnControls = {}) {
  const agent: ControlledAgent = {
    name: 'Claude Code',
    about: 'Prototype',
    messages,
    running: false,
    turn,
  };
  await act(async () => {
    render(
      <LoopLocale locale={locale}>
        <AgentPanel agent={agent} where="this computer" />
      </LoopLocale>,
    );
  });
}

describe('the limit card', () => {
  it.each([
    [
      'en',
      'The agent was stopped',
      'Publishing a package for others to install: only you do that, from your own terminal.',
      'Copy the command',
      'Nothing was run. The agent carries on with its work, so you don’t need to do anything.',
    ],
    [
      'es',
      'Se detuvo al agente',
      'Publicar un paquete para que otros lo instalen: solo lo haces tú, desde tu propia terminal.',
      'Copiar el comando',
      'No se ejecutó nada. El agente sigue con su trabajo, así que no tienes que hacer nada.',
    ],
  ])(
    'in %s, says what was tried and who does it, with Copy and no Allow',
    async (locale, ...words) => {
      const [title, name, copy, next] = words as [string, string, string, string];
      await panel([limited()], locale, { onSay: vi.fn() });
      expect(screen.getByText(title)).toBeTruthy();
      expect(screen.getByText(name)).toBeTruthy();
      expect(screen.getByText(next)).toBeTruthy();
      expect(screen.getByText(COMMAND)).toBeTruthy();
      expect(screen.getByRole('button', { name: copy })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /allow|permitir/i })).toBeNull();
      // Nothing to ask again: the refused-call banner stays away from a limit.
      expect(screen.queryByRole('button', { name: /try again|again/i })).toBeNull();
      expect(screen.queryByText('Not completed: the agent was refused')).toBeNull();
    },
  );

  it.each([
    [
      'release',
      'gh release create v1',
      'Publishing a release: only you do that, from your own terminal.',
    ],
    [
      'push',
      'git push origin main',
      'Sending your code somewhere else (git push): the studio does this for you.',
    ],
    [
      'deploy',
      'pnpm ape deploy',
      'Putting your app live: only you do that, from the Release step.',
    ],
    [
      'approval',
      'cp x.json prototype/versions/comp.json',
      'Approving a design: only you do that, with the Approve button when the studio asks.',
    ],
    [
      'commit',
      'git commit -m "x"',
      'Saving a design step by itself: on Autopilot the studio saves it for you.',
    ],
    ['secrets', 'cat ~/.gnupg/private-keys', 'Reading your passwords or keys: never allowed.'],
    ['settings', 'cat .env.production', 'Changing your live app’s settings: only you do that.'],
  ] as const)('says in plain words what the %s limit stopped', async (limit, command, name) => {
    await panel([limited(limit, command)]);
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText(command)).toBeTruthy();
    // Only what a person runs from their own terminal is offered to copy.
    expect(Boolean(screen.queryByRole('button', { name: 'Copy the command' }))).toBe(
      limit === 'release',
    );
  });

  it('never sends the person to a terminal or names a record or a commit for an approval', async () => {
    await panel([limited('approval', 'cp x.json prototype/versions/v1.json')]);
    const card = document.querySelector('[data-limit-card="approval"]');
    expect(card?.textContent).not.toMatch(/terminal|approval record|commit/i);
  });

  it('copies the exact command, and says so', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await panel([limited()]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy the command' }));
    });
    expect(writeText).toHaveBeenCalledWith(COMMAND);
    expect(screen.getByRole('status').textContent).toBe('Command copied.');
  });

  it('says when the copy failed', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    await panel([limited()]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy the command' }));
    });
    expect(screen.getByRole('status').textContent).toBe(
      'Couldn’t copy. Select the command and copy it.',
    );
  });

  it.each([
    ['cut at the chat’s 2000 characters', `npm publish --tag ${'x'.repeat(1990)}`],
    ['scrubbed', 'npm publish --otp [token]'],
  ])('never copies a command %s, and says why', async (_, command) => {
    await panel([limited('publish', command)]);
    expect(screen.queryByRole('button', { name: 'Copy the command' })).toBeNull();
    expect(
      screen.getByText(
        'This command was shortened in the chat, so it can’t be copied whole from here.',
      ),
    ).toBeTruthy();
  });

  it('leaves an ordinary refused call to its own banner', async () => {
    await panel([call({ verb: 'ran', targets: ['node x.mjs'], refused: true })], 'en', {
      onSay: vi.fn(),
    });
    expect(screen.queryByText('The agent was stopped')).toBeNull();
    expect(screen.getByText('Not completed: the agent was refused')).toBeTruthy();
  });
});
