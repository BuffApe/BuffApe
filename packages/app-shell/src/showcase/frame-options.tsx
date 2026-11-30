import { useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  BigChoice,
  Button,
  Chip,
  Icon,
  Page,
  SettingRow,
  Text,
  useTheme,
} from '@buffcore/ui';
import { useLayoutEffect } from 'react';
import { UnistylesRuntime } from 'react-native-unistyles';
import { themeName } from '../themes.ts';
import { noop, Row } from './board.tsx';

/** Give this demo a card fill when its theme hasn't set one, then restore the theme. */
function useCardExample() {
  const { key, mode, scale } = useTheme();
  // biome-ignore lint/correctness/useExhaustiveDependencies: Scaling restores the registered colors.
  useLayoutEffect(() => {
    const name = themeName(key, mode);
    if (UnistylesRuntime.getTheme(name).color['surface-card'] !== undefined) return;
    UnistylesRuntime.updateTheme(name, (theme) => ({
      ...theme,
      color: { ...theme.color, 'surface-card': theme.color['surface-panel'] },
    }));
    return () =>
      UnistylesRuntime.updateTheme(name, (theme) => {
        const color = { ...theme.color };
        delete color['surface-card'];
        return { ...theme, color };
      });
  }, [key, mode, scale]);
}

export function FrameOptionsShowcase() {
  const t = useT();
  useCardExample();
  return (
    <AppFrame
      actionBar={
        <ActionBar
          fullWidth
          primary={<Button onPress={noop}>{t('shell.showcase.sample.save')}</Button>}
        />
      }
    >
      <Page transparent density="compact">
        <Text variant="heading-1">{t('shell.showcase.frameOptions')}</Text>
        <Text mono>{t('shell.showcase.sample.code')}</Text>
        <Row>
          <Icon name="inbox" label={t('shell.showcase.sample.inbox')} />
          <Icon name="broadcast" label={t('shell.showcase.sample.broadcast')} />
          <Icon name="grid" label={t('shell.showcase.sample.grid')} />
        </Row>
        <BigChoice icon="grid" title={t('shell.showcase.sample.choose')} onPress={noop} />
        <SettingRow label={t('shell.showcase.sample.notifications')} icon="inbox" onPress={noop} />
        <Banner icon="broadcast">{t('shell.showcase.sample.bannerBody')}</Banner>
        <Chip icon="inbox">{t('shell.showcase.tone.neutral')}</Chip>
      </Page>
    </AppFrame>
  );
}
