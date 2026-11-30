import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanel } from './AgentPanel.tsx';
import type { TurnMessage } from './panelControls.ts';

const refusal: TurnMessage = {
  from: 'system',
  text: '',
  tool: { verb: 'ran', targets: ['pnpm test'], refused: true },
};

describe.each(['en', 'es'])('%s refused command outcomes', (locale) => {
  const neutral =
    locale === 'es'
      ? 'El estudio no ejecutó un comando en este paso; el agente siguió adelante.'
      : 'The studio did not run one command in this step; the agent carried on.';
  const error =
    locale === 'es'
      ? 'No se completó: se rechazó al agente'
      : 'Not completed: the agent was refused';

  function mount(messages: TurnMessage[]) {
    render(
      <LoopLocale locale={locale}>
        <AgentPanel
          where=""
          agent={{ name: 'Agent', about: '', messages, turn: { onSay: vi.fn() } }}
        />
      </LoopLocale>,
    );
  }

  it('uses the recorded successful end, with no recovery actions or error tint', () => {
    mount([
      refusal,
      { from: 'agent', text: 'Finished the rest.' },
      { from: 'system', text: '', end: { seconds: 4, refused: 1 } },
    ]);
    const card = screen.getByText(neutral).closest('li');
    expect(card).toBeTruthy();
    expect(screen.queryByText(error)).toBeNull();
    expect(within(card as HTMLElement).queryByRole('button')).toBeNull();
    expect(within(card as HTMLElement).queryByRole('alert')).toBeNull();
    expect(card?.querySelector('[role="status"]')?.getAttribute('style')).toContain(
      'var(--surface-sunken)',
    );
  });

  it('drops control and direction characters from the refused command', () => {
    const marks = `${String.fromCharCode(0x202e)}${String.fromCharCode(7)}`;
    mount([
      {
        ...refusal,
        tool: {
          verb: 'ran',
          targets: [`pnpm verify > ${marks}evil x`],
          refused: true,
          reason: 'redirect',
        },
      },
    ]);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).toContain('pnpm verify > evil x');
    expect(text).not.toContain(String.fromCharCode(0x202e));
    expect(text).not.toContain(String.fromCharCode(7));
  });

  it('names the refused command as bounded text and gives the foreground alternative', () => {
    const command = `pnpm verify > <b>check.log</b> ${'arg '.repeat(100)}`;
    const target = `${command.slice(0, 300)}…`;
    const sentence =
      locale === 'es'
        ? `La salida redirigida de ${target} requiere otro permiso, así que ejecuta la comprobación sola en primer plano.`
        : `Redirected output needs separate permission for ${target}, so run the check by itself in the foreground.`;
    mount([
      { ...refusal, tool: { verb: 'ran', targets: [command], refused: true, reason: 'redirect' } },
    ]);
    const line = screen.getByText(sentence);
    expect(line.querySelector('b')).toBeNull();
    expect(line.textContent).not.toContain(command);
    expect(
      screen.queryByText(
        locale === 'es' ? 'No permitido en este paso' : 'Not allowed in this step',
      ),
    ).toBeNull();
    expect(within(screen.getByRole('alert')).getAllByRole('button')).toHaveLength(1);
  });

  it('does not offer to retry the same short redirect', () => {
    mount([
      {
        ...refusal,
        tool: {
          verb: 'ran',
          targets: ['pnpm test > check.log'],
          refused: true,
          reason: 'redirect',
        },
      },
    ]);
    expect(within(screen.getByRole('alert')).getAllByRole('button')).toHaveLength(1);
  });

  it.each([
    [
      'stopped or failed',
      { from: 'system', text: '', end: { seconds: 4, refused: 1, failed: true } },
    ],
    ['no recorded end', { from: 'agent', text: 'I will carry on.' }],
  ] as const)('keeps recovery when %s', (_state, last) => {
    mount([refusal, last]);
    const card = screen.getByText(error).closest('li');
    expect(within(card as HTMLElement).getByRole('alert').style.background).toBe(
      'var(--attention-tint)',
    );
    expect(within(card as HTMLElement).getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByText(neutral)).toBeNull();
  });

  it('does not borrow an earlier turn’s successful end', () => {
    mount([
      { from: 'system', text: '', end: { seconds: 4 } },
      { from: 'you', text: 'Next turn' },
      refusal,
    ]);
    expect(screen.getByText(error)).toBeTruthy();
    expect(screen.queryByText(neutral)).toBeNull();
  });
});
