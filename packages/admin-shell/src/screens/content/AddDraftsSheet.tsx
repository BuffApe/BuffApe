// The sheet for adding drafts to a set: the drafts that are in no set yet, switched on to add them.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { SettingRow } from '../../components/SettingRow.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Switch } from '../../components/Switch.tsx';
import { bodyText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { type Kinds, useItemName } from './labels.tsx';
import type { DraftChoice } from './types.ts';

export interface AddDraftsSheetProps {
  /** The set's title. */
  title: string;
  drafts: readonly DraftChoice[];
  kinds: Kinds;
  onCancel: () => void;
  onSubmit: (drafts: readonly DraftChoice[]) => void;
}

export function AddDraftsSheet({ title, drafts, kinds, onCancel, onSubmit }: AddDraftsSheetProps) {
  const t = useT();
  const f = useFormat();
  const itemName = useItemName(kinds);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };
  return (
    <Sheet
      title={t('admin.content.addDrafts.title', { title })}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button
            disabled={chosen.size === 0}
            onClick={() => onSubmit(drafts.filter((d) => chosen.has(d.versionId)))}
          >
            {t('admin.common.continue')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>
        {drafts.length > 0 ? t('admin.content.addDrafts.help') : t('admin.content.addDrafts.none')}
      </span>
      {drafts.length > 0 && (
        <div>
          {drafts.map((d, i) => {
            const name = itemName(d);
            const language = f.language(d.locale);
            return (
              <SettingRow
                key={d.versionId}
                first={i === 0}
                label={name}
                help={t(
                  d.editedByHand
                    ? 'admin.content.addDrafts.lineByHand'
                    : 'admin.content.addDrafts.line',
                  {
                    language,
                    version: d.versionNo,
                  },
                )}
              >
                <Switch
                  label={t('admin.content.addDrafts.choose', { item: name, language })}
                  on={chosen.has(d.versionId)}
                  onChange={(on) => toggle(d.versionId, on)}
                />
              </SettingRow>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}
