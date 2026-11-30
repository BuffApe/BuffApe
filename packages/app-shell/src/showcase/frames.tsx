// The showcase of the frame and the one overlay: AppFrame with its TopBar, Page, Margin and
// ActionBar, and the Sheet, open.
import { useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  Sheet,
  Text,
  TopBar,
} from '@buffcore/ui';
import { Board, noop, State } from './board.tsx';

export function FrameShowcase() {
  const t = useT();
  return (
    <AppFrame
      topBar={
        <TopBar
          leading={
            <IconButton icon="arrow-left" label={t('shell.showcase.sample.back')} onPress={noop} />
          }
          eyebrow={t('shell.showcase.frame')}
          title={t('shell.showcase.sample.pageTitle')}
          actions={
            <IconButton
              icon="settings"
              label={t('shell.showcase.sample.settings')}
              onPress={noop}
            />
          }
        />
      }
      banner={<Banner tone="info">{t('shell.showcase.sample.bannerBody')}</Banner>}
      margin={<Text variant="body-sm">{t('shell.showcase.sample.margin')}</Text>}
      actionBar={
        <ActionBar
          secondary={
            <Button variant="secondary" onPress={noop}>
              {t('shell.showcase.sample.cancel')}
            </Button>
          }
          status={t('shell.showcase.sample.saved')}
          tone="success"
          primary={<Button onPress={noop}>{t('shell.showcase.sample.save')}</Button>}
        />
      }
    >
      <Page>
        <Text variant="heading-1">{t('shell.showcase.sample.pageTitle')}</Text>
        <Text>{t('shell.showcase.sample.sentence')}</Text>
      </Page>
    </AppFrame>
  );
}

export function SheetShowcase() {
  const t = useT();
  return (
    <Board name="sheet">
      <State label="behind" wide>
        <Text>{t('shell.showcase.sample.sentence')}</Text>
      </State>
      <Sheet
        open
        title={t('shell.showcase.sample.sheetTitle')}
        onClose={noop}
        closeLabel={t('shell.showcase.sample.close')}
        footer={
          <>
            <Button variant="secondary" onPress={noop}>
              {t('shell.showcase.sample.cancel')}
            </Button>
            <Button onPress={noop}>{t('shell.showcase.sample.save')}</Button>
          </>
        }
      >
        <Text>{t('shell.showcase.sample.sentence')}</Text>
      </Sheet>
    </Board>
  );
}
