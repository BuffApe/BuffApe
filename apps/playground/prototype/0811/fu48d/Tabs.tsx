import type { CSSProperties } from 'react';
import { useId } from 'react';
export const target: CSSProperties = {
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  boxSizing: 'border-box',
  padding: 'var(--space-2) var(--space-3)',
  fontFamily: 'var(--font-body)',
  fontSize: 'var(--font-size-label)',
  fontWeight: 'var(--weight-semibold)',
  overflowWrap: 'anywhere',
  whiteSpace: 'normal',
  lineHeight: 'var(--line-height-body-sm)',
  cursor: 'pointer',
};
export type Tab = { id: string; label: string; disabled: boolean };
/** Local proposal, based on Tabs: wrap labels, size the target and retain selection. */
export function DrawnTabs({
  label,
  tabs,
  value,
  onChange,
  reason,
  content,
  rtl,
}: {
  label: string;
  tabs: Tab[];
  value: string;
  onChange: (id: string) => void;
  reason: string;
  content: string;
  rtl: boolean;
}) {
  const id = useId();
  return (
    <>
      <div
        role="tablist"
        aria-label={label}
        aria-describedby={`${id}-reason`}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-1)',
          borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${id}-${tab.id}`}
            aria-controls={`${id}-panel`}
            aria-selected={tab.id === value}
            disabled={tab.disabled}
            tabIndex={tab.id === value ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
              if (!keys.includes(event.key)) return;
              event.preventDefault();
              const enabled = tabs.filter((t) => !t.disabled);
              const at = enabled.findIndex((t) => t.id === tab.id);
              const delta = (event.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
              const next =
                event.key === 'Home'
                  ? enabled[0]
                  : event.key === 'End'
                    ? enabled.at(-1)
                    : enabled[(at + delta + enabled.length) % enabled.length];
              if (!next) return;
              onChange(next.id);
              document.getElementById(`${id}-${next.id}`)?.focus();
            }}
            style={{
              ...target,
              border: 0,
              background: tab.disabled ? 'var(--surface-sunken)' : 'transparent',
              color: tab.disabled
                ? 'var(--text-disabled)'
                : tab.id === value
                  ? 'var(--brand-ink)'
                  : 'var(--text-muted)',
              borderBlockEnd: `var(--border-width-selected) solid ${tab.disabled ? 'var(--border-control)' : tab.id === value ? 'var(--brand-solid)' : 'transparent'}`,
              cursor: tab.disabled ? 'default' : 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <p id={`${id}-reason`} style={{ margin: 0 }}>
        {reason}
      </p>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`}>
        {content}
      </div>
    </>
  );
}
