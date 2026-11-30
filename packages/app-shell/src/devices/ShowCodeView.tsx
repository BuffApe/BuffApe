import { useLocale, useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Button,
  DeviceCode,
  formatWait,
  IconButton,
  Page,
  Text,
  TopBar,
  useCountdown,
  useTextDir,
} from '@buffcore/ui';

export interface ShowCodeViewProps {
  /** The code from `POST /v1/accounts/:accountId/devices/pairing-code`. */
  code: string;
  /** When it stops working, as the route answers it (ISO 8601). */
  expiresAt: string;
  /** The names of the profiles the code is for. */
  profiles: readonly string[];
  /** Make a new code (it replaces this one). */
  onNewCode: () => void;
  onDone: () => void;
  onBack: () => void;
  busy?: boolean;
}

/** A pairing code for another device to enter, with its countdown. Expired, it offers a new one. */
export function ShowCodeView(props: ShowCodeViewProps) {
  const { code, expiresAt, profiles, onNewCode, onDone, onBack, busy = false } = props;
  const t = useT();
  const { locale } = useLocale();
  const textDir = useTextDir();
  const until = Date.parse(expiresAt);
  const expired = useCountdown(until) === 0;
  const names = new Intl.ListFormat(locale, { type: 'conjunction' }).format(profiles);
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t('shell.devices.showCode.title')}
          leading={<IconButton icon="arrow-left" label={t('shell.back')} onPress={onBack} />}
        />
      }
      actionBar={
        <ActionBar
          secondary={
            expired ? null : (
              <Button variant="ghost" icon="refresh-cw" onPress={onNewCode} disabled={busy}>
                {t('shell.devices.showCode.newCode')}
              </Button>
            )
          }
          primary={
            expired ? (
              <Button icon="refresh-cw" onPress={onNewCode} loading={busy}>
                {t('shell.devices.showCode.newCode')}
              </Button>
            ) : (
              <Button onPress={onDone}>{t('shell.devices.showCode.done')}</Button>
            )
          }
        />
      }
    >
      <Page width="narrow" align="center">
        <Text {...textDir}>{t('shell.devices.showCode.intro')}</Text>
        <DeviceCode
          mode="show"
          code={code}
          expiresAt={until}
          codeLabel={(digits) => t('shell.devices.showCode.codeLabel', { digits })}
          expiresLabel={(_time, left) =>
            t('shell.devices.showCode.expires', { time: formatWait(left, locale) })
          }
          expiredLabel={t('shell.devices.showCode.expired')}
          locale={locale}
          testID="show-code"
        />
        <Text {...textDir} color="text-muted" align="center">
          {t('shell.devices.showCode.for', { names })}
        </Text>
      </Page>
    </AppFrame>
  );
}
