import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Button, Text } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

/** Replay stays inside the app. Taking over preserves the current sample state. */
export function EmbeddedPlayer({
  caption,
  step,
  total,
  onNext,
  onTakeOver,
}: {
  caption: string;
  step: number;
  total: number;
  onNext: () => void;
  onTakeOver: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <View style={styles.footer} testID="prototype-player">
      <Text variant="caption">
        {t('shell.prototype.step', {
          step: formatNumber(locale, step + 1),
          total: formatNumber(locale, total),
        })}
      </Text>
      <Text variant="body-sm">{t(caption)}</Text>
      <View style={styles.row}>
        <Button disabled={step >= total - 1} onPress={onNext}>
          {t('shell.prototype.next')}
        </Button>
        <Button variant="secondary" onPress={onTakeOver}>
          {t('shell.prototype.try')}
        </Button>
      </View>
    </View>
  );
}
const styles = StyleSheet.create((theme: NativeTheme) => ({
  footer: {
    padding: theme.space['space-3'],
    gap: theme.space['space-2'],
    backgroundColor: theme.color['surface-panel'],
    borderTopWidth: theme.border['border-width-hairline'],
    borderTopColor: theme.color['border-control'],
  },
  row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.space['space-2'] },
}));
