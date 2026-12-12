// Draft P3: the Content place with no pieces yet, the pieces a product has, and adding one. Adding
import type { ReactNode } from 'react';
// is the `ape add` command the studio runs on a change's own branch, so the sheet says so.
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Panel } from '../../../packages/admin-shell/src/components/Panel.tsx';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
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
  strong,
} from '../../../packages/admin-shell/src/workbench/studio/work/parts.tsx';
import { blogAdds, type Piece, type PieceId, pieces } from './content-p3-data.ts';
import { AddButton, ContentPage, grid, Name, Usage, Version } from './content-p3-ui.tsx';
import { useP3T, useP3Tx } from './content-p3-words.ts';

const piece = (id: PieceId) => pieces.find((p) => p.id === id) as Piece;

/** No piece yet: what each one adds, in one line, and the way to add it. */
export function NoPieces() {
  const t = useP3T();
  return (
    <ContentPage>
      <Stack gap="var(--space-5)">
        <Stack gap="var(--space-2)">
          <h2 style={{ ...strong, margin: 0, fontSize: 'var(--font-size-heading-3)' }}>
            {t('p3.empty.title')}
          </h2>
          <p style={muted}>{t('p3.empty.line')}</p>
        </Stack>
        <div style={grid('15rem')}>
          {(['docs', 'blog', 'site', 'publish'] as const).map((id) => (
            <Offer key={id} p={piece(id)} />
          ))}
        </div>
        <Foot icon="git-branch">{t('p3.empty.foot')}</Foot>
      </Stack>
    </ContentPage>
  );
}

function Offer({ p }: { p: Piece }) {
  const t = useP3T();
  const tx = useP3Tx();
  const base = p.id === 'publish';
  return (
    <article
      style={{
        ...panelSurface,
        padding: 'var(--space-4)',
        display: 'grid',
        gap: 'var(--space-3)',
        alignContent: 'space-between',
      }}
    >
      <Stack gap="var(--space-2)">
        <Name>{p.name}</Name>
        <span style={muted}>
          <D>{p.line}</D>
        </span>
        {base && <span style={small}>{t('p3.empty.base')}</span>}
      </Stack>
      <Row>
        <Button variant={base ? 'ghost' : 'secondary'} size="sm" icon="plus">
          {tx('p3.addNamed', { name: p.name })}
        </Button>
      </Row>
    </article>
  );
}

/** The pieces in the product, each with its kinds, blocks and templates. */
export function PieceList({ ids }: { ids: readonly PieceId[] }) {
  const t = useP3T();
  const missing = pieces.filter((p) => !ids.includes(p.id));
  return (
    <ContentPage tab="pieces" actions={<AddButton />}>
      <Panel title={t('p3.pieces.in', { count: ids.length })} flush>
        <List gap="0">
          {ids.map((id) => (
            <PieceRow key={id} p={piece(id)} />
          ))}
        </List>
      </Panel>
      {missing.length > 0 && (
        <p style={small}>
          {t('p3.pieces.more')} <D>{missing.map((p) => p.name).join(', ')}</D>
        </p>
      )}
    </ContentPage>
  );
}

function PieceRow({ p }: { p: Piece }) {
  const t = useP3T();
  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(14rem, 100%), 1fr))',
        gap: 'var(--space-3)',
        padding: 'var(--space-4)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
        alignItems: 'center',
      }}
    >
      <Stack gap="var(--space-1)">
        <Row>
          <Name>{p.name}</Name>
          <Version v={p.version} />
          {p.id === 'publish' && <Badge>{t('p3.pieces.base')}</Badge>}
        </Row>
        <span style={small}>
          <D>{p.line}</D>
        </span>
      </Stack>
      <span style={small}>
        {t('p3.pieces.counts', { kinds: p.kinds, blocks: p.blocks, templates: p.templates })}
      </span>
      <Row style={{ justifyContent: 'space-between' }}>
        <Usage live={p.live} drafts={p.drafts} noun="record" />
        <Button variant="ghost" size="sm" iconEnd="chevron-right">
          {t('p3.open')}
        </Button>
      </Row>
    </li>
  );
}

/** Adding blog: what it brings, and the command the studio runs to add it. */
export function AddPiece() {
  const t = useP3T();
  const tx = useP3Tx();
  const b = blogAdds;
  return (
    <>
      <PieceList ids={['docs', 'publish']} />
      <Sheet
        title={t('p3.add')}
        onClose={() => {}}
        footer={
          <>
            <Button variant="ghost">{t('p3.add.notNow')}</Button>
            <Button icon="plus">{tx('p3.addNamed', { name: 'Blog' })}</Button>
          </>
        }
      >
        <Stack>
          <p style={{ ...muted, color: 'var(--text-body)' }}>
            <D>{piece('blog').line}</D>
          </p>
          <Stack gap="var(--space-2)">
            <h3 style={{ ...strong, margin: 0 }}>{t('p3.add.brings')}</h3>
            <List gap="var(--space-2)">
              <Line label={t('p3.add.kind')}>
                <D>{b.kind.name}</D> · <Mono>{b.kind.path}</Mono>
              </Line>
              <Line label={t('p3.add.blocks')}>
                <D>{b.blocks.join(', ')}</D>
              </Line>
              <Line label={t('p3.add.templates')}>
                <D>{b.templates.join(', ')}</D>
              </Line>
              <Line label={t('p3.add.menu')}>{tx('p3.add.menuLine', { name: b.menu })}</Line>
              <Line label={t('p3.add.starters')}>
                {t('p3.add.startersLine', { count: b.starters })}
              </Line>
            </List>
          </Stack>
          <Stack gap="var(--space-2)">
            <h3 style={{ ...strong, margin: 0 }}>{t('p3.add.how')}</h3>
            <p style={muted}>{t('p3.add.runs')}</p>
            <code
              translate="no"
              style={{
                ...panelSurface,
                display: 'block',
                padding: 'var(--space-3)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--font-size-body-sm)',
                overflowWrap: 'anywhere',
              }}
            >
              {b.command}
            </code>
            <p style={muted}>
              {t('p3.add.branch')} <Mono>{b.branch}</Mono>
            </p>
          </Stack>
          <Foot icon="shield-check">{t('p3.add.none')}</Foot>
        </Stack>
      </Sheet>
    </>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(7rem, auto) 1fr',
        gap: 'var(--space-3)',
      }}
    >
      <span style={small}>{label}</span>
      <span style={{ ...muted, color: 'var(--text-body)', minWidth: 0 }}>{children}</span>
    </li>
  );
}
