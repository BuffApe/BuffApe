// Draft P2's blog post layout: the title, the byline (author, date, reading time), the cover the
// theme draws, the body, the topics and the next post.
import type { CSSProperties } from 'react';
import { Body } from './content-p2-blocks.tsx';
import { siteLinks } from './content-p2-data.ts';
import { post, sitePage } from './content-p2-data-site.ts';
import { Frame, TopBar } from './content-p2-frame.tsx';
import {
  Data,
  hairline,
  headingText,
  labelText,
  mutedText,
  readText,
  strongText,
  titleText,
  useDay,
} from './content-p2-ui.tsx';
import { useP2T } from './content-p2-words.ts';

export interface ContentP2PostProps {
  phone?: boolean;
  language: string;
}

/** A cover drawn from the theme's colors when a post has no picture of its own. */
function Cover() {
  const dot = (size: string, color: string, place: CSSProperties) => (
    <span
      style={{
        position: 'absolute',
        inlineSize: size,
        aspectRatio: '1',
        borderRadius: 'var(--radius-pill)',
        background: color,
        ...place,
      }}
    />
  );
  return (
    <div
      aria-hidden
      style={{
        position: 'relative',
        overflow: 'hidden',
        aspectRatio: '2 / 1',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--brand-tint)',
      }}
    >
      {dot('40%', 'var(--brand-tint-strong)', { insetBlockStart: '-10%', insetInlineStart: '8%' })}
      {dot('28%', 'var(--brand-solid)', { insetBlockEnd: '-6%', insetInlineEnd: '12%' })}
      {dot('12%', 'var(--brand-border)', { insetBlockStart: '20%', insetInlineEnd: '38%' })}
    </div>
  );
}

function Byline() {
  const t = useP2T();
  const day = useDay();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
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
        <Data>{post.author.slice(0, 1)}</Data>
      </span>
      <span style={{ display: 'grid' }}>
        <span style={strongText}>
          <Data>{post.author}</Data>
        </span>
        <span style={mutedText}>
          <time dateTime={post.date}>{day(post.date)}</time> ·{' '}
          {t('p2.post.minutes', { minutes: post.minutes })}
        </span>
      </span>
    </div>
  );
}

export function ContentP2Post({ phone, language }: ContentP2PostProps) {
  const t = useP2T();
  const day = useDay();
  return (
    <Frame
      phone={phone}
      top={
        <TopBar phone={phone} language={language} links={siteLinks} cta={sitePage.hero.primary} />
      }
    >
      <article
        style={{
          display: 'grid',
          gap: 'var(--space-8)',
          maxInlineSize: '46rem',
          marginInline: 'auto',
          paddingBlock: phone ? 'var(--space-6)' : 'var(--space-12)',
          paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
        }}
      >
        <header style={{ display: 'grid', gap: 'var(--space-4)' }}>
          <a
            href="#top"
            style={{ ...labelText, color: 'var(--text-link)', textDecoration: 'none' }}
          >
            {t('p2.post.all')}
          </a>
          <h1 style={titleText}>
            <Data>{post.title}</Data>
          </h1>
          <p style={{ ...readText, color: 'var(--text-muted)' }}>
            <Data>{post.summary}</Data>
          </p>
          <Byline />
        </header>
        <Cover />
        <Body blocks={post.body} phone={phone} />
        <section
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}
        >
          <h2 style={{ ...labelText, margin: 0 }}>{t('p2.post.topics')}</h2>
          {post.topics.map((topic) => (
            <a
              key={topic}
              href="#top"
              style={{
                ...labelText,
                paddingBlock: 'var(--space-1)',
                paddingInline: 'var(--space-3)',
                borderRadius: 'var(--radius-pill)',
                border: hairline,
                color: 'var(--text-body)',
                textDecoration: 'none',
              }}
            >
              <Data>{topic}</Data>
            </a>
          ))}
        </section>
        <a
          href="#top"
          style={{
            display: 'grid',
            gap: 'var(--space-2)',
            padding: 'var(--space-5)',
            border: hairline,
            borderRadius: 'var(--radius-lg)',
            background: 'var(--surface-panel)',
            textDecoration: 'none',
          }}
        >
          <span style={labelText}>{t('p2.post.next')}</span>
          <span style={{ ...headingText, color: 'var(--text-link)' }}>
            <Data>{post.next.title}</Data>
          </span>
          <span style={mutedText}>
            <Data>{post.next.summary}</Data> ·{' '}
            <time dateTime={post.next.date}>{day(post.next.date)}</time>
          </span>
        </a>
      </article>
    </Frame>
  );
}
