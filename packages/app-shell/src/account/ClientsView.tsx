import { formatList } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Banner, Button, SettingRow, Text, useTextDir } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ago } from './DevicesView.tsx';
import { AccountFrame, type Asking, AskSheet, useDate } from './parts.tsx';

/** An AI client the member allowed to act for them (the user door's OAuth grants). */
export interface AiClient {
  id: string;
  /** "Claude". */
  name: string;
  /** The accounts it acts in, by name. */
  accounts: readonly string[];
  /** When the member allowed it (ISO). */
  connectedAt: string;
  /** When it last did something as the member (ISO); null when it has not yet. */
  lastActedAt: string | null;
}

export interface ClientsViewProps {
  /** The account these screens are about, by name. */
  accountName: string;
  clients: readonly AiClient[];
  /** Ask before disconnecting this one. */
  onRevoke: (id: string) => void;
  /** Present while asking "Disconnect …?" (the grant is revoked on yes). */
  revoking?: Asking & { id: string };
  /** Open the member's API keys (ApiKeysView). */
  onKeys: () => void;
  onBack: () => void;
  /** The time "last acted 2 hours ago" counts from; now by default. */
  now?: number;
}

/** The AI clients a member allowed: what each can do, when it last acted, and disconnect. */
export function ClientsView(props: ClientsViewProps) {
  const { accountName, clients, onRevoke, revoking, onKeys, onBack, now = Date.now() } = props;
  const t = useT();
  const { locale } = useLocale();
  const date = useDate();
  const textDir = useTextDir();
  const asked = clients.find((c) => c.id === revoking?.id);
  return (
    <AccountFrame title={t('shell.account.clients.title')} onBack={onBack}>
      <Text {...textDir}>{t('shell.account.clients.intro', { account: accountName })}</Text>
      {clients.length === 0 ? (
        <Banner tone="info" icon="sparkles">
          {t('shell.account.clients.empty')}
        </Banner>
      ) : (
        <View style={styles.list}>
          {clients.map((c) => (
            <View key={c.id} style={styles.card}>
              <Text variant="title" {...textDir}>
                {c.name}
              </Text>
              <Text variant="body-sm" {...textDir}>
                {t('shell.account.clients.can', { accounts: formatList(locale, c.accounts) })}
              </Text>
              <Text variant="body-sm" color="text-muted" {...textDir}>
                {[
                  t('shell.account.clients.connected', { date: date(c.connectedAt) }),
                  c.lastActedAt
                    ? t('shell.account.clients.lastActed', {
                        when: ago(locale, c.lastActedAt, now),
                      })
                    : t('shell.account.clients.neverActed'),
                ].join(' · ')}
              </Text>
              <View style={styles.action}>
                <Button size="sm" variant="secondary" onPress={() => onRevoke(c.id)}>
                  {t('shell.account.clients.revoke')}
                </Button>
              </View>
            </View>
          ))}
        </View>
      )}
      <SettingRow
        first
        icon="settings"
        label={t('shell.account.clients.keys')}
        help={t('shell.account.clients.keysHelp')}
        onPress={onKeys}
      />
      {revoking && asked ? (
        <AskSheet
          title={t('shell.account.clients.ask', { name: asked.name })}
          confirm={t('shell.account.clients.confirm')}
          asking={revoking}
        >
          <Text {...textDir}>{t('shell.account.clients.askStops', { name: asked.name })}</Text>
          <Text {...textDir}>{t('shell.account.clients.askKept')}</Text>
          <Text color="text-muted" {...textDir}>
            {t('shell.account.clients.askAgain')}
          </Text>
        </AskSheet>
      ) : null}
    </AccountFrame>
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
  action: { alignItems: 'flex-start' as const, paddingTop: theme.space['space-1'] },
}));
