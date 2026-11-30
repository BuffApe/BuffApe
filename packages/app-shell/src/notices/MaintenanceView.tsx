import { formatDateTime } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { ActionBar, AppFrame, Button, Page, Text, TopBar, useTextDir } from '@buffcore/ui';

export interface MaintenanceViewProps {
  /** When the Owner expects the apps back (`GET /v1/maintenance`), if they said. */
  backBy?: string | null;
  /** Check again now; the shell also checks every 30 seconds. */
  onRetry: () => void;
  busy?: boolean;
}

/** Maintenance mode (the kill switch `apps` is off): a fixed notice, with the "back by" time. */
export function MaintenanceView({ backBy, onRetry, busy = false }: MaintenanceViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const textDir = useTextDir();
  return (
    <AppFrame
      topBar={<TopBar title={t('shell.notices.maintenance.title')} />}
      actionBar={
        <ActionBar
          primary={
            <Button icon="refresh-cw" onPress={onRetry} loading={busy}>
              {t('shell.notices.maintenance.retry')}
            </Button>
          }
        />
      }
    >
      <Page width="narrow" align="center">
        <Text {...textDir} variant="heading-1">
          {t('shell.notices.maintenance.heading')}
        </Text>
        <Text {...textDir}>
          {backBy
            ? t('shell.notices.maintenance.backBy', {
                backBy: formatDateTime(locale, backBy),
              })
            : t('shell.notices.maintenance.soon')}
        </Text>
        <Text {...textDir} color="text-muted">
          {t('shell.notices.maintenance.checks')}
        </Text>
      </Page>
    </AppFrame>
  );
}
