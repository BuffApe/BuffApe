import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Banner, Button, Icon, Text, useTextDir } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ago } from './DevicesView.tsx';

/** A call the member's AI client or key asked first, waiting for them (`GET /v1/me/asks`). */
export interface AskItem {
  id: string;
  /** Who asks: the AI client's name, or the key's. */
  by: string;
  /** What it wants to do: the action's title, "Delete a note". */
  action: string;
  /** The account it acts in, by name. */
  account: string;
  /** When it asked (ISO). */
  at: string;
}

/** Answering one: which, the button in progress, and whether it failed. */
export interface Answering {
  id: string;
  busy?: 'approve' | 'decline';
  /** The answer did not go through; nothing changed. */
  failed?: boolean;
}

export interface AsksListProps {
  asks: readonly AskItem[];
  onApprove: (id: string) => void;
  onDecline: (id: string) => void;
  answering?: Answering;
  /** The time "2 minutes ago" counts from. */
  now: number;
}

/** The asks waiting for the member, above their messages: who asks, what, where, and the answer. */
export function AsksList({ asks, onApprove, onDecline, answering, now }: AsksListProps) {
  const t = useT();
  const { locale } = useLocale();
  const textDir = useTextDir();
  if (asks.length === 0) return null;
  return (
    <View style={styles.list}>
      <Text variant="label" {...textDir}>
        {t('shell.account.asks.title')}
      </Text>
      {asks.map((ask) => {
        const mine = answering?.id === ask.id ? answering : undefined;
        return (
          <View key={ask.id} style={styles.card}>
            <View style={styles.head}>
              <Icon name="shield-check" color="text-muted" />
              <View style={styles.words}>
                <Text variant="title" {...textDir}>
                  {t('shell.account.asks.asks', { by: ask.by })}
                </Text>
              </View>
            </View>
            <Text {...textDir}>{t('shell.account.asks.what', { action: ask.action })}</Text>
            <Text variant="body-sm" color="text-muted" {...textDir}>
              {t('shell.account.asks.where', {
                account: ask.account,
                when: ago(locale, ask.at, now),
              })}
            </Text>
            {mine?.failed ? <Banner tone="attention">{t('shell.account.tryAgain')}</Banner> : null}
            <View style={styles.row}>
              <Button
                size="sm"
                onPress={() => onApprove(ask.id)}
                loading={mine?.busy === 'approve'}
                disabled={Boolean(mine?.busy)}
              >
                {t('shell.account.asks.approve')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onPress={() => onDecline(ask.id)}
                loading={mine?.busy === 'decline'}
                disabled={Boolean(mine?.busy)}
              >
                {t('shell.account.asks.decline')}
              </Button>
            </View>
          </View>
        );
      })}
      <Text variant="body-sm" color="text-muted" {...textDir}>
        {t('shell.account.asks.help')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  list: { gap: theme.space['space-3'] },
  card: {
    gap: theme.space['space-2'],
    padding: theme.space['space-4'],
    borderRadius: theme.radius['radius-panel'],
    backgroundColor: theme.color['surface-sunken'],
    borderWidth: theme.border['border-width-hairline'],
    borderColor: theme.color['border-hairline'],
  },
  head: {
    flexDirection: 'row' as const,
    gap: theme.space['space-2'],
    alignItems: 'center' as const,
  },
  words: { flex: 1 },
  row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.space['space-2'] },
}));
