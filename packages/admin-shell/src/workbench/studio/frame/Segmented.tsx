// A segmented choice: one sunken track with the picked segment raised onto the card surface. Each
// segment is a pressed or unpressed button, so a person hears which view is on.
import type { ReactNode } from 'react';
import { focusRing, useInteraction } from '../../../components/interaction.ts';

/** The track around the segments. */
export const segTrack = {
  display: 'inline-flex',
  flexWrap: 'wrap',
  gap: 'calc(var(--space-1) / 2)',
  padding: 'var(--space-1)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--surface-hover)',
} as const;

/** One segment's look; `on` raises it. */
export function segLook(on: boolean) {
  return {
    minBlockSize: 'calc(var(--control-sm) - var(--space-1))',
    paddingInline: 'var(--space-3)',
    border: 0,
    borderRadius: 'var(--radius-sm)',
    background: on ? 'var(--surface-card)' : 'transparent',
    color: on ? 'var(--text-strong)' : 'var(--text-muted)',
    boxShadow: on ? 'var(--shadow-panel)' : 'none',
    fontFamily: 'var(--font-body)',
    fontSize: 'var(--font-size-label)',
    fontWeight: 'var(--weight-medium)',
    lineHeight: 1.2,
  } as const;
}

export interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange?: (value: T) => void;
  /** Each segment a full touch target (a phone-wide studio). */
  tall?: boolean;
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  tall,
}: SegmentedProps<T>) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset
    <div role="group" aria-label={label} style={segTrack}>
      {options.map((o) => (
        <Segment
          key={o.value}
          on={o.value === value}
          tall={tall}
          disabled={!onChange}
          onClick={() => onChange?.(o.value)}
        >
          {o.label}
        </Segment>
      ))}
    </div>
  );
}

function Segment({
  on,
  tall,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  tall?: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const [st, h] = useInteraction();
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      {...h}
      style={{
        ...segLook(on),
        ...(tall ? { minBlockSize: 'var(--control-md)', minInlineSize: 'var(--control-md)' } : {}),
        ...(st.hover && !on && !disabled ? { color: 'var(--text-strong)' } : {}),
        cursor: disabled ? 'default' : 'pointer',
        ...focusRing(st.focus),
      }}
    >
      {children}
    </button>
  );
}
