import { useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  DeviceCode,
  IconButton,
  Page,
  Text,
  TextField,
  TopBar,
  useTextDir,
} from '@buffcore/ui';

export interface EnterCodeViewProps {
  /** How many digits the product's codes have (`devices.pairing.digits`). */
  length: number;
  code: string;
  onCode: (code: string) => void;
  /** The device's name, as members will see it in their list. */
  name: string;
  onName: (name: string) => void;
  /** Pair (`POST /v1/devices/pair`). */
  onSubmit: () => void;
  onBack: () => void;
  busy?: boolean;
  /**
   * `wrong`: the code didn't work (wrong, used or expired). `tooMany`: the route's per-IP limit.
   * `offline`: the server couldn't be reached.
   */
  error?: 'wrong' | 'tooMany' | 'offline';
}

/** Enter the pairing code another device shows, and name this device. */
export function EnterCodeView(props: EnterCodeViewProps) {
  const { length, code, onCode, name, onName, onSubmit, onBack, busy = false, error } = props;
  const t = useT();
  const textDir = useTextDir();
  const ready = code.length === length && name.trim().length > 0;
  const submit = () => {
    if (ready && !busy) onSubmit();
  };
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t('shell.devices.enterCode.title')}
          leading={<IconButton icon="arrow-left" label={t('shell.back')} onPress={onBack} />}
        />
      }
      actionBar={
        <ActionBar
          primary={
            <Button onPress={submit} loading={busy} disabled={!ready}>
              {t('shell.devices.enterCode.submit')}
            </Button>
          }
        />
      }
    >
      <Page width="narrow" align="center">
        {error ? (
          <Banner tone="attention">
            {t(error === 'offline' ? 'shell.offline' : `shell.devices.enterCode.${error}`)}
          </Banner>
        ) : null}
        <Text {...textDir}>{t('shell.devices.enterCode.intro')}</Text>
        <DeviceCode
          mode="enter"
          length={length}
          value={code}
          onChange={onCode}
          label={t('shell.devices.enterCode.label')}
          help={t('shell.devices.enterCode.help', { digits: length })}
          disabled={busy}
          testID="enter-code"
        />
        <TextField
          label={t('shell.devices.name')}
          help={t('shell.devices.nameHelp')}
          value={name}
          onChange={onName}
          onSubmit={submit}
          disabled={busy}
        />
      </Page>
    </AppFrame>
  );
}
