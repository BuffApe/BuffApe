// Draft P4's other site sections: a quote, the FAQ (each answer a `<details>`, so no JavaScript),
// cards that link on (with or without pictures), the closing band (brand or quiet) and plain text.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import {
  Data,
  hairline,
  headingText,
  LinkButton,
  labelText,
  mutedText,
  readText,
  strongText,
  titleText,
} from './content-p2-ui.tsx';
import type { Section } from './content-p4-data.ts';
import { Band, cardTitle, Picture, SectionHead } from './content-p4-ui.tsx';

type Of<T extends Section['type']> = Extract<Section, { type: T }>;

export function Quote({ block, phone }: { block: Of<'quote'>; phone?: boolean }) {
  return (
    <Band phone={phone} tone="sunken" narrow>
      <figure style={{ display: 'grid', gap: 'var(--space-6)', margin: 0, textAlign: 'center' }}>
        <blockquote
          style={{
            ...headingText,
            margin: 0,
            fontSize: phone ? 'var(--font-size-heading-3)' : 'var(--font-size-heading-2)',
            lineHeight: phone ? 'var(--line-height-heading-3)' : 'var(--line-height-heading-2)',
          }}
        >
          <Data>{block.text}</Data>
        </blockquote>
        <figcaption
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--space-3)',
          }}
        >
          <span
            aria-hidden
            style={{
              display: 'grid',
              placeItems: 'center',
              inlineSize: 'var(--control-lg)',
              blockSize: 'var(--control-lg)',
              borderRadius: 'var(--radius-pill)',
              background: 'var(--brand-tint-strong)',
              color: 'var(--brand-ink)',
              ...strongText,
            }}
          >
            <Data>{block.name.slice(0, 1)}</Data>
          </span>
          <span style={{ display: 'grid', textAlign: 'start' }}>
            <span style={strongText}>
              <Data>{block.name}</Data>
            </span>
            {block.role && (
              <span style={mutedText}>
                <Data>{block.role}</Data>
              </span>
            )}
          </span>
        </figcaption>
      </figure>
    </Band>
  );
}

export function Faq({ block, phone }: { block: Of<'faq'>; phone?: boolean }) {
  return (
    <Band phone={phone} narrow>
      <SectionHead title={block.title} />
      <div style={{ display: 'grid', borderBlockStart: hairline }}>
        {block.items.map((item, i) => (
          <details key={item.q} open={i === 0} style={{ borderBlockEnd: hairline }}>
            <summary
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 'var(--space-4)',
                minBlockSize: 'var(--target)',
                paddingBlock: 'var(--space-4)',
                listStyle: 'none',
                cursor: 'pointer',
                ...strongText,
                fontSize: 'var(--font-size-body-lg)',
                lineHeight: 'var(--line-height-body-lg)',
              }}
            >
              <Data>{item.q}</Data>
              <Icon name={i === 0 ? 'chevron-up' : 'chevron-down'} size="var(--icon-sm)" />
            </summary>
            <p
              style={{ ...readText, color: 'var(--text-muted)', paddingBlockEnd: 'var(--space-5)' }}
            >
              <Data>{item.a}</Data>
            </p>
          </details>
        ))}
      </div>
    </Band>
  );
}

export function Cards({ block, phone }: { block: Of<'cards'>; phone?: boolean }) {
  return (
    <Band phone={phone}>
      <SectionHead title={block.title} />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: phone ? '1fr' : 'repeat(3, minmax(0, 1fr))',
          gap: 'var(--space-4)',
        }}
      >
        {block.items.map((c) => (
          <a
            key={c.path}
            href="#top"
            style={{
              display: 'grid',
              alignContent: 'start',
              gap: 'var(--space-3)',
              padding: c.image ? 0 : 'var(--space-6)',
              overflow: 'hidden',
              border: hairline,
              borderRadius: 'var(--radius-lg)',
              background: 'var(--surface-panel)',
              textDecoration: 'none',
            }}
          >
            {c.image && <Picture image={c.image} ratio="16 / 9" radius="0" />}
            <span
              style={{
                display: 'grid',
                gap: 'var(--space-2)',
                padding: c.image ? 'var(--space-5)' : 0,
                paddingBlockStart: c.image ? 'var(--space-2)' : 0,
              }}
            >
              {c.label && (
                <span style={{ ...labelText, color: 'var(--brand-ink)' }}>
                  <Data>{c.label}</Data>
                </span>
              )}
              <span style={cardTitle}>
                <Data>{c.title}</Data>
              </span>
              <span style={mutedText}>
                <Data>{c.text}</Data>
              </span>
            </span>
          </a>
        ))}
      </div>
    </Band>
  );
}

export function BandBlock({ block, phone }: { block: Of<'band'>; phone?: boolean }) {
  const brand = block.tone === 'brand';
  return (
    <section
      style={{
        maxInlineSize: '72rem',
        marginInline: 'auto',
        paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: phone ? 'column' : 'row',
          alignItems: phone ? 'flex-start' : 'center',
          gap: 'var(--space-6)',
          marginBlock: phone ? 'var(--space-10)' : 'var(--space-16)',
          padding: phone ? 'var(--space-6)' : 'var(--space-10)',
          borderRadius: 'var(--radius-lg)',
          background: brand ? 'var(--brand-solid)' : 'var(--surface-sunken)',
          border: brand ? undefined : hairline,
        }}
      >
        <div style={{ display: 'grid', gap: 'var(--space-2)', flex: 1 }}>
          <h2
            style={{
              ...titleText,
              fontSize: 'var(--font-size-heading-2)',
              lineHeight: 'var(--line-height-heading-2)',
              color: brand ? 'var(--brand-on-solid)' : 'var(--text-strong)',
            }}
          >
            <Data>{block.title}</Data>
          </h2>
          {block.text && (
            <p
              style={{ ...readText, color: brand ? 'var(--brand-on-solid)' : 'var(--text-muted)' }}
            >
              <Data>{block.text}</Data>
            </p>
          )}
        </div>
        <LinkButton
          look={brand ? 'secondary' : 'primary'}
          phone={phone}
          style={{ minBlockSize: 'var(--control-lg)', paddingInline: 'var(--space-5)' }}
        >
          <Data>{block.action.label}</Data>
        </LinkButton>
      </div>
    </section>
  );
}

/** The core heading and paragraph blocks, in the reading column (no site block of its own). */
export function TextBlock({ block, phone }: { block: Of<'text'>; phone?: boolean }) {
  return (
    <Band phone={phone} narrow>
      <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
        {block.title && (
          <h2
            style={{
              ...titleText,
              fontSize: 'var(--font-size-heading-2)',
              lineHeight: 'var(--line-height-heading-2)',
            }}
          >
            <Data>{block.title}</Data>
          </h2>
        )}
        {block.paragraphs.map((p) => (
          <p key={p.slice(0, 24)} style={readText}>
            <Data>{p}</Data>
          </p>
        ))}
      </div>
    </Band>
  );
}
