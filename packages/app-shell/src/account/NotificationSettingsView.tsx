import type { NotificationChannel } from '@buffcore/contracts/notifications';
import { useLocale, useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  Button,
  Chip,
  SettingRow,
  Switch,
  Text,
  TimeSelect,
  useTextDir,
} from '@buffcore/ui';
import { View } from 'react-native';
import type { PushState } from '../push/store.ts';
import { AccountFrame, Section } from './parts.tsx';

/** A kind the person may turn off (`GET /v1/notifications/settings`). */
export interface NotificationKindItem {
  key: string;
  /** Its name in the reader's language. */
  label: string;
  channels: readonly NotificationChannel[];
  /** The channels turned off. */
  off: readonly NotificationChannel[];
}

/** Quiet hours in the person's time zone, `HH:MM`; `on: false` sends `quietHours: null`. */
export interface QuietHoursValue {
  on: boolean;
  from: string;
  to: string;
  /** An IANA time zone, e.g. `America/New_York`. */
  timeZone: string;
}

/** Push on this device (`usePush()`), shown only when the product has `push` on. */
export interface DevicePushItem {
  state: PushState;
  /** The system's prompt, then registering this device: from a person's tap only. */
  onTurnOn: () => void;
  busy?: boolean;
}

export interface NotificationSettingsViewProps {
  kinds: readonly NotificationKindItem[];
  push?: DevicePushItem;
  onChannel: (kind: string, channel: NotificationChannel, on: boolean) => void;
  quiet: QuietHoursValue;
  onQuiet: (quiet: QuietHoursValue) => void;
  /** Save the settings (`PUT /v1/notifications/settings`); offered once something changed. */
  onSave: () => void;
  changed?: boolean;
  busy?: boolean;
  /** Saved: the action bar says so. */
  saved?: boolean;
  /** Saving failed; nothing changed. */
  failed?: boolean;
  onBack: () => void;
}

/** Which channels each kind of message uses, and quiet hours that hold phone notifications. */
export function NotificationSettingsView(props: NotificationSettingsViewProps) {
  const { kinds, onChannel, quiet, onQuiet, onSave, onBack, push } = props;
  const { changed = false, busy = false, saved = false, failed = false } = props;
  const t = useT();
  const { locale } = useLocale();
  const textDir = useTextDir();
  const zone = quiet.timeZone.replaceAll('_', ' ');
  return (
    <AccountFrame
      title={t('shell.account.settings.title')}
      onBack={onBack}
      actionBar={
        <ActionBar
          status={
            failed
              ? t('shell.account.tryAgain')
              : saved && !changed
                ? t('shell.account.settings.saved')
                : undefined
          }
          tone={failed ? 'attention' : undefined}
          primary={
            <Button onPress={onSave} loading={busy} disabled={!changed}>
              {t('shell.account.settings.save')}
            </Button>
          }
        />
      }
    >
      <Text {...textDir}>{t('shell.account.settings.intro')}</Text>
      {push ? <DevicePushRow {...push} /> : null}
      {kinds.length === 0 ? (
        <Text color="text-muted" {...textDir}>
          {t('shell.account.settings.none')}
        </Text>
      ) : null}
      {kinds.map((kind) => (
        <Section key={kind.key} title={kind.label}>
          <View>
            {kind.channels.map((channel, i) => {
              const label = t(`shell.account.settings.channel.${channel}`);
              return (
                <SettingRow key={channel} first={i === 0} label={label}>
                  <Switch
                    label={`${kind.label}: ${label}`}
                    on={!kind.off.includes(channel)}
                    onChange={(on) => onChannel(kind.key, channel, on)}
                    disabled={busy}
                  />
                </SettingRow>
              );
            })}
          </View>
        </Section>
      ))}
      <Section title={t('shell.account.settings.quiet')}>
        <View>
          <SettingRow
            first
            label={t('shell.account.settings.quiet')}
            help={t('shell.account.settings.quietHelp')}
          >
            <Switch
              label={t('shell.account.settings.quiet')}
              on={quiet.on}
              onChange={(on) => onQuiet({ ...quiet, on })}
              disabled={busy}
            />
          </SettingRow>
          {quiet.on
            ? (['from', 'to'] as const).map((end) => (
                <SettingRow key={end} label={t(`shell.account.settings.${end}`)}>
                  <TimeSelect
                    label={t(`shell.account.settings.${end}`)}
                    value={quiet[end]}
                    onChange={(value) => onQuiet({ ...quiet, [end]: value })}
                    closeLabel={t('shell.account.settings.close')}
                    locale={locale}
                    disabled={busy}
                  />
                </SettingRow>
              ))
            : null}
        </View>
        {quiet.on ? (
          <Text variant="body-sm" color="text-muted" {...textDir}>
            {t('shell.account.settings.zone', { zone })}
          </Text>
        ) : null}
      </Section>
    </AccountFrame>
  );
}

/** Whether phone notifications reach this device; Turn on while they are off. */
function DevicePushRow({ state, onTurnOn, busy = false }: DevicePushItem) {
  const t = useT();
  const label = t('shell.account.settings.device');
  return (
    <SettingRow
      first
      icon="bell"
      label={label}
      {...(state === 'loading' ? {} : { help: t(`shell.account.settings.device.${state}`) })}
    >
      {state === 'off' ? (
        <Button size="sm" variant="secondary" onPress={onTurnOn} loading={busy}>
          {t('shell.account.settings.device.turnOn')}
        </Button>
      ) : state === 'on' ? (
        <Chip size="sm">{t('shell.account.settings.device.isOn')}</Chip>
      ) : null}
    </SettingRow>
  );
}
