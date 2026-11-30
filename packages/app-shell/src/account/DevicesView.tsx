import { formatList, formatRelativeTime } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { ActionBar, Button, Chip, SettingRow, Text, useTextDir } from '@buffcore/ui';
import { View } from 'react-native';
import { AccountFrame, type Asking, AskSheet } from './parts.tsx';

/** A device in profile mode, as the account's members see it. */
export interface DeviceItem {
  id: string;
  name: string;
  /** The profiles that may use it, by name. */
  profiles: readonly string[];
  /** When it was last used (ISO); null when it hasn't been yet. */
  lastSeenAt: string | null;
  /** The device showing this screen. */
  current?: boolean;
}

export interface DevicesViewProps {
  /** This account's devices in profile mode (`GET /v1/accounts/:accountId/devices`). */
  devices: readonly DeviceItem[];
  /** Ask before removing this one. */
  onRemove: (id: string) => void;
  /** Present while asking "Remove …?" (`DELETE /v1/devices/:deviceId` on yes). */
  removing?: Asking & { id: string };
  /** Set up another device (version A's flow). */
  onAdd: () => void;
  onBack: () => void;
  /** The time "used 2 hours ago" counts from; now by default. */
  now?: number;
}

const UNITS = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
] as const;

/** "2 hours ago", "yesterday", through Intl. */
export function ago(locale: string, at: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(at));
  for (const [unit, size] of UNITS) {
    if (ms >= size) return formatRelativeTime(locale, -Math.floor(ms / size), unit);
  }
  return formatRelativeTime(locale, 0, 'minute');
}

/** The account's devices in profile mode: who may use each, when it was last used, remove. */
export function DevicesView(props: DevicesViewProps) {
  const { devices, onRemove, removing, onAdd, onBack, now = Date.now() } = props;
  const t = useT();
  const { locale } = useLocale();
  const textDir = useTextDir();
  const asked = devices.find((d) => d.id === removing?.id);
  const names = (d: DeviceItem) => formatList(locale, d.profiles);
  return (
    <AccountFrame
      title={t('shell.account.devices.title')}
      onBack={onBack}
      actionBar={
        <ActionBar
          primary={
            <Button icon="plus" onPress={onAdd}>
              {t('shell.account.devices.add')}
            </Button>
          }
        />
      }
    >
      <Text {...textDir}>{t('shell.account.devices.intro')}</Text>
      {devices.length === 0 ? (
        <Text color="text-muted" {...textDir}>
          {t('shell.account.devices.empty')}
        </Text>
      ) : (
        <View>
          {devices.map((d, i) => (
            <SettingRow
              key={d.id}
              first={i === 0}
              icon="users"
              label={d.name}
              help={
                d.lastSeenAt
                  ? t('shell.account.devices.used', {
                      names: names(d),
                      when: ago(locale, d.lastSeenAt, now),
                    })
                  : t('shell.account.devices.notUsed', { names: names(d) })
              }
            >
              {d.current ? (
                <Chip size="sm" tone="brand">
                  {t('shell.account.devices.thisDevice')}
                </Chip>
              ) : null}
              <Button size="sm" variant="secondary" onPress={() => onRemove(d.id)}>
                {t('shell.account.devices.remove')}
              </Button>
            </SettingRow>
          ))}
        </View>
      )}
      {removing && asked ? (
        <AskSheet
          title={t('shell.account.devices.ask', { name: asked.name })}
          confirm={t('shell.account.devices.confirm')}
          asking={removing}
        >
          <Text {...textDir}>{t('shell.account.devices.askBody', { names: names(asked) })}</Text>
        </AskSheet>
      ) : null}
    </AccountFrame>
  );
}
