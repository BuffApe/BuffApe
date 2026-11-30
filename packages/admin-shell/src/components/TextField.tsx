// TextField: one labeled input. Ported from BuffCore's design system.
import {
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  useId,
  useState,
} from 'react';
import { controlStyle, FieldHelp, fieldLabel } from './field.tsx';

type InputExtras = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  'autoComplete' | 'inputMode' | 'name' | 'required' | 'min' | 'max' | 'autoFocus' | 'maxLength'
>;

export interface TextFieldProps extends InputExtras {
  label?: string;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  /** `date` is the browser's day picker: `value` and `onChange` are a day, `2026-10-13`. */
  type?: 'text' | 'email' | 'password' | 'number' | 'search' | 'date';
  help?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  /** Codes and IDs: set in the mono face. */
  mono?: boolean;
  id?: string;
  style?: CSSProperties;
}

/** One labeled input. */
export function TextField({
  label,
  value = '',
  onChange,
  placeholder,
  type = 'text',
  help,
  error,
  disabled = false,
  mono = false,
  id,
  style,
  ...extras
}: TextFieldProps) {
  const [focus, setFocus] = useState(false);
  const autoId = useId();
  const fid = id ?? autoId;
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
        <label htmlFor={fid} style={fieldLabel}>
          {label}
        </label>
      )}
      <input
        id={fid}
        type={type}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={help || error ? `${fid}-h` : undefined}
        onChange={(e) => onChange?.(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        {...extras}
        style={{
          ...controlStyle(focus, Boolean(error), disabled),
          ...(mono ? { fontFamily: 'var(--font-mono)' } : {}),
        }}
      />
      <FieldHelp id={`${fid}-h`} help={help} error={error} />
    </div>
  );
}
