// Operations › Failed jobs (E5): the dead-letter list.
// Jobs that failed after their retries wait here for a person, with their error, how many times
// they ran, and when they will be dropped (30 days after the last try, or with a deleted person's
// data). Run one again or drop it, each asked first. The wiring reads `deadJobs` (as `ape jobs`
// does). A view: props in, UI out.
import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';

/** A job in the dead-letter list, as `ape jobs --json` prints it (`DeadJob`), less its payload. */
export interface DeadJobRow {
  id: string;
  /** The job's name, `<package>.<name>`. */
  name: string;
  attempts: number;
  /** Why its last try failed, scrubbed of contact details and secrets. */
  lastError: string | null;
  failedAt: string;
}

/** Days a dead job waits after its last try (the server's `DEAD_JOB_DAYS`). */
export const DEAD_JOB_DAYS = 30;

export interface DeadJobsViewProps {
  jobs: readonly DeadJobRow[];
  onRetry: (job: DeadJobRow) => void;
  onDrop: (job: DeadJobRow) => void;
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** The question asked before a retry or a drop. */
  overlay?: ReactNode;
}

const DAY_MS = 86_400_000;
const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-1)',
  minWidth: 0,
} as const;
const buttons = { display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end' } as const;
const error = { ...monoText, color: 'var(--text-body)', overflowWrap: 'anywhere' } as const;

/** The day a dead job is dropped. */
export const dropsOn = (job: Pick<DeadJobRow, 'failedAt'>) =>
  new Date(Date.parse(job.failedAt) + DEAD_JOB_DAYS * DAY_MS).toISOString();

export function DeadJobsView({ jobs, onRetry, onDrop, notice, state, overlay }: DeadJobsViewProps) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  return (
    <Page audit={false} title={t('admin.jobs.title')} sub={t('admin.jobs.sub')}>
      {notice}
      <Banner tone="info" icon="clock">
        {t('admin.jobs.keep', { days: DEAD_JOB_DAYS })}
      </Banner>
      {state ?? (
        <DataList
          label={t('admin.jobs.title')}
          cols={[
            { k: t('admin.jobs.cols.job'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.jobs.cols.error'), w: 'minmax(0,2.4fr)' },
            { k: t('admin.jobs.cols.failed'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.jobs.cols.decide'), w: 'minmax(0,1.4fr)', end: true },
          ]}
          rows={jobs.map((job) => ({
            id: job.id,
            cells: [
              {
                v: job.name,
                el: (
                  <span style={stack}>
                    <span translate="no" style={{ ...monoText, color: 'var(--text-strong)' }}>
                      {job.name}
                    </span>
                    <span style={caption}>{t('admin.jobs.tries', { count: job.attempts })}</span>
                  </span>
                ),
              },
              job.lastError
                ? {
                    v: job.lastError,
                    el: (
                      <span translate="no" style={error}>
                        {job.lastError.split('\n')[0]}
                      </span>
                    ),
                  }
                : { el: <span style={caption}>{t('admin.jobs.noError')}</span> },
              {
                v: f.dateTime(job.failedAt),
                sort: job.failedAt,
                el: (
                  <span style={stack}>
                    <span>{f.dateTime(job.failedAt)}</span>
                    <span style={caption}>
                      {t('admin.jobs.dropsOn', { date: formatDate(locale, dropsOn(job)) })}
                    </span>
                  </span>
                ),
              },
              {
                el: (
                  <span style={buttons}>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="rotate-ccw"
                      aria-label={t('admin.jobs.retryNamed', { name: job.name })}
                      onClick={() => onRetry(job)}
                    >
                      {t('admin.jobs.retry')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="x"
                      aria-label={t('admin.jobs.dropNamed', { name: job.name })}
                      onClick={() => onDrop(job)}
                    >
                      {t('admin.jobs.drop')}
                    </Button>
                  </span>
                ),
              },
            ],
          }))}
          empty={t('admin.jobs.empty')}
        />
      )}
      {overlay}
    </Page>
  );
}
