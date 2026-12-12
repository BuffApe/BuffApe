import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ICON_PATHS } from '../../../components/icons.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanel } from './AgentPanel.tsx';
import type { ControlledAgent, TurnControls, TurnMessage } from './panelControls.ts';

async function panel(turn: TurnControls = {}, messages: TurnMessage[] = [], running = false) {
  const agent: ControlledAgent = { name: 'Claude Code', about: 'Brief', messages, running, turn };
  // Settle the render's effects before querying or interacting with the panel.
  await act(async () => {
    render(
      <LoopLocale>
        <AgentPanel agent={agent} where="this computer" />
      </LoopLocale>,
    );
  });
}

describe('D1 served turn views', () => {
  it('pins the progress bar with elapsed time and Stop after the lines', async () => {
    const onStop = vi.fn();
    await panel({ seconds: 46, onStop }, [{ from: 'agent', text: 'Still writing' }], true);
    const bar = screen.getByRole('progressbar', { name: 'Progress' });
    expect(bar.closest('li')?.style.position).toBe('sticky');
    expect(bar.closest('li')?.textContent).toMatch(/46/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop this turn' }));
    expect(onStop).toHaveBeenCalledExactlyOnceWith();
  });

  it('marks the local echo Sending', async () => {
    await panel({ sending: true }, [{ from: 'you', text: 'Write the brief' }]);
    expect(screen.getByRole('status').textContent).toBe('Sending');
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
  });

  it('shows a queued line and returns its words to the box without sending', async () => {
    const onUnqueue = vi.fn();
    await panel(
      { composer: { value: 'Next request', queued: true, onChange: vi.fn(), onUnqueue } },
      [],
      true,
    );
    expect(screen.getByText('Next request', { selector: 'p' })).toBeTruthy();
    expect(screen.getByText('Sends when this turn ends')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the box' }));
    expect(onUnqueue).toHaveBeenCalledOnce();
  });

  it.each([false, true])('renders failure Details (open: %s) and retry', async (detailsOpen) => {
    const onRetry = vi.fn();
    await panel({ detailsOpen, onRetry }, [
      {
        from: 'system',
        text: 'The agent stopped.',
        detail: 'Stored failure detail',
        failure: true,
      },
      { from: 'system', text: '', end: { seconds: 12, failed: true } },
    ]);
    const details = screen.getByText('Details', { selector: 'summary' }).closest('details');
    expect(details?.open).toBe(detailsOpen);
    expect(details?.textContent).toContain('Stored failure detail');
    if (!detailsOpen) {
      await act(async () => {
        fireEvent.click(screen.getByText('Details', { selector: 'summary' }));
      });
      expect(details?.open).toBe(true);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
    const warning = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    warning.innerHTML = ICON_PATHS['triangle-alert'];
    expect(
      screen.getByText('Stopped after 12 sec').parentElement?.querySelector('svg')?.innerHTML,
    ).toBe(warning.innerHTML);
  });

  it('explains why an unready agent blocks Send and opens Agents', async () => {
    const onAgents = vi.fn();
    await panel({ unready: true, onAgents });
    expect(screen.getByText("Claude Code isn't ready on this computer")).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toHaveProperty('disabled', true);
    expect(send.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
    expect(onAgents).toHaveBeenCalledOnce();
  });

  it('replaces the progress bar with the stuck block, and only Clear confirms', async () => {
    const onStop = vi.fn();
    const onWait = vi.fn();
    await panel({ stuck: 'Process identity is unknown.', onStop, onWait }, [], true);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText(/It never stops any process/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep waiting' }));
    expect(onWait).toHaveBeenCalledOnce();
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear this turn' }));
    expect(onStop).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('marks a cleared turn stopped and frees Send', async () => {
    await panel({ cleared: true });
    expect(screen.getByText('Turn cleared and marked stopped. You can send again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false);
  });

  it('puts both permission actions below the JSON', async () => {
    const onRetry = vi.fn();
    const onSkip = vi.fn();
    await panel({ onRetry, onSkip }, [
      {
        from: 'system',
        text: '',
        permission: {
          path: '../reference',
          setting: 'permissions.additionalDirectories',
          file: '.claude/settings.local.json',
        },
      },
    ]);
    expect(screen.getByText(/"permissions"/).tagName).toBe('PRE');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Go on without it' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onSkip).toHaveBeenCalledOnce();
  });
});
