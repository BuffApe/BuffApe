// Draft P3: a block's change, a new version with its upgrade, on a change's branch, and what the
// deploy check says of it: every record upgrades cleanly, or some would break and the deploy is
// refused, each one named with a link to open it.
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Banner } from '../../../packages/admin-shell/src/components/Banner.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { panelSurface } from '../../../packages/admin-shell/src/components/styles.ts';
import {
  D,
  Foot,
  List,
  Mono,
  muted,
  Row,
  Stack,
  small,
  useWhen,
} from '../../../packages/admin-shell/src/workbench/studio/work/parts.tsx';
import type { BlockChange } from './content-p3-data.ts';
import { BlockSample } from './content-p3-samples.tsx';
import { ContentPage, Version } from './content-p3-ui.tsx';
import { useP3T } from './content-p3-words.ts';

const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

export function ChangePage({ change: c }: { change: BlockChange }) {
  const t = useP3T();
  const when = useWhen();
  const total = c.live + c.drafts;
  const broken = c.broken.length;
  return (
    <ContentPage
      crumbs={[t('p3.place'), t('p3.tab.blocks')]}
      title={<D>{c.name}</D>}
      sub={t('p3.change.sub', { from: c.from, to: c.to })}
      actions={
        <Button variant="secondary" icon="refresh-cw">
          {t('p3.change.again')}
        </Button>
      }
    >
      <Row>
        <Version v={c.from} />
        <span aria-hidden="true">→</span>
        <Badge tone="brand">{t('p3.version', { v: c.to })}</Badge>
        <span style={small}>
          {t('p3.change.branch')} <Mono>{c.branch}</Mono>
        </span>
      </Row>
      {broken ? (
        <Banner tone="error" title={t('p3.check.refused', { count: broken })}>
          {t('p3.check.refusedLine', { clean: total - broken, total })}
        </Banner>
      ) : (
        <Banner tone="success" title={t('p3.check.clean', { count: total })}>
          {t('p3.check.cleanLine', { live: c.live, drafts: c.drafts })}
        </Banner>
      )}
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-5)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(22rem, 100%), 1fr))',
          alignItems: 'start',
        }}
      >
        <Panel title={t('p3.change.what')}>
          <Stack>
            <List gap="var(--space-2)">
              {c.notes.map((n) => (
                <li key={n} style={muted}>
                  <D>{n}</D>
                </li>
              ))}
            </List>
            <Before />
            <span style={small}>
              {t('p3.change.upgrade')} <Mono>{c.upgrade}</Mono>
            </span>
          </Stack>
        </Panel>
        {broken > 0 ? (
          <Panel title={t('p3.check.break', { count: broken })} flush>
            <List gap="0">
              {c.broken.map((r) => (
                <li
                  key={r.id}
                  style={{
                    display: 'grid',
                    gap: 'var(--space-1)',
                    padding: 'var(--space-3) var(--space-4)',
                    borderBlockStart: hairline,
                  }}
                >
                  <Row style={{ justifyContent: 'space-between' }}>
                    <D
                      style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--text-strong)' }}
                    >
                      {r.title}
                    </D>
                    <Badge tone={r.status === 'live' ? 'success' : 'neutral'}>
                      {t(`p3.status.${r.status}`)}
                    </Badge>
                  </Row>
                  <Mono>{r.path}</Mono>
                  <span style={small}>
                    <Mono>{r.field}</Mono> · <D>{r.value}</D>
                  </span>
                  <Row>
                    <Button variant="ghost" size="sm" iconEnd="chevron-right">
                      {t('p3.check.open')}
                    </Button>
                  </Row>
                </li>
              ))}
            </List>
          </Panel>
        ) : (
          <Panel title={t('p3.check.after')}>
            <Stack gap="var(--space-3)">
              <p style={muted}>{t('p3.check.afterLine', { count: total })}</p>
            </Stack>
          </Panel>
        )}
      </div>
      <Foot icon="shield-check">
        {t('p3.check.where', { at: when.time(c.checkedAt) })} <Mono>ape publish check</Mono>
      </Foot>
    </ContentPage>
  );
}

/** The block before and after, side by side, drawn as a page shows it. */
function Before() {
  const t = useP3T();
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(12rem, 100%), 1fr))',
      }}
    >
      {(['before', 'after'] as const).map((k) => (
        <Stack key={k} gap="var(--space-2)">
          <span style={small}>{t(`p3.change.${k}`)}</span>
          <div
            style={{
              ...panelSurface,
              padding: 'var(--space-3)',
              background: 'var(--surface-page)',
            }}
          >
            {k === 'before' ? <BlockSample id="callout" /> : <Titled />}
          </div>
        </Stack>
      ))}
    </div>
  );
}

function Titled() {
  return (
    <div
      translate="no"
      style={{
        display: 'grid',
        gap: 'var(--space-1)',
        border: 'var(--border-width-hairline) solid var(--attention-border)',
        borderInlineStartWidth: 'var(--space-1)',
        borderRadius: 'var(--radius-control)',
        padding: 'var(--space-2) var(--space-3)',
        background: 'var(--attention-tint)',
      }}
    >
      <p
        style={{
          margin: 0,
          fontSize: 'var(--font-size-body-sm)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--attention-ink)',
        }}
      >
        Sandbox keys
      </p>
      <p style={{ margin: 0, fontSize: 'var(--font-size-body-sm)', color: 'var(--text-body)' }}>
        Keys made in a sandbox never work in production.
      </p>
    </div>
  );
}
