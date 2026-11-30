// Tabs: a row of tabs; the caller shows the matching view.
import type { KeyboardEvent } from 'react';
import { useStudioLook } from './look.ts';

export interface TabsProps<T extends string> {
  tabs: readonly (readonly [T, string])[];
  value: T;
  onChange?: (value: T) => void;
  label?: string;
  disabled?: boolean;
  /** The id of the text that explains why the tabs are disabled. */
  describedBy?: string;
}

function moveTab<T extends string>(
  event: KeyboardEvent<HTMLButtonElement>,
  tabs: TabsProps<T>['tabs'],
  index: number,
  onChange: TabsProps<T>['onChange'],
) {
  if (
    event.currentTarget.disabled ||
    !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)
  )
    return;
  event.preventDefault();
  const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
  const delta = (event.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (index + delta + tabs.length) % tabs.length;
  const tab = tabs[next];
  if (!tab) return;
  onChange?.(tab[0]);
  (event.currentTarget.parentElement?.children.item(next) as HTMLElement | null)?.focus();
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  disabled = false,
  describedBy,
}: TabsProps<T>) {
  const studio = useStudioLook();
  return (
    <div
      role="tablist"
      aria-label={label}
      style={{
        display: 'flex',
        gap: 'var(--space-1)',
        flexWrap: 'wrap',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      {tabs.map(([id, l], index) => (
        <button
          key={id}
          role="tab"
          type="button"
          aria-selected={value === id}
          disabled={disabled}
          aria-disabled={disabled || undefined}
          aria-describedby={disabled ? describedBy : undefined}
          tabIndex={value === id ? 0 : -1}
          onClick={disabled ? undefined : () => onChange?.(id)}
          onKeyDown={(event) => moveTab(event, tabs, index, onChange)}
          style={{
            border: 0,
            background: disabled ? 'var(--surface-sunken)' : 'transparent',
            padding: 'var(--space-2) var(--space-3)',
            minBlockSize: 'var(--control-lg)',
            minInlineSize: 'var(--control-lg)',
            maxInlineSize: '100%',
            boxSizing: 'border-box',
            overflowWrap: 'anywhere',
            whiteSpace: 'normal',
            lineHeight: 'var(--line-height-body-sm)',
            fontFamily: 'var(--font-body)',
            fontSize: studio ? 'var(--font-size-body)' : 'var(--font-size-label)',
            fontWeight: disabled
              ? 'var(--weight-regular)'
              : studio
                ? 'var(--weight-medium)'
                : 'var(--weight-semibold)',
            color: disabled
              ? 'var(--text-muted)'
              : value === id
                ? studio
                  ? 'var(--text-strong)'
                  : 'var(--brand-ink)'
                : 'var(--text-muted)',
            borderBlockEnd: `var(--border-width-selected) solid ${disabled ? 'var(--border-control)' : value === id ? 'var(--brand-solid)' : 'transparent'}`,
            marginBlockEnd: -1,
            cursor: disabled ? 'default' : 'pointer',
          }}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
