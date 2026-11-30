// SettingRow: a label, optional help, and the control at the end.
import { createContext, type ReactNode } from 'react';

/** True inside a row: its control's name is the row's visible label (a `Switch` adds none). */
export const InSettingRow = createContext(false);

export interface SettingRowProps {
  label: ReactNode;
  help?: ReactNode;
  children?: ReactNode;
  first?: boolean;
}

/** A label, optional help, and the control at the end. Rows stack with hairlines between them. */
export function SettingRow({ label, help, children, first = false }: SettingRowProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-4)',
        padding: 'var(--space-3) 0',
        borderBlockStart: first ? 0 : 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <span
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-1)',
        }}
      >
        <span
          style={{
            fontSize: 'var(--font-size-body-sm)',
            lineHeight: 'var(--line-height-body-sm)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-strong)',
          }}
        >
          {label}
        </span>
        {help && (
          <span
            style={{
              fontSize: 'var(--font-size-caption)',
              lineHeight: 'var(--line-height-caption)',
              color: 'var(--text-muted)',
            }}
          >
            {help}
          </span>
        )}
      </span>
      <InSettingRow.Provider value={true}>{children}</InSettingRow.Provider>
    </div>
  );
}
