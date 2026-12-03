// TextArea: a labeled box for a few lines of text (a note). Same look as TextField.
import {
  type CSSProperties,
  type ReactNode,
  type TextareaHTMLAttributes,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { controlStyle, FieldHelp, fieldLabel, visuallyHidden } from './field.tsx';

type TextareaExtras = Pick<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'autoFocus' | 'dir' | 'maxLength' | 'name' | 'required' | 'rows' | 'spellCheck'
>;

export interface TextAreaProps extends TextareaExtras {
  label: string;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  help?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  /** Code, such as JSON: set in the mono face. */
  mono?: boolean;
  /** Grow with the text, up to a third of the containing panel, then scroll. */
  autoGrow?: boolean;
  /** Keep the label for screen readers only (a mark's note, under its own heading). */
  labelHidden?: boolean;
  id?: string;
  style?: CSSProperties;
}

function useGrowingArea(value: string, enabled: boolean) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const grow = () => {
      el.style.blockSize = '';
      el.style.overflowY = '';
      if (!value) return;
      const panel = el.closest('aside') ?? el.parentElement?.parentElement;
      const limit = Math.max(el.offsetHeight, (panel?.clientHeight || window.innerHeight) / 3);
      if (el.scrollHeight <= el.clientHeight) return;
      const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
      el.style.blockSize = `${Math.min(height, limit)}px`;
      el.style.overflowY = height > limit ? 'auto' : 'hidden';
    };
    grow();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(grow);
    if (el.parentElement) observer.observe(el.parentElement);
    return () => observer.disconnect();
  }, [value, enabled]);
  return ref;
}

function AreaInput({
  value = '',
  onChange,
  placeholder,
  help,
  error,
  disabled = false,
  mono = false,
  autoGrow = false,
  id,
  rows = 4,
  ...extras
}: Omit<TextAreaProps, 'label' | 'style'>) {
  const [focus, setFocus] = useState(false);
  const ref = useGrowingArea(value, autoGrow);
  return (
    <textarea
      ref={ref}
      id={id}
      value={value}
      rows={rows}
      disabled={disabled}
      placeholder={placeholder}
      aria-invalid={error ? true : undefined}
      aria-describedby={help || error ? `${id}-h` : undefined}
      onChange={(e) => onChange?.(e.target.value)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      {...extras}
      style={{
        ...controlStyle(focus, Boolean(error), disabled),
        ...(mono ? { fontFamily: 'var(--font-mono)' } : {}),
        resize: 'vertical',
      }}
    />
  );
}

/** A labeled box for a few lines of text. Grows by hand unless autoGrow is enabled. */
export function TextArea({
  label,
  help,
  error,
  id,
  style,
  labelHidden = false,
  ...props
}: TextAreaProps) {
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
      <label htmlFor={fid} style={labelHidden ? visuallyHidden : fieldLabel}>
        {label}
      </label>
      <AreaInput {...props} id={fid} help={help} error={error} />
      <FieldHelp id={`${fid}-h`} help={help} error={error} />
    </div>
  );
}
