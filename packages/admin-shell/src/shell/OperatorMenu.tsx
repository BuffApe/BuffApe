// The top bar's operator menu: `OperatorMenuView` with the signed-in operator's data.
import { useT } from '@buffcore/i18n/react';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useAdmin, usePrefs } from '../admin-context.ts';
import { Button } from '../components/Button.tsx';
import { captionText } from '../components/styles.ts';
import { useRoleLabel } from '../hooks.ts';
import { usePages } from '../push/usePages.ts';
import { YOUR_SIGN_IN_PATH } from '../screens/your-sign-in/YourSignInScreen.tsx';
import { AlertsRow } from './AlertsRow.tsx';
import { OperatorMenuView } from './OperatorMenuView.tsx';
import { PagesRow } from './PagesRow.tsx';
import { useAlerts } from './useAlerts.ts';

/**
 * The operator: who is signed in, their display mode, an Owner's alerts and pages, their own
 * sign-in (passkeys and two-step sign-in), and sign out.
 */
export function OperatorMenu() {
  const t = useT();
  const navigate = useNavigate();
  const roleLabel = useRoleLabel();
  const { me, signOut } = useAdmin();
  const prefs = usePrefs();
  const pages = usePages();
  const alerts = useAlerts();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);
  return (
    <OperatorMenuView
      ref={ref}
      name={me.user.name}
      email={me.user.email}
      roles={(me.operator?.roles ?? []).map(roleLabel)}
      open={open}
      onToggle={() => setOpen(!open)}
      mode={prefs.mode}
      onMode={prefs.setMode}
      // Pages stop coming to this browser first.
      onSignOut={() => void (pages ? pages.forget() : Promise.resolve()).then(signOut)}
    >
      {alerts && <AlertsRow {...alerts} />}
      {pages && <PagesRow pages={pages} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <Button
          variant="secondary"
          icon="shield-check"
          fullWidth
          onClick={() => {
            setOpen(false);
            void navigate({ to: YOUR_SIGN_IN_PATH } as never);
          }}
        >
          {t('admin.menu.yourSignIn')}
        </Button>
        <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
          {t('admin.menu.yourSignInHelp')}
        </p>
      </div>
    </OperatorMenuView>
  );
}
