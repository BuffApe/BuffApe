// An extension's own page: what it adds, what it can touch and where it sends people's data, its
// review, measured signals, price and licence. Trying it puts its screens in the prototype on sample
// data (the product's own app, drawn by the playground); adding it is a change.
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { KV } from '../../../components/KV.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { AppScene } from '../frame/RealApp.tsx';
import {
  D,
  Foot,
  Item,
  Mono,
  muted,
  Rows,
  Seal,
  Stack,
  strong,
  useTx,
  useWhen,
} from '../work/parts.tsx';
import type { ExtItem } from './types.ts';

const REVIEW = ['conventions', 'safe', 'works', 'agents', 'person', 'signed'] as const;

function Adds({ e }: { e: ExtItem }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.xp.adds')}>
      <Rows>
        {e.sections.map((s) => (
          <Item
            key={`s-${s}`}
            icon="monitor"
            title={<D>{s}</D>}
            line={t('studio.later.xp.section')}
          />
        ))}
        {e.screens.map((s) => (
          <Item
            key={`a-${s}`}
            icon="smartphone"
            title={<D>{s}</D>}
            line={t('studio.later.xp.screen')}
          />
        ))}
        <Item
          icon="eye"
          title={t('studio.later.xp.numbers')}
          line={t('studio.later.xp.numbersLine')}
        />
      </Rows>
    </Panel>
  );
}

function Touch({ e }: { e: ExtItem }) {
  const t = useT();
  const tx = useTx();
  return (
    <Panel title={t('studio.later.xp.touch')}>
      <KV
        items={[
          [t('studio.later.xp.reads'), <D key="r">{e.reads}</D>],
          [t('studio.later.xp.writes'), tx('studio.later.xp.writesLine', { prefix: `${e.id}_` })],
          [t('studio.later.xp.roles'), <D key="o">{e.roles}</D>],
          [
            t('studio.later.xp.ai'),
            e.ai ? t('studio.later.xp.aiYes') : t('studio.later.xp.aiNone'),
          ],
          [
            t('studio.later.xp.sends'),
            e.places.length ? (
              <Stack key="p" gap="var(--space-2)">
                {e.places.map((p) => (
                  <span key={p.host}>
                    <strong style={strong}>
                      <D>{p.to}</D>
                    </strong>{' '}
                    <Mono>{p.host}</Mono>
                    <br />
                    <span style={muted}>
                      <D>{p.what}</D>
                    </span>
                    {!p.approved && (
                      <>
                        <br />
                        <Seal>{t('studio.later.xp.newPlace')}</Seal>
                      </>
                    )}
                  </span>
                ))}
              </Stack>
            ) : (
              t('studio.later.xp.nowhere')
            ),
          ],
        ]}
      />
    </Panel>
  );
}

function Review({ e }: { e: ExtItem }) {
  const t = useT();
  const when = useWhen();
  return (
    <Panel
      title={t('studio.later.xp.review')}
      action={
        <Badge>
          <Mono>{e.version}</Mono> · {when.day(e.reviewed)}
        </Badge>
      }
    >
      <Rows>
        {REVIEW.map((k) => (
          <Item
            key={k}
            icon="circle-check"
            tone="var(--success-ink)"
            title={t(`studio.later.xp.review.${k}`)}
            line={t(`studio.later.xp.review.${k}.line`)}
          />
        ))}
      </Rows>
    </Panel>
  );
}

function Measured({ e }: { e: ExtItem }) {
  const t = useT();
  const { locale } = useLocale();
  const when = useWhen();
  return (
    <Panel
      title={t('studio.later.xp.measured')}
      action={<Badge>{t('studio.later.xp.keptBy', { by: e.by })}</Badge>}
    >
      <KV
        items={[
          [t('studio.later.xp.runs'), formatNumber(locale, e.runs)],
          [t('studio.later.xp.errors'), e.errors],
          [t('studio.later.xp.last'), when.day(e.last)],
        ]}
      />
      <Foot icon="info">{t('studio.later.xp.measuredFoot')}</Foot>
    </Panel>
  );
}

function Price({ e }: { e: ExtItem }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.xp.price')}>
      <p style={{ margin: 0 }}>{e.price ? <D>{e.price}</D> : t('studio.later.xp.free')}</p>
      <span style={muted}>
        <D>{e.licence}</D> · {t('studio.later.xp.open')}
      </span>
    </Panel>
  );
}

function Actions({ e }: { e: ExtItem }) {
  const t = useT();
  const tx = useTx();
  if (e.added) {
    return (
      <Badge tone="success" icon="check">
        {t('studio.later.ext.in')}
      </Badge>
    );
  }
  return (
    <>
      <Button variant="secondary" size="sm" icon="play">
        {t('studio.later.xp.try')}
      </Button>
      <Button size="sm" icon="plus">
        {tx('studio.later.xp.add', { name: e.name })}
      </Button>
    </>
  );
}

function TryIt({ e, scene }: { e: ExtItem; scene: string }) {
  const t = useT();
  return (
    <Panel title={t('studio.later.xp.tryTitle')}>
      <AppScene scene={scene} title={e.name} frame="phone" />
      <Foot icon="info">{t('studio.later.xp.tryFoot')}</Foot>
    </Panel>
  );
}

export function ExtensionPage({ ext, scene }: { ext: ExtItem; scene?: string }) {
  const t = useT();
  return (
    <Page
      crumbs={[t('studio.frame.page.extensions')]}
      title={<D>{ext.name}</D>}
      sub={<D>{ext.why}</D>}
      actions={<Actions e={ext} />}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-4)',
          alignItems: 'flex-start',
        }}
      >
        <Stack style={{ flex: '1 1 27rem', maxWidth: '100%' }}>
          {scene && <TryIt e={ext} scene={scene} />}
          <Review e={ext} />
          <Measured e={ext} />
        </Stack>
        <Stack style={{ flex: '1 1 18rem', maxWidth: '100%' }}>
          <Adds e={ext} />
          <Touch e={ext} />
          <Price e={ext} />
        </Stack>
      </div>
    </Page>
  );
}
