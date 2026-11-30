// The sheet for a new set: its title, its kind, and a language only for a translation set.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Select } from '../../components/Select.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { useFormat } from '../../hooks.ts';
import { type Kinds, useKindName } from './labels.tsx';

export interface NewSet {
  title: string;
  kind: string;
  /** Set for a translation set. */
  locale?: string;
}

export interface NewSetSheetProps {
  kinds: Kinds;
  /** The product's languages, for a translation set. */
  locales: readonly string[];
  onCancel: () => void;
  onSubmit: (set: NewSet) => void;
}

export function NewSetSheet({ kinds, locales, onCancel, onSubmit }: NewSetSheetProps) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState(Object.keys(kinds)[0] ?? '');
  const [locale, setLocale] = useState('');
  const valid = title.trim().length > 0 && kind !== '';
  return (
    <Sheet
      title={t('admin.content.newSet.title')}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button
            disabled={!valid}
            onClick={() => onSubmit({ title: title.trim(), kind, ...(locale ? { locale } : {}) })}
          >
            {t('admin.common.continue')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>{t('admin.content.newSet.help')}</span>
      <TextField
        label={t('admin.content.newSet.name')}
        value={title}
        onChange={setTitle}
        maxLength={120}
        autoFocus
      />
      <Select
        label={t('admin.content.field.kind')}
        value={kind}
        onChange={setKind}
        options={Object.keys(kinds).map((k) => ({ value: k, label: kindName(k) }))}
      />
      <Select
        label={t('admin.content.field.language')}
        help={t('admin.content.newSet.languageHelp')}
        value={locale}
        onChange={setLocale}
        options={[
          { value: '', label: t('admin.content.sets.anyLanguage') },
          ...locales.map((l) => ({ value: l, label: f.language(l) })),
        ]}
      />
    </Sheet>
  );
}
