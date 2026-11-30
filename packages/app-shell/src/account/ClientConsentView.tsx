import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  ActionBar,
  Banner,
  Button,
  Icon,
  type IconName,
  OptionList,
  Text,
  useTextDir,
} from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AccountFrame } from './parts.tsx';

export interface ClientConsentViewProps {
  /** The registered client asking; null when the link names no client that may ask. */
  client: { name: string; redirectHost: string } | null;
  /** Who is signed in. */
  person: { name: string; email: string };
  /** The accounts the member belongs to; the client acts in the chosen one. */
  accounts: readonly { id: string; name: string }[];
  accountId: string;
  /** Pick the account, when there is more than one. */
  onAccount: (id: string) => void;
  onAllow: () => void;
  onDeny: () => void;
  busy?: 'allow' | 'deny';
  /** The answer did not go through; nothing changed. */
  failed?: boolean;
}

const LINES = [
  ['sees', 'eye'],
  ['acts', 'user'],
  ['never', 'lock'],
  ['human', 'shield-check'],
] as const satisfies readonly (readonly [string, IconName])[];

/**
 * The page an AI client sends a member to (`/oauth/consent`): who is asking, what it will be able
 * to do in plain words, the account it acts in, and Allow or Deny.
 */
export function ClientConsentView(props: ClientConsentViewProps) {
  const { client, person, accounts, accountId, onAccount, onAllow, onDeny } = props;
  const { busy, failed = false } = props;
  const t = useT();
  const textDir = useTextDir();
  if (!client) {
    return (
      <AccountFrame
        title={t('shell.account.aiConsent.title')}
        onBack={onDeny}
        actionBar={
          <ActionBar
            primary={
              <Button variant="secondary" icon="arrow-left" onPress={onDeny}>
                {t('shell.account.aiConsent.back')}
              </Button>
            }
          />
        }
      >
        <Text variant="heading-3" {...textDir}>
          {t('shell.account.aiConsent.brokenTitle')}
        </Text>
        <Text {...textDir}>{t('shell.account.aiConsent.brokenBody')}</Text>
      </AccountFrame>
    );
  }
  const account = accounts.find((a) => a.id === accountId)?.name ?? '';
  const values = { client: client.name, account };
  return (
    <AccountFrame
      title={t('shell.account.aiConsent.title')}
      onBack={onDeny}
      actionBar={
        <ActionBar
          secondary={
            <Button
              variant="secondary"
              onPress={onDeny}
              loading={busy === 'deny'}
              disabled={!!busy}
            >
              {t('shell.account.aiConsent.deny')}
            </Button>
          }
          primary={
            <Button onPress={onAllow} loading={busy === 'allow'} disabled={!!busy}>
              {t('shell.account.aiConsent.allow')}
            </Button>
          }
        />
      }
    >
      <Text variant="heading-3" {...textDir}>
        {t('shell.account.aiConsent.heading', values)}
      </Text>
      <Text weight="semibold" {...textDir}>
        {t('shell.account.aiConsent.from', { client: client.name, host: client.redirectHost })}
      </Text>
      <Text variant="body-sm" color="text-muted" {...textDir}>
        {t('shell.account.aiConsent.as', person)}
      </Text>
      {failed ? <Banner tone="attention">{t('shell.account.tryAgain')}</Banner> : null}
      {accounts.length > 1 ? (
        <View style={styles.block}>
          <Text variant="label" {...textDir}>
            {t('shell.account.aiConsent.account')}
          </Text>
          <OptionList
            label={t('shell.account.aiConsent.accountPick')}
            options={accounts.map((a) => ({ id: a.id, label: a.name }))}
            selected={accountId}
            onSelect={onAccount}
          />
        </View>
      ) : null}
      <View style={styles.block}>
        <Text variant="label" {...textDir}>
          {t('shell.account.aiConsent.will', values)}
        </Text>
        {LINES.map(([key, icon]) => (
          <View key={key} style={styles.line}>
            <Icon name={icon} color="text-muted" />
            <View style={styles.words}>
              <Text {...textDir}>{t(`shell.account.aiConsent.${key}`, values)}</Text>
            </View>
          </View>
        ))}
      </View>
      <Text variant="body-sm" color="text-muted" {...textDir}>
        {t('shell.account.aiConsent.lasts')}
      </Text>
    </AccountFrame>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  block: { gap: theme.space['space-3'] },
  line: {
    flexDirection: 'row' as const,
    gap: theme.space['space-3'],
    alignItems: 'flex-start' as const,
  },
  words: { flex: 1 },
}));
