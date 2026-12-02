// Agents: which coding agents this computer has, the default one (it does the loop's work and the
// chats) and who does what. Each agent runs on the person's own CLI with its own sign-in.

import type { AgentId, Work } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Select } from '../../../components/Select.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { Tabs } from '../../../components/Tabs.tsx';
import { useMachine } from '../frame/machine.ts';
import { Place } from '../frame/Place.tsx';
import { AgentList } from './AgentList.tsx';
import { AgentPolicies } from './AgentPolicies.tsx';
import { Path } from './parts.tsx';
import { ReviewSetting, type ReviewSettingProps } from './ReviewSetting.tsx';
import type { AgentRow, LoopSample, RoleRow } from './types.ts';

type AgentsSample = Pick<LoopSample, 'product' | 'agents' | 'roles' | 'contained'>;
type OnSet = (work: Work | 'loop', agent?: AgentId) => void;

const roleStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'var(--space-3)',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: 'var(--space-4) var(--space-5)',
} as const;
const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

/** An agent a person can hand work to now: found, and not held back by a chosen setup route. */
const open = (a: AgentRow) => !a.held && (a.state === 'ready' || a.state === 'signin');

/** An agent that cannot take work yet, named with the reason discovery found (not found, soon). */
function notYet(a: AgentRow, name: string, t: T) {
  return t(
    a.state === 'missing'
      ? 'studio.loop.agents.notFoundFirst'
      : a.state === 'soon'
        ? 'studio.loop.agents.soonFirst'
        : 'studio.loop.agents.setupFirst',
    { name },
  );
}

function roleOptions(role: RoleRow, sample: AgentsSample, t: T) {
  const def = sample.agents.find((a) => a.job === 'default');
  const planning = role.id === 'planning' && !sample.contained;
  const usable = sample.agents.filter((a) => open(a) && (!planning || a.id === 'claude'));
  const inherit = !!def && open(def) && (!planning || usable.some((a) => a.id === def.id));
  const saved = sample.agents.find((a) => a.id === role.who && !open(a));
  const defaultName = t('studio.loop.agents.defaultName', { name: def?.name ?? '' });
  return {
    inherit,
    options: [
      {
        value: '',
        label:
          !role.who && def && !open(def)
            ? notYet(def, defaultName, t)
            : inherit
              ? defaultName
              : t('studio.loop.agents.choose'),
      },
      ...usable.map((a) => ({
        value: a.id,
        label: a.state === 'signin' ? t('studio.loop.agents.signFirst', { name: a.name }) : a.name,
      })),
      ...(saved ? [{ value: saved.id, label: notYet(saved, saved.name, t) }] : []),
    ],
  };
}

/** Only bounded agents can take planning work or become the loop's default. */
function RoleChoice({
  role,
  sample,
  onSet,
}: {
  role: RoleRow;
  sample: AgentsSample;
  onSet?: OnSet;
}) {
  const t = useT();
  const def = sample.agents.find((a) => a.job === 'default');
  const chosen = sample.agents.find((a) => a.id === (role.who ?? def?.id));
  const { options, inherit } = roleOptions(role, sample, t);
  return (
    <Select
      disabled={!onSet}
      label={t(`studio.loop.role.${role.id}`)}
      labelHidden
      size="sm"
      value={role.who ?? ''}
      help={chosen && !open(chosen) ? t('studio.loop.agents.setupKept') : undefined}
      onChange={(agent) => {
        if (sample.agents.some((a) => a.id === agent && !open(a))) return;
        if (agent || inherit) onSet?.(role.id as Work, (agent || undefined) as AgentId | undefined);
      }}
      options={options}
    />
  );
}

