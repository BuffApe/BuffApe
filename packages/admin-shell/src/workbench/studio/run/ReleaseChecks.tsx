import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Foot, List, Mono, muted, strong, useTx } from '../work/parts.tsx';
import type { ReleaseSample } from './types.ts';

function Check({ name, line, by }: { name: string; line: ReactNode; by: string }) {
  return (
    <li style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
      <span style={{ color: 'var(--success-ink)', paddingBlockStart: 'var(--space-1)' }}>
        <Icon name="circle-check" />
      </span>
      <span style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0 }}>
        <strong style={strong}>{name}</strong>
        <span style={muted}>{line}</span>
        <Mono>{by}</Mono>
      </span>
    </li>
  );
}

export function Measured({ r }: { r: ReleaseSample }) {
  const t = useT();
  const tx = useTx();
  const { scenes } = r;
  const checks: { key: string; line: ReactNode; by: string }[] = [
    {
      key: 'main',
      line: tx('studio.later.rel.check.mainLine', { commit: r.commit }, { journeys: r.journeys }),
      by: 'ape check',
    },
    {
      key: 'proto',
      line: tx(
        'studio.later.rel.check.protoLine',
        { change: scenes.change, v: scenes.v, fingerprint: scenes.fingerprint },
        { match: scenes.match, total: scenes.total },
      ),
      by: 'ape prototype snapshot',
    },
    {
      key: 'migrations',
      line: t('studio.later.rel.check.migrationsLine', { count: r.migrations }),
      by: 'ape migrate check',
    },
    { key: 'secrets', line: t('studio.later.rel.check.secretsLine'), by: 'ape check public' },
    {
      key: 'staging',
      line: tx('studio.later.rel.check.stagingLine', { host: r.staging }),
      by: 'GET /health',
    },
  ];
  return (
    <Panel
      title={t('studio.later.rel.measured')}
      action={
        <Badge tone="success" icon="check">
          {t('studio.later.rel.of', { n: checks.length, total: checks.length })}
        </Badge>
      }
    >
      <List gap="var(--space-4)">
        {checks.map((c) => (
          <Check key={c.key} name={t(`studio.later.rel.check.${c.key}`)} line={c.line} by={c.by} />
        ))}
      </List>
      <Foot icon="info">{t('studio.later.rel.checkFoot')}</Foot>
    </Panel>
  );
}
