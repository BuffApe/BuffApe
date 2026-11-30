// What the account views share: a titled section, the sheet that asks before an action, the
// page frame with a back button, and dates through Intl in the reader's language.
import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  Sheet,
  Text,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

/** A section's heading and its rows. */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
  const textDir = useTextDir();
  return (
    <View style={styles.section}>
      {title ? (
        <Text variant="heading-3" {...textDir}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/** An account screen: its title, a back button, the page, and its action bar. */
export function AccountFrame({
  title,
  onBack,
  actions,
  actionBar,
  children,
}: {
  title: string;
  onBack: () => void;
  actions?: ReactNode;
  actionBar?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <AppFrame
      topBar={
        <TopBar
          title={title}
          leading={<IconButton icon="arrow-left" label={t('shell.back')} onPress={onBack} />}
          actions={actions}
        />
      }
      actionBar={actionBar}
    >
      <Page width="narrow">{children}</Page>
    </AppFrame>
  );
}

/** Asking before an action: what it does, "Keep it", and the action. A failure says so in place. */
export interface Asking {
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  /** The action failed; nothing changed. */
  failed?: boolean;
}

export function AskSheet({
  title,
  confirm,
  cancel,
  asking,
  children,
}: {
  title: string;
  /** The action's label. */
  confirm: string;
  /** Leaving without it; "Keep it" by default. */
  cancel?: string;
  asking: Asking;
  children: ReactNode;
}) {
  const t = useT();
  const busy = asking.busy ?? false;
  const keep = cancel ?? t('shell.account.keep');
  return (
    <Sheet
      title={title}
      onClose={asking.onCancel}
      closeLabel={keep}
      closeButton={false}
      width={420}
      footer={
        <>
          <Button variant="ghost" onPress={asking.onCancel} disabled={busy}>
            {keep}
          </Button>
          <Button onPress={asking.onConfirm} loading={busy}>
            {confirm}
          </Button>
        </>
      }
    >
      <View style={styles.section}>
        {asking.failed ? <Banner tone="attention">{t('shell.account.tryAgain')}</Banner> : null}
        {children}
      </View>
    </Sheet>
  );
}

/** Paragraphs of plain words, each its own Text. */
export function Words({ children }: { children: readonly string[] }) {
  const textDir = useTextDir();
  return (
    <>
      {children.map((line) => (
        <Text key={line} {...textDir}>
          {line}
        </Text>
      ))}
    </>
  );
}

/** A date (ISO or epoch milliseconds) in the reader's language: "12 October 2026". */
export function useDate(): (at: string | number) => string {
  const { locale } = useLocale();
  return (at) => formatDate(locale, at, { dateStyle: 'long' });
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  section: { gap: theme.space['space-3'] },
}));
