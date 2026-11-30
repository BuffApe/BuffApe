import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Banner, Button, Text } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

/** What the control is doing: waiting, or waiting for the title as it streams in. */
export type SuggestTitleState = 'idle' | 'thinking';

/** What isn't working, said plainly: the page always works by typing. */
export type SuggestTitleNotice = 'reconnecting' | 'ai_off';

export interface SuggestTitleProps {
  state: SuggestTitleState;
  /** The suggested title as it streams in. */
  title?: string;
  notice?: SuggestTitleNotice;
  /** Nothing typed yet: nothing to suggest a title for. */
  disabled?: boolean;
  onPress: () => void;
}

/** "Suggest a title" on Notes, as a view: the button, and the title as it streams in. */
export function SuggestTitleView({ state, title, notice, disabled, onPress }: SuggestTitleProps) {
  const t = useT();
  return (
    <View style={styles.panel}>
      {notice ? (
        <Banner tone={notice === 'reconnecting' ? 'attention' : 'info'}>
          {t(`playground.suggest.notice.${notice}`)}
        </Banner>
      ) : null}
      {title ? (
        <View style={styles.title} testID="suggest-title-text">
          <Text variant="caption" color="text-muted">
            {t('playground.suggest.suggested')}
          </Text>
          <Text weight="semibold" color="text-strong">
            {title}
          </Text>
        </View>
      ) : null}
      <View style={styles.row}>
        <Button
          variant="secondary"
          icon="sparkles"
          loading={state === 'thinking'}
          disabled={disabled}
          onPress={onPress}
          testID="suggest-title"
        >
          {t('playground.suggest.button')}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  panel: { gap: theme.space['space-3'] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  title: { gap: theme.space['space-1'] },
}));
