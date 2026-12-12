// One level in the top bar's menu: its picture on a tinted square, its name and one plain line.
// The level in effect has the brand's edge and "On now"; the selection is the pressed row, so a
// screen reader hears the same choice the sheet's rows give.
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import type { Level } from '../types.ts';
import { MODE_ICON, MODE_TONE } from './mode-look.ts';

/** The "On now" tag's id: only one row is in effect, so one id serves. */
const NOW = 'studio-mode-now';

export function ModeRow({
  level,
  agent,
  now,
  picked,
  busy,
  onPick,
  why,
}: {
  level: Level;
  agent: string;
  /** The level in effect: the brand's edge and "On now". */
  now: boolean;
  /** The selection, in effect or not: the pressed row. */
  picked: boolean;
  /** A save is in flight: the row stays focusable but does nothing. */
  busy: boolean;
  /** Absent without the right to change the level. */
  onPick?: () => void;
  /** The line that says why the level can't be changed here, when it can't. */
  why?: string;
}) {
  const t = useT();
  const tone = MODE_TONE[level];
  const marked = now || picked;
  const line = `studio-mode-line-${level}`;
  return (
    <button
      type="button"
      aria-label={t(`studio.level.level.${level}`)}
      aria-pressed={picked}
      aria-describedby={[line, now && NOW, why].filter(Boolean).join(' ')}
      aria-disabled={busy || undefined}
      disabled={!onPick}
      onClick={() => !busy && onPick?.()}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        inlineSize: '100%',
        minBlockSize: 'var(--target)',
        boxSizing: 'border-box',
        padding: 'var(--space-2)',
        border: 0,
        // The edge sits at the start, so it flips with a right-to-left page.
        borderInlineStart: `var(--border-width-selected) solid ${marked ? 'var(--brand-solid)' : 'transparent'}`,
        borderRadius: 'var(--radius-control)',
        background: marked ? 'var(--surface-selected)' : 'transparent',
        color: 'var(--text-body)',
        font: 'inherit',
        textAlign: 'start',
        cursor: busy || !onPick ? 'default' : 'pointer',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
          inlineSize: 'calc(var(--space-8) + var(--space-1))',
          blockSize: 'calc(var(--space-8) + var(--space-1))',
          borderRadius: 'var(--radius-md)',
          background: tone.tint,
          color: tone.ink,
        }}
      >
        <Icon name={MODE_ICON[level]} size="var(--icon-md)" />
      </span>
      <span style={{ display: 'grid', gap: 'calc(var(--space-1) / 2)', minInlineSize: 0, flex: 1 }}>
        <span
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 'var(--space-2)',
            color: 'var(--text-strong)',
            fontSize: 'var(--font-size-body-sm)',
            fontWeight: 'var(--weight-medium)',
          }}
        >
          {t(`studio.frame.level.${level}`)}
          {now && (
            <span
              id={NOW}
              style={{
                fontSize: 'var(--font-size-caption)',
                color: 'var(--brand-ink)',
                background: 'var(--brand-tint)',
                borderRadius: 'var(--radius-pill)',
                paddingInline: 'var(--space-2)',
              }}
            >
              {t('studio.level.menu.now')}
            </span>
          )}
        </span>
        <span
          id={line}
          style={{
            fontSize: 'var(--font-size-caption)',
            color: 'var(--text-muted)',
            lineHeight: 1.4,
          }}
        >
          {t(`studio.level.line.${level}`, { agent })}
        </span>
      </span>
    </button>
  );
}
