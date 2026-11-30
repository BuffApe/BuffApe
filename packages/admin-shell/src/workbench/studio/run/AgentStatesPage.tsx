// Agents, once building has started: each agent's own states (a permission prompt, its plan's limit,
// its sign-in, a question) and who is on this computer. The workbench shows what the agent's CLI
// reports and answers it, nothing more.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Panel } from '../../../components/Panel.tsx';
import { panelSurface } from '../../../components/styles.ts';
import { useMachine } from '../frame/machine.ts';
import { D, Mono, muted, Row, Stack, strong, useTx } from '../work/parts.tsx';
import type { AgentAlert } from './types.ts';

const ICON: Record<AgentAlert['kind'], IconName> = {
  perm: 'lock',
  limit: 'clock',
  signin: 'user',
  blocked: 'triangle-alert',
};

function AlertActions({ a }: { a: AgentAlert }) {
  const t = useT();
  const tx = useTx();
  return (
    <Row>
      {a.kind === 'perm' && (
        <>
          <Button variant="secondary" size="sm">
            {t('studio.later.alert.allow')}
          </Button>
          <Button variant="ghost" size="sm">
            {t('studio.later.alert.deny')}
          </Button>
        </>
      )}
      {a.kind === 'limit' && (
        <>
          <Button variant="secondary" size="sm">
            {tx('studio.later.alert.give', { other: a.other ?? '' })}
          </Button>
          <Button variant="ghost" size="sm">
            {tx('studio.later.alert.wait', { at: a.at ?? '' })}
          </Button>
        </>
      )}
      {a.kind === 'signin' && (
        <Button variant="secondary" size="sm">
          {t('studio.later.alert.signAgain')}
        </Button>
      )}
      {a.kind === 'blocked' &&
        a.choices?.map((c) => (
          <Button key={c} variant="secondary" size="sm">
            <D>{c}</D>
          </Button>
        ))}
    </Row>
  );
}

function Alert({ a, where }: { a: AgentAlert; where: string }) {
  const tx = useTx();
  const data = { agent: a.agent, other: a.other ?? '', at: a.at ?? '' };
  return (
    <li
      style={{
        ...panelSurface,
        boxShadow: 'none',
        display: 'flex',
        gap: 'var(--space-3)',
        padding: 'var(--space-3) var(--space-4)',
        borderColor: 'var(--attention-border)',
        background: 'var(--attention-tint)',
      }}
    >
      <span style={{ color: 'var(--attention-ink)', paddingBlockStart: 'var(--space-1)' }}>
        <Icon name={ICON[a.kind]} />
      </span>
      <Stack gap="var(--space-2)">
        <strong style={strong}>{tx(`studio.later.alert.${a.kind}.title`, data)}</strong>
        <span style={{ ...muted, color: 'var(--text-body)' }}>
          {tx(`studio.later.alert.${a.kind}.line`, { ...data, where })}
        </span>
        {a.command && (
          <span>
            <Mono>{a.command}</Mono>
          </span>
        )}
        {a.detail && (
          <span style={muted}>
            <D>{a.detail}</D>
          </span>
        )}
        {a.paused && (
          <ul style={{ margin: 0, paddingInlineStart: 'var(--space-5)' }}>
            {a.paused.map((p) => (
              <li key={p} style={muted}>
                <D>{p}</D>
              </li>
            ))}
          </ul>
        )}
        <AlertActions a={a} />
      </Stack>
    </li>
  );
}

/** What needs the person, drawn above the Agents page's own setup. */
export function AgentAlerts({
  alerts,
  machine,
}: {
  alerts: readonly AgentAlert[];
  machine?: string;
}) {
  const t = useT();
  const here = useMachine({ machine });
  return (
    <Panel
      title={t('studio.later.alert.title')}
      action={
        <Badge tone="attention">{t('studio.later.alert.waiting', { count: alerts.length })}</Badge>
      }
    >
      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(22rem, 100%), 1fr))',
          alignItems: 'start',
        }}
      >
        {alerts.map((a) => (
          <Alert key={a.kind} a={a} where={here.short} />
        ))}
      </ul>
    </Panel>
  );
}
