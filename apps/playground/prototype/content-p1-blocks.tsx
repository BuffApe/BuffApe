// Draft P1's parts: a record's status, sample data, and the blocks of a page as the editor draws
// them. Drawn with the admin's own components; the real editor (Tiptap) renders the same parts.
import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import {
  bodyText,
  captionText,
  monoText,
} from '../../../packages/admin-shell/src/components/styles.ts';
import type { DocStatus, DrawnBlock } from './content-p1-data.ts';
import { useP1T } from './content-p1-words.ts';

/** What a product owner wrote: shown as it is, never translated. */
export function Data({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <span translate="no" style={style}>
      {children}
    </span>
  );
}

/** A marker a data value replaces in a translated sentence, so the value is marked as data. */
export const MARK = '⁣';
/** A translated sentence holding data values in order (`t(key, { x: MARK, y: MARK })`). */
export function WithData({ text, values }: { text: string; values: readonly string[] }) {
  return (
    <>
      {text.split(MARK).map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence
        <Fragment key={i}>
          {part}
          {i < values.length && <span translate="no">{values[i]}</span>}
        </Fragment>
      ))}
    </>
  );
}

const STATUS = {
  draft: ['neutral', 'pencil'],
  scheduled: ['info', 'clock'],
  published: ['success', 'circle-check'],
} as const;

export function StatusBadge({ status }: { status: DocStatus }) {
  const t = useP1T();
  const [tone, icon] = STATUS[status];
  return (
    <Badge tone={tone} icon={icon}>
      {t(`p1.status.${status}`)}
    </Badge>
  );
}

const CALLOUT = { info: 'info', tip: 'success', warning: 'attention' } as const;

/** One block as the reader will see it. */
export function BlockDrawing({ block }: { block: DrawnBlock }) {
  const t = useP1T();
  switch (block.type) {
    case 'heading':
      return (
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--font-display)',
            fontSize: 'var(--font-size-title)',
            lineHeight: 'var(--line-height-title)',
            fontWeight: 'var(--weight-heading)',
            color: 'var(--text-strong)',
          }}
        >
          <Data>{block.text}</Data>
        </h2>
      );
    case 'paragraph':
      return (
        <p style={{ ...bodyText, margin: 0, fontSize: 'var(--font-size-body)' }}>
          <Data>{block.text}</Data>
        </p>
      );
    case 'callout': {
      const tone = CALLOUT[block.tone];
      return (
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-3)',
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-control)',
            background: `var(--${tone}-tint)`,
            border: `var(--border-width-hairline) solid var(--${tone}-border)`,
            color: `var(--${tone}-ink)`,
          }}
        >
          <Icon name={block.tone === 'warning' ? 'triangle-alert' : 'info'} />
          <div style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0 }}>
            <strong style={bodyText}>
              <Data style={{ color: `var(--${tone}-ink)` }}>{block.title}</Data>
            </strong>
            <span style={{ ...bodyText, color: `var(--${tone}-ink)` }}>
              <Data>{block.text}</Data>
            </span>
          </div>
        </div>
      );
    }
    case 'code':
      return (
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-1)',
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-control)',
            background: 'var(--surface-sunken)',
            border: 'var(--border-width-hairline) solid var(--border-hairline)',
            minWidth: 0,
          }}
        >
          <Data style={captionText}>{block.language}</Data>
          <code style={{ ...monoText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>
            <Data>{block.text}</Data>
          </code>
        </div>
      );
    case 'image':
      return (
        <figure style={{ margin: 0, display: 'grid', gap: 'var(--space-2)' }}>
          <Picture />
          <figcaption style={captionText}>
            {block.alt ? <Data>{block.alt}</Data> : t('p1.block.noAlt')}
          </figcaption>
        </figure>
      );
    case 'missing':
      return (
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-1)',
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-control)',
            border: 'var(--border-width-hairline) dashed var(--error-border)',
            background: 'var(--error-tint)',
          }}
        >
          <span
            style={{ ...bodyText, fontWeight: 'var(--weight-semibold)', color: 'var(--error-ink)' }}
          >
            <Data>{block.name}</Data> · {t('p1.block.missing')}
          </span>
          <span style={{ ...bodyText, color: 'var(--error-ink)' }}>
            {t('p1.block.missingNote')}
          </span>
        </div>
      );
  }
}

/** A stand-in for a picture: the sample has no image files. */
export function Picture({ small = false }: { small?: boolean }) {
  return (
    <div
      aria-hidden="true"
      style={{
        display: 'grid',
        placeItems: 'center',
        aspectRatio: small ? '4 / 3' : '16 / 7',
        borderRadius: 'var(--radius-control)',
        background: 'var(--surface-sunken)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        color: 'var(--text-muted)',
      }}
    >
      <Icon name="layers" size={small ? 'var(--icon-md)' : 'var(--icon-lg)'} />
    </div>
  );
}

export interface CanvasProps {
  blocks: readonly DrawnBlock[];
  /** The block with its settings open. */
  selected?: string;
  /** The block publishing refused. */
  refused?: string;
  /** Drawn after this block: the picker or the empty line. */
  after?: ReactNode;
  /** Drawn right under the selected block: its settings, on a phone. */
  inline?: ReactNode;
}

/** The page's blocks in order, one selected or refused. */
export function Canvas({ blocks, selected, refused, after, inline }: CanvasProps) {
  const t = useP1T();
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)', minWidth: 0 }}>
      {blocks.map((b) => {
        const on = b.id === selected;
        const bad = b.id === refused;
        return (
          <Fragment key={b.id}>
            <div
              aria-current={on ? 'true' : undefined}
              style={{
                display: 'grid',
                gridTemplateColumns: 'var(--icon-md) minmax(0,1fr)',
                gap: 'var(--space-2)',
                alignItems: 'start',
                padding: 'var(--space-2)',
                borderRadius: 'var(--radius-control)',
                outline:
                  on || bad
                    ? `var(--focus-ring-width) solid var(${bad ? '--error-border' : '--focus-ring'})`
                    : undefined,
                background: on ? 'var(--surface-selected)' : undefined,
              }}
            >
              <span
                title={t('p1.block.move')}
                style={{
                  color: 'var(--text-muted)',
                  paddingBlockStart: 'var(--space-1)',
                  visibility: on ? 'visible' : 'hidden',
                }}
              >
                <Icon name="menu" size="var(--icon-sm)" />
              </span>
              <BlockDrawing block={b} />
            </div>
            {on && inline}
          </Fragment>
        );
      })}
      {after}
    </div>
  );
}
