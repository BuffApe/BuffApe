import { useT } from '@buffcore/i18n/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { WorkingBar } from './ActivityBar.tsx';
import { activityOf } from './activity.ts';
import { PanelMessage } from './PanelMessage.tsx';
import { PanelRefused } from './PanelRefused.tsx';
import { answeredLine, PermissionAsk } from './PermissionAskFold.tsx';
import { Place } from './Place.tsx';
import { isPlatformCommand, PlatformsCard } from './PlatformsCard.tsx';
import type { ControlledAgent, TurnMessage } from './panelControls.ts';
import { panelLines, refusedCall } from './panelLines.ts';
import { ClearedLine, StuckTurn } from './StuckTurn.tsx';
import { QueuedLine } from './TurnControls.tsx';

const listStyle = {
  listStyle: 'none',
  margin: 0,
  padding: 'var(--space-4)',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  minInlineSize: 0,
  gap: 'var(--space-3)',
  alignContent: 'start',
  overflow: 'auto',
  minHeight: 0,
  // Holds the messages' hidden labels (absolute) inside the scroll; else a long chat stretches the page.
  position: 'relative',
} as const;
const pageSize = 200;

/** Follow appended or updated lines until the person scrolls away from the end. */
export function PanelList({
  agent,
  simple,
  details = true,
}: {
  agent: ControlledAgent;
  simple?: boolean;
  /** With Details closed, the agent's calls (reads, edits, commands) stay out of the chat; a refused
   * call and a limit's card still show, since the person may act on them. */
  details?: boolean;
}) {
  const t = useT();
  const list = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  const [earliest, setEarliest] = useState<number>();
  const first = earliest ?? Math.max(0, agent.messages.length - pageSize);
  // A folded permission answer says what the studio's own line for it says: that line waits.
  const folded = answeredLine(agent.messages, agent.turn?.ask?.answered);
  const lines = panelLines(agent.messages, first).filter(
    ({ message, position }) =>
      position !== folded &&
      (details || !message.tool || !!message.tool.limit || !!message.tool.refused),
  );
  const latestEnd = lines.findLastIndex(({ message }) => message.end);
  const refused = refusedCall(agent.messages, agent.running);
  const onPlatforms = agent.turn?.onPlatforms;
  const activity = agent.running ? activityOf(agent.messages) : undefined;
  useLayoutEffect(() => {
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  });
  return (
    <ol
      ref={list}
      style={listStyle}
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - clientHeight - scrollTop <= 1;
      }}
    >
      {first > 0 && (
        <li>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              follow.current = false;
              setEarliest(Math.max(0, first - pageSize));
            }}
          >
            {t('studio.frame.panel.earlier')}
          </Button>
        </li>
      )}
      {lines.map(({ message, position }, i) => (
        <PanelMessage
          key={position}
          m={
            {
              ...message,
              ...(agent.turn?.sending && i === lines.length - 1 ? { sending: true } : {}),
            } as TurnMessage
          }
          turn={agent.turn}
          at={position}
          latestEnd={i === latestEnd}
          simple={simple}
          canApprove={agent.canApprove}
          approvalByRule={agent.approvalByRule}
        />
      ))}
      {refused &&
        (onPlatforms && isPlatformCommand(refused.tool) ? (
          <PlatformsCard turn={{ ...agent.turn, onPlatforms }} />
        ) : (
          <PanelRefused {...refused} turn={agent.turn} />
        ))}
      {agent.turn?.composer?.queued && (
        <QueuedLine composer={agent.turn.composer} agent={agent.name} />
      )}
      {agent.turn?.cleared && <ClearedLine />}
      {agent.running &&
        (agent.turn?.stuck ? (
          <StuckTurn agent={agent.name} turn={agent.turn} />
        ) : agent.turn?.ask ? (
          <PermissionAsk agent={agent.name} turn={agent.turn} activity={activity} />
        ) : (
          <WorkingBar turn={agent.turn ?? {}} activity={activity} />
        ))}
      <Place id="chat.end" />
    </ol>
  );
}
