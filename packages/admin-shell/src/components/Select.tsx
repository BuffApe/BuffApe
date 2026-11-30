// Select: pick one from a list. Ported from BuffCore's design system.
import { type CSSProperties, type ReactNode, useId, useState } from 'react';
import { controlStyle, FieldHelp, fieldLabel, visuallyHidden } from './field.tsx';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label?: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  help?: ReactNode;
  disabled?: boolean;
  /** `sm` for dense filters and the top bar. */
  size?: 'sm' | 'md';
  /** Keep the label for screen readers only (the top bar). */
  labelHidden?: boolean;
  style?: CSSProperties;
}

/** Pick one from a list, with the platform's own menu. Added to the system for filters. */
export function Select({
  label,
  value,
  options,
  onChange,
  help,
  disabled = false,
  size = 'md',
  labelHidden = false,
  style,
}: SelectProps) {
  const [focus, setFocus] = useState(false);
  const fid = useId();
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        minWidth: 0,
        ...style,
      }}
    >
      {label && (
        <label htmlFor={fid} style={labelHidden ? visuallyHidden : fieldLabel}>
          {label}
        </label>
      )}
      <select
        id={fid}
        value={value}
        disabled={disabled}
        aria-describedby={help ? `${fid}-h` : undefined}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={{
          ...controlStyle(focus, false, disabled),
          minHeight: size === 'sm' ? 'var(--control-sm)' : 'var(--control-md)',
          paddingBlock: 0,
          cursor: disabled ? 'default' : 'pointer',
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldHelp id={`${fid}-h`} help={help} />
    </div>
  );
}
