// The Assistant page (drawn first): each state's words, the buttons, and Spanish.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../../test/helpers.tsx';
import { AssistantScene, AssistantView } from './scenes.tsx';
import type { AssistantData, AssistantPlan, PlanStep } from './types.ts';

const step = (s: Partial<PlanStep> & Pick<PlanStep, 'id' | 'action'>): PlanStep => ({
  actionKey: 'messages.send',
  summary: 'Sends it.',
  fields: [{ key: 'subject', label: 'Subject', value: 'Hello' }],
  aiMicro: 31_000,
  sendMicro: 44_000,
  when: { kind: 'now' },
  state: 'proposed',
  ...s,
});
const email = step({
  id: 's2',
  action: 'Email the weekly orderers',
  reach: { people: 11, channel: 'Email' },
});
const publish = step({ id: 's4', action: 'Publish the page', alwaysHuman: true });
const plan: AssistantPlan = { title: 'Reach them', steps: [email, publish], people: 11 };
const base: AssistantData = {
  stage: 'planned',
  purpose: { key: 'assistant.ask', sees: 'contact details', keepsOut: 'health answers' },
  examples: ['Email the people who answered a certain way.'],
  question: 'Email them.',
  reads: [
    {
      id: 'r1',
      action: 'Read the intake form',
      actionKey: 'forms.answers',
      found: '41 answers.',
      state: 'done',
    },
  ],
  channels: [
    { key: 'email', label: 'Email', canSend: true, reachable: 14, agreed: 11 },
    {
      key: 'sms',
      label: 'Text message',
      canSend: false,
      reachable: 0,
      agreed: 0,
      note: 'No sender.',
    },
  ],
  people: [{ id: 'p1', name: 'Ines Moreno', agreedTo: ['email'] }],
  found: 14,
  answer: 'I found 14 people.',
  plan,
  audit: [],
};
const approvedBy = { name: 'Marco', at: '2026-11-05T08:59:40.000Z', id: 'AP-31' };
const handlers = {
  onAsk: vi.fn(),
  onNew: vi.fn(),
  onPlan: vi.fn(),
  onApprove: vi.fn(),
  onDiscard: vi.fn(),
  onEdit: vi.fn(),
  onRemove: vi.fn(),
  onOpenApprovals: vi.fn(),
  onRetry: vi.fn(),
};

