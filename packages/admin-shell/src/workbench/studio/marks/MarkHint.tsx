// The workspace's tools, from the keyboard (V, C, P, R and Escape), and the chip in the line above
// the device that says what a click does now. The workspace's bar holds the tool buttons.
import { useT } from '@buffcore/i18n/react';
import { useEffect } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import { TOOL_ICON } from '../loop/WorkspaceBar.tsx';
import type { MarkTool } from './marks.ts';

export const TOOL_KEYS: Record<string, MarkTool> = {
  v: 'select',
  c: 'comment',
  p: 'draw',
  r: 'area',
};

/** An open dialog or sheet: Escape is its own (it closes), never the tools'. */
const DIALOG = 'dialog[open], [role="dialog"], [role="alertdialog"]';

/**
 * V, C, P and R choose a tool, and Escape goes back to Select, unless a field has the keys; none
 * while the tools are `off` (the console), and Escape not while a dialog or sheet is open or
 * something already took it.
 */
export function useToolKeys(onTool: (tool: MarkTool) => void, off = false) {
  useEffect(() => {
    if (off) return;
    const keys = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented || document.querySelector(DIALOG)) return;
        return onTool('select');
      }
      const chosen = TOOL_KEYS[event.key.toLowerCase()];
      if (chosen) onTool(chosen);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [onTool, off]);
}

/**
 * What the chosen tool does, as a chip that screen readers hear when it changes. On the console it
 * says why there is no marking there: only the customer app is pictured for now.
 */
export function MarkHint({
  tool,
  touch,
  console,
}: {
  tool: MarkTool;
  /** A finger is the pointer: tap, not click. */
  touch?: boolean;
  console?: boolean;
}) {
  const t = useT();
  const words = console
    ? 'studio.workspace.hint.console'
    : touch && tool === 'comment'
      ? 'studio.workspace.hint.tap'
      : `studio.workspace.hint.${tool}`;
  return (
    <span role="status" data-mark-hint={console ? 'console' : tool} style={{ display: 'contents' }}>
      <Chip
        size="sm"
        tone={tool === 'select' || console ? 'neutral' : 'info'}
        icon={TOOL_ICON[console ? 'select' : tool]}
        // Long words (the console's reason, another language) wrap at phone width.
        style={{ whiteSpace: 'normal', maxInlineSize: '100%', overflowWrap: 'anywhere' }}
      >
        {t(words)}
      </Chip>
    </span>
  );
}
