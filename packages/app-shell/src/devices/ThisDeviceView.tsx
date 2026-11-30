import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  type PickerProfile,
  SettingRow,
  Switch,
  Text,
  TextField,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

export interface ThisDeviceViewProps {
  /** The account's profiles that may use a device (their consents in place). */
  profiles: readonly PickerProfile[];
  /** The ids switched on. */
  selected: readonly string[];
  onToggle: (id: string, on: boolean) => void;
  name: string;
  onName: (name: string) => void;
  /** Whether the account has its PIN: profile mode needs one first. */
  pinSet: boolean;
  onSetPin: () => void;
  /** Turn this device into profile mode (`POST /v1/accounts/:accountId/devices`). */
  onStart: () => void;
  /** Show a code for another device instead, for the same profiles. */
  onAnotherDevice: () => void;
  onBack: () => void;
  busy?: boolean;
  /** Why the last try didn't work (e.g. a profile still needs a consent), in the reader's words. */
  error?: string;
}

/** A member turns this device into profile mode: who may use it, its name, and the PIN first. */
export function ThisDeviceView(props: ThisDeviceViewProps) {
  const { profiles, selected, onToggle, name, onName, pinSet, onSetPin } = props;
  const { onStart, onAnotherDevice, onBack, busy = false, error } = props;
  const t = useT();
  const textDir = useTextDir();
  const chosen = selected.length > 0;
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t('shell.devices.thisDevice.title')}
          leading={<IconButton icon="arrow-left" label={t('shell.back')} onPress={onBack} />}
        />
      }
      actionBar={
        // Both buttons sit in the bar's status slot, which can shrink: longer words in another
        // language wrap, or the buttons drop to a second line, instead of running past the screen.
        <ActionBar
          status={
            <View style={styles.actions}>
              <View style={styles.action}>
                <Button
                  variant="ghost"
                  onPress={onAnotherDevice}
                  disabled={busy || !pinSet || !chosen}
                >
                  {t('shell.devices.thisDevice.another')}
                </Button>
              </View>
              <View style={styles.action}>
                <Button
                  onPress={onStart}
                  loading={busy}
                  disabled={!pinSet || !chosen || !name.trim()}
                >
                  {t('shell.devices.thisDevice.start')}
                </Button>
              </View>
            </View>
          }
        />
      }
    >
      <Page width="narrow">
        {error ? <Banner tone="attention">{error}</Banner> : null}
        {pinSet ? null : (
          <Banner
            tone="attention"
            icon="lock"
            action={
              <Button size="sm" variant="secondary" onPress={onSetPin}>
                {t('shell.devices.thisDevice.setPin')}
              </Button>
            }
          >
            {t('shell.devices.thisDevice.pinNeeded')}
          </Banner>
        )}
        <Text {...textDir}>{t('shell.devices.thisDevice.intro')}</Text>
        <View style={styles.section}>
          <Text {...textDir} variant="heading-3">
            {t('shell.devices.thisDevice.profiles')}
          </Text>
          <View>
            {profiles.map((profile, i) => (
              <SettingRow key={profile.id} first={i === 0} label={profile.name}>
                <Switch
                  label={profile.name}
                  on={selected.includes(profile.id)}
                  onChange={(on) => onToggle(profile.id, on)}
                  disabled={busy}
                />
              </SettingRow>
            ))}
          </View>
        </View>
        <TextField
          label={t('shell.devices.name')}
          help={t('shell.devices.nameHelp')}
          value={name}
          onChange={onName}
          disabled={busy}
        />
      </Page>
    </AppFrame>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  section: { gap: theme.space['space-3'] },
  actions: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: theme.space['space-3'],
  },
  action: { flexShrink: 1, maxWidth: '100%' as const },
}));
