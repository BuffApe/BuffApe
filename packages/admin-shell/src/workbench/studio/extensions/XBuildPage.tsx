// Making an extension: a project of its own in the workbench, with the same agent. Build shows what
// the manifest adds and asks to touch, the sample products it plays in (the playground's real app)
// and `ape extension check`, and sends a version for review. What follows the sending is not drawn.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { AppScene } from '../frame/RealApp.tsx';
import { D, Foot, Item, Mono, Rows, Stack, small, useTx } from '../work/parts.tsx';
import type { AuthorSample } from './types.ts';

type Author = { author: AuthorSample };

function Samples({ author: a }: Author) {
  const t = useT();
  return (
    <Panel title={t('studio.later.xb.samples')}>
      {a.samples.map((s) => (
        <Stack key={s.scene} gap="var(--space-2)">
          <span>
            <strong>
              <D>{s.name}</D>
            </strong>{' '}
            <span style={small}>{t('studio.later.xb.sampleLine', { tests: a.tests })}</span>
          </span>
          <AppScene scene={s.scene} title={s.name} frame="phone" />
        </Stack>
      ))}
      <Foot icon="info">{t('studio.later.xb.samplesFoot')}</Foot>
    </Panel>
  );
}

function Checks({ author: a }: Author) {
  const t = useT();
  return (
    <Panel
      title={<Mono>ape extension check</Mono>}
      action={
        <Badge tone="success" icon="check">
          {t('studio.later.rel.of', { n: a.checks.length, total: a.checks.length })}
        </Badge>
      }
    >
      <Rows>
        {a.checks.map((c) => (
          <Item
            key={c}
            icon="circle-check"
            tone="var(--success-ink)"
            title={t(`studio.later.xb.check.${c}`, { tests: a.tests })}
          />
        ))}
      </Rows>
    </Panel>
  );
}

function Adds({ author: a }: Author) {
  const t = useT();
  return (
    <Panel title={t('studio.later.xp.adds')} action={<Mono>extension.manifest.ts</Mono>}>
      <Rows>
        {a.adds.map((x) => (
          <Item
            key={x.kind}
            icon={x.icon}
            title={t(`studio.later.xb.kind.${x.kind}`)}
            line={<D>{x.text}</D>}
          />
        ))}
      </Rows>
    </Panel>
  );
}

function Grant({ author: a }: Author) {
  const t = useT();
  return (
    <Panel title={t('studio.later.xb.grant')}>
      <Rows>
        {a.grant.map((g) => (
          <Item key={g.kind} title={t(`studio.later.xb.grant.${g.kind}`)} line={<D>{g.text}</D>} />
        ))}
      </Rows>
      <Foot icon="info">{t('studio.later.xb.grantFoot')}</Foot>
    </Panel>
  );
}

export function XBuildPage({ author: a }: Author) {
  const t = useT();
  const tx = useTx();
  return (
    <Page
      crumbs={[a.name, t('studio.later.xb.crumb')]}
      title={<D>{a.name}</D>}
      sub={<D>{a.line}</D>}
      actions={
        <>
          <Badge>
            <Mono>{a.version}</Mono>
          </Badge>
          <Button size="sm" icon="send">
            {t('studio.later.xb.send', { v: a.version.split('-')[0] ?? a.version })}
          </Button>
        </>
      }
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
          <Samples author={a} />
          <Checks author={a} />
          <Panel title={t('studio.later.xb.sendTitle')}>
            <p style={{ margin: 0 }}>{tx('studio.later.xb.sendLine', {})}</p>
          </Panel>
        </Stack>
        <Stack style={{ flex: '1 1 18rem', maxWidth: '100%' }}>
          <Adds author={a} />
          <Grant author={a} />
        </Stack>
      </div>
    </Page>
  );
}
