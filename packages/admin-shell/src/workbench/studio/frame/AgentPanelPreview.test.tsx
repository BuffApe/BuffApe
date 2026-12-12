import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StudioDrawn } from '../../../../../../apps/playground/prototype/studio-drawn-view.tsx';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { AgentPanelPreview } from './AgentPanelPreview.tsx';

describe('drawn panel candidates', () => {
  it('puts the readiness note and Agents door before Send, with the takeover visible', () => {
    const agents = vi.fn();
    render(
      <LoopLocale>
        <AgentPanelPreview
          look="unready"
          text=""
          takeover="Codex took over from Claude Code."
          onAgents={agents}
        />
      </LoopLocale>,
    );
    const note = screen.getByText("Claude Code isn't ready on this computer");
    const send = screen.getByRole('button', { name: 'Send' });
    expect(note.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Codex took over from Claude Code.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
    expect(agents).toHaveBeenCalledOnce();
  });

  it('shows the failed turn’s sentence with the exact raw detail behind Details', () => {
    const detail = 'Error: spawn claude ENOENT\n<script>literal</script>\n  raw spacing';
    const { container } = render(
      <LoopLocale>
        <AgentPanelPreview
          look="failure"
          text="Claude Code could not start."
          detail={detail}
          takeover=""
        />
      </LoopLocale>,
    );
    expect(screen.getByText('Claude Code could not start.')).toBeTruthy();
    const details = container.querySelector('details');
    expect(details).toHaveProperty('open', false);
    fireEvent.click(screen.getByText('Details', { selector: 'summary' }));
    expect(details).toHaveProperty('open', true);
    expect(details?.querySelector('pre')?.textContent).toBe(detail);
    expect(container.querySelector('script')).toBeNull();
  });

  it('renders Markdown only in its new scene, keeping the original drawn panel', () => {
    const original = render(
      <LoopLocale>
        <StudioDrawn />
      </LoopLocale>,
    );
    expect(screen.queryByRole('link', { name: 'process' })).toBeNull();
    expect(screen.queryByText('Details', { selector: 'summary' })).toBeNull();
    expect(screen.queryByText("Claude Code isn't ready on this computer")).toBeNull();
    original.unmount();
    render(
      <LoopLocale>
        <StudioDrawn panelLook="markdown" />
      </LoopLocale>,
    );
    expect(screen.getByRole('link', { name: 'process' })).toBeTruthy();
    expect(screen.getByText('brief', { selector: 'strong' })).toBeTruthy();
  });
});
