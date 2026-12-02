import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../../components/Chip.tsx';
import { visuallyHidden } from '../../../components/field.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { AgentMarkdown } from './AgentMarkdown.tsx';
import { LimitCard } from './LimitCard.tsx';
import { PanelEnd, PanelWarning } from './PanelNotice.tsx';
import { PanelPermission } from './PanelPermission.tsx';
import { PanelTool } from './PanelTool.tsx';
import { PrototypeReply } from './PrototypeReply.tsx';
import type { TurnMessage as Message, TurnControls } from './panelControls.ts';
import { TurnFailure } from './TurnControls.tsx';

const bubble = {
  ...bodyText,
  margin: 0,
  padding: 'var(--space-3) var(--space-4)',
  borderRadius: 'var(--radius-panel)',
  overflowWrap: 'anywhere',
} as const;

function Bubble({ m, simple }: { m: Message; simple?: boolean }) {
  const t = useT();
  const mine = m.from === 'you';
  return (
    <div
      style={{
        ...bubble,
        minInlineSize: 0,
        maxInlineSize: '100%',
        inlineSize: mine ? undefined : '100%',
        boxSizing: 'border-box',
        // The agent's words on a card, yours on the selected fill; the corner by the speaker is tight.
        background: mine
          ? 'var(--surface-selected)'
          : m.warn
            ? 'var(--attention-tint)'
            : 'var(--surface-card, var(--surface-panel))',
        border: `var(--border-width-hairline) solid ${mine || m.warn ? 'transparent' : 'var(--border-hairline)'}`,
        borderStartStartRadius: mine ? undefined : 'var(--radius-xs)',
        borderStartEndRadius: mine ? 'var(--radius-xs)' : undefined,
        color: mine || m.warn ? 'var(--text-strong)' : 'var(--text-body)',
      }}
    >
      {mine ? (
        <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
          <span style={visuallyHidden}>{t('studio.frame.panel.you')}: </span>
          {m.text}
        </p>
      ) : simple ? (
        <PrototypeReply text={m.text} detail={m.detail} />
      ) : (
        <AgentMarkdown text={m.text} />
      )}
    </div>
  );
}

interface MessageProps {
  m: Message;
  simple?: boolean;
  canApprove?: boolean;
  approvalByRule?: boolean;
  turn?: TurnControls;
  latestEnd?: boolean;
  /** The message's place in the chat. */
  at?: number;
}

export function PanelMessage(props: MessageProps) {
  const { m } = props;
  if (m.tool?.limit) return <LimitCard limit={m.tool.limit} command={m.tool.targets[0] ?? ''} />;
  if (m.tool) return <PanelTool tool={m.tool} />;
  if (m.permission)
    return (
      <PanelPermission
        permission={m.permission}
        agent={m.agent ?? ''}
        turn={props.turn}
        snippet={m.detail}
        repeated={m.permissionRepeated}
        at={props.at}
      />
    );
  if (m.end)
    return (
      <PanelEnd
        end={m.end}
        agent={m.agent ?? ''}
        showUnsaved={props.latestEnd}
        save={props.latestEnd ? props.turn?.save : undefined}
      />
    );
  if (m.failure) return <TurnFailure text={m.text} detail={m.detail} turn={props.turn} />;
  if (m.from === 'system')
    return m.warn ? <PanelWarning text={m.text} /> : <SystemMessage text={m.text} />;
  return <ConversationMessage {...props} />;
}

function ConversationMessage({ m, canApprove, approvalByRule, simple }: MessageProps) {
  const t = useT();
  const mine = m.from === 'you';
  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        minInlineSize: 0,
        gap: 'var(--space-2)',
        justifyItems: mine ? 'end' : 'start',
        paddingInlineStart: mine ? 'var(--space-6)' : 0,
        paddingInlineEnd: 0,
      }}
    >
      {!mine && m.agent && (
        <span translate="no" style={captionText}>
          {m.agent}
        </span>
      )}
      <Bubble m={m} simple={simple} />
      {m.sealed && canApprove !== false && !approvalByRule && (
        <Chip tone="brand" icon="shield-check" size="sm">
          {t('studio.frame.seal.only')}
        </Chip>
      )}
      {m.sending && (
        <span role="status" style={captionText}>
          {t('studio.frame.turn.sending')}
        </span>
      )}
      {m.busy && (
        <Chip icon="loader-circle" size="sm">
          {t('studio.frame.agent.working')}
        </Chip>
      )}
    </li>
  );
}

function SystemMessage({ text }: { text: string }) {
  const t = useT();
  return (
    <li
      aria-label={t('studio.frame.panel.system')}
      style={{
        ...monoText,
        display: 'flex',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-3)',
        border: 'var(--border-width-hairline) dashed var(--border-strong)',
        borderRadius: 'var(--radius-control)',
        color: 'var(--text-muted)',
        overflowWrap: 'anywhere',
      }}
    >
      <Icon name="check" size="var(--icon-sm)" style={{ color: 'var(--success-ink)' }} />
      <span translate="no">{text}</span>
    </li>
  );
}
