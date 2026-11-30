// Metrics: a few numbers side by side, each under its label.
import { type ReactNode, useId } from 'react';
import { captionText, panelSurface } from './styles.ts';

export interface Metric {
  label: string;
  value: ReactNode;
  /** A smaller line under the value, e.g. how a total splits. */
  detail?: ReactNode;
}

export interface MetricsProps {
  /** What the numbers are, shown over them: "Totals for these filters". */
  label: string;
  items: readonly Metric[];
}

/** A few numbers side by side on one surface: totals over a list, or one record's cost and time. */
export function Metrics({ label, items }: MetricsProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      style={{
        ...panelSurface,
        padding: 'var(--space-3) var(--space-4) var(--space-4)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-3)',
      }}
    >
      <h2 id={id} style={{ ...captionText, margin: 0 }}>
        {label}
      </h2>
      <dl
        style={{
          margin: 0,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(7rem, 1fr))',
          gap: 'var(--space-4)',
        }}
      >
        {items.map((m) => (
          <div
            key={m.label}
            style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}
          >
            <dt style={captionText}>{m.label}</dt>
            <dd
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: 'var(--font-size-title)',
                lineHeight: 'var(--line-height-title)',
                fontWeight: 'var(--weight-heading)',
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--text-strong)',
                overflowWrap: 'anywhere',
              }}
            >
              {m.value}
            </dd>
            {m.detail && (
              <dd style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
                {m.detail}
              </dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}
