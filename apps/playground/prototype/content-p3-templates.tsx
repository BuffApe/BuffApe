// Draft P3: templates as scenes. Each is a page preview with sample content, what it is for, and
// "Start a draft from this", which saves a draft through the same checks as any save.
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { panelSurface } from '../../../packages/admin-shell/src/components/styles.ts';
import {
  D,
  Eyebrow,
  Foot,
  muted,
  Row,
  Stack,
  small,
} from '../../../packages/admin-shell/src/workbench/studio/work/parts.tsx';
import { added, pieces, type Template, type TemplateSample, templates } from './content-p3-data.ts';
import { Picture } from './content-p3-samples.tsx';
import { ContentPage, grid, Name } from './content-p3-ui.tsx';
import { useP3T, useP3Tx } from './content-p3-words.ts';
import { studioLater } from './studio-later-sample.ts';

const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';
const tx = (size: string, strong?: boolean): CSSProperties => ({
  margin: 0,
  fontSize: size,
  lineHeight: 1.3,
  color: strong ? 'var(--text-strong)' : 'var(--text-body)',
  fontWeight: strong ? 'var(--weight-semibold)' : undefined,
});

export function TemplatesPage() {
  const t = useP3T();
  return (
    <ContentPage tab="templates">
      {(['site', 'blog'] as const).map((id) => {
        const list = templates.filter((x) => x.piece === id);
        const name = pieces.find((p) => p.id === id)?.name ?? id;
        return (
          <Stack key={id} gap="var(--space-3)">
            <Eyebrow as="h2">
              <D>{name}</D> · {t('p3.templates.count', { count: list.length })}
            </Eyebrow>
            <div style={grid('17rem')}>
              {list.map((x) => (
                <Card key={x.key} x={x} />
              ))}
            </div>
          </Stack>
        );
      })}
      <Foot icon="file-text">{t('p3.templates.foot')}</Foot>
    </ContentPage>
  );
}

function Card({ x }: { x: Template }) {
  const t = useP3T();
  const tx = useP3Tx();
  const piece = pieces.find((p) => p.id === x.piece)?.name ?? x.piece;
  return (
    <article
      style={{ ...panelSurface, display: 'grid', overflow: 'hidden', alignContent: 'start' }}
    >
      <div
        style={{
          padding: 'var(--space-3)',
          background: 'var(--surface-sunken)',
          borderBlockEnd: hairline,
        }}
      >
        <Preview sample={x.sample} />
      </div>
      <Stack gap="var(--space-2)" style={{ padding: 'var(--space-3) var(--space-4)' }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Name>{x.name}</Name>
          <span style={small}>
            <D>{x.kind}</D> · {t('p3.templates.blocks', { count: x.blocks })}
          </span>
        </Row>
        <span style={muted}>
          <D>{x.line}</D>
        </span>
        <Row>
          {added.includes(x.piece) ? (
            <Button variant="secondary" size="sm" icon="pencil">
              {t('p3.templates.start')}
            </Button>
          ) : (
            <Button variant="ghost" size="sm" icon="plus">
              {tx('p3.templates.addFirst', { name: piece })}
            </Button>
          )}
        </Row>
      </Stack>
    </article>
  );
}

/** A page as the template draws it, with its sample content, small. */
function Preview({ sample }: { sample: TemplateSample }) {
  return (
    <div
      translate="no"
      aria-hidden="true"
      style={{
        background: 'var(--surface-page)',
        border: hairline,
        borderRadius: 'var(--radius-control)',
        display: 'grid',
        gap: 'var(--space-3)',
        padding: 'var(--space-3)',
        minBlockSize: '12rem',
        alignContent: 'start',
      }}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <span style={tx('var(--font-size-caption)', true)}>{studioLater.product.name}</span>
        <span style={tx('var(--font-size-caption)')}>Product · Pricing · Blog</span>
      </Row>
      <Body sample={sample} />
    </div>
  );
}

function Body({ sample }: { sample: TemplateSample }) {
  const h = tx('var(--font-size-body)', true);
  const p = tx('var(--font-size-caption)');
  switch (sample) {
    case 'home':
      return (
        <>
          <Stack gap="var(--space-1)">
            <p style={h}>Plan your week in minutes</p>
            <p style={p}>One calm place for the work that matters.</p>
            <Cta>Start free</Cta>
          </Stack>
          <Three items={['Fast', 'Shared', 'Private']} />
        </>
      );
    case 'landing':
      return (
        <Stack gap="var(--space-2)" style={{ textAlign: 'center', justifyItems: 'center' }}>
          <p style={h}>Two months free, this spring</p>
          <p style={p}>For teams that sign up before 30 April.</p>
          <Cta>Claim the offer</Cta>
          <p style={p}>“Set up in an afternoon.” · Ana, Coastline</p>
        </Stack>
      );
    case 'about':
      return (
        <>
          <p style={h}>We build tools that stay out of the way</p>
          <Picture height="3rem" />
          <Three items={['Ana Silva', 'Ben Okafor', 'Chen Wei']} />
        </>
      );
    case 'pricing':
      return (
        <>
          <p style={{ ...h, textAlign: 'center' }}>Simple plans</p>
          <Three items={['Free · $0', 'Team · $8', 'Business · $16']} boxed />
          <p style={p}>▸ Can I change plans later?</p>
        </>
      );
    case 'post':
      return (
        <>
          <Picture height="3.5rem" />
          <p style={h}>How we plan a week</p>
          <p style={p}>Sam Rivera · 4 min read</p>
          <p style={p}>
            Every Monday starts with one question: what would make this week a good one?
          </p>
        </>
      );
  }
}

function Cta({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        ...tx('var(--font-size-caption)', true),
        justifySelf: 'start',
        padding: 'var(--space-1) var(--space-3)',
        borderRadius: 'var(--radius-control)',
        background: 'var(--brand-solid)',
        color: 'var(--brand-on-solid)',
      }}
    >
      {children}
    </span>
  );
}

function Three({ items, boxed }: { items: readonly string[]; boxed?: boolean }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--space-2)' }}>
      {items.map((i) => (
        <span
          key={i}
          style={{
            ...tx('var(--font-size-caption)'),
            padding: 'var(--space-2)',
            borderRadius: 'var(--radius-control)',
            border: boxed ? hairline : undefined,
            background: boxed ? 'var(--surface-card)' : 'var(--surface-sunken)',
          }}
        >
          {i}
        </span>
      ))}
    </div>
  );
}
