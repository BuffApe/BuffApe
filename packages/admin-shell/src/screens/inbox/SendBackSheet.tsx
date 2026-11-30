// The sheet for sending a set back: the note that says what to change.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';

export interface SendBackSheetProps {
  /** Sends one item back instead of the set: its key. It regenerates with the note. */
  item?: string | undefined;
  onCancel: () => void;
  onSubmit: (note: string) => void;
}

export function SendBackSheet({ item, onCancel, onSubmit }: SendBackSheetProps) {
  const t = useT();
  const [note, setNote] = useState('');
  const valid = note.trim().length > 0;
  return (
    <Sheet
      title={
        item
          ? t('admin.generation.sendBackItem.title', { key: item })
          : t('admin.inbox.sendBack.title')
      }
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button disabled={!valid} onClick={() => onSubmit(note.trim())}>
            {t('admin.common.continue')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>
        {item ? t('admin.generation.sendBackItem.help') : t('admin.inbox.sendBack.help')}
      </span>
      <TextArea
        label={t('admin.inbox.sendBack.note')}
        value={note}
        onChange={setNote}
        maxLength={2000}
        autoFocus
      />
    </Sheet>
  );
}
