// The Content screens' shared parts, moved from the approved draft P1: data marks, a record's
// status, and a block drawn as the reader will see it (history's read-only view).
import { Badge, Icon } from '@buffcore/admin-shell';
import type { RecordStatus, SavedBlock } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import {
  type ComponentType,
  type CSSProperties,
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from 'react';

export const captionText: CSSProperties = {
  fontSize: 'var(--font-size-caption)',
  lineHeight: 'var(--line-height-caption)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-muted)',
};
export const bodyText: CSSProperties = {
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 'var(--line-height-body-sm)',
  color: 'var(--text-body)',
};
export const monoText: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 'var(--font-size-caption)',
  lineHeight: 'var(--line-height-caption)',
};
export const panelSurface: CSSProperties = {
  background: 'var(--surface-panel)',
  border: 'var(--border-width-panel) solid var(--border-hairline)',
  borderRadius: 'var(--radius-panel)',
  boxShadow: 'var(--shadow-panel)',
};

/** The console's phone width (admin-shell's `PHONE_BELOW`). */
const PHONE = '(max-width: 639px)';
const query = () => globalThis.matchMedia?.(PHONE);
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => Boolean(query()?.matches));
  useEffect(() => {
    const list = query();
    if (!list) return;
    const on = () => setNarrow(list.matches);
    list.addEventListener('change', on);
    return () => list.removeEventListener('change', on);
  }, []);
  return narrow;
}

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
  unpublished: ['neutral', 'eye'],
} as const;

export function StatusBadge({ status }: { status: RecordStatus }) {
  const t = useT();
  const [tone, icon] = STATUS[status];
  return (
    <Badge tone={tone} icon={icon}>
      {t(`publish.admin.status.${status}`)}
    </Badge>
  );
}

/** The heading's look in the editor and in history. */
export const headingText: CSSProperties = {
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-title)',
  lineHeight: 'var(--line-height-title)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
};
export const paragraphText: CSSProperties = {
  ...bodyText,
  margin: 0,
  fontSize: 'var(--font-size-body)',
  whiteSpace: 'pre-wrap',
};

/** A block this release can't show (P1's refused block). */
export function MissingBlock({ name }: { name: string }) {
  const t = useT();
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
        <Data>{name}</Data> · {t('publish.admin.block.missing')}
      </span>
      <span style={{ ...bodyText, color: 'var(--error-ink)' }}>
        {t('publish.admin.block.missingNote')}
      </span>
    </div>
  );
}

/** A picture's stand-in, or the picture when its URL is known. */
export function Picture({ src, small = false }: { src?: string | undefined; small?: boolean }) {
  const frame: CSSProperties = {
    display: 'grid',
    placeItems: 'center',
    aspectRatio: small ? '4 / 3' : '16 / 7',
    borderRadius: 'var(--radius-control)',
    background: 'var(--surface-sunken)',
    border: 'var(--border-width-hairline) solid var(--border-hairline)',
    color: 'var(--text-muted)',
    overflow: 'hidden',
  };
  if (src)
    return (
      <div style={frame}>
        <img
          src={src}
          alt=""
          style={{ inlineSize: '100%', blockSize: '100%', objectFit: 'cover' }}
        />
      </div>
    );
  return (
    <div aria-hidden="true" style={frame}>
      <Icon name="layers" size={small ? 'var(--icon-md)' : 'var(--icon-lg)'} />
    </div>
  );
}

/** A block as the reader will see it, read only (history). Other blocks show their settings. */
export function BlockDrawing({ block, label }: { block: SavedBlock; label: string }) {
  const t = useT();
  const s = block.settings;
  if (block.type === 'heading')
    return (
      <h2 style={headingText}>
        <Data>{String(s.text ?? '')}</Data>
      </h2>
    );
  if (block.type === 'paragraph')
    return (
      <p style={paragraphText}>
        <Data>{String(s.text ?? '')}</Data>
      </p>
    );
  if (block.type === 'image')
    return (
      <figure style={{ margin: 0, display: 'grid', gap: 'var(--space-2)' }}>
        <Picture />
        <figcaption style={captionText}>
          {s.alt ? <Data>{String(s.alt)}</Data> : t('publish.admin.block.noAlt')}
        </figcaption>
      </figure>
    );
  return (
    <div style={{ ...panelSurface, padding: 'var(--space-3) var(--space-4)', boxShadow: 'none' }}>
      <span style={captionText}>{label}</span>
      <pre style={{ ...monoText, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        <Data>{JSON.stringify(s, null, 2)}</Data>
      </pre>
    </div>
  );
}

/**
 * A medium's picture: the screens give one that loads the file (`MediaThumb`); without it, the
 * stand-in, so the views draw anywhere (tests, scenes).
 */
export const Thumb = createContext<
  ComponentType<{ uploadId?: string | undefined; small?: boolean }>
>(({ small }) => <Picture small={small ?? false} />);
export function MediumPicture(props: { uploadId?: string | undefined; small?: boolean }) {
  const Shown = useContext(Thumb);
  return <Shown {...props} />;
}
