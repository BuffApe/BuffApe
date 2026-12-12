// Draft P4's first site sections: the hero (with or without a picture), features (with or
// without icons) and steps. Each is one block; each draws as plain HTML and CSS when built.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { Data, hairline, LinkButton, mutedText, readText, titleText } from './content-p2-ui.tsx';
import type { Section } from './content-p4-data.ts';
import { Band, cardTitle, Picture, SectionHead } from './content-p4-ui.tsx';

type Of<T extends Section['type']> = Extract<Section, { type: T }>;

export function Hero({ block, phone }: { block: Of<'hero'>; phone?: boolean }) {
  const split = Boolean(block.image) && !phone;
  const centered = !block.image;
  const big = !phone && !block.image;
  const buttons = (block.primary || block.secondary) && (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: centered ? 'center' : 'flex-start',
        gap: 'var(--space-3)',
      }}
    >
      {block.primary && (
        <LinkButton look="primary" phone={phone} style={{ minBlockSize: 'var(--control-lg)' }}>
          <Data>{block.primary.label}</Data>
        </LinkButton>
      )}
      {block.secondary && (
        <LinkButton phone={phone} style={{ minBlockSize: 'var(--control-lg)' }}>
          <Data>{block.secondary.label}</Data>
        </LinkButton>
      )}
    </div>
  );
  return (
    <section>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: split ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr',
          alignItems: 'center',
          gap: phone ? 'var(--space-8)' : 'var(--space-12)',
          maxInlineSize: '72rem',
          marginInline: 'auto',
          paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
          paddingBlock: phone ? 'var(--space-10)' : 'var(--space-16)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-6)',
            justifyItems: centered ? 'center' : 'start',
            textAlign: centered ? 'center' : 'start',
          }}
        >
          <h1
            style={{
              ...titleText,
              fontSize: big || split ? 'var(--font-size-display)' : 'var(--font-size-heading-1)',
              lineHeight:
                big || split ? 'var(--line-height-display)' : 'var(--line-height-heading-1)',
              maxInlineSize: '40rem',
            }}
          >
            <Data>{block.title}</Data>
          </h1>
          {block.text && (
            <p style={{ ...readText, color: 'var(--text-muted)', maxInlineSize: '36rem' }}>
              <Data>{block.text}</Data>
            </p>
          )}
          {buttons}
        </div>
        {block.image && <Picture image={block.image} ratio="4 / 3" />}
      </div>
    </section>
  );
}

export function Features({ block, phone }: { block: Of<'features'>; phone?: boolean }) {
  const columns = phone ? 1 : Math.min(block.items.length, block.items.length === 4 ? 2 : 3);
  return (
    <Band phone={phone}>
      <SectionHead title={block.title} text={block.text} />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gap: 'var(--space-4)',
        }}
      >
        {block.items.map((f) => (
          <div
            key={f.title}
            style={{
              display: 'grid',
              alignContent: 'start',
              gap: 'var(--space-2)',
              padding: 'var(--space-6)',
              border: hairline,
              borderRadius: 'var(--radius-lg)',
              background: 'var(--surface-panel)',
            }}
          >
            {f.icon && (
              <span
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  inlineSize: 'var(--control-lg)',
                  blockSize: 'var(--control-lg)',
                  marginBlockEnd: 'var(--space-2)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--brand-tint)',
                  color: 'var(--brand-ink)',
                }}
              >
                <Icon name={f.icon} size="var(--icon-md)" />
              </span>
            )}
            <h3 style={cardTitle}>
              <Data>{f.title}</Data>
            </h3>
            <p style={mutedText}>
              <Data>{f.text}</Data>
            </p>
          </div>
        ))}
      </div>
    </Band>
  );
}

export function Steps({ block, phone }: { block: Of<'steps'>; phone?: boolean }) {
  return (
    <Band phone={phone}>
      <SectionHead title={block.title} />
      <ol
        style={{
          display: 'grid',
          gridTemplateColumns: phone ? '1fr' : `repeat(${block.items.length}, minmax(0, 1fr))`,
          gap: phone ? 'var(--space-6)' : 'var(--space-8)',
          margin: 0,
          padding: 0,
          listStyle: 'none',
        }}
      >
        {block.items.map((s, i) => (
          <li
            key={s.title}
            style={{
              display: 'grid',
              gridTemplateColumns: phone ? 'auto 1fr' : '1fr',
              alignItems: 'start',
              gap: 'var(--space-3)',
            }}
          >
            <span
              aria-hidden
              translate="no"
              style={{
                display: 'grid',
                placeItems: 'center',
                inlineSize: 'var(--control-md)',
                blockSize: 'var(--control-md)',
                borderRadius: 'var(--radius-pill)',
                background: 'var(--brand-solid)',
                color: 'var(--brand-on-solid)',
                fontWeight: 'var(--weight-bold)',
              }}
            >
              {(i + 1).toLocaleString()}
            </span>
            <span style={{ display: 'grid', gap: 'var(--space-1)' }}>
              <h3 style={cardTitle}>
                <Data>{s.title}</Data>
              </h3>
              <p style={mutedText}>
                <Data>{s.text}</Data>
              </p>
            </span>
          </li>
        ))}
      </ol>
    </Band>
  );
}
