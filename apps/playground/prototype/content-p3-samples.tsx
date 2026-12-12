// Draft P3: each block drawn with sample content as a page shows it, in the theme's tokens. The
// sample text is the block's own example, so it is data, never translated.
import type { CSSProperties, ReactNode } from 'react';
import type { SampleId } from './content-p3-data.ts';

const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';
const text: CSSProperties = {
  margin: 0,
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 1.45,
  color: 'var(--text-body)',
};
const title: CSSProperties = {
  ...text,
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-strong)',
};
const box: CSSProperties = {
  border: hairline,
  borderRadius: 'var(--radius-control)',
  padding: 'var(--space-2) var(--space-3)',
  background: 'var(--surface-card)',
};

function S({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div translate="no" dir="auto" style={{ display: 'grid', gap: 'var(--space-2)', ...style }}>
      {children}
    </div>
  );
}

export function BlockSample({ id }: { id: SampleId }) {
  switch (id) {
    case 'callout':
      return (
        <S
          style={{
            ...box,
            background: 'var(--info-tint)',
            borderColor: 'var(--info-border)',
            borderInlineStartWidth: 'var(--space-1)',
          }}
        >
          <p style={{ ...title, color: 'var(--info-ink)' }}>Note</p>
          <p style={text}>Keys made in a sandbox never work in production.</p>
        </S>
      );
    case 'steps':
      return (
        <S>
          {['Install the tool', 'Sign in once', 'Run your first check'].map((s, i) => (
            <div key={s} style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
              <span
                style={{
                  ...title,
                  inlineSize: 'var(--space-5)',
                  blockSize: 'var(--space-5)',
                  display: 'inline-grid',
                  placeItems: 'center',
                  borderRadius: 'var(--radius-pill)',
                  background: 'var(--surface-sunken)',
                }}
              >
                {i + 1}
              </span>
              <span style={text}>{s}</span>
            </div>
          ))}
        </S>
      );
    case 'tabs':
      return (
        <S>
          <div style={{ display: 'flex', gap: 'var(--space-3)', borderBlockEnd: hairline }}>
            {['macOS', 'Windows', 'Linux'].map((tab, i) => (
              <span
                key={tab}
                style={{
                  ...(i === 0 ? title : text),
                  paddingBlockEnd: 'var(--space-1)',
                  borderBlockEnd:
                    i === 0 ? 'var(--border-width-selected) solid var(--text-strong)' : undefined,
                }}
              >
                {tab}
              </span>
            ))}
          </div>
          <p style={text}>Open the installer and follow its steps.</p>
        </S>
      );
    case 'cards':
      return (
        <S style={{ gridTemplateColumns: '1fr 1fr' }}>
          {[
            ['Quick start', 'Ten minutes, start to end.'],
            ['Reference', 'Every option.'],
          ].map(([h, b]) => (
            <div key={h} style={box}>
              <p style={title}>{h}</p>
              <p style={text}>{b}</p>
            </div>
          ))}
        </S>
      );
    case 'code':
      return (
        <S style={{ ...box, background: 'var(--surface-sunken)', gap: 'var(--space-1)' }}>
          <p style={{ ...text, color: 'var(--text-muted)' }}>install.sh</p>
          <code style={{ ...text, fontFamily: 'var(--font-mono)', color: 'var(--text-strong)' }}>
            npm install --save tool
          </code>
        </S>
      );
    case 'accordion':
      return (
        <S style={{ gap: 0 }}>
          {['Can I change plans later?', 'Where is my data kept?'].map((q, i) => (
            <p
              key={q}
              style={{
                ...text,
                paddingBlock: 'var(--space-2)',
                borderBlockStart: i ? hairline : undefined,
              }}
            >
              {i ? '▸' : '▾'} {q}
            </p>
          ))}
        </S>
      );
    case 'image':
      return (
        <S>
          <Picture height="4.5rem" />
          <p style={{ ...text, color: 'var(--text-muted)' }}>The settings page, signed in.</p>
        </S>
      );
    case 'quote':
      return (
        <S
          style={{
            borderInlineStart: 'var(--border-width-selected) solid var(--brand-solid)',
            paddingInlineStart: 'var(--space-3)',
          }}
        >
          <p style={{ ...title, fontSize: 'var(--font-size-body)' }}>
            “We shipped the first week and never looked back.”
          </p>
          <p style={{ ...text, color: 'var(--text-muted)' }}>Sam Rivera</p>
        </S>
      );
    case 'related':
      return (
        <S>
          <p style={{ ...text, color: 'var(--text-muted)' }}>Read next</p>
          {['How we plan a week', 'Notes from the first month'].map((p) => (
            <p key={p} style={{ ...title, color: 'var(--text-link)' }}>
              {p}
            </p>
          ))}
        </S>
      );
  }
}

/** A picture's place: the theme draws it, with no file. */
export function Picture({ height }: { height: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        blockSize: height,
        borderRadius: 'var(--radius-control)',
        background: 'linear-gradient(135deg, var(--brand-tint), var(--info-tint))',
        border: hairline,
      }}
    />
  );
}
