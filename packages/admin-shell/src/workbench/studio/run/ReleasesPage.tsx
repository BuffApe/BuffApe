// Releases once the product is live: what runs on each server, the next release waiting for the
// person, every release with what it fixed and how it went, and going back. A release and going back
// are always the person's; `ape deploy` goes back by itself only when health fails.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { EmptyState } from '../../../components/states.tsx';
import { panelSurface } from '../../../components/styles.ts';
import { CommandRow } from '../../CommandRow.tsx';
import type { Runs } from '../../types.ts';
import { Place } from '../frame/Place.tsx';
import {
  D,
  Item,
  List,
  Mono,
  muted,
  Row,
  Rows,
  Seal,
  Stack,
  small,
  strong,
  useTx,
  useWhen,
} from '../work/parts.tsx';
import type { ReleaseRow, ReleasesSample, ServerCard as ServerCardData } from './types.ts';

const HOW = {
  ok: ['success', 'check'],
  back: ['attention', 'undo-2'],
  hurt: ['error', 'triangle-alert'],
  yours: ['attention', 'undo-2'],
} as const;

function ServerCard({ s, runBy }: { s: ServerCardData; runBy?: boolean }) {
  const t = useT();
  return (
    <li
      style={{
        ...panelSurface,
        padding: 'var(--space-3) var(--space-4)',
        display: 'grid',
        gap: 'var(--space-1)',
        borderColor: s.state === 'hurt' ? 'var(--error-border)' : undefined,
      }}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <strong style={strong}>{s.here ? t('studio.frame.rail.computer') : s.name}</strong>
        <Badge status={s.state === 'ok' ? 'healthy' : 'down'}>
          <Mono>{s.version}</Mono>
        </Badge>
      </Row>
      <Mono>{s.host}</Mono>
      <span style={muted}>
        {s.state === 'hurt' ? t('studio.later.rels.hurt') : s.note ? <D>{s.note}</D> : null}
      </span>
      {runBy && !s.here && <span style={small}>{t('studio.later.rels.youRun')}</span>}
      <Place id="card:server" passed={s} subject={s} />
    </li>
  );
}

export function ServerCards({
  servers,
  runBy,
}: {
  servers: readonly ServerCardData[];
  runBy?: boolean;
}) {
  const t = useT();
  return (
    <ul
      aria-label={t('studio.later.servers')}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-3)',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(14rem,100%), 1fr))',
      }}
    >
      {servers.map((s) => (
        <ServerCard key={s.name} s={s} runBy={runBy} />
      ))}
    </ul>
  );
}

function Release({ r, onAction }: { r: ReleaseRow } & { onAction?: (action: string) => void }) {
  const t = useT();
  const when = useWhen();
  const [tone, icon] = HOW[r.how];
  return (
    <li
      style={{
        display: 'flex',
        gap: 'var(--space-3)',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
      }}
    >
      <span style={{ width: '4rem', flex: 'none' }}>
        <Mono>{r.v}</Mono>
      </span>
      <span style={{ display: 'grid', gap: 'var(--space-1)', flex: '1 1 14rem', minWidth: 0 }}>
        <Row>
          {r.now && <Badge tone="brand">{t('studio.later.rels.onProd')}</Badge>}
          <Badge tone={tone} icon={icon}>
            {t(`studio.later.rels.how.${r.how}`)}
          </Badge>
          <span style={small}>{when.day(r.day)}</span>
        </Row>
        <span>
          <D>{r.what}</D>
        </span>
        {r.fixed && (
          <span style={small}>
            {t('studio.later.rels.fixed')} <D>{r.fixed.join('; ')}</D>
          </span>
        )}
        {r.how === 'back' && <span style={small}>{t('studio.later.rels.backLine')}</span>}
      </span>
      {r.prev && (
        <Button
          onClick={() => onAction?.('rels.goBack')}
          disabled={!onAction}
          variant="secondary"
          size="sm"
          icon="undo-2"
        >
          {t('studio.later.rels.goBack', { v: r.v })}
        </Button>
      )}
    </li>
  );
}

