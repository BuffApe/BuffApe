import { useT } from '@buffcore/i18n/react';
import {
  AppFrame,
  BigChoice,
  Button,
  IconButton,
  Page,
  Sheet,
  Text,
  TopBar,
  useTextDir,
} from '@buffcore/ui';

export interface GateChoicesViewProps {
  /** Sign in as a member: the device leaves profile mode. */
  onSignIn: () => void;
  /** Ask before removing this device. */
  onRemove: () => void;
  /** Back to the picker. */
  onBack: () => void;
  /** Present while asking "Remove this device?" (`POST /v1/device/leave` on yes). */
  confirm?: { onConfirm: () => void; onCancel: () => void; busy?: boolean };
}

/**
 * The gate opened on a paired device. Opening it never creates a member session, so the choices
 * are to sign in, or to remove the device.
 */
export function GateChoicesView({ onSignIn, onRemove, onBack, confirm }: GateChoicesViewProps) {
  const t = useT();
  const textDir = useTextDir();
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t('shell.devices.choices.title')}
          leading={
            <IconButton
              icon="arrow-left"
              label={t('shell.devices.choices.back')}
              onPress={onBack}
            />
          }
        />
      }
    >
      <Page width="narrow" align="center">
        <Text {...textDir}>{t('shell.devices.choices.intro')}</Text>
        <BigChoice
          icon="user"
          title={t('shell.devices.choices.signIn')}
          sub={t('shell.devices.choices.signInSub')}
          onPress={onSignIn}
          testID="choices-sign-in"
        />
        <BigChoice
          icon="trash-2"
          title={t('shell.devices.choices.remove')}
          sub={t('shell.devices.choices.removeSub')}
          onPress={onRemove}
          testID="choices-remove"
        />
      </Page>
      {confirm ? (
        <Sheet
          title={t('shell.devices.remove.title')}
          onClose={confirm.onCancel}
          closeLabel={t('shell.devices.remove.cancel')}
          closeButton={false}
          width={400}
          footer={
            <>
              <Button variant="ghost" onPress={confirm.onCancel} disabled={confirm.busy ?? false}>
                {t('shell.devices.remove.cancel')}
              </Button>
              <Button onPress={confirm.onConfirm} loading={confirm.busy ?? false}>
                {t('shell.devices.remove.confirm')}
              </Button>
            </>
          }
        >
          <Text {...textDir}>{t('shell.devices.remove.body')}</Text>
        </Sheet>
      ) : null}
    </AppFrame>
  );
}
