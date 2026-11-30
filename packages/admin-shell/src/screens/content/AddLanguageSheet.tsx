// The sheet for adding a language to an item: which language. Its first draft copies what is live.
import type { ContentItem } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Select } from '../../components/Select.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';

export interface AddLanguageSheetProps {
  item: Pick<ContentItem, 'locale'>;
  /** The product's languages the item isn't in yet. */
  languages: readonly string[];
  onCancel: () => void;
  onSubmit: (locale: string) => void;
}

export function AddLanguageSheet({ item, languages, onCancel, onSubmit }: AddLanguageSheetProps) {
  const t = useT();
  const f = useFormat();
  const [locale, setLocale] = useState(languages[0] ?? '');
  return (
    <Sheet
      title={t('admin.content.addLanguage.title')}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button disabled={!locale} onClick={() => onSubmit(locale)}>
            {t('admin.common.continue')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>
        {t('admin.content.addLanguage.help', { source: f.language(item.locale) })}
      </span>
      <Select
        label={t('admin.content.field.language')}
        value={locale}
        onChange={setLocale}
        options={languages.map((l) => ({ value: l, label: f.language(l) }))}
      />
    </Sheet>
  );
}
