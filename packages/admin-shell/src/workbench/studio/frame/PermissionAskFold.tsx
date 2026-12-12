// The permission card at the end of the chat, and its answer folded while the turn goes on: allowed
// (once, or always with where it is kept) as one line, refused with what the agent was told.
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, monoText } from '../../../components/styles.ts';
import { WorkingBar } from './ActivityBar.tsx';
import { AgentMarkdown } from './AgentMarkdown.tsx';
import { chatCard } from './AllowFolderCard.tsx';
import type { Activity } from './activity.ts';
import { AskTitle, askCommand, askFine, PermissionAskCard } from './PermissionAskCard.tsx';
import type { AnsweredAsk, TurnControls } from './panelControls.ts';
import type { PanelMessage } from './panelLines.ts';

/**
 * The studio's own line for a folded answer ("Allowed once: …"), which the fold says already: its
 * position, hidden while the fold shows. It is the first system line after the answer naming it.
 */
export function answeredLine(messages: readonly PanelMessage[], answered?: AnsweredAsk) {
  if (!answered) return -1;
  const at = messages
    .slice(answered.after)
    .findIndex((m) => m.from === 'system' && m.text.endsWith(answered.asking.command));
  return at < 0 ? -1 : answered.after + at;
}

/** The card, or its folded answer, with the working bar below an answer. */
export function PermissionAsk({
  agent,
  turn,
  activity,
}: {
  agent: string;
  turn: TurnControls;
  activity?: Activity;
}) {
  const ask = turn.ask;
  if (!ask) return null;
  const { asking, answered } = ask;
  if (asking && asking.id !== answered?.asking.id)
    return (
      <li>
        <PermissionAskCard agent={agent} asking={asking} onAnswer={ask.onAnswer} />
      </li>
    );
  if (!answered) return <WorkingBar turn={turn} activity={activity} />;
  return (
    <>
      <li data-permission-answer={answered.answer}>
        <Folded agent={agent} answered={answered} />
      </li>
      <WorkingBar turn={turn} activity={activity} />
    </>
  );
}

function Folded({ agent, answered }: { agent: string; answered: AnsweredAsk }) {
  const t = useT();
  const { asking, answer } = answered;
  if (answer === 'deny') {
    const parts = (asking.parts.length ? asking.parts : [asking.command]).join('`, `');
    return (
      <div style={chatCard}>
        <AskTitle icon="x">{t('studio.frame.ask.refusedTitle')}</AskTitle>
        <pre translate="no" style={{ ...askCommand, color: 'var(--text-muted)' }}>
          {asking.command}
        </pre>
        <p style={{ margin: 0 }}>{t('studio.frame.ask.refusedTold', { agent })}</p>
        <div
          style={{
            paddingInlineStart: 'var(--space-3)',
            borderInlineStart: 'var(--border-width-control) solid var(--border-control)',
          }}
        >
          <AgentMarkdown text={t('studio.frame.ask.refusedWhy', { parts })} />
        </div>
        <p style={askFine}>{t('studio.frame.ask.refusedNext')}</p>
      </div>
    );
  }
  return (
    <div style={{ ...bodyText, display: 'grid', gap: 'var(--space-1)', minInlineSize: 0 }}>
      <p
        role="status"
        style={{
          margin: 0,
          color: 'var(--success-ink)',
          display: 'flex',
          gap: 'var(--space-2)',
          alignItems: 'center',
        }}
      >
        <Icon name="check" size="var(--icon-sm)" />
        <span>
          {t(answer === 'once' ? 'studio.frame.ask.onceDone' : 'studio.frame.ask.alwaysDone', {
            agent,
          })}
        </span>
      </p>
      <p style={{ ...monoText, margin: 0, overflowWrap: 'anywhere' }} translate="no">
        {asking.command}
      </p>
      {answer === 'always' && <p style={askFine}>{t('studio.frame.ask.alwaysWhere')}</p>}
    </div>
  );
}
