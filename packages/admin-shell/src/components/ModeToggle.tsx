// ModeToggle: the console's light and dark as one control, so a person can flip the look without
// opening the operator menu. Contrast and "same as this device" stay in that menu.
import { useT } from '@buffcore/i18n/react';
import { useContext } from 'react';
import { type Mode, PrefsContext } from '../admin-context.ts';
import { usePageDarkMode } from '../appearance.ts';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { focusRing, useInteraction } from './interaction.ts';

function Segment({
  icon,
  label,
  on,
  onClick,
}: {
  icon: IconName;
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  const [st, h] = useInteraction();
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      {...h}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 'calc(var(--control-sm) - var(--space-1))',
        height: '100%',
        padding: 0,
        border: 0,
        borderRadius: 'calc(var(--radius-control) - 2px)',
        background: on
          ? 'var(--brand-tint)'
          : st.pressed
            ? 'var(--surface-pressed)'
            : st.hover
              ? 'var(--surface-hover)'
              : 'transparent',
        color: on ? 'var(--brand-ink)' : 'var(--text-muted)',
        cursor: 'pointer',
        transition: 'background var(--duration-fast) var(--ease-standard)',
        ...focusRing(st.focus),
      }}
    >
      <Icon name={icon} size="var(--icon-sm)" />
    </button>
  );
}

export interface ModeToggleProps {
  mode: Mode;
  onChange: (mode: Mode) => void;
}

/** Light or dark, one tap; the active one is gold. A device or contrast mode shows the side it reads as. */
export function ModeToggle({ mode, onChange }: ModeToggleProps) {
  const t = useT();
  const pageIsDark = usePageDarkMode();
  const dark = mode === 'dark' || (mode === 'system' && pageIsDark);
  return (
    <fieldset
      aria-label={t('admin.mode.label')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'calc(var(--space-1) / 2)',
        height: 'var(--control-sm)',
        padding: 'calc(var(--space-1) / 2)',
        margin: 0,
        minWidth: 0,
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-control)',
        background: 'var(--surface-sunken)',
        flex: 'none',
      }}
    >
      <Segment
        icon="sun"
        label={t('admin.mode.light')}
        on={!dark}
        onClick={() => onChange('light')}
      />
      <Segment
        icon="moon"
        label={t('admin.mode.dark')}
        on={dark}
        onClick={() => onChange('dark')}
      />
    </fieldset>
  );
}

/**
 * The same toggle wherever the console's settings are in reach (the sign-in card); it changes
 * nothing outside the console, such as a view shown on its own in a test.
 */
export function AppearanceControl() {
  const prefs = useContext(PrefsContext);
  return prefs ? <ModeToggle mode={prefs.mode} onChange={prefs.setMode} /> : null;
}