/** One job the default agent can hand to another, and who has it. */
function RoleLine({
  role,
  sample,
  first,
  onSet,
}: {
  role: RoleRow;
  sample: AgentsSample;
  first: boolean;
  onSet?: OnSet;
}) {
  const t = useT();
  const def = sample.agents.find((a) => a.job === 'default');
  const who = (id: string) => sample.roles.find((r) => r.id === id)?.who ?? def?.id;
  const same = role.id === 'validation' && !!def && who('validation') === who('coding');
  return (
    <li style={{ ...roleStyle, borderBlockStart: first ? undefined : hairline }}>
      <span style={{ display: 'grid', flex: '1 1 16rem', minWidth: 0 }}>
        <strong style={{ color: 'var(--text-strong)' }}>{t(`studio.loop.role.${role.id}`)}</strong>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {t(`studio.loop.role.${role.id}.what`)}
        </span>
        {same && (
          <span
            style={{
              ...captionText,
              fontWeight: 'var(--weight-regular)',
              display: 'flex',
              gap: 'var(--space-1)',
              alignItems: 'center',
              marginBlockStart: 'var(--space-1)',
            }}
          >
            <Icon name="info" size="var(--icon-sm)" />
            {t('studio.loop.agents.same')}
          </span>
        )}
      </span>
      {role.id === 'loop' ? (
        <span
          translate="no"
          style={{ display: 'inline-flex', gap: 'var(--space-2)', alignItems: 'center' }}
        >
          {def?.name}
          <Chip tone="brand" size="sm">
            {t('studio.loop.agents.default')}
          </Chip>
        </span>
      ) : (
        <RoleChoice role={role} sample={sample} onSet={onSet} />
      )}
    </li>
  );
}

const help = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** Who does what: a job each, validation by a different agent, the default taking over. */
function Setup({
  sample,
  onSet,
  onChoose,
  review,
}: {
  sample: AgentsSample;
  onSet?: OnSet;
  onChoose?: () => void;
  review?: ReviewSettingProps;
}) {
  const t = useT();
  return (
    <Panel
      flush
      title={t('studio.loop.agents.tab.setup')}
      action={
        <span style={captionText}>
          {t('studio.loop.agents.savedIn')} <Path>plan/agents.md</Path>
        </span>
      }
    >
      <ul onFocus={onChoose} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
        {sample.roles.map((r, i) => (
          <RoleLine key={r.id} role={r} sample={sample} first={i === 0} onSet={onSet} />
        ))}
      </ul>
      {review && <ReviewSetting {...review} />}
      <AgentPolicies />
    </Panel>
  );
}

function InstalledAgents({
  sample,
  onSet,
  onAction,
  onHelp,
}: {
  sample: AgentsSample;
  onSet?: OnSet;
  onAction?: (action: string) => void;
  onHelp?: (agent: string, state: 'signin' | 'missing') => void;
}) {
  const t = useT();
  const machine = useMachine(sample.product);
  return (
    <Panel title={t('studio.loop.agents.on', { where: machine.short })}>
      <AgentList
        onHelp={onHelp}
        onAction={onAction}
        agents={sample.agents}
        actions
        onSet={onSet}
        contained={sample.contained}
      />
      <p style={{ ...help, margin: 0 }}>{t('studio.loop.agents.own', { where: machine.short })}</p>
    </Panel>
  );
}

export function AgentsPage({
  sample,
  top,
  onSet,
  onTab,
  onAction,
  onHelp,
  onChoose,
  review,
}: {
  sample: AgentsSample;
  /** The fresh look before Save, with the other agent settings. */
  review?: ReviewSettingProps;
  onTab?: (tab: string) => void;
  top?: ReactNode;
  onSet?: OnSet;
  onChoose?: () => void;
  onHelp?: (agent: string, state: 'signin' | 'missing') => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  const machine = useMachine(sample.product);
  const chats = t('studio.loop.agents.tab.chats');
  const tabs = (describedBy: string | undefined) => (
    <Tabs
      label={t('studio.frame.page.agents')}
      value="setup"
      onChange={onTab}
      disabled={!onTab}
      describedBy={describedBy}
      tabs={[
        ['setup', t('studio.loop.agents.tab.setup')],
        ['chats', chats],
      ]}
    />
  );
  return (
    <Page
      crumbs={[machine.name]}
      title={t('studio.frame.page.agents')}
      sub={t('studio.loop.agents.lead')}
    >
      {top}
      {onTab && tabs(undefined)}
      <Place id="tabs:agents" />
      <InstalledAgents sample={sample} onSet={onSet} onAction={onAction} onHelp={onHelp} />
      <Setup sample={sample} onSet={onSet} onChoose={onChoose} review={review} />
      <Place id="agents.end" />
    </Page>
  );
}
