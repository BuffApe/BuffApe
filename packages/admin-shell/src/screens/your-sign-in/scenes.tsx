// "Your sign-in" for prototype scenes: the page, adding a passkey, asking before removing one, and
// the operator menu with its new row. Development only: exported through
// `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import type { Mode } from '../../admin-context.ts';
import { AdminFrame, TopBar } from '../../components/AdminFrame.tsx';
import { Button } from '../../components/Button.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText } from '../../components/styles.ts';
import { useRoleLabel } from '../../hooks.ts';
import { OperatorMenuView } from '../../shell/OperatorMenuView.tsx';
import type { PasskeyState } from '../sign-in/PasskeyParts.tsx';
import { SignInView, type SignInViewProps } from '../sign-in/SignInView.tsx';
import { AddPasskeySheet } from './AddPasskeySheet.tsx';
import { useRemovePasskeyWords } from './confirms.ts';
import { YourSignInView, type YourSignInViewProps } from './YourSignInView.tsx';

export { AddPasskeyView, type AddPasskeyViewProps } from '../sign-in/AddPasskeyView.tsx';
export {
  RecoverPasskeyView,
  type RecoverPasskeyViewProps,
} from '../sign-in/RecoverPasskeyView.tsx';
export type { Passkey, PasskeyPolicy } from './types.ts';

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface YourSignInSceneProps
  extends Omit<YourSignInViewProps, 'onAdd' | 'onRemove' | 'onSetUpTwoStep' | 'overlay'> {
  /** The add sheet open, with the name typed and where the browser's prompt stands. */
  adding?: { name: string; state: PasskeyState };
  /** Asking before removing the passkey with this ID. */
  removing?: string;
}

/** Your sign-in, with the sheet that adds a passkey, or the question before removing one. */
export function YourSignInScene({ adding, removing, ...page }: YourSignInSceneProps) {
  const words = useRemovePasskeyWords();
  const asked = page.passkeys.find((p) => p.id === removing);
  let overlay = null;
  if (adding) {
    overlay = (
      <AddPasskeySheet
        name={adding.name}
        onName={noop}
        state={adding.state}
        onAdd={noop}
        onCancelWait={noop}
        onClose={noop}
      />
    );
  } else if (asked) {
    const w = words(asked, page.passkeys.length - 1, page.policy, page.product);
    overlay = (
      <ConfirmDialog
        title={w.title}
        changes={w.changes}
        {...(w.undo ? { undo: w.undo } : {})}
        ok={w.ok}
        {...(w.danger ? { danger: true } : {})}
        onOk={noop}
        onCancel={noop}
      />
    );
  }
  return (
    <YourSignInView
      {...page}
      onAdd={noop}
      onRemove={noop}
      onSetUpTwoStep={noop}
      overlay={overlay}
    />
  );
}

/** What a sign-in scene says: the words come through `t()`, as a container's do. */
const SAY = { refused: 'admin.passkey.firstRefused' } as const;

/** Sign-in with an error the container would give, in words. */
export function SignInSaying({ say, ...view }: SignInViewProps & { say: keyof typeof SAY }) {
  const t = useT();
  return <SignInView {...view} error={t(SAY[say])} />;
}

export interface YourSignInMenuSceneProps {
  product: string;
  name: string;
  email: string;
  roles: readonly string[];
  mode: Mode;
}

/** The operator menu open, with "Your sign-in" above Sign out: where the page is reached from. */
export function YourSignInMenuScene({ product, ...me }: YourSignInMenuSceneProps) {
  const t = useT();
  const roleLabel = useRoleLabel();
  return (
    <AdminFrame
      topBar={
        <TopBar product={product} env="production" railCollapsed onToggleRail={noop}>
          <OperatorMenuView
            {...me}
            roles={me.roles.map(roleLabel)}
            open
            onToggle={noop}
            onMode={noop}
            onSignOut={noop}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              <Button variant="secondary" icon="shield-check" fullWidth onClick={noop}>
                {t('admin.menu.yourSignIn')}
              </Button>
              <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
                {t('admin.menu.yourSignInHelp')}
              </p>
            </div>
          </OperatorMenuView>
        </TopBar>
      }
    >
      <Page title={t('admin.rail.status')} audit={false} />
    </AdminFrame>
  );
}
