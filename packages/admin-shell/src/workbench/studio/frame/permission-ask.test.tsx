// The paused turn's card in the chat (Allow once, Always allow in this step, Refuse), its answer
// folded, and the Never ask switch inside the Autopilot card, with its warning.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { NeverAskSetting } from './NeverAskSetting.tsx';
import { PermissionAskCard } from './PermissionAskCard.tsx';
import { answeredLine, PermissionAsk } from './PermissionAskFold.tsx';
import type { AskAnswer } from './panelControls.ts';

afterEach(cleanup);

const asking = {
  id: '6f1d3c2e-0b1a-4c5d-8e9f-0a1b2c3d4e5f',
  tool: 'Bash',
  command: 'pnpm ape prototype snapshot --scene x | node scripts/count.mjs',
  parts: ['node'],
  at: '2026-12-01T12:00:00.000Z',
};

function card(
  onAnswer = vi.fn(async (): Promise<true | string> => true),
  once = false,
  locale = 'en',
) {
  render(
    <LoopLocale locale={locale}>
      <PermissionAskCard
        agent="Claude Code"
        asking={{ ...asking, ...(once ? { once: true } : {}) }}
        onAnswer={onAnswer}
      />
    </LoopLocale>,
  );
  return onAnswer;
}

describe('the permission card', () => {
  it.each([
    ['en', 'Claude Code wants to run', 'Allow once', 'Always allow in this step', 'Refuse'],
    [
      'es',
      'Claude Code quiere ejecutar',
      'Permitir una vez',
      'Permitir siempre en este paso',
      'Rechazar',
    ],
  ])('in %s, shows the exact command and passes each answer on', async (locale, ...words) => {
    const [title, once, always, deny] = words as [string, string, string, string];
    const onAnswer = card(undefined, false, locale);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(asking.command)).toBeTruthy();
    for (const [label, answer] of [
      [once, 'once'],
      [always, 'always'],
      [deny, 'deny'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(answer));
    }
  });

  it('leads with Allow once, stacks the answers, and says the turn is paused', () => {
    card();
    const [once, always, deny] = screen.getAllByRole('button');
    expect(once?.textContent).toBe('Allow once');
    expect(once?.style.background).toBe('var(--brand-solid)');
    expect(always?.style.background).not.toBe('var(--brand-solid)');
    expect(deny?.style.border).toContain('transparent');
    expect(screen.getByRole('status').textContent).toBe('Paused until you answer');
    expect(screen.getByText(/isn’t on this step’s list yet \(node\)/)).toBeTruthy();
  });

  it('offers only Allow once when no rule can keep it, and says why', () => {
    card(undefined, true);
    expect(screen.queryByRole('button', { name: 'Always allow in this step' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Allow once' })).toBeTruthy();
    expect(screen.getByText(/can be allowed once only/)).toBeTruthy();
  });

  it.each([
    ['en', 'mention', 'git push', 'This command mentions `git push`; the studio couldn’t tell if'],
    ['es', 'mention', 'git push', 'Este comando menciona `git push`; el estudio no pudo saber si'],
    [
      'en',
      'pattern',
      '.env.production',
      'This command uses a pattern that could reach `.env.production`; the studio couldn’t tell.',
    ],
    [
      'es',
      'pattern',
      '.env.production',
      'Este comando usa un patrón que podría llegar a `.env.production`; el estudio no pudo saberlo.',
    ],
    ['en', 'stdin', undefined, 'This command hands a shell or interpreter its script'],
    ['en', 'heredoc', undefined, 'A here-document in this command never ends'],
    ['en', 'expression', undefined, 'This command runs text as a command (Invoke-Expression)'],
    ['en', 'budget', undefined, 'This command is too long or too nested'],
  ] as const)(
    'in %s, says calmly why the limits could not vouch for a %s, with Allow once only',
    (locale, why, mention, text) => {
      const unsure = { why, ...(mention ? { mention } : {}) };
      render(
        <LoopLocale locale={locale}>
          <PermissionAskCard
            agent="Claude Code"
            asking={{ ...asking, once: true, unsure }}
            onAnswer={vi.fn(async (): Promise<true | string> => true)}
          />
        </LoopLocale>,
      );
      expect(screen.getByText((content) => content.startsWith(text))).toBeTruthy();
      expect(screen.getAllByRole('button')).toHaveLength(2);
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it("shows the studio's refusal, and the buttons come back", async () => {
    card(
      vi.fn(
        async (): Promise<true | string> => 'The agent isn’t waiting for this answer any more.',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
    expect((await screen.findByRole('alert')).textContent).toContain('isn’t waiting');
    expect(screen.getByRole('button', { name: 'Allow once' }).hasAttribute('disabled')).toBe(false);
  });
});

describe('the answered card', () => {
  const fold = (answer: AskAnswer, locale = 'en', seconds = 14) =>
    render(
      <LoopLocale locale={locale}>
        <ul>
          <PermissionAsk
            agent="Claude Code"
            turn={{
              seconds,
              ask: { answered: { asking, answer, after: 2 }, onAnswer: vi.fn() },
            }}
          />
        </ul>
      </LoopLocale>,
    );

  it.each([
    ['once', 'en', 'Allowed once. Claude Code goes on.'],
    ['always', 'en', 'Always allowed in this step. Claude Code goes on.'],
    ['once', 'es', 'Permitido una vez. Claude Code sigue.'],
  ] as const)(
    'folds an allowed answer (%s, %s) to one line, and the turn goes on',
    (answer, locale, line) => {
      fold(answer, locale);
      expect(screen.getByText(line)).toBeTruthy();
      expect(screen.getByText(asking.command)).toBeTruthy();
      expect(screen.queryAllByRole('button', { name: /Allow/ })).toHaveLength(0);
      // The working bar follows, with its Stop.
      expect(screen.getAllByRole('status')).toHaveLength(2);
    },
  );

  it('says where Always allow keeps it, in plain words', () => {
    fold('always');
    expect(screen.getByText(/Kept in this product’s own settings on this computer/)).toBeTruthy();
    cleanup();
    fold('once');
    expect(screen.queryByText(/Kept in this product’s own settings/)).toBeNull();
  });

  it('shows a refusal with what the agent was told', () => {
    fold('deny');
    expect(screen.getByText('Refused')).toBeTruthy();
    expect(screen.getByText('Claude Code was told:')).toBeTruthy();
    expect(screen.getByText('node').tagName).toBe('CODE');
    expect(screen.getByText('It goes on without it.')).toBeTruthy();
  });

  it('shows a new card instead of the last answer', () => {
    render(
      <LoopLocale>
        <ul>
          <PermissionAsk
            agent="Claude Code"
            turn={{
              ask: {
                asking: { ...asking, id: '7f1d3c2e-0b1a-4c5d-8e9f-0a1b2c3d4e5f', command: 'ls x' },
                answered: { asking, answer: 'once', after: 2 },
                onAnswer: vi.fn(),
              },
            }}
          />
        </ul>
      </LoopLocale>,
    );
    expect(screen.getByText('ls x')).toBeTruthy();
    expect(screen.queryByText(/Allowed once/)).toBeNull();
  });

  it("hides only the studio's own line for the folded answer", () => {
    const messages = [
      { from: 'system' as const, text: `Allowed once: ${asking.command}` },
      { from: 'you' as const, text: 'go' },
      { from: 'agent' as const, text: 'ok' },
      { from: 'system' as const, text: `Allowed once: ${asking.command}` },
    ];
    expect(answeredLine(messages, { asking, answer: 'once', after: 1 })).toBe(3);
    expect(answeredLine(messages, { asking, answer: 'once', after: 4 })).toBe(-1);
    expect(answeredLine(messages)).toBe(-1);
  });
});

describe('Skip permission prompts', () => {
  it('is a switch with its help; on, it warns plainly without an alert', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <LoopLocale locale="en">
        <NeverAskSetting on={false} onChange={onChange} agent="Claude Code" />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        'The agent runs commands and edits files without stopping for your OK. It still asks about your product when only you can decide.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/won’t stop for your OK/)).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Skip permission prompts' }));
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(
      <LoopLocale locale="en">
        <NeverAskSetting on agent="Claude Code" />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        'Claude Code won’t stop for your OK before it runs commands or edits files.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Only the hard limits still stop it/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    const toggle = screen.getByRole('switch', { name: 'Skip permission prompts' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.hasAttribute('disabled')).toBe(true);
  });
});
