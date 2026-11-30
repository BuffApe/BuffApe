// The sheet for a new test profile: just a made-up name.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';

export interface NewTestProfileSheetProps {
  onCancel: () => void;
  onSubmit: (name: string) => void;
}

export function NewTestProfileSheet({ onCancel, onSubmit }: NewTestProfileSheetProps) {
  const t = useT();
  const [name, setName] = useState('');
  const valid = name.trim().length > 0;
  return (
    <Sheet
      title={t('admin.people.newTest.title')}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button disabled={!valid} onClick={() => onSubmit(name.trim())}>
            {t('admin.common.continue')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>{t('admin.people.newTest.help')}</span>
      <TextField
        label={t('admin.people.newTest.name')}
        value={name}
        onChange={setName}
        maxLength={60}
        autoFocus
      />
    </Sheet>
  );
}
