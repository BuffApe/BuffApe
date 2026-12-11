// This computer's dev server: `ape dev` runs the whole app here on sample data. Docker not
// answering is the stuck state.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Code, CommandRow, Output } from '../../CommandRow.tsx';
import { useMachine } from '../frame/machine.ts';
import { Place } from '../frame/Place.tsx';
import { D, Group, List, Mono, muted, Row, Stack, small, strong } from '../work/parts.tsx';
import type { DevProcess, DevSample } from './types.ts';

function Stuck({ onAction }: { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Banner tone="attention" title={t('studio.later.dev.stuck.title')}>
      <Stack gap="var(--space-2)">
        <span>{t('studio.later.dev.stuck.line', { seconds: 40 })}</span>
        <Row>
          <Button
            onClick={() => onAction?.('dev.stuck.restart')}
            disabled={!onAction}
            size="sm"
            icon="refresh-cw"
          >
            {t('studio.later.dev.stuck.restart')}
          </Button>
          <span style={small}>{t('studio.later.dev.stuck.pause')}</span>
        </Row>
      </Stack>
    </Banner>
  );
}

function Process({
  p,
  stuck,
  unconfirmed,
}: {
  p: DevProcess;
  stuck: boolean;
  unconfirmed?: boolean;
}) {
  const t = useT();
  const down = stuck && p.docker;
  const state = down
    ? t('studio.later.dev.notAnswering')
    : stuck && p.name === 'API'
      ? t('studio.later.dev.waitingShort')
      : t('studio.later.dev.up');
  const status = unconfirmed
    ? 'unknown'
    : p.state
      ? p.state === 'running'
        ? 'healthy'
        : 'unknown'
      : down
        ? 'degraded'
        : 'healthy';
  return (
    <li>
      <Row style={{ justifyContent: 'space-between' }}>
        <span style={{ display: 'grid' }}>
          <strong style={strong}>
            {p.state ? t(`workbench.stack.${p.name}`) : <D>{p.name}</D>}
          </strong>
          <span style={muted}>
            {p.how && (
              <>
                <D>{p.how}</D> ·{' '}
              </>
            )}
            <Mono>
              {/^https?:\/\//i.test(p.port) ? (
                <a
                  href={p.port}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--brand-ink)' }}
                >
                  {t('studio.later.dev.address', { address: p.port })}
                </a>
              ) : (
                p.port
              )}
            </Mono>
          </span>
        </span>
        <Badge status={status}>
          {unconfirmed ? undefined : p.state ? t(`workbench.stack.state.${p.state}`) : state}
        </Badge>
      </Row>
    </li>
  );
}

function Running({ dev, stuck }: { dev: DevProps['dev']; stuck: boolean }) {
  const t = useT();
  return (
    <Panel
      title={t('studio.later.dev.running')}
      action={
        dev.unconfirmed ? (
          <Badge status="unknown" />
        ) : dev.state ? (
          <Badge status={dev.state === 'running' && !dev.earlierStart ? 'healthy' : 'unknown'}>
            {t(
              dev.earlierStart && dev.state === 'running'
                ? 'studio.later.dev.earlierStart'
                : `workbench.stack.state.${dev.state}`,
            )}
          </Badge>
        ) : (
          <Badge tone={stuck ? 'attention' : 'success'}>
            {stuck
              ? t('studio.later.dev.waiting')
              : t('studio.later.dev.allRunning', { hours: dev.hours })}
          </Badge>
        )
      }
    >
      <List gap="var(--space-3)">
        {dev.processes.map((p) => (
          <Process key={p.name} p={p} stuck={stuck} unconfirmed={dev.unconfirmed} />
        ))}
      </List>
    </Panel>
  );
}

