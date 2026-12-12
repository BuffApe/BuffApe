// Draft P2's site page layout: a landing page made of site sections (a hero, three features, a
// quote, a call to action) in the same frame as the docs and the blog.
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { siteLinks } from './content-p2-data.ts';
import { sitePage } from './content-p2-data-site.ts';
import { Frame, TopBar } from './content-p2-frame.tsx';
import {
  Data,
  hairline,
  headingText,
  LinkButton,
  mutedText,
  readText,
  strongText,
  titleText,
} from './content-p2-ui.tsx';

export interface ContentP2PageProps {
  phone?: boolean;
  language: string;
  /** The announcement bar above the top bar. */
  banner?: boolean;
}

export function ContentP2Page({ phone, language, banner }: ContentP2PageProps) {
  const { hero, features, quote, cta } = sitePage;
  const pad = phone ? 'var(--space-4)' : 'var(--space-6)';
  const section = (gap: string) => ({
    display: 'grid',
    gap,
    maxInlineSize: '72rem',
    marginInline: 'auto',
    paddingInline: pad,
    paddingBlock: phone ? 'var(--space-10)' : 'var(--space-16)',
  });
  return (
    <Frame
      phone={phone}
      showBanner={banner}
      top={<TopBar phone={phone} language={language} links={siteLinks} cta={hero.primary} />}
    >
      <section
        style={{ ...section('var(--space-6)'), justifyItems: 'center', textAlign: 'center' }}
      >
        <h1
          style={{
            ...titleText,
            fontSize: phone ? 'var(--font-size-heading-1)' : 'var(--font-size-display)',
            lineHeight: phone ? 'var(--line-height-heading-1)' : 'var(--line-height-display)',
            maxInlineSize: '40rem',
          }}
        >
          <Data>{hero.title}</Data>
        </h1>
        <p style={{ ...readText, color: 'var(--text-muted)', maxInlineSize: '36rem' }}>
          <Data>{hero.text}</Data>
        </p>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 'var(--space-3)',
          }}
        >
          <LinkButton look="primary" phone={phone} style={{ minBlockSize: 'var(--control-lg)' }}>
            <Data>{hero.primary}</Data>
          </LinkButton>
          <LinkButton phone={phone} style={{ minBlockSize: 'var(--control-lg)' }}>
            <Data>{hero.secondary}</Data>
          </LinkButton>
        </div>
      </section>
      <section
        style={{
          ...section('var(--space-4)'),
          gridTemplateColumns: phone ? '1fr' : 'repeat(3, minmax(0, 1fr))',
          paddingBlockStart: 0,
        }}
      >
        {features.map((f) => (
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
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                inlineSize: 'var(--control-lg)',
                blockSize: 'var(--control-lg)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--brand-tint)',
                color: 'var(--brand-ink)',
              }}
            >
              <Icon name={f.icon} size="var(--icon-md)" />
            </span>
            <h2
              style={{
                ...headingText,
                marginBlockStart: 'var(--space-2)',
                fontSize: 'var(--font-size-title)',
                lineHeight: 'var(--line-height-title)',
              }}
            >
              <Data>{f.title}</Data>
            </h2>
            <p style={mutedText}>
              <Data>{f.text}</Data>
            </p>
          </div>
        ))}
      </section>
      <section style={{ background: 'var(--surface-sunken)', borderBlock: hairline }}>
        <figure
          style={{
            ...section('var(--space-4)'),
            margin: '0 auto',
            maxInlineSize: '48rem',
            textAlign: 'center',
          }}
        >
          <blockquote
            style={{
              ...headingText,
              margin: 0,
              fontSize: 'var(--font-size-heading-2)',
              lineHeight: 'var(--line-height-heading-2)',
            }}
          >
            <Data>{quote.text}</Data>
          </blockquote>
          <figcaption style={{ display: 'grid' }}>
            <span style={strongText}>
              <Data>{quote.name}</Data>
            </span>
            <span style={mutedText}>
              <Data>{quote.role}</Data>
            </span>
          </figcaption>
        </figure>
      </section>
      <section
        style={{ ...section('var(--space-4)'), justifyItems: 'center', textAlign: 'center' }}
      >
        <h2
          style={{
            ...titleText,
            fontSize: 'var(--font-size-heading-2)',
            lineHeight: 'var(--line-height-heading-2)',
          }}
        >
          <Data>{cta.title}</Data>
        </h2>
        <p style={{ ...readText, color: 'var(--text-muted)' }}>
          <Data>{cta.text}</Data>
        </p>
        <LinkButton look="primary" phone={phone} style={{ minBlockSize: 'var(--control-lg)' }}>
          <Data>{cta.button}</Data>
        </LinkButton>
      </section>
    </Frame>
  );
}
