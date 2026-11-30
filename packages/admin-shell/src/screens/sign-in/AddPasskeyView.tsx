// "Add a passkey to continue": where an operator lands after a backup code, or the first time they
// sign in when passkeys are required and they have none. Nothing else opens until they add one.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { AuthCard } from './AuthCard.tsx';
import { formStyle, submit } from './form.ts';
import { type PasskeyState, PasskeyWaiting } from './PasskeyParts.tsx';

export interface AddPasskeyViewProps {
  product: string;
  env: Environment;
  state: PasskeyState;
  /** The name the browser suggests for this device, to start from. */
  suggestedName?: string;
  /** Opens the browser's prompt to make the passkey, under this name. */
  onAdd: (name: string) => void;
  onCancel: () => void;
  onSignOut: () => void;
}

export function AddPasskeyView({
  product,
  env,
  state,
  suggestedName = '',
  onAdd,
  onCancel,
  onSignOut,
}: AddPasskeyViewProps) {
  const t = useT();
  const [name, setName] = useState(suggestedName);
  const title = t('admin.passkey.add.title');
  if (state === 'waiting') {
    return (
      <AuthCard product={product} env={env} title={title}>
        <PasskeyWaiting onCancel={onCancel} />
      </AuthCard>
    );
  }
  return (
    <AuthCard product={product} env={env} title={title}>
      <form style={formStyle} onSubmit={submit(() => onAdd(name.trim()))}>
        <span style={bodyText}>{t('admin.passkey.add.intro', { product })}</span>
        {(state === 'cancelled' || state === 'failed') && (
          <Banner tone="error">{t('admin.passkey.add.failed')}</Banner>
        )}
        <TextField
          label={t('admin.passkey.add.name')}
          help={t('admin.passkey.add.nameHelp')}
          value={name}
          onChange={setName}
          maxLength={60}
          autoFocus
        />
        <Button type="submit" icon="key-round" disabled={!name.trim()} fullWidth>
          {state === 'idle' ? t('admin.passkey.add.start') : t('admin.passkey.tryAgain')}
        </Button>
        <div>
          <Button variant="ghost" size="sm" icon="log-out" onClick={onSignOut}>
            {t('admin.common.signOut')}
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}
