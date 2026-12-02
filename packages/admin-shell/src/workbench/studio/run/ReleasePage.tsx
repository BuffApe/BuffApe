// Release: every check measured on main, where it goes, and the approval that always waits for the
// person. The served page uses the existing deploy command and its destination form.

import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Place } from '../frame/Place.tsx';
import { RightAction } from '../frame/RightAction.tsx';
import { D, Item, Mono, muted, Row, Rows, Seal, Stack, useTx } from '../work/parts.tsx';
import { Measured } from './ReleaseChecks.tsx';
import { ServedRelease, type ServedReleaseProps } from './ServedRelease.tsx';
import type { ReleaseSample } from './types.ts';

interface ReleaseProps extends Omit<ServedReleaseProps, 'release'> {
  release: ReleaseSample | ServedReleaseProps['release'];
}

function Where({ r, onAction }: { r: ReleaseSample } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel title={t('studio.later.rel.where')}>
      <Rows>
        <Item
          icon="layers"
          title={tx('studio.later.rel.own', { host: r.prod })}
          line={t('studio.later.rel.ownLine')}
          end={
            <Button
              onClick={() => onAction?.('rel.change')}
              disabled={!onAction}
              variant="ghost"
              size="sm"
            >
              {t('studio.later.rel.change')}
            </Button>
          }
        />
        <Item
          icon="smartphone"
          title={t('studio.later.rel.phones')}
          line={t('studio.later.rel.phonesLine')}
        />
      </Rows>
    </Panel>
  );
}

export function ReleasePage(props: ReleaseProps & { onAction?: (action: string) => void }) {
  if ('runs' in props.release) return <ServedRelease {...props} release={props.release} />;
  return (
    <SampleRelease
      onAction={props.onAction}
      release={props.release}
      needsRight={props.needsRight}
    />
  );
}

function SampleRelease({
  release: r,
  needsRight,
  onAction,
}: {
  release: ReleaseSample;
  needsRight?: 'release';
} & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Page
      crumbs={[t('studio.later.rel.crumb')]}
      title={
        <>
          {t('studio.later.rel.title', { v: r.version })} · <D>{r.milestone}</D>
        </>
      }
      sub={t('studio.later.rel.lead', { changes: r.changes })}
    >
      <Place id="tabs:release" />
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-4)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(22rem,100%), 1fr))',
          alignItems: 'start',
        }}
      >
        <Stack>
          <Measured r={r} />
          <Where onAction={onAction} r={r} />
        </Stack>
        <Panel
          title={
            <Row>
              <Seal />
              {t('studio.later.rel.gate')}
            </Row>
          }
        >
          <p style={muted}>
            {t('studio.later.rel.gateLine')} <Mono>ape deploy</Mono>
          </p>
          <Row>
            <RightAction
              onClick={() => onAction?.('rel.approve')}
              disabled={!onAction}
              icon="shield-check"
              needsRight={needsRight}
            >
              {t('studio.later.rel.approve')}
            </RightAction>
          </Row>
          <Place id="approve:release" subject={{ release: r.version }} />
          <Place id="side:release" />
        </Panel>
      </div>
    </Page>
  );
}
