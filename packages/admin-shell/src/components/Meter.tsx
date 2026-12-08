// Meter: how much of something is used, as a bar (a share of the total, today's spend of a cap).
import type { Tone } from './tone.ts';
import { toneVars } from './tone.ts';

export interface MeterProps {
  value: number;
  max: number;
  /** What it measures, in words, for screen readers: "$0.42 of the $0.50 daily cap". */
  label: string;
  /** Neutral for a plain amount (no accent mark), brand by default, attention or error near a cap. */
  tone?: Extract<Tone, 'neutral' | 'brand' | 'attention' | 'error'>;
}

/** A bar filled to `value` of `max`; full when over. The words beside it say the numbers. */
export function Meter({ value, max, label, tone = 'brand' }: MeterProps) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a native <meter> can't take the theme's tokens in every browser
    <span
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      style={{
        display: 'block',
        width: '100%',
        height: 'var(--space-2)',
        boxSizing: 'border-box',
        borderRadius: 'var(--radius-pill)',
        background: 'var(--surface-sunken)',
        border: 'var(--border-width-hairline) solid var(--border-control)',
        overflow: 'hidden',
      }}
    >
      <span
        style={{
          display: 'block',
          height: '100%',
          width: `${share * 100}%`,
          background: toneVars(tone).solid,
        }}
      />
    </span>
  );
}
