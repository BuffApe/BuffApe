// The coding agents: the three direct ones always, then those the person added, each with its own
// sign-in (never BuffCore's); under them, "Add an agent" holds the rest.

import type { AgentId, Work } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { PHONE_BELOW, useNarrow } from '../../../use-narrow.ts';
import { useMachine } from '../frame/machine.ts';
import { AddAgent, AgentFacts, ResetNote, SecretsNote } from './AgentAdd.tsx';
import type { SetupNeed } from './AgentAvailabilityView.tsx';
import type { AgentRow, LoopSample } from './types.ts';

const STATUS = {
  ready: 'healthy',
  signin: 'degraded',
  missing: 'unknown',
  soon: 'unknown',
  setup: 'degraded',
  old: 'degraded',
} as const;

const shown = (a: AgentRow) => a.state;

/** At phone width a row's buttons reach the 44 px target; the desktop keeps the small size. */
function useTarget(): CSSProperties | undefined {
  return useNarrow(PHONE_BELOW) ? { minHeight: 'var(--target)' } : undefined;
}

/** What the agent is here, in words. */
function useHow() {
  const t = useT();
  return (a: AgentRow) =>
    shown(a) === 'ready'
      ? t('studio.loop.agents.how.signedIn')
      : t(`studio.loop.agents.how.${shown(a)}`);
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
        {a.job === 'codes' && <Chip size="sm">{t('studio.loop.role.coding')}</Chip>}
      </span>
      <span
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 'var(--space-1) var(--space-2)',
        }}
      >
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{how(a)}</span>
        <AgentFacts a={a} />
      </span>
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
  onAdd,
}: {
  a: AgentRow;
  actions: boolean;
  contained?: boolean;
  onSet?: (work: 'loop', agent: AgentId) => unknown;
  onHelp?: (agent: string, state: SetupNeed) => void;
  /** Add an agent (one that asks unreliably after its warning), or remove one. */
  onAdd?: (agent: AgentId, on: boolean) => unknown;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <li style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
      <AgentIdentity a={a} />
      <Badge status={STATUS[shown(a)]}>{t(`studio.loop.agents.state.${shown(a)}`)}</Badge>
      {actions && (
        <AgentAction
          onAction={onAction}
          onHelp={onHelp}
          onAdd={onAdd}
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
  onAdd,
  reset = [],
}: {
  agents: readonly AgentRow[];
  /** Sign in, make default, how to install, remove; and "Add an agent". */
  actions?: boolean;
  /** The jobs a removed agent held, now back with the default. */
  reset?: readonly Work[];
  contained?: boolean;
  onSet?: (work: 'loop', agent: AgentId) => unknown;
  onHelp?: (agent: string, state: SetupNeed) => void;
  /** Add an agent (one that asks unreliably after its warning), or remove one. */
  onAdd?: (agent: AgentId, on: boolean) => unknown;
} & { onAction?: (action: string) => void }) {
  const target = useTarget();
  return (
    <>
      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: 'var(--space-3)',
        }}
      >
        {agents.map((a) => (
          <AgentLine
            onAction={onAction}
            onHelp={onHelp}
            onAdd={onAdd}
            key={a.id}
            a={a}
            actions={actions}
            contained={contained}
            onSet={onSet}
          />
        ))}
      </ul>
      <ResetNote jobs={reset} />
      {agents.some((a) => a.added && a.unfenced) && <SecretsNote />}
      {actions && (
        <AddAgent
          agents={agents}
          target={target}
          onAdd={onAdd ? (agent) => onAdd(agent, true) : undefined}
        />
      )}
    </>
  );
}

type ActionProps = {
  a: AgentRow;
  contained?: boolean;
  onSet?: (work: 'loop', agent: AgentId) => unknown;
  onHelp?: (agent: string, state: SetupNeed) => void;
  /** Add an agent (one that asks unreliably after its warning), or remove one. */
  onAdd?: (agent: AgentId, on: boolean) => unknown;
  onAction?: (action: string) => void;
};

function AgentAction(props: ActionProps): ReactNode {
  const t = useT();
  const target = useTarget();
  const { a, onAdd } = props;
  // An added agent can be removed here at any time, unless it is the default.
  if (!a.added || a.job === 'default') return <MainAction {...props} />;
  return (
    <>
      <MainAction {...props} />
      <Button
        disabled={!onAdd}
        size="sm"
        variant="secondary"
        style={target}
        onClick={() => onAdd?.(a.id as AgentId, false)}
      >
        {t('studio.loop.agents.remove')}
      </Button>
    </>
  );
}

function MainAction({ a, contained, onSet, onAction, onHelp }: ActionProps): ReactNode {
  const t = useT();
  const target = useTarget();
  if (a.state === 'ready' && !a.held && a.job !== 'default' && (contained || a.id === 'claude')) {
    return (
      <Button
        disabled={!onSet}
        size="sm"
        variant="secondary"
        style={target}
        onClick={() => onSet?.('loop', a.id as AgentId)}
      >
        {t('studio.loop.agents.makeDefault')}
      </Button>
    );
  }
  if (a.state === 'signin' || a.state === 'missing' || a.state === 'old') {
    const state = a.state;
    const action = state === 'signin' ? 'signIn' : state === 'old' ? 'update' : 'install';
    return (
      <Button
        onClick={() => (onHelp ? onHelp(a.id, state) : onAction?.(`agents.${action}`))}
        disabled={!onHelp && !onAction}
        size="sm"
        variant="secondary"
        style={target}
      >
        {t(`studio.loop.agents.${action}`)}
      </Button>
    );
  }
  return null;
}

const help = { ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 } as const;

/** The panel of agents on this computer: the list, "Add an agent", and whose sign-ins they are. */
export function InstalledAgents({
  sample,
  onSet,
  onAction,
  onHelp,
  onAdd,
  reset,
}: {
  sample: Pick<LoopSample, 'product' | 'agents' | 'contained'>;
  onSet?: (work: 'loop', agent: AgentId) => unknown;
  onAction?: (action: string) => void;
  onHelp?: (agent: string, state: SetupNeed) => void;
  /** Add an agent (one that asks unreliably after its warning), or remove one. */
  onAdd?: (agent: AgentId, on: boolean) => unknown;
  reset?: readonly Work[];
}) {
  const t = useT();
  const machine = useMachine(sample.product);
  return (
    <Panel title={t('studio.loop.agents.on', { where: machine.short })}>
      <AgentList
        onHelp={onHelp}
        onAdd={onAdd}
        onAction={onAction}
        agents={sample.agents}
        actions
        onSet={onSet}
        contained={sample.contained}
        reset={reset}
      />
      <p style={help}>{t('studio.loop.agents.own', { where: machine.short })}</p>
    </Panel>
  );
}
