// The agent's panel: the person's own agent (their CLI, their plan) talking about the page that is
// open. The conversation is most of the person's work; approvals are the rest.
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { ComposerView, useComposer } from './Composer.tsx';
import { PanelList } from './PanelList.tsx';
import type { ControlledAgent } from './panelControls.ts';

function PanelHeader({ agent, where }: { agent: ControlledAgent; where: string }) {
  const t = useT();
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        boxSizing: 'border-box',
        minBlockSize: 'var(--height-top-bar)',
        padding: 'var(--space-3) var(--space-4)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          flex: 'none',
          width: 'var(--space-8)',
          height: 'var(--space-8)',
          borderRadius: 'var(--radius-pill)',
          background: 'var(--brand-tint)',
          color: 'var(--brand-ink)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="sparkles" size="var(--icon-sm)" />
      </span>
      <span style={{ display: 'grid', minWidth: 0 }}>
        <strong
          translate="no"
          style={{ color: 'var(--text-strong)', fontWeight: 'var(--weight-medium)' }}
        >
          {agent.name}
        </strong>
        <span style={captionText}>
          {t('studio.frame.panel.where', { where: agent.where ?? where })}
        </span>
      </span>
    </header>
  );
}

interface AgentPanelProps {
  simple?: boolean;
  hidden?: boolean;
  focusComposer?: boolean;
  agent: ControlledAgent;
  /** The machine, as a sentence takes it: "this computer". */
  where: string;
  onSend?: (text: string) => unknown;
  onAttach?: () => void;
  onRemoveAttachment?: (id: string) => void;
}

export function AgentPanel({
  agent,
  simple,
  hidden,
  focusComposer,
  where,
  onSend,
  onAttach,
  onRemoveAttachment,
}: AgentPanelProps) {
  const t = useT();
  const composer = { agent, simple, focusComposer, onSend, onAttach, onRemoveAttachment };
  const model = useComposer(composer);
  if (hidden) return null;
  return (
    <aside
      aria-label={t('studio.frame.panel.title')}
      style={{
        height: '100%',
        minHeight: 0,
        minInlineSize: 0,
        overflowWrap: 'anywhere',
        boxSizing: 'border-box',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateRows: 'auto minmax(0, 1fr) auto',
        background: 'var(--surface-panel)',
        borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <PanelHeader agent={agent} where={where} />
      <PanelList key={agent.chatId ?? agent.about} agent={agent} simple={simple} />
      <ComposerView {...composer} model={model} />
    </aside>
  );
}
