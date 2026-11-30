// The design system's NoteCard, in every state it has: a short note, and a note whose title and
// words are far longer than the page is wide. Its words are the app's (`playground.design.*`).
import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { AppFrame, Page, Text, TopBar } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { NoteCard } from './NoteCard.tsx';

export function NoteCardShowcase() {
  const t = useT();
  const short = {
    title: t('playground.design.noteCard.example.shortTitle'),
    body: t('playground.design.noteCard.example.shortBody'),
    createdAt: '2026-10-25T17:42:00.000Z',
  };
  const long = {
    title: t('playground.design.noteCard.example.longTitle'),
    body: t('playground.design.noteCard.example.longBody'),
    createdAt: '2026-10-18T07:05:00.000Z',
  };
  return (
    <AppFrame topBar={<TopBar title={t('playground.design.noteCard.title')} />}>
      <Page>
        <View style={styles.state}>
          <Text variant="heading-3">{t('playground.design.noteCard.normal')}</Text>
          <NoteCard {...short} />
        </View>
        <View style={styles.state}>
          <Text variant="heading-3">{t('playground.design.noteCard.long')}</Text>
          <NoteCard {...long} />
        </View>
      </Page>
    </AppFrame>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  state: { gap: theme.space['space-1'] },
}));
