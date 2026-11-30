import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  Text,
  TextField,
  TopBar,
  useTheme,
} from '@buffcore/ui';
import { ActivityIndicator, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { NoteCard } from '../../../design/components/NoteCard.tsx';
import { type SuggestTitleProps, SuggestTitleView } from './SuggestTitleView.tsx';

export interface NoteItem {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface NotesViewProps {
  /** The tip of the day (published content), when there is one. */
  tip?: string;
  notes: readonly NoteItem[];
  loading: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onSave: () => void;
  saving: boolean;
  /** After saving: what happened, with the AI's title. */
  status?: string;
  error?: string;
  /** The list failed to load: this tries again. */
  onRetry?: () => void;
  /** Whether an empty list says "No notes yet"; a failed load hides it. */
  showEmpty?: boolean;
  onSettings: () => void;
  /** The in-app messages: the bell, with how many are unread. */
  onNotifications?: () => void;
  unread?: number;
  /** A member's account: consent, devices, the PIN, messages, privacy. */
  onAccount?: () => void;
  /** A profile on a shared device: no AI title, and "Not me" goes back to who's using it. */
  profile?: { onNotMe: () => void };
  /** "Suggest a title": AI's title for what was typed, streamed back. */
  suggestTitle?: SuggestTitleProps;
}

/** Notes, as a view: props in, UI out. */
export function NotesView({
  tip,
  notes,
  loading,
  draft,
  onDraft,
  onSave,
  saving,
  status,
  error,
  onRetry,
  showEmpty = true,
  onSettings,
  onNotifications,
  unread = 0,
  onAccount,
  profile,
  suggestTitle,
}: NotesViewProps) {
  const t = useT();
  const theme = useTheme();
  return (
    <AppFrame
      topBar={
        <TopBar
          width="reading"
          title={t('playground.notes.title')}
          actions={
            <>
              {profile ? (
                <Button variant="ghost" size="sm" onPress={profile.onNotMe}>
                  {t('playground.notes.notMe')}
                </Button>
              ) : null}
              {onNotifications ? <Bell unread={unread} onPress={onNotifications} /> : null}
              {onAccount ? (
                <IconButton icon="user" label={t('playground.notes.account')} onPress={onAccount} />
              ) : null}
              <IconButton
                icon="settings"
                label={t('playground.notes.settings')}
                onPress={onSettings}
              />
            </>
          }
        />
      }
      actionBar={
        <ActionBar
          {...(status ? { status, tone: 'success' as const } : {})}
          primary={
            <Button onPress={onSave} loading={saving} disabled={!draft.trim()}>
              {t('playground.notes.save')}
            </Button>
          }
        />
      }
    >
      <Page>
        {error ? (
          <Banner
            tone="error"
            action={
              onRetry ? (
                <Button variant="secondary" size="sm" onPress={onRetry}>
                  {t('playground.notes.retry')}
                </Button>
              ) : undefined
            }
          >
            {error}
          </Banner>
        ) : null}
        {tip ? (
          <Banner icon="lightbulb" title={t('playground.notes.tip')}>
            {tip}
          </Banner>
        ) : null}
        <TextField
          label={t('playground.notes.write')}
          help={t(profile ? 'playground.notes.helpProfile' : 'playground.notes.help')}
          value={draft}
          onChange={onDraft}
          multiline
          rows={4}
        />
        {suggestTitle ? <SuggestTitleView {...suggestTitle} /> : null}
        <View style={styles.list}>
          <Text variant="heading-3">{t('playground.notes.yours')}</Text>
          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator
                accessibilityLabel={t('playground.notes.loading')}
                color={theme.color['brand-solid']}
              />
              <Text color="text-muted">{t('playground.notes.loading')}</Text>
            </View>
          ) : notes.length === 0 && showEmpty ? (
            <Text color="text-muted">{t('playground.notes.empty')}</Text>
          ) : (
            notes.map((note) => (
              <NoteCard
                key={note.id}
                title={note.title}
                body={note.body}
                createdAt={note.createdAt}
              />
            ))
          )}
        </View>
      </Page>
    </AppFrame>
  );
}

/** The bell: the unread count beside it when there is one, said with it to screen readers. */
function Bell({ unread, onPress }: { unread: number; onPress: () => void }) {
  const t = useT();
  if (unread === 0) {
    return <IconButton icon="bell" label={t('playground.notes.messages')} onPress={onPress} />;
  }
  return (
    <Button variant="ghost" size="sm" icon="bell" onPress={onPress}>
      {t('playground.notes.unread', { count: unread })}
    </Button>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  list: { gap: theme.space['space-3'] },
  loading: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
  },
}));
