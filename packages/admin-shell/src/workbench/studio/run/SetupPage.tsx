// Setup: what the live app needs on the person's own server, as a checklist. Each item is tested by
// the server itself with its own settings file and shows what passed; a value is never shown here.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { EmptyState } from '../../../components/states.tsx';
import type { Runs } from '../../types.ts';
import { Place } from '../frame/Place.tsx';
import { RightAction } from '../frame/RightAction.tsx';
import {
  Foot,
  List,
  Mono,
  muted,
  Row,
  Stack,
  small,
  strong,
  useTx,
  useWhen,
} from '../work/parts.tsx';
import { Backups } from './ReleasesPage.tsx';
import type { SetupId, SetupItem, SetupSample } from './types.ts';
import { WhereItRuns, type WhereItRunsProps } from './WhereItRuns.tsx';

const ICON: Record<SetupId, IconName> = {
  domain: 'globe',
  email: 'mail',
  push: 'bell',
  apple: 'smartphone',
  google: 'smartphone',
  pay: 'credit-card',
  ai: 'sparkles',
};
const BADGE = {
  ok: ['success', 'check'],
  warn: ['attention', 'triangle-alert'],
  wait: ['neutral', 'clock'],
  fail: ['error', 'x'],
} as const;
const FIX: Partial<Record<SetupId, string>> = { push: 'addGoogle', ai: 'addKey' };

function Check({
  it,
  testedDay,
  needsRight,
  onAction,
}: {
  it: SetupItem;
  testedDay: string;
  needsRight?: 'settings';
} & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  const when = useWhen();
  const [tone, icon] = BADGE[it.state];
  const data = Object.fromEntries(Object.entries(it.facts ?? {}).map(([k, v]) => [k, when.any(v)]));
  const fix = FIX[it.id];
  return (
    <li
      style={{
        display: 'flex',
        gap: 'var(--space-3)',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
      }}
    >
      <span style={{ color: 'var(--text-muted)', paddingBlockStart: 'var(--space-1)' }}>
        <Icon name={ICON[it.id]} />
      </span>
      <span style={{ display: 'grid', gap: 'var(--space-1)', flex: '1 1 16rem', minWidth: 0 }}>
        <strong style={strong}>{t(`studio.later.setup.${it.id}`)}</strong>
        <span style={muted}>{tx(`studio.later.setup.${it.id}.what`, data)}</span>
        <span style={{ ...muted, color: 'var(--text-body)' }}>
          {tx(`studio.later.setup.${it.id}.${it.state}`, data)}{' '}
          <span style={small}>{t('studio.later.setup.tested', { day: when.day(testedDay) })}</span>
        </span>
      </span>
      <Row>
        <Badge tone={tone} icon={icon}>
          {t(`studio.later.setup.state.${it.state}`)}
        </Badge>
        <Button
          onClick={() => onAction?.('setup.test')}
          disabled={!onAction}
          variant="secondary"
          size="sm"
        >
          {t('studio.later.setup.test')}
        </Button>
        {fix && it.state !== 'ok' && (
          <RightAction
            onClick={() => onAction?.(`setup.fix.${fix}`)}
            disabled={!onAction}
            size="sm"
            needsRight={needsRight}
          >
            {t(`studio.later.setup.fix.${fix}`)}
          </RightAction>
        )}
      </Row>
    </li>
  );
}

function Checklist({
  setup,
  needsRight,
  onAction,
}: { setup: SetupSample; needsRight?: 'settings' } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel
      title={t('studio.later.setup.panel')}
      action={
        <Button
          onClick={() => onAction?.('setup.testAll')}
          disabled={!onAction}
          variant="ghost"
          size="sm"
        >
          {t('studio.later.setup.testAll')}
        </Button>
      }
    >
      <List gap="var(--space-4)">
        {setup.items.map((it) => (
          <Check
            onAction={onAction}
            key={it.id}
            it={it}
            testedDay={setup.testedDay}
            needsRight={needsRight}
          />
        ))}
      </List>
      <Foot>
        {tx('studio.later.setup.foot', { file: setup.file, host: setup.host })}{' '}
        <Mono>ape setup test</Mono>
      </Foot>
    </Panel>
  );
}

function Upgrade({
  upgrade,
  onAction,
}: { upgrade: NonNullable<SetupSample['upgrade']> } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel title={t('studio.later.setup.upgrades')}>
      <Row style={{ justifyContent: 'space-between' }}>
        <span style={{ flex: '1 1 18rem' }}>
          {tx('studio.later.upgrade.line', {
            change: upgrade.change,
            version: upgrade.version,
            waits: upgrade.waitsFor,
          })}
        </span>
        <Button
          onClick={() => onAction?.('card.openChange')}
          disabled={!onAction}
          variant="ghost"
          size="sm"
          iconEnd="chevron-right"
        >
          {t('studio.later.card.openChange')}
        </Button>
      </Row>
    </Panel>
  );
}

export function SetupPage({
  setup,
  runs,
  onRun,
  needsRight,
  onAction,
  where,
}: {
  setup: SetupSample;
  runs?: Runs;
  onRun?: (id: string) => void;
  needsRight?: 'settings';
  /** Where it runs: Web, iOS and Android. Not drawn when absent. */
  where?: WhereItRunsProps;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  if (runs)
    return (
      <Page title={t('studio.frame.page.setup')}>
        <Place id="tabs:setup" />
        <Stack>
          {where && <WhereItRuns {...where} />}
          <Panel title={t('studio.later.setup.panel')}>
            <EmptyState title={t('admin.status.unknown')} />
            <Foot>{tx('studio.run.setupTerminal', { command: 'ape server setup' })}</Foot>
          </Panel>
          <Backups runs={runs} onRun={onRun} />
        </Stack>
        <Place id="setup.end" />
      </Page>
    );
  return <SampleSetup onAction={onAction} setup={setup} needsRight={needsRight} where={where} />;
}

function SampleSetup({
  setup,
  needsRight,
  onAction,
  where,
}: { setup: SetupSample; needsRight?: 'settings'; where?: WhereItRunsProps } & {
  onAction?: (action: string) => void;
}) {
  const t = useT();
  const tx = useTx();
  const left = setup.items.filter((i) => i.state !== 'ok').length;
  return (
    <Page
      crumbs={[t('studio.frame.page.setup')]}
      title={
        left
          ? t('studio.later.setup.left', { left, total: setup.items.length })
          : t('studio.later.setup.done')
      }
      sub={tx('studio.later.setup.lead', { host: setup.host })}
    >
      <Place id="tabs:setup" />
      <Stack gap="var(--space-5)">
        {where && <WhereItRuns {...where} />}
        <Checklist onAction={onAction} setup={setup} needsRight={needsRight} />
        {setup.upgrade && <Upgrade onAction={onAction} upgrade={setup.upgrade} />}
      </Stack>
      <Place id="setup.end" />
    </Page>
  );
}
