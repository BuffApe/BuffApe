import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanel } from './AgentPanel.tsx';
import type { TurnControls } from './panelControls.ts';
import type { PanelMessage } from './panelLines.ts';

const messages: PanelMessage[] = [
  { from: 'you', text: 'Make the notes list sortable' },
  { from: 'agent', agent: 'Claude Code', text: 'I will add a sort control.' },
  {
    from: 'system',
    agent: 'Claude Code',
    text: 'Ran pnpm ape prototype data',
    tool: { verb: 'ran', targets: ['pnpm ape prototype data'] },
  },
  {
    from: 'system',
    agent: 'Claude Code',
    text: 'Read List.tsx',
    tool: { verb: 'read', targets: ['src/notes/List.tsx'] },
  },
];

function panel(turn: TurnControls, list = messages, locale = 'en') {
  return render(
    <LoopLocale locale={locale}>
      <AgentPanel
        where="this computer"
        agent={{ name: 'Claude Code', about: 'Plan', messages: list, running: true, turn }}
      />
    </LoopLocale>,
  );
}

afterEach(() => localStorage.clear());

describe("the chat's activity while the agent works", () => {
  it('fills the bar by the plan, with the step count, the time and what the agent does now', () => {
    panel({ seconds: 12, steps: { done: 2, total: 5 }, onStop: () => {} });
    const bar = screen.getByRole('progressbar', { name: 'Progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    expect(bar.getAttribute('aria-valuemax')).toBe('5');
    expect(bar.getAttribute('aria-valuetext')).toBe('2 of 5 steps');
    expect(screen.getByText('2 of 5 steps · 12 sec')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Reading List.tsx');
    expect(screen.getByRole('button', { name: 'Stop this turn' })).toBeTruthy();
  });

  it('shows no number without a plan: the bar only moves, beside the time', () => {
    const { container } = panel({ seconds: 75 });
    const bar = screen.getByRole('progressbar', { name: 'Progress' });
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect(container.querySelector('.ac-progress-slide')).toBeTruthy();
    expect(screen.getByText('1:15')).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('says it in Spanish too', () => {
    panel({ seconds: 5, steps: { done: 1, total: 3 } }, messages, 'es');
    expect(screen.getByRole('status').textContent).toBe('Leyendo List.tsx');
    expect(screen.getByText(/1 de 3 pasos/)).toBeTruthy();
  });
});

describe("the chat's Details", () => {
  it("keeps the agent's calls behind Details, closed by default, its words in view", () => {
    panel({ seconds: 3 });
    const details = screen.getByRole('button', { name: 'Details' });
    expect(details.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('I will add a sort control.')).toBeTruthy();
    expect(screen.queryByText('pnpm ape prototype data')).toBeNull();
    fireEvent.click(details);
    expect(details.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('pnpm ape prototype data')).toBeTruthy();
  });

  it("remembers the person's choice", () => {
    const first = panel({ seconds: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    first.unmount();
    expect(localStorage.getItem('ape.admin.studio.details')).toBe('on');
    panel({ seconds: 3 });
    expect(screen.getByRole('button', { name: 'Details' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByText('pnpm ape prototype data')).toBeTruthy();
  });

  it('still shows a refused call while closed: the person may act on it', () => {
    panel({ seconds: 3 }, [
      ...messages,
      {
        from: 'system',
        agent: 'Claude Code',
        text: 'Ran make deploy · not allowed',
        tool: { verb: 'ran', targets: ['make deploy'], refused: true },
      },
    ]);
    expect(screen.getByText('make deploy')).toBeTruthy();
    expect(screen.queryByText('pnpm ape prototype data')).toBeNull();
  });
});
