// Choice: one of a few options, each with a line saying what it does. Radio buttons drawn as cards.
import { type ReactNode, useId } from 'react';
import { fieldLabel } from './field.tsx';
import { focusRing, useInteraction } from './interaction.ts';
import { bodyText } from './styles.ts';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  /** What choosing it does, in a line. */
  help?: ReactNode;
}

export interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly ChoiceOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

function Option<T extends string>({
  option,
  name,
  checked,
  disabled,
  onChange,
}: {
  option: ChoiceOption<T>;
  name: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const [st, h] = useInteraction();
  const { onFocus, onBlur, ...pointer } = h;
  return (
    <label
      {...pointer}
      style={{
        flex: '1 1 12rem',
        minWidth: 0,
        display: 'flex',
        gap: 'var(--space-2)',
        alignItems: 'flex-start',
        padding: 'var(--space-3)',
        borderRadius: 'var(--radius-md)',
        border: `${checked ? 'var(--border-width-selected)' : 'var(--border-width-control)'} solid ${checked ? 'var(--brand-solid)' : 'var(--border-control)'}`,
        background: checked
          ? 'var(--brand-tint)'
          : st.hover
            ? 'var(--surface-hover)'
            : 'transparent',
        cursor: disabled ? 'default' : 'pointer',
        ...focusRing(st.focus),
      }}
    >
      <input
        type="radio"
        name={name}
        value={option.value}
        checked={checked}
        disabled={disabled}
        onChange={() => onChange(option.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        style={{ margin: 'var(--space-1) 0 0', accentColor: 'var(--brand-solid)', outline: 'none' }}
      />
      <span
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}
      >
        <span style={{ ...fieldLabel, color: 'var(--text-strong)' }}>{option.label}</span>
        {option.help && (
          <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{option.help}</span>
        )}
      </span>
    </label>
  );
}

/** One of a few options side by side, each saying what it does. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
      <legend style={{ ...fieldLabel, padding: 0, marginBlockEnd: 'var(--space-2)' }}>
        {label}
      </legend>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        {options.map((o) => (
          <Option
            key={o.value}
            option={o}
            name={name}
            checked={o.value === value}
            disabled={disabled}
            onChange={onChange}
          />
        ))}
      </div>
    </fieldset>
  );
}