function SampleData({
  dev,
  onAction,
}: { dev: DevSample } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.dev.data')}>
      <Group label={t('studio.later.dev.scenario')}>
        {dev.scenarios.map((s) => (
          <Button
            onClick={() => onAction?.(`dev.scn.${s}`)}
            disabled={!onAction}
            key={s}
            size="sm"
            variant={s === dev.scenario ? 'tonal' : 'secondary'}
            aria-pressed={s === dev.scenario}
          >
            {t(`studio.later.dev.scn.${s}`)}
          </Button>
        ))}
      </Group>
      <p style={muted}>
        <Mono>{`ape seed ${dev.scenario}`}</Mono>: {t('studio.later.dev.dataLine')}
      </p>
      <Row>
        <Button
          onClick={() => onAction?.('dev.reset')}
          disabled={!onAction}
          variant="secondary"
          size="sm"
          icon="undo-2"
        >
          {t('studio.later.dev.reset')}
        </Button>
      </Row>
    </Panel>
  );
}

export type DevServerFacts = DevSample & { earlierStart?: boolean; unconfirmed?: boolean };

type DevProps = {
  dev: DevServerFacts;
  machine?: string;
  onStack?: (action: 'start' | 'stop') => unknown;
  onRun?: (id: string) => void;
};

function DevActions({ dev: { state, unconfirmed }, onStack }: Pick<DevProps, 'dev' | 'onStack'>) {
  const t = useT();
  const disabled = !onStack || unconfirmed;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon="refresh-cw"
        disabled={disabled || state === 'starting' || state === 'stopping' || state === 'running'}
        onClick={() => onStack?.('start')}
      >
        {t(state ? 'workbench.stack.start' : 'studio.later.dev.restart')}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled || state === 'stopped' || state === 'stopping'}
        onClick={() => onStack?.('stop')}
      >
        {t('studio.later.dev.stop')}
      </Button>
    </>
  );
}

function RealData({ dev, onRun }: Pick<DevProps, 'dev' | 'onRun'>) {
  const t = useT();
  return (
    <Panel title={t('workbench.database.title')}>
      <CommandRow
        label={t('workbench.database.migrate')}
        command="ape migrate"
        action={t('workbench.database.migrateRun')}
        run={dev.runs?.migrate}
        notRun={t('studio.later.dev.notRun')}
        onRun={() => onRun?.('migrate')}
      />
      {dev.scenarios.map((scenario) => (
        <CommandRow
          key={scenario}
          divider
          label={
            <>
              <span>{t('workbench.database.seed')}</span> <Code>{scenario}</Code>
            </>
          }
          command={`ape seed ${scenario}`}
          action={t('workbench.database.seedRun')}
          run={dev.runs?.[`seed:${scenario}`]}
          notRun={t('studio.later.dev.notRun')}
          onRun={() => onRun?.(`seed:${scenario}`)}
        />
      ))}
    </Panel>
  );
}

function DevContent({
  dev,
  onRun,
  onAction,
}: Pick<DevProps, 'dev' | 'onRun'> & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Stack>
      {dev.docker === 'stuck' && !dev.state && <Stuck onAction={onAction} />}
      {(dev.docker === 'unknown' || dev.state) && (
        <Panel title={<D>Docker</D>}>
          <Badge
            status={dev.docker === 'ok' ? 'healthy' : dev.docker === 'stuck' ? 'down' : 'unknown'}
          >
            {dev.state ? t(`studio.later.dev.docker.${dev.docker}`) : undefined}
          </Badge>
        </Panel>
      )}
      <Running dev={dev} stuck={dev.docker === 'stuck'} />
      {dev.state ? (
        <RealData dev={dev} onRun={onRun} />
      ) : (
        <SampleData onAction={onAction} dev={dev} />
      )}
      {dev.output && (
        <Panel title={t('workbench.stack.output')}>
          <Output text={dev.output} />
        </Panel>
      )}
    </Stack>
  );
}

export function DevServerPage({
  dev,
  machine,
  onStack,
  onRun,
  onAction,
}: DevProps & { onAction?: (action: string) => void }) {
  const t = useT();
  const here = useMachine({ machine });
  return (
    <Page
      crumbs={[here.name]}
      title={t('studio.frame.page.dev')}
      sub={
        <span>
          <Mono>ape dev</Mono> {t('studio.later.dev.lead', { where: here.short })}
        </span>
      }
      actions={<DevActions dev={dev} onStack={onStack} />}
    >
      <Place id="tabs:dev" />
      <DevContent onAction={onAction} dev={dev} onRun={onRun} />
    </Page>
  );
}
