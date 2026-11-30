// The QA report's summary in set review (the `generation` feature): how the set's items came
// through code checks and AI QA, what the run cost, and what the reviewer must read first (flagged
// items) or wait for (items sent back, regenerating). Each item's own result is on its panel.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { useFormat } from '../../hooks.ts';
import type { ReviewVersion } from './types.ts';

/** The run that wrote the set, and what it cost in all. */
export interface QAReportSummary {
  runId: string;
  runDisplayId: string;
  /** Every AI call of the run, regenerations and QA included, in millionths of a US dollar. */
  costMicro: number;
}

export interface QAReportProps {
  report: QAReportSummary;
  versions: readonly ReviewVersion[];
  onOpenRun: (runId: string) => void;
}

export function QAReport({ report, versions, onOpenRun }: QAReportProps) {
  const t = useT();
  const f = useFormat();
  const keys = (result: string) =>
    versions.filter((v) => v.qa?.result === result).map((v) => v.row.key);
  const flagged = keys('flagged');
  const working = keys('working');
  return (
    <>
      {working.length > 0 && (
        <Banner tone="info" icon="refresh-cw" title={t('admin.generation.qa.waiting')}>
          {t('admin.generation.qa.waitingBody', { keys: f.list(working), count: working.length })}
        </Banner>
      )}
      {flagged.length > 0 && (
        <Banner
          tone="attention"
          title={t('admin.generation.qa.flaggedTitle', { count: flagged.length })}
        >
          {t('admin.generation.qa.flaggedBody', { keys: f.list(flagged), count: flagged.length })}
        </Banner>
      )}
      <Metrics
        label={t('admin.generation.qa.title', { id: report.runDisplayId })}
        items={[
          { label: t('admin.generation.result.passed'), value: f.number(keys('passed').length) },
          {
            label: t('admin.generation.result.regenerated'),
            value: f.number(keys('regenerated').length),
          },
          { label: t('admin.generation.result.flagged'), value: f.number(flagged.length) },
          {
            label: t('admin.generation.field.cost'),
            value: f.microUsd(report.costMicro),
            detail: (
              <Button
                size="sm"
                variant="ghost"
                icon="list-checks"
                onClick={() => onOpenRun(report.runId)}
              >
                {t('admin.generation.qa.openRun')}
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
