// The agents found on this computer: each with its own sign-in, never BuffCore's.

import type { AgentId } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { AgentRow } from './types.ts';

const STATUS = {
  ready: 'healthy',
  signin: 'degraded',
  missing: 'unknown',
  soon: 'unknown',
  setup: 'degraded',
} as const;

/** What the agent is here, in words. */
function useHow() {
  const t = useT();
  return (a: AgentRow) =>
    a.state === 'ready'
      ? t('studio.loop.agents.how.signedIn')
      : t(`studio.loop.agents.how.${a.state}`);
}

function AgentIdentity({ a }: { a: AgentRow }) {
  const t = useT();
  const how = useHow();
  return (
    <span style={{ display: 'grid', flex: '1 1 14rem', minWidth: 0 }}>
      <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
        <strong translate="no" style={{ color: 'var(--text-strong)' }}>
          {a.name}
        </strong>
        <span translate="no" style={captionText}>
          {a.by}
        </span>
        {a.job === 'default' && (
          <Chip tone="brand" size="sm">
            {t('studio.loop.agents.default')}
          </Chip>
        )}
        {a.job === 'codes' && <Chip size="sm">{t('studio.loop.agents.codes')}</Chip>}
      </span>
      <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{how(a)}</span>
      {a.id === 'codex' && a.state === 'setup' && (
        <span style={bodyText}>
          {t('studio.loop.agents.windowsSetup')}{' '}
          <a href="https://developers.openai.com/codex/windows" target="_blank" rel="noreferrer">
            {t('studio.loop.agents.windowsLink')}
          </a>
        </span>
      )}
    </span>
  );
}

/** One agent: its state, who made it, how it is signed in, what it holds. */
function AgentLine({
  a,
  actions,
  contained,
  onSet,
  onAction,
  onHelp,
}: {
  a: AgentRow;
  actions: boolean;
  contained?: boolean;
  onSet?: (work: 'loop', agent: AgentId) => void;
  onHelp?: (agent: string, state: 'signin' | 'missing') => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
      <AgentIdentity a={a} />
      <Badge status={STATUS[a.state]}>{t(`studio.loop.agents.state.${a.state}`)}</Badge>
      {actions && (
        <AgentAction
          onAction={onAction}
          onHelp={onHelp}
          a={a}
          onSet={onSet}
          contained={contained}
        />
      )}
    </li>
  );
}

export function AgentList({
  agents,
  actions = false,
  contained = false,
  onSet,
  onAction,
  onHelp,
}: {
  agents: readonly AgentRow[];
  /** The roles each agent holds, in words, when the page says them. */
  /** Sign in, make default, how to install. */
  actions?: boolean;
  contained?: boolean;
  onSet?: (work: 'loop', agent: AgentId) => void;
  onHelp?: (agent: string, state: 'signin' | 'missing') => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  const here = agents.filter((a) => a.state !== 'soon');
  const soon = agents.filter((a) => a.state === 'soon');
  return (
    <ul
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-3)',
      }}
    >
      {here.map((a) => (
        <AgentLine
          onAction={onAction}
          onHelp={onHelp}
          key={a.id}
          a={a}
          actions={actions}
          contained={contained}
          onSet={onSet}
        />
      ))}
      {soon.length > 0 && (
        <li style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {t('studio.loop.agents.soon', { names: soon.map((a) => a.name).join(', ') })}
        </li>
      )}
    </ul>
  );
}

function AgentAction({
  a,
  contained,
  onSet,
  onAction,
  onHelp,
}: {
  a: AgentRow;
  contained?: boolean;
  onSet?: (work: 'loop', agent: AgentId) => void;
  onHelp?: (agent: string, state: 'signin' | 'missing') => void;
} & { onAction?: (action: string) => void }): ReactNode {
  const t = useT();
  if (a.state === 'ready' && !a.held && a.job !== 'default' && (contained || a.id === 'claude')) {
    return (
      <Button
        disabled={!onSet}
        size="sm"
        variant="secondary"
        onClick={() => onSet?.('loop', a.id as AgentId)}
      >
        {t('studio.loop.agents.makeDefault')}
      </Button>
    );
  }
  if (a.state === 'signin' || a.state === 'missing') {
    const state = a.state;
    const action = state === 'signin' ? 'signIn' : 'install';
    return (
      <Button
        onClick={() => (onHelp ? onHelp(a.id, state) : onAction?.(`agents.${action}`))}
        disabled={!onHelp && !onAction}
        size="sm"
        variant="secondary"
      >
        {t(`studio.loop.agents.${action}`)}
      </Button>
    );
  }
  return null;
}