function History({
  rows,
  onAction,
}: { rows: readonly ReleaseRow[] } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.rels.every')}>
      <List gap="var(--space-4)">
        {rows.map((r) => (
          <Release onAction={onAction} key={r.v} r={r} />
        ))}
      </List>
    </Panel>
  );
}

function Ready({
  ready,
  onAction,
}: { ready: NonNullable<ReleasesSample['ready']> } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Panel
      title={
        <Row>
          <Seal />
          {t('studio.later.rels.ready', { v: ready.v })}
        </Row>
      }
    >
      <p style={muted}>
        <D>{ready.what}</D> {t('studio.later.rels.readyLine')}
      </p>
      <Row>
        <Button onClick={() => onAction?.('rels.approve')} disabled={!onAction} icon="shield-check">
          {t('studio.later.rels.approve', { v: ready.v })}
        </Button>
      </Row>
      <Place id="approve:release" subject={{ release: ready.v }} />
    </Panel>
  );
}

function Stores({ stores }: { stores: ReleasesSample['stores'] }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel title={t('studio.later.rel.phones')}>
      <Rows>
        {stores.map((s) => (
          <Item
            key={s.id}
            icon="smartphone"
            title={t(`studio.later.store.${s.id}`)}
            line={
              <>
                {t(`studio.later.store.${s.id}.where`)} ·{' '}
                {tx('studio.later.rels.liveIs', { v: s.live })}
                {s.next ? ` · ${t('studio.later.rels.storeNext', { v: s.next })}` : ''}
              </>
            }
          />
        ))}
      </Rows>
      <span style={small}>{t('studio.later.rels.storeFoot')}</span>
    </Panel>
  );
}

export function Backups({ runs, onRun }: { runs: Runs; onRun?: (id: string) => void }) {
  const t = useT();
  return (
    <Panel title={t('workbench.server.backups')}>
      <CommandRow
        label={t('workbench.server.backupTest')}
        help={t('workbench.server.backupTestHelp')}
        command="ape backup test"
        action={t('workbench.server.backupTestRun')}
        run={runs['backup-test']}
        onRun={() => onRun?.('backup-test')}
      />
      <CommandRow
        divider
        label={t('workbench.server.backupList')}
        help={t('workbench.server.backupListHelp')}
        command="ape backup list"
        action={t('workbench.server.backupListRun')}
        run={runs['backup-list']}
        onRun={() => onRun?.('backup-list')}
      />
    </Panel>
  );
}

export function ReleasesPage({
  releases: r,
  onRun,
  onRelease,
  onAction,
}: {
  releases: ReleasesSample;
  onRun?: (id: string) => void;
  onRelease?: () => void;
} & { onAction?: (action: string) => void }) {
  const t = useT();
  if (r.runs)
    return (
      <Page
        title={t('studio.frame.place.release')}
        actions={
          <Button disabled={!onRelease} onClick={onRelease}>
            {t('workbench.server.deploy')}
          </Button>
        }
      >
        <Place id="tabs:release" />
        <Stack>
          <EmptyState title={t('admin.status.unknown')} />
          <Backups runs={r.runs} onRun={onRun} />
        </Stack>
      </Page>
    );
  return <SampleReleases onAction={onAction} releases={r} />;
}

function SampleReleases({
  releases: r,
  onAction,
}: { releases: ReleasesSample } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <Page
      crumbs={[t('studio.frame.place.release')]}
      title={t('studio.later.rels.title', { v: r.live })}
      sub={
        <span>
          {t('studio.later.rels.lead')} <Mono>ape deploy</Mono> {t('studio.later.rels.leadEnd')}
        </span>
      }
    >
      <Place id="tabs:release" />
      <Stack gap="var(--space-5)">
        <ServerCards servers={r.servers} runBy />
        {r.ready && <Ready onAction={onAction} ready={r.ready} />}
        <Stores stores={r.stores} />
        <History onAction={onAction} rows={r.history} />
      </Stack>
    </Page>
  );
}
