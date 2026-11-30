// DayBars: one bar per day, on a panel. Screen readers get a list of each day and its value.
import { useId } from 'react';
import { visuallyHidden } from './field.tsx';
import { captionText, panelSurface } from './styles.ts';

export interface DayBar {
  key: string;
  value: number;
  /** The day, short ("12 Oct"); shown under the bar when `tick` is set. */
  day: string;
  /** The value in words ("$1.24"). */
  text: string;
  /** Show the day under this bar. */
  tick?: boolean;
}

export interface DayBarsProps {
  /** What the bars are, shown over them: "Spend by day, last 30 days". */
  label: string;
  bars: readonly DayBar[];
  /** The highest value in words, beside the top of the scale. */
  maxText: string;
}

/** Bars by day, scaled to the highest. The last bar is today's. */
export function DayBars({ label, bars, maxText }: DayBarsProps) {
  const id = useId();
  const max = Math.max(0, ...bars.map((b) => b.value));
  const columns = `repeat(${bars.length}, minmax(0, 1fr))`;
  // Each ticked day's label ends under its bar, spanning back to the previous tick.
  const at = bars.flatMap((b, i) => (b.tick ? [{ b, to: i + 2 }] : []));
  const ticks = at.map((t, i) => ({ ...t, from: at[i - 1]?.to ?? 1 }));
  return (
    <section
      aria-labelledby={id}
      style={{
        ...panelSurface,
        padding: 'var(--space-3) var(--space-4) var(--space-4)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
      }}
    >
      <h2 id={id} style={{ ...captionText, margin: 0 }}>
        {label}
      </h2>
      <span aria-hidden style={captionText}>
        {maxText}
      </span>
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          display: 'grid',
          gridTemplateColumns: columns,
          columnGap: 'var(--space-1)',
          height: 'calc(var(--space-20) + var(--space-8))',
          borderBlockStart: 'var(--border-width-hairline) dashed var(--border-default)',
          borderBlockEnd: 'var(--border-width-hairline) solid var(--border-default)',
        }}
      >
        {bars.map((b, i) => (
          <li key={b.key} style={{ display: 'flex', alignItems: 'flex-end', minWidth: 0 }}>
            <span style={visuallyHidden}>{`${b.day}: ${b.text}`}</span>
            <span
              aria-hidden
              title={`${b.day}: ${b.text}`}
              style={{
                width: '100%',
                height: max > 0 ? `${(b.value / max) * 100}%` : 0,
                minHeight: b.value > 0 ? 'var(--border-width-selected)' : 0,
                background: i === bars.length - 1 ? 'var(--brand-ink)' : 'var(--brand-solid)',
                borderStartStartRadius: 'var(--radius-xs)',
                borderStartEndRadius: 'var(--radius-xs)',
              }}
            />
          </li>
        ))}
      </ul>
      {/* The ticked days, each label ending under its bar. */}
      <div
        aria-hidden
        style={{ display: 'grid', gridTemplateColumns: columns, columnGap: 'var(--space-1)' }}
      >
        {ticks.map(({ b, from, to }) => (
          <span
            key={b.key}
            style={{
              ...captionText,
              fontWeight: 'var(--weight-regular)',
              gridColumn: `${from} / ${to}`,
              textAlign: 'end',
              minWidth: 0,
              overflowWrap: 'anywhere',
            }}
          >
            {b.day}
          </span>
        ))}
      </div>
    </section>
  );
}
