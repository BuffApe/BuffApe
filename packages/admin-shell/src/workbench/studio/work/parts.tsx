// What the later pages (Work, the servers, Live, Issues, Extensions) share: a name or a sentence
// that is the product's own data, the seal on what is always the person's, a stack, a step list.
import { formatDate, formatDateTime } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { eyebrow } from '../frame/railParts.tsx';

/** The line between parts of one surface. */
export const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

/** A card on the board or in a list: the card surface with a control's corners. */
export const cardSurface: CSSProperties = {
  background: 'var(--surface-card)',
  border: hairline,
  borderRadius: 'var(--radius-control)',
};

/** The product's own words (a change's name, a customer's sentence): shown as they are, in any language. */
export function D({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <span translate="no" style={style}>
      {children}
    </span>
  );
}

/** A path, a command or a version. */
export function Mono({ children }: { children: ReactNode }) {
  return (
    <span translate="no" style={monoText}>
      {children}
    </span>
  );
}

const MARK = '⁣';

/**
 * A message with the product's own words in it: the message is translated, and each piece of data
 * is put in where its placeholder stands, marked as data. `plain` values are translated words or numbers.
 */
export function useTx() {
  const t = useT();
  return (
    key: string,
    data: Record<string, string> = {},
    plain: Record<string, string | number> = {},
  ): ReactNode => {
    const marks = Object.fromEntries(Object.keys(data).map((k) => [k, `${MARK}${k}${MARK}`]));
    const parts = t(key, { ...plain, ...marks }).split(MARK);
    return (
      <span>
        {parts.map((part, i) =>
          // biome-ignore lint/suspicious/noArrayIndexKey: a message's parts never reorder
          i % 2 ? <D key={i}>{data[part]}</D> : part,
        )}
      </span>
    );
  };
}

/** A day, and a day with its time, in the reader's language. */
export function useWhen() {
  const { locale } = useLocale();
  return {
    day: (iso: string) => formatDate(locale, iso, { day: 'numeric', month: 'short' }),
    time: (iso: string) => formatDateTime(locale, iso, 'UTC'),
    /** A day written as 2026-10-26 becomes the reader's own; anything else stays as written. */
    any: (v: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(locale, v, { day: 'numeric', month: 'short' }) : v,
  };
}

/** The mark on what is always the person's to approve. */
export function Seal({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <Chip tone="brand" icon="shield-check" size="sm" style={{ whiteSpace: 'normal' }}>
      {children ?? t('studio.later.always')}
    </Chip>
  );
}

export function Stack({
  gap = 'var(--space-4)',
  children,
  style,
}: {
  gap?: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return <div style={{ display: 'grid', gap, minWidth: 0, ...style }}>{children}</div>;
}

export function Row({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        flexWrap: 'wrap',
        minWidth: 0,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** A row of buttons that answer one question. */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset
      aria-label={label}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        flexWrap: 'wrap',
        border: 0,
        margin: 0,
        padding: 0,
        minWidth: 0,
      }}
    >
      {children}
    </fieldset>
  );
}

/** A list with no bullets, its items a gap apart. */
export function List({ gap, children }: { gap: string; children: ReactNode }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap }}>{children}</ul>
  );
}

/** A small heading over a group. */
export function Eyebrow({
  children,
  as: Tag = 'h3',
  id,
}: {
  children: ReactNode;
  as?: 'h2' | 'h3';
  id?: string;
}) {
  return (
    <Tag id={id} style={{ ...eyebrow, margin: 0, padding: 0 }}>
      {children}
    </Tag>
  );
}

export const muted: CSSProperties = { ...bodyText, margin: 0, color: 'var(--text-muted)' };
export const small: CSSProperties = {
  ...captionText,
  margin: 0,
  fontWeight: 'var(--weight-regular)',
};
export const strong: CSSProperties = {
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-strong)',
};

/** A list of rows inside a panel: a lead icon, a title and a line, and what sits at the end. */
export function Rows({ children }: { children: ReactNode }) {
  return (
    <ul
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-3)' }}
    >
      {children}
    </ul>
  );
}

export function Item({
  icon,
  title,
  line,
  end,
  tone,
}: {
  icon?: IconName;
  title: ReactNode;
  line?: ReactNode;
  end?: ReactNode;
  tone?: string;
}) {
  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 'var(--space-3)',
        flexWrap: 'wrap',
        minWidth: 0,
      }}
    >
      {icon && (
        <span style={{ color: tone ?? 'var(--text-muted)', paddingBlockStart: 'var(--space-1)' }}>
          <Icon name={icon} />
        </span>
      )}
      <span style={{ display: 'grid', gap: 'var(--space-1)', flex: '1 1 14rem', minWidth: 0 }}>
        <strong style={{ ...bodyText, ...strong }}>{title}</strong>
        {line && <span style={muted}>{line}</span>}
      </span>
      {end && (
        <span style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>{end}</span>
      )}
    </li>
  );
}

/** A grid that wraps: as many columns of at least `min` as fit. */
export function Cols({
  min = '16rem',
  children,
  gap = 'var(--space-4)',
}: {
  min?: string;
  children: ReactNode;
  gap?: string;
}) {
  return (
    <div
      style={{
        display: 'grid',
        gap,
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}, 100%), 1fr))`,
      }}
    >
      {children}
    </div>
  );
}

/** The foot line under a panel's content: where a fact was read from, in small type. */
export function Foot({ icon = 'lock', children }: { icon?: IconName; children: ReactNode }) {
  return (
    <p style={{ ...small, display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
      <span style={{ paddingBlockStart: 'var(--space-1)' }}>
        <Icon name={icon} size="var(--icon-sm)" />
      </span>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </p>
  );
}
