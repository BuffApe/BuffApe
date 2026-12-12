// Draft P3: the kinds, and one kind (Blog's Post): its fields, core, the piece's and the product's
// own, each with its type; its path rule, whether it is listed, its feed and who may do what.
import type { ReactNode } from 'react';
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import {
  D,
  Foot,
  List,
  Mono,
  muted,
  Stack,
  small,
} from '../../../packages/admin-shell/src/workbench/studio/work/parts.tsx';
import { type Field, type FieldFrom, fieldSource, type Kind, pieces } from './content-p3-data.ts';
import { ContentPage, Usage } from './content-p3-ui.tsx';
import { useP3T, useP3Tx } from './content-p3-words.ts';

const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';
const TONE: Record<FieldFrom, 'neutral' | 'brand' | 'info'> = {
  core: 'neutral',
  piece: 'info',
  product: 'brand',
};

export function KindPage({ kind }: { kind: Kind }) {
  const t = useP3T();
  const tx = useP3Tx();
  const piece = pieces.find((p) => p.id === kind.piece)?.name ?? '';
  return (
    <ContentPage
      crumbs={[t('p3.place'), t('p3.tab.kinds')]}
      title={<D>{kind.name}</D>}
      sub={tx('p3.kind.sub', { piece }, { layout: kind.layout })}
      actions={
        <Button variant="secondary" icon="plus">
          {t('p3.kind.addField')}
        </Button>
      }
    >
      <div
        style={{
          display: 'grid',
          gap: 'var(--space-5)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(22rem, 100%), 1fr))',
          alignItems: 'start',
        }}
      >
        <Panel title={t('p3.kind.fields', { count: kind.fields.length })} flush>
          <List gap="0">
            {kind.fields.map((f) => (
              <FieldRow key={f.name} f={f} />
            ))}
          </List>
        </Panel>
        <Stack gap="var(--space-5)">
          <Panel title={t('p3.kind.rules')}>
            <List gap="var(--space-3)">
              <Fact label={t('p3.kind.path')}>
                <Mono>{kind.path}</Mono>
              </Fact>
              <Fact label={t('p3.kind.listed')}>
                {t(kind.listed ? 'p3.kind.listedYes' : 'p3.kind.listedNo')}
              </Fact>
              <Fact label={t('p3.kind.feed')}>
                {kind.feed ? <Mono>/blog/rss.xml</Mono> : t('p3.kind.feedNo')}
              </Fact>
              <Fact label={t('p3.kind.records')}>
                <Usage live={kind.live} drafts={kind.drafts} noun="record" />
              </Fact>
            </List>
          </Panel>
          <Panel title={t('p3.kind.roles')}>
            <List gap="var(--space-3)">
              <Fact label={t('p3.role.writer')}>{t('p3.role.writerCan')}</Fact>
              <Fact label={t('p3.role.editor')}>{t('p3.role.editorCan')}</Fact>
              <Fact label={t('p3.role.owner')}>{t('p3.role.ownerCan')}</Fact>
              <Fact label={t('p3.role.machines')}>{t('p3.role.machinesCan')}</Fact>
            </List>
          </Panel>
        </Stack>
      </div>
      <Foot icon="file-text">
        {t('p3.kind.foot')} <Mono>{fieldSource}</Mono>
      </Foot>
    </ContentPage>
  );
}

function FieldRow({ f }: { f: Field }) {
  const t = useP3T();
  const tx = useP3Tx();
  return (
    <li
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-2) var(--space-3)',
        padding: 'var(--space-3) var(--space-4)',
        borderBlockStart: hairline,
      }}
    >
      <span style={{ flex: '1 1 8rem', minWidth: 0 }}>
        <Mono>{f.name}</Mono>
      </span>
      <span style={{ ...small, flex: '1 1 7rem' }}>{t(`p3.type.${f.type}`)}</span>
      <span style={{ ...small, flex: '1 1 7rem' }}>
        {f.rule === 'default'
          ? tx('p3.field.default', { value: f.value ?? '' })
          : t(f.rule === 'required' ? 'p3.field.required' : 'p3.field.optional')}
      </span>
      <Badge tone={TONE[f.from]}>{t(`p3.field.from.${f.from}`)}</Badge>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <span style={small}>{label}</span>
      <span style={{ ...muted, color: 'var(--text-body)' }}>{children}</span>
    </li>
  );
}
