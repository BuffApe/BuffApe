// The sheet that adds a passkey from "Your sign-in": a name, then the browser's own prompt. Controlled:
// the container keeps the name and where the prompt stands.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { type PasskeyState, PasskeyWaiting } from '../sign-in/PasskeyParts.tsx';

export interface AddPasskeySheetProps {
  name: string;
  onName: (name: string) => void;
  state: PasskeyState;
  /** Opens the browser's prompt to make the passkey. */
  onAdd: () => void;
  onCancelWait: () => void;
  onClose: () => void;
}

export function AddPasskeySheet({
  name,
  onName,
  state,
  onAdd,
  onCancelWait,
  onClose,
}: AddPasskeySheetProps) {
  const t = useT();
  const waiting = state === 'waiting';
  return (
    <Sheet
      title={t('admin.you.add.title')}
      onClose={onClose}
      footer={
        waiting ? undefined : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('admin.common.cancel')}
            </Button>
            <Button onClick={onAdd} disabled={!name.trim()}>
              {state === 'idle' ? t('admin.you.add.start') : t('admin.passkey.tryAgain')}
            </Button>
          </>
        )
      }
    >
      {waiting ? (
        <PasskeyWaiting onCancel={onCancelWait} />
      ) : (
        <>
          <span style={bodyText}>{t('admin.you.add.intro')}</span>
          {(state === 'cancelled' || state === 'failed') && (
            <Banner tone="error">{t('admin.passkey.add.failed')}</Banner>
          )}
          <TextField
            label={t('admin.passkey.add.name')}
            help={t('admin.passkey.add.nameHelp')}
            value={name}
            onChange={onName}
            maxLength={60}
            autoFocus
          />
        </>
      )}
    </Sheet>
  );
}
