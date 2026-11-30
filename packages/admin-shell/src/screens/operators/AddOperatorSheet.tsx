// The sheet for adding an operator by email, with roles.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { RoleSwitches } from './RoleSwitches.tsx';

export interface AddOperatorSheetProps {
  availableRoles: readonly string[];
  onCancel: () => void;
  onSubmit: (email: string, roles: string[]) => void;
}

export function AddOperatorSheet({ availableRoles, onCancel, onSubmit }: AddOperatorSheetProps) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const valid = /^\S+@\S+\.\S+$/.test(email.trim()) && roles.length > 0;
  return (
    <Sheet
      title={t('admin.operators.addTitle')}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button disabled={!valid} onClick={() => onSubmit(email.trim(), roles)}>
            {t('admin.common.continue')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>{t('admin.operators.addHelp')}</span>
      <TextField
        label={t('admin.operators.email')}
        type="email"
        value={email}
        onChange={setEmail}
        autoFocus
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
        <span style={captionText}>{t('admin.operators.rolesLabel')}</span>
        <RoleSwitches roles={availableRoles} value={roles} onChange={setRoles} />
      </div>
    </Sheet>
  );
}