describe('Assistant', () => {
  it('asks: the examples fill the box and Ask sends the question', () => {
    const onDraft = vi.fn();
    renderIn(<AssistantView {...base} {...handlers} stage="empty" draft="Hi" onDraft={onDraft} />);
    fireEvent.click(screen.getByRole('button', { name: /Email the people who answered/ }));
    expect(onDraft).toHaveBeenCalledWith('Email the people who answered a certain way.');
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(handlers.onAsk).toHaveBeenCalledWith('Hi');
    expect(screen.getByText(/It keeps out health answers/)).toBeTruthy();
  });

  it('answers with the channels, consent counts and a way to ask for a plan', () => {
    renderIn(<AssistantView {...base} {...handlers} stage="answered" plan={undefined} />);
    expect(screen.getAllByText('11 of 14 agreed to Email').length).toBeGreaterThan(0);
    expect(screen.getByText('No sender.')).toBeTruthy();
    expect(screen.getByText('Can’t send')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Propose a plan' }));
    expect(handlers.onPlan).toHaveBeenCalled();
  });

  it('proposes a plan: each step says who, cost and when; approve once', () => {
    renderIn(<AssistantView {...base} {...handlers} />);
    expect(screen.getByText('11 people · Email')).toBeTruthy();
    expect(screen.getByText('Asks you on its own')).toBeTruthy();
    expect(screen.getByText(/2 steps · 11 people · AI \$0\.06 · sending \$0\.09/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Email the weekly orderers' }));
    expect(handlers.onEdit).toHaveBeenCalledWith('s2');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Publish the page' }));
    expect(handlers.onRemove).toHaveBeenCalledWith('s4');
    fireEvent.click(screen.getByRole('button', { name: 'Approve the plan' }));
    expect(handlers.onApprove).toHaveBeenCalled();
  });

  it('shows a refused step plainly and offers no edit for it', () => {
    const refused = step({
      id: 's5',
      action: 'Tailor each email',
      state: 'refused',
      refusal: { field: 'Allergy notes', reason: 'A health answer; kept out.' },
    });
    renderIn(<AssistantView {...base} {...handlers} plan={{ ...plan, steps: [refused] }} />);
    expect(screen.getByText('The AI can’t use “Allergy notes”')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Edit Tailor/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve the plan' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('shows unknown cost and reach without claiming no charge or reaching no one', () => {
    const unknown = { ...email, reach: null, aiMicro: 0, sendMicro: null };
    renderIn(
      <AssistantView
        {...base}
        {...handlers}
        plan={{ ...plan, aiMicro: null, people: null, steps: [unknown] }}
      />,
    );
    expect(screen.getByText('Reach unknown')).toBeTruthy();
    expect(screen.getByText('Sending cost unknown')).toBeTruthy();
    expect(screen.getByText(/reach unknown · AI Unknown · sending Unknown/)).toBeTruthy();
    expect(screen.queryByText('No charge')).toBeNull();
    expect(screen.queryByText('Reaches no one')).toBeNull();
  });

  it('runs as one approval; a failure stops it and nothing after it ran', () => {
    const failed = step({
      id: 's2',
      action: 'Email',
      state: 'failed',
      failure: { what: 'Sender not verified.', todo: 'Verify it.' },
    });
    const later = step({ id: 's3', action: 'Notify', state: 'not-run' });
    const done = { ...publish, state: 'done' as const };
    const stopped = { ...plan, approvedBy, steps: [done, failed, later] };
    renderIn(<AssistantView {...base} {...handlers} stage="stopped" plan={stopped} />);
    expect(screen.getByText('Stopped. Nothing after the failed step ran.')).toBeTruthy();
    expect(screen.getByText('Did not run')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve the plan' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Run again from step 2' }));
    expect(handlers.onRetry).toHaveBeenCalled();
  });

  it('an always-human step waits for its own approval inside an approved plan', () => {
    const waiting = { ...plan, approvedBy, steps: [{ ...publish, state: 'waiting' as const }] };
    renderIn(<AssistantView {...base} {...handlers} stage="running" plan={waiting} />);
    expect(screen.getByText('This step asks you on its own')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open in Approvals' }));
    expect(handlers.onOpenApprovals).toHaveBeenCalled();
  });

  it('opens a step for editing from a scene', () => {
    renderIn(
      <AssistantScene
        {...base}
        editing={{ stepId: 's2', when: 'now', whenChoices: ['2026-11-05T09:00:00.000Z'] }}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Edit: Email the weekly orderers' })).toBeTruthy();
    expect(screen.getByText('Remove this step')).toBeTruthy();
  });

  it('speaks Spanish', () => {
    cleanup();
    renderIn(<AssistantView {...base} {...handlers} />, 'es');
    expect(screen.getByRole('button', { name: 'Aprobar el plan' })).toBeTruthy();
    expect(screen.getByText('11 personas · Email')).toBeTruthy();
  });

  it.each(['running', 'waiting'] as const)('offers Stop in the action bar while %s', (stage) => {
    const onStop = vi.fn();
    renderIn(
      <AssistantView
        {...base}
        {...handlers}
        stage={stage}
        plan={{ ...plan, approvedBy }}
        onStop={onStop}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop the plan' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('offers Stop again for a waiting call after a stop request', () => {
    const onStop = vi.fn();
    const waiting = {
      ...plan,
      approvedBy,
      stoppedBy: { id: 'operator', at: approvedBy.at },
      steps: [{ ...publish, state: 'waiting' as const }],
    };
    renderIn(
      <AssistantView {...base} {...handlers} stage="waiting" plan={waiting} onStop={onStop} />,
    );
    const stop = screen.getByRole('button', { name: 'Stop the plan' });
    expect(stop).toHaveProperty('disabled', false);
    fireEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
    // Go on would fail, and nothing is running: the banner says the call waits in Approvals.
    expect(screen.queryByRole('button', { name: 'Go on' })).toBeNull();
    expect(screen.getByText('Stopped. One call still waits in Approvals.')).toBeTruthy();
    expect(screen.queryByText(/already running will finish/)).toBeNull();
  });

  it.each(['en', 'es'])(
    'uses whole sentences for your approval and another operator: %s',
    (locale) => {
      const self = { ...approvedBy, name: locale === 'es' ? 'tú' : 'you', self: true };
      const running = {
        ...plan,
        approvedBy: self,
        steps: [{ ...email, state: 'not-run' as const }],
      };
      const view = renderIn(
        <AssistantView {...base} {...handlers} stage="running" plan={running} />,
        locale,
      );
      expect(
        screen.getByText(
          locale === 'es' ? /En curso con tu aprobación/ : /Running under your approval/,
        ),
      ).toBeTruthy();
      expect(view.container.textContent).not.toMatch(/you’s|de tú|por tú/);
      cleanup();
      renderIn(
        <AssistantView
          {...base}
          {...handlers}
          stage="done"
          plan={{ ...running, steps: [{ ...email, state: 'done' }] }}
        />,
        locale,
      );
      expect(
        screen.getByText(locale === 'es' ? /Aprobaste este plan/ : /You approved this plan/),
      ).toBeTruthy();
      cleanup();
      renderIn(
        <AssistantView {...base} {...handlers} stage="running" plan={{ ...running, approvedBy }} />,
        locale,
      );
      expect(screen.getByText(locale === 'es' ? /de Marco/ : /Marco’s approval/)).toBeTruthy();
    },
  );
});
