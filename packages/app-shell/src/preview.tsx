import { PREVIEW_FRAME_PREFIX } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import { Banner } from '@buffcore/ui';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

const FRAME_NAME = new RegExp(`^${PREVIEW_FRAME_PREFIX}([\\w-]{1,100})$`);

/**
 * The embedded preview: the admin console (`PreviewFrame`) opens the web app in an iframe named
 * `ape-preview:<token>`. The shell takes the token once, as it starts, and clears the name. The
 * token stays in memory only (never in storage or a URL) and goes in the `x-ape-preview` header
 * on every call.
 */
export function takePreviewToken(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const token = FRAME_NAME.exec(window.name)?.[1];
  if (token) window.name = '';
  return token;
}

/** Above every screen of a preview, so nobody mistakes it for the live app. */
export function PreviewBanner({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <View style={styles.frame}>
      <View style={styles.banner}>
        <Banner tone="attention" icon="eye">
          {t('shell.preview.banner')}
        </Banner>
      </View>
      <View style={styles.app}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  frame: { flex: 1, backgroundColor: theme.color['surface-page'] },
  banner: { padding: theme.space['space-2'] },
  app: { flex: 1 },
}));
