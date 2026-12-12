// Draft P4's small parts: a picture stand-in (an upload when built), the cover the theme draws for
// a post without a picture, the RSS mark, and a section's box and heading. Theme tokens only, and
// logical properties only, so right to left mirrors by itself.
import type { CSSProperties, ReactNode } from 'react';
import { Data, headingText, readText, titleText } from './content-p2-ui.tsx';
import type { Picture as PictureData } from './content-p4-data.ts';

const blob = (size: string, color: string, place: CSSProperties, round = true) => (
  <span
    style={{
      position: 'absolute',
      inlineSize: size,
      aspectRatio: round ? '1' : '3 / 2',
      borderRadius: round ? 'var(--radius-pill)' : 'var(--radius-md)',
      background: color,
      ...place,
    }}
  />
);

/** Stand-ins for the owner's pictures: shapes in the theme's colors, with the upload's alt text. */
const scenes: Record<PictureData['scene'], ReactNode> = {
  hills: (
    <>
      {blob('22%', 'var(--brand-solid)', { insetBlockStart: '14%', insetInlineEnd: '18%' })}
      {blob('120%', 'var(--brand-tint-strong)', {
        insetBlockEnd: '-95%',
        insetInlineStart: '-30%',
      })}
      {blob('110%', 'var(--brand-border)', { insetBlockEnd: '-90%', insetInlineEnd: '-45%' })}
    </>
  ),
  desk: (
    <>
      {blob(
        '64%',
        'var(--surface-panel)',
        { insetBlockStart: '16%', insetInlineStart: '18%' },
        false,
      )}
      {blob(
        '52%',
        'var(--brand-tint-strong)',
        { insetBlockStart: '24%', insetInlineStart: '24%' },
        false,
      )}
      {blob('18%', 'var(--brand-solid)', { insetBlockEnd: '12%', insetInlineEnd: '10%' })}
    </>
  ),
  board: (
    <>
      {blob(
        '26%',
        'var(--brand-solid)',
        { insetBlockStart: '14%', insetInlineStart: '10%' },
        false,
      )}
      {blob(
        '26%',
        'var(--surface-panel)',
        { insetBlockStart: '22%', insetInlineStart: '40%' },
        false,
      )}
      {blob(
        '26%',
        'var(--brand-tint-strong)',
        { insetBlockStart: '10%', insetInlineEnd: '6%' },
        false,
      )}
      {blob('26%', 'var(--brand-border)', { insetBlockEnd: '10%', insetInlineStart: '24%' }, false)}
    </>
  ),
};

export function Picture({
  image,
  ratio = '3 / 2',
  radius = 'var(--radius-lg)',
}: {
  image: PictureData;
  ratio?: string;
  radius?: string;
}) {
  return (
    <div
      role="img"
      aria-label={image.alt}
      style={{
        position: 'relative',
        overflow: 'hidden',
        aspectRatio: ratio,
        borderRadius: radius,
        background: 'var(--surface-sunken)',
      }}
    >
      <span aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        {scenes[image.scene]}
      </span>
    </div>
  );
}

/** Three drawings, so a page of posts without pictures doesn't repeat one cover. */
const looks: [string, string, CSSProperties][][] = [
  [
    ['40%', 'var(--brand-tint-strong)', { insetBlockStart: '-10%', insetInlineStart: '8%' }],
    ['28%', 'var(--brand-solid)', { insetBlockEnd: '-6%', insetInlineEnd: '12%' }],
    ['12%', 'var(--brand-border)', { insetBlockStart: '20%', insetInlineEnd: '38%' }],
  ],
  [
    ['56%', 'var(--brand-tint-strong)', { insetBlockEnd: '-30%', insetInlineEnd: '-8%' }],
    ['18%', 'var(--brand-solid)', { insetBlockStart: '18%', insetInlineStart: '14%' }],
  ],
  [
    ['30%', 'var(--brand-border)', { insetBlockStart: '-8%', insetInlineEnd: '20%' }],
    ['30%', 'var(--brand-tint-strong)', { insetBlockEnd: '-12%', insetInlineStart: '22%' }],
    ['14%', 'var(--brand-solid)', { insetBlockStart: '36%', insetInlineStart: '58%' }],
  ],
];

/** The cover the theme draws when a post has no picture (P2's, in one of three looks). */
export function DrawnCover({ look = 0, ratio = '2 / 1' }: { look?: 0 | 1 | 2; ratio?: string }) {
  return (
    <div
      aria-hidden
      style={{
        position: 'relative',
        overflow: 'hidden',
        aspectRatio: ratio,
        borderRadius: 'var(--radius-lg)',
        background: 'var(--brand-tint)',
      }}
    >
      {looks[look]?.map(([size, color, place]) => (
        <span key={size + color}>{blob(size, color, place)}</span>
      ))}
    </div>
  );
}

/** The RSS mark (Lucide's `rss`), drawn in the text's color. */
export function RssMark() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ inlineSize: 'var(--icon-sm)', blockSize: 'var(--icon-sm)', flex: 'none' }}
    >
      <path d="M4 11a9 9 0 0 1 9 9" />
      <path d="M4 4a16 16 0 0 1 16 16" />
      <circle cx="5" cy="19" r="1" />
    </svg>
  );
}

/** A section's box: the page's width, the same rhythm in every section. */
export function Band({
  phone,
  tone,
  narrow,
  children,
  label,
}: {
  phone?: boolean;
  tone?: 'sunken';
  narrow?: boolean;
  children: ReactNode;
  label?: string;
}) {
  return (
    <section
      aria-label={label}
      style={
        tone
          ? {
              background: 'var(--surface-sunken)',
              borderBlock: 'var(--border-width-hairline) solid var(--border-hairline)',
            }
          : undefined
      }
    >
      <div
        style={{
          display: 'grid',
          gap: phone ? 'var(--space-6)' : 'var(--space-8)',
          maxInlineSize: narrow ? '48rem' : '72rem',
          marginInline: 'auto',
          paddingInline: phone ? 'var(--space-4)' : 'var(--space-6)',
          paddingBlock: phone ? 'var(--space-10)' : 'var(--space-16)',
        }}
      >
        {children}
      </div>
    </section>
  );
}

/** A section's title and line, centered over it. */
export function SectionHead({ title, text }: { title?: string; text?: string }) {
  if (!title && !text) return null;
  return (
    <header style={{ display: 'grid', gap: 'var(--space-3)', textAlign: 'center' }}>
      {title && (
        <h2
          style={{
            ...titleText,
            fontSize: 'var(--font-size-heading-2)',
            lineHeight: 'var(--line-height-heading-2)',
          }}
        >
          <Data>{title}</Data>
        </h2>
      )}
      {text && (
        <p style={{ ...readText, color: 'var(--text-muted)' }}>
          <Data>{text}</Data>
        </p>
      )}
    </header>
  );
}

export const cardTitle: CSSProperties = {
  ...headingText,
  fontSize: 'var(--font-size-title)',
  lineHeight: 'var(--line-height-title)',
};
