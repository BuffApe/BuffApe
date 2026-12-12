// The agent's panel: the person's own agent (their CLI, their plan) talking about the page that is
// open. The conversation is most of the person's work; approvals are the rest.
import { useT } from '@buffcore/i18n/react';
import { useEffect } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { ChangeList } from '../marks/ChangeList.tsx';
import { type MarkSheet, type MarksPage, useActiveMarks, useMarkSheet } from '../marks/marks.ts';
import { ComposerView, useComposer } from './Composer.tsx';
import { PanelList } from './PanelList.tsx';
import type { ControlledAgent } from './panelControls.ts';
import { useStoredFlag } from './stored-choice.ts';

interface HeaderProps {
  agent: ControlledAgent;
  where: string;
  details: boolean;
  onDetails: (open: boolean) => void;
}

function PanelHeader({ agent, where, details, onDetails }: HeaderProps) {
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
      <span style={{ display: 'grid', minWidth: 0, flex: 1 }}>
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
      {/* Commands, reads and other calls: closed by default, the person's choice remembered. */}
      <Button
        size="sm"
        variant="ghost"
        style={{ flexShrink: 0 }}
        iconEnd={details ? 'chevron-up' : 'chevron-down'}
        aria-pressed={details}
        onClick={() => onDetails(!details)}
      >
        {t('studio.frame.details')}
      </Button>
    </header>
  );
}

const said = (list: MarkSheet['marks']) =>
  JSON.stringify(list.map(({ scroll: _, ...mark }) => mark));

/** A mark made or removed while its message waits takes the message out of the queue. */
function useMarksChanged(agent: ControlledAgent, page?: MarksPage, now?: MarkSheet['marks']) {
  const composer = agent.turn?.composer;
  const card = composer?.queued ? composer.card : undefined;
  const unqueue = composer?.onUnqueue;
  const mine = !!card && card.change === page?.change && card.version === page?.version;
  useEffect(() => {
    // Compared by what they say (a new array with the same marks and notes is no change); a
    // scroll the app reported late is not a change the person made.
    if (mine && card && now && said(card.marks) !== said(now)) unqueue?.();
  }, [mine, card, now, unqueue]);
}

interface AgentPanelProps {
  simple?: boolean;
  hidden?: boolean;
  focusComposer?: boolean;
  agent: ControlledAgent;
  /** The machine, as a sentence takes it: "this computer". */
  where: string;
  onSend?: (text: string) => unknown;
  onAttach?: (dropped?: DataTransfer) => void;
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
  const [details, setDetails] = useStoredFlag('details', false);
  const composer = { agent, simple, focusComposer, onSend, onAttach, onRemoveAttachment };
  const model = useComposer(composer);
  // While the open Prototype page has marks, the change list rides on the box (a queued message
  // of marks waits in the chat as its card instead).
  const page = useActiveMarks();
  const sheet = useMarkSheet(page?.key);
  const listed = !!page && sheet.marks.length > 0 && !agent.turn?.composer?.queued;
  useMarksChanged(agent, page, sheet.marks);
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
      <PanelHeader agent={agent} where={where} details={details} onDetails={setDetails} />
      <PanelList
        key={agent.chatId ?? agent.about}
        agent={agent}
        simple={simple}
        details={details}
      />
      {listed ? (
        <ChangeList agent={agent} page={page} sheet={sheet} />
      ) : (
        <ComposerView {...composer} model={model} />
      )}
    </aside>
  );
}
