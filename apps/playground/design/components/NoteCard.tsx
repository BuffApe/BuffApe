import { formatDateTime } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Text } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

export interface NoteCardProps {
  title: string;
  body: string;
  /** ISO: the day and time the note was kept, in the reader's language. */
  createdAt: string;
}

/** One kept note: its title, its words and when it was written, on the page's surface. */
export function NoteCard({ title, body, createdAt }: NoteCardProps) {
  const { locale } = useLocale();
  return (
    <View style={styles.card}>
      <View role="heading" aria-level={3}>
        <Text weight="semibold" color="text-strong">
          {title}
        </Text>
      </View>
      <Text>{body}</Text>
      <Text variant="caption" color="text-muted">
        {formatDateTime(locale, createdAt)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  card: {
    gap: theme.space['space-1'],
    padding: theme.space['space-4'],
    backgroundColor: theme.color['surface-panel'],
    borderWidth: theme.border['border-width-panel'],
    borderColor: theme.color['border-hairline'],
    borderRadius: theme.radius['radius-panel'],
    boxShadow: theme.shadow['shadow-panel'],
  },
}));
