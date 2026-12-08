// The top bar's operator menu as a view: the button, and when open, who is signed in, their display
// mode, the Owner's rows (alerts, pages) and sign out. `OperatorMenu` gives it its data.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode, Ref } from 'react';
import type { Mode } from '../admin-context.ts';
import { Button } from '../components/Button.tsx';
import { Chip } from '../components/Chip.tsx';
import {
  chosenLanguage,
  type LanguageChoice,
  languageOptions,
} from '../components/language-options.ts';
import { Select } from '../components/Select.tsx';
import { bodyText, captionText, panelSurface } from '../components/styles.ts';

const MODES: readonly Mode[] = ['system', 'light', 'dark', 'contrast'];

export interface OperatorMenuViewProps {
  name: string;
  email: string;
  /** The operator's roles, in the reader's language. */
  roles: readonly string[];
  open: boolean;
  onToggle: () => void;
  mode: Mode;
  onMode: (mode: Mode) => void;
  /** The language select, under Display; left out when not given. */
  language?: LanguageChoice;
  /** The Owner's rows: alerts and pages on this device. */
  children?: ReactNode;
  onSignOut: () => void;
  ref?: Ref<HTMLDivElement>;
}

export function OperatorMenuView(props: OperatorMenuViewProps) {
  const { name, email, roles, open, onToggle, mode, onMode, language, children, onSignOut, ref } =
    props;
  const t = useT();
  return (
    <div ref={ref}>
      <Button
        variant="ghost"
        size="sm"
        icon="user"
        iconEnd="chevron-down"
        aria-expanded={open}
        onClick={onToggle}
      >
        {name || email}
      </Button>
      {open && (
        <section
          aria-label={t('admin.menu.label')}
          style={{
            ...panelSurface,
            boxShadow: 'var(--shadow-overlay)',
            background: 'var(--surface-overlay)',
            position: 'absolute',
            insetInlineEnd: 'var(--space-3)',
            maxWidth: 'calc(100% - 2 * var(--space-3))',
            top: 'calc(100% + var(--space-1))',
            zIndex: 40,
            width: 'calc(var(--width-rail) * 1.3)',
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-3)',
          }}
        >
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0 }}
          >
            <strong style={{ ...bodyText, color: 'var(--text-strong)' }}>{name}</strong>
            <span
              style={{
                ...captionText,
                fontWeight: 'var(--weight-regular)',
                overflowWrap: 'anywhere',
              }}
            >
              {email}
            </span>
            <span style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
              {roles.map((r) => (
                <Chip key={r} size="sm" tone="brand">
                  {r}
                </Chip>
              ))}
            </span>
          </div>
          <Select
            label={t('admin.menu.display')}
            size="sm"
            value={mode}
            onChange={(m) => onMode(m as Mode)}
            options={MODES.map((m) => ({ value: m, label: t(`admin.mode.${m}`) }))}
          />
          {language && (
            <Select
              label={t('admin.menu.language')}
              size="sm"
              value={chosenLanguage(language.value)}
              onChange={language.onChange}
              options={languageOptions()}
            />
          )}
          {children}
          <Button variant="secondary" icon="log-out" fullWidth onClick={onSignOut}>
            {t('admin.common.signOut')}
          </Button>
        </section>
      )}
    </div>
  );
}
