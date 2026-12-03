// A command a limit refused: the chat's card says it can't be allowed here, names the limit and
// the command, and offers Copy the command, never Allow.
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
    ['en', 'This can’t be allowed here', 'Publishing a package', 'Copy the command'],
    ['es', 'Esto no se puede permitir aquí', 'Publicar un paquete', 'Copiar el comando'],
  ])('in %s, names the limit and the command, with Copy and no Allow', async (locale, ...words) => {
    const [title, name, copy] = words as [string, string, string];
    await panel([limited()], locale, { onSay: vi.fn() });
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText(COMMAND)).toBeTruthy();
    expect(screen.getByRole('button', { name: copy })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /allow|permitir/i })).toBeNull();
    // Nothing to ask again: the refused-call banner stays away from a limit.
    expect(screen.queryByRole('button', { name: /try again|again/i })).toBeNull();
    expect(screen.queryByText('Not completed: the agent was refused')).toBeNull();
  });

  it.each([
    ['release', 'gh release create v1', 'Publishing a release'],
    ['push', 'git push origin main', 'Pushing with git'],
    ['deploy', 'pnpm ape deploy', 'Deploying'],
    ['approval', 'cp x.json prototype/versions/comp.json', 'Writing an approval record'],
    ['commit', 'git commit -m "x"', 'Committing from a design step on Autopilot'],
  ] as const)('names the %s limit', async (limit, command, name) => {
    await panel([limited(limit, command)]);
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText(command)).toBeTruthy();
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
    expect(screen.queryByText('This can’t be allowed here')).toBeNull();
    expect(screen.getByText('Not completed: the agent was refused')).toBeTruthy();
  });
});
