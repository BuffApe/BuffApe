import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { AppFrame, IconButton, Page, SettingRow, Text, TopBar } from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

/** Where the account menu leads: BuffCore's account screens, mounted under `/account`. */
export type AccountPlace =
  | 'consents'
  | 'set-up-device'
  | 'devices'
  | 'pin'
  | 'notifications'
  | 'notification-settings'
  | 'privacy';

export interface AccountViewProps {
  /** The account's profiles: each opens its consent, or the consents given once it has one. */
  profiles: readonly { id: string; displayName: string; consented?: boolean }[];
  unread: number;
  onConsent: (profileId: string) => void;
  onOpen: (place: AccountPlace) => void;
  onBack: () => void;
}

/** A member's account, as a view: profiles and their consent, devices, messages, the data. */
export function AccountView({ profiles, unread, onConsent, onOpen, onBack }: AccountViewProps) {
  const t = useT();
  const row = (
    place: AccountPlace,
    label: string,
    icon: Parameters<typeof SettingRow>[0]['icon'],
    first = false,
  ) => (
    <SettingRow key={place} label={label} icon={icon} first={first} onPress={() => onOpen(place)} />
  );
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t('playground.account.title')}
          leading={
            <IconButton icon="arrow-left" label={t('playground.account.back')} onPress={onBack} />
          }
        />
      }
    >
      <Page width="narrow">
        <View style={styles.section}>
          <Text variant="heading-3">{t('playground.account.profiles')}</Text>
          {profiles.length === 0 ? (
            <Text color="text-muted">{t('playground.account.noProfiles')}</Text>
          ) : (
            profiles.map((p, i) => (
              <SettingRow
                key={p.id}
                label={p.displayName}
                help={t(
                  p.consented ? 'playground.account.consentGiven' : 'playground.account.consentFor',
                )}
                icon={p.consented ? 'shield-check' : 'user'}
                first={i === 0}
                onPress={() => (p.consented ? onOpen('consents') : onConsent(p.id))}
              />
            ))
          )}
        </View>
        <View style={styles.section}>
          <Text variant="heading-3">{t('playground.account.family')}</Text>
          {row('consents', t('playground.account.consents'), 'shield-check', true)}
          {row('set-up-device', t('playground.account.setUpDevice'), 'plus')}
          {row('devices', t('playground.account.devices'), 'users')}
          {row('pin', t('playground.account.pin'), 'lock')}
        </View>
        <View style={styles.section}>
          <SettingRow
            label={t('playground.account.messages')}
            help={t('playground.account.unread', { count: unread })}
            icon="bell"
            first
            onPress={() => onOpen('notifications')}
          />
          {row(
            'notification-settings',
            t('playground.account.notificationSettings'),
            'sliders-horizontal',
          )}
          {row('privacy', t('playground.account.privacy'), 'download')}
        </View>
      </Page>
    </AppFrame>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  section: { gap: theme.space['space-2'] },
}));
