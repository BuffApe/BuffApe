// The pieces around the agent list: each row's small facts (its label, how it asks before acting),
// the secrets sentence, and "Add an agent": the agents beyond the three direct ones, one choice each.
import {
  AGENT_TABLE,
  type AgentAsks,
  type AgentId,
  type AgentTableRow,
  type Work,
} from '@buffcore/contracts/workbench';
import { useLocale, useT } from '@buffcore/i18n/react';
import { type CSSProperties, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Select } from '../../../components/Select.tsx';
import { captionText } from '../../../components/styles.ts';
import { agentLabel } from './agent-setup.ts';
import type { AgentRow } from './types.ts';

const quiet = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** Tested by us stands out a little; the two "not tested" labels stay quiet. */
function AgentLabelText({ a }: { a: AgentRow }) {
  const t = useT();
  if (!a.label) return null;
  if (a.label === 'tested')
    return (
      <Chip tone="success" size="sm" icon="circle-check">
        {t('studio.loop.agents.label.tested')}
      </Chip>
    );
  return (
    <span style={{ ...quiet, textWrap: 'balance' }}>
      {t(`studio.loop.agents.label.${a.label}`)}
    </span>
  );
}

/** The row's small facts: its label and how it asks before acting. */
export function AgentFacts({ a }: { a: AgentRow }) {
  const t = useT();
  return (
    <>
      <AgentLabelText a={a} />
      {a.asks && (
        <span style={{ ...quiet, textWrap: 'balance' }}>
          {t(`studio.loop.agents.asks.${a.asks}`)}
        </span>
      )}
    </>
  );
}

function Note({ text, icon = 'info' }: { text: string; icon?: 'info' }) {
  return (
    <p
      style={{
        ...quiet,
        margin: 0,
        display: 'flex',
        gap: 'var(--space-2)',
        alignItems: 'flex-start',
        color: 'var(--text-body)',
      }}
    >
      <Icon name={icon} size="var(--icon-sm)" />
      <span>{text}</span>
    </p>
  );
}

/** Once on the page, when an added agent can read the project's development secrets. */
export function SecretsNote() {
  const t = useT();
  return <Note text={t('studio.loop.agents.secrets')} />;
}

const ASKS: Record<AgentAsks, number> = { reliably: 0, gaps: 1, unreliably: 2 };

/** Those that ask before acting first, then those with known gaps, then the rest; then by name. */
export function addable(listed: readonly string[]): AgentTableRow[] {
  return AGENT_TABLE.filter((r) => r.path !== 'direct' && !listed.includes(r.id)).sort(
    (a, b) => ASKS[a.asks] - ASKS[b.asks] || a.name.localeCompare(b.name, 'en'),
  );
}

/** Jobs the removed agent held, now back with the default; said once, after the save. */
export function ResetNote({ jobs }: { jobs: readonly Work[] }) {
  const t = useT();
  const { locale } = useLocale();
  if (!jobs.length) return null;
  const names = jobs.map((job) => t(`studio.loop.role.${job}`));
  const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names);
  return (
    <div role="status">
      <Note text={t('studio.loop.agents.reset', { jobs: list, count: jobs.length })} />
    </div>
  );
}

/** Choose an agent, then Add: its row joins the list saved in plan/agents.md. */
export function AddAgent({
  agents,
  onAdd,
  target,
}: {
  agents: readonly AgentRow[];
  onAdd?: (agent: AgentId) => unknown;
  /** At phone width: the Add button's 44 px. */
  target?: CSSProperties;
}) {
  const t = useT();
  const [chosen, setChosen] = useState('');
  const rows = addable(agents.map((a) => a.id));
  if (!rows.length) return null;
  const picked = rows.some((r) => r.id === chosen) ? chosen : '';
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          gap: 'var(--space-2) var(--space-3)',
        }}
      >
        <Select
          label={t('studio.loop.agents.add')}
          value={picked}
          disabled={!onAdd}
          onChange={setChosen}
          style={{ flex: '1 1 16rem' }}
          options={[
            { value: '', label: t('studio.loop.agents.add.choose') },
            ...rows.map((r) => ({
              value: r.id,
              label: t('studio.loop.agents.add.option', {
                name: r.name,
                by: r.adapter === 'community' ? t('studio.loop.agents.add.community') : r.by,
                label: t(
                  `studio.loop.agents.add.${agentLabel(r) === 'tested' ? 'tested' : 'untested'}`,
                ),
                asks: t(`studio.loop.agents.asks.${r.asks}`),
              }),
            })),
          ]}
        />
        <Button
          variant="secondary"
          disabled={!onAdd || !picked}
          style={target}
          onClick={() => {
            const adding = onAdd?.(picked as AgentId);
            setChosen('');
            return adding;
          }}
        >
          {t('studio.loop.agents.add.button')}
        </Button>
      </div>
      <Note text={t('studio.loop.agents.commitAdded')} />
    </div>
  );
}
