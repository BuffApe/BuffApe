// What every showcase view shares: a page titled with the component's name, and its states side
// by side, each with a caption above it. Only the theme's tokens, so the showcase shows the theme.
import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { AppFrame, Page, Text } from '@buffcore/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

/** Taps do nothing in the showcase. */
export const noop = () => {};

/** A component's page: its name (`shell.showcase.<name>`) and its states. */
export function Board({ name, children }: { name: string; children: ReactNode }) {
  const t = useT();
  return (
    <AppFrame>
      <Page width="full" density="compact">
        <Text variant="heading-1">{t(`shell.showcase.${name}`)}</Text>
        <View style={styles.states}>{children}</View>
      </Page>
    </AppFrame>
  );
}

/** One state: its caption (`shell.showcase.state.<label>`) above it. `wide` takes the full row. */
export function State({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <View style={styles.state(wide)}>
      <Text variant="caption" color="text-muted">
        {t(`shell.showcase.state.${label}`)}
      </Text>
      {children}
    </View>
  );
}

/** Items in a row that wraps. */
export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.space['space-3'],
  },
  states: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space['space-6'],
    alignItems: 'flex-start',
  },
  state: (wide: boolean) => ({
    gap: theme.space['space-2'],
    flexBasis: wide ? '100%' : theme.size['width-margin'],
    flexGrow: wide ? 0 : 1,
    minWidth: 0,
  }),
}));
