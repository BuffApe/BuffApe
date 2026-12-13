// "Report this" on one of the studio's error states (C9): opens the report with that error filled
// in, and keeps the error for the report's "Recent errors". Shown only where reports can go.
import { useT } from '@buffcore/i18n/react';
import { useEffect, useSyncExternalStore } from 'react';
import { Button } from '../../../components/Button.tsx';
import { noteError, openReport, reportable } from './report-api.ts';

export function ReportThis({
  area,
  code,
  message,
}: {
  area: string;
  code: string;
  message?: string;
}) {
  const t = useT();
  const can = useSyncExternalStore(reportable.subscribe, reportable.now, () => false);
  useEffect(() => {
    noteError({ code: `${area}.${code}`, message: message ?? code });
  }, [area, code, message]);
  if (!can) return null;
  return (
    <Button size="sm" variant="ghost" icon="flag" onClick={() => openReport({ area, code })}>
      {t('studio.report.this')}
    </Button>
  );
}
