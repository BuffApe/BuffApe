// Switch: on or off. Ported from BuffCore's design system.
import { useContext, useId } from 'react';
import { focusRing, useInteraction } from './interaction.ts';
import { InSettingRow } from './SettingRow.tsx';

export interface SwitchProps {
  on?: boolean;
  onChange?: (on: boolean) => void;
  label: string;
  disabled?: boolean;
  /** Its change is saving: it keeps focus and shows the press, and takes no other until then. */
  busy?: boolean;
  touchTarget?: boolean;
}

/**
 * On or off, applied at once (or saved with the form it sits in). In a `SettingRow` the row shows
 * its label; anywhere else the switch shows it beside itself, so it is never a bare toggle.
 */
export function Switch(props: SwitchProps) {
  const inRow = useContext(InSettingRow);
  const id = useId();
  if (inRow) return <Toggle {...props} />;
  return (
    // Clicking the words toggles it too; the button already carries the name, so readers skip them.
    <label
      htmlFor={id}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        fontSize: 'var(--font-size-body-sm)',
        lineHeight: 'var(--line-height-body-sm)',
        color: props.disabled ? 'var(--text-muted)' : 'var(--text-strong)',
        cursor: props.disabled ? 'default' : 'pointer',
      }}
    >
      <Toggle {...props} id={id} />
      <span aria-hidden="true">{props.label}</span>
    </label>
  );
}

function Toggle({
  on = false,
  onChange,
  label,
  disabled: off = false,
  busy = false,
  touchTarget = false,
  id,
}: SwitchProps & { id?: string }) {
  const [st, h] = useInteraction();
  // Busy looks disabled but stays focusable, so a sheet's Escape and Tab keep working.
  const disabled = off || busy;
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={off}
      aria-disabled={busy || undefined}
      onClick={() => !busy && onChange?.(!on)}
      {...h}
      style={{
        flex: 'none',
        width: 'var(--space-12)',
        height: 'var(--control-sm)',
        ...(touchTarget && { minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' }),
        border: 0,
        background: 'transparent',
        padding: 0,
        cursor: disabled ? 'default' : 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        borderRadius: 'var(--radius-chip)',
        ...focusRing(st.focus),
      }}
    >
      <span
        style={{
          position: 'relative',
          width: 'var(--space-12)',
          height: 'var(--space-6)',
          boxSizing: 'border-box',
          borderRadius: 'var(--radius-pill)',
          // Disabled, it turns grey and keeps its edge and thumb at 3:1; the thumb's place says on or off.
          background: disabled
            ? 'var(--surface-pressed)'
            : on
              ? 'var(--brand-solid)'
              : 'var(--surface-sunken)',
          border: `var(--border-width-control) solid ${on && !disabled ? 'var(--brand-solid)' : 'var(--border-control)'}`,
          transition: 'background var(--duration-fast) var(--ease-standard)',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 'var(--space-0)',
            bottom: 'var(--space-0)',
            margin: 'auto',
            insetInlineStart: on ? 'calc(100% - var(--space-5) - 1px)' : '1px',
            width: 'var(--space-5)',
            height: 'var(--space-5)',
            borderRadius: 'var(--radius-pill)',
            background: on && !disabled ? 'var(--brand-on-solid)' : 'var(--border-control)',
            transition: 'inset-inline-start var(--duration-fast) var(--ease-emphasis)',
          }}
        />
      </span>
    </button>
  );
}
