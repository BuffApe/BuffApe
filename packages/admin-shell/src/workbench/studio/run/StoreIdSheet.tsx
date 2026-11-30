// The two sheets of a platform switch: turning one on asks for its store ID and says it cannot change
// after the first store release; turning one off says what stops and what stays.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText } from '../../../components/styles.ts';
import { TextField } from '../../../components/TextField.tsx';
import { type StoreIdSuggestion, validStoreId } from './store-id-suggest.ts';

export type Platform = 'ios' | 'android';

export function TurnOnSheet({
  platform,
  suggestion,
  onEnable,
  onCancel,
}: {
  platform: Platform;
  suggestion: StoreIdSuggestion;
  onEnable?: (platform: Platform, id: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [id, setId] = useState(suggestion.id);
  const name = t(`studio.start.where.${platform}`);
  const typed = id.trim();
  const bad = !suggestion.fixed && typed !== '' && !validStoreId(typed);
  return (
    <Sheet
      title={t('studio.start.where.onTitle', { platform: name })}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('studio.start.where.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!onEnable || !validStoreId(typed)}
            onClick={() => onEnable?.(platform, typed)}
          >
            {t('studio.start.where.turnOn')}
          </Button>
        </>
      }
    >
      <TextField
        label={t('studio.start.where.storeId')}
        value={id}
        onChange={setId}
        placeholder={t('studio.start.where.hint')}
        mono
        disabled={suggestion.fixed}
        error={bad ? t('studio.start.where.invalid') : undefined}
        help={t(
          suggestion.fixed
            ? 'studio.start.where.fixed'
            : suggestion.suggested
              ? 'studio.start.where.suggested'
              : 'studio.start.where.typeOne',
        )}
      />
      <Banner tone="attention">{t('studio.start.where.warning')}</Banner>
    </Sheet>
  );
}

export function TurnOffSheet({
  platform,
  onDisable,
  onCancel,
}: {
  platform: Platform;
  onDisable?: (platform: Platform) => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Sheet
      title={t('studio.start.where.offTitle', { platform: t(`studio.start.where.${platform}`) })}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('studio.start.where.cancel')}
          </Button>
          <Button variant="danger" disabled={!onDisable} onClick={() => onDisable?.(platform)}>
            {t('studio.start.where.turnOff')}
          </Button>
        </>
      }
    >
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.start.where.offLine')}</p>
    </Sheet>
  );
}
