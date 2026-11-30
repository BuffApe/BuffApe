// SparkBars: a small run of bars under a number, its trend at a glance (one bar a day). Screen
// readers get a list of each bar and its value. For a full chart with days marked, use DayBars.
import { useId } from 'react';
import { visuallyHidden } from './field.tsx';

export interface SparkBar {
  key: string;
  value: number;
  /** The bar in words, for screen readers and the tooltip: "12 Oct: 31". */
  text: string;
}

export interface SparkBarsProps {
  /** What the bars are: "People active each day, last 30 days". */
  label: string;
  bars: readonly SparkBar[];
}

/** Bars scaled to the highest, the last one (today) in the stronger ink. */
export function SparkBars({ label, bars }: SparkBarsProps) {
  const id = useId();
  const max = Math.max(0, ...bars.map((b) => b.value));
  return (
    <figure style={{ margin: 0, minWidth: 0 }} aria-labelledby={id}>
      <figcaption id={id} style={visuallyHidden}>
        {label}
      </figcaption>
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          display: 'grid',
          gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))`,
          columnGap: 'var(--border-width-selected)',
          height: 'var(--space-8)',
          borderBlockEnd: 'var(--border-width-hairline) solid var(--border-default)',
        }}
      >
        {bars.map((b, i) => (
          <li key={b.key} style={{ display: 'flex', alignItems: 'flex-end', minWidth: 0 }}>
            <span style={visuallyHidden}>{b.text}</span>
            <span
              aria-hidden
              title={b.text}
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
    </figure>
  );
}
