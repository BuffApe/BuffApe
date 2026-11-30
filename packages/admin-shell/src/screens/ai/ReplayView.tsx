// A replay comparison: the published version and the draft answering the same inputs, side by
// side. Over the cases, each side in numbers (passed every check, failed one, errors, cost and the
// median time). The inputs are the purpose's last logged calls, or its test set for a class that
// carries a person's data; the published side's answers come from the log where they exist, and a
// replay never runs a real tool. The one action: publish the draft (asks first). A view.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Meter } from '../../components/Meter.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { Page } from '../../components/Page.tsx';
import { useFormat } from '../../hooks.ts';
import { BackButton } from '../content/labels.tsx';
import { Section } from '../people/Section.tsx';
import { useProfileWords } from './ProfileBits.tsx';
import type { ReplayComparison, ReplaySide } from './profile-types.ts';
import { ReplayCases } from './ReplayCases.tsx';

export interface ReplayViewProps {
  comparison: ReplayComparison;
  /** Back to the draft. */
  onBack: () => void;
  /** The container asks first. */
  onPublish: () => void;
  overlay?: ReactNode;
}

/** One side in numbers, under its version and models. */
function Side({ side, title, total }: { side: ReplaySide; title: string; total: number }) {
  const t = useT();
  const f = useFormat();
  const words = useProfileWords();
  return (
    <Metrics
      label={t('admin.ai.profiles.replay.sideLabel', {
        side: title,
        models: words.models(side),
        choice: words.choose(side),
      })}
      items={[
        {
          label: t('admin.ai.profiles.replay.passed'),
          value: t('admin.ai.profiles.replay.ofTotal', { n: side.passed, total }),
        },
        { label: t('admin.ai.profiles.replay.failedChecks'), value: f.number(side.failedChecks) },
        { label: t('admin.ai.profiles.replay.errors'), value: f.number(side.errors) },
        { label: t('admin.ai.cols.cost'), value: f.microUsd(side.costMicroUsd) },
        {
          label: t('admin.ai.totals.p50'),
          value: side.p50Ms === null ? t('admin.common.none') : f.ms(side.p50Ms),
        },
      ]}
    />
  );
}

export function ReplayView({ comparison: c, onBack, onPublish, overlay }: ReplayViewProps) {
  const t = useT();
  const f = useFormat();
  const total = c.source.count;
  const running = c.status === 'running';
  const source =
    c.source.kind === 'logged'
      ? t('admin.ai.profiles.replay.sourceLogged', { n: total })
      : t('admin.ai.profiles.replay.sourceTestSet', {
          n: total,
          language: f.language(c.source.locale),
        });
  return (
    <Page
      audit={false}
      title={t('admin.ai.profiles.replay.title')}
      crumbs={[t('admin.rail.aiProfiles'), c.purpose]}
      sub={t('admin.ai.profiles.replay.sub', {
        source,
        date: f.dateTime(c.at),
        who: c.by,
      })}
      actions={<BackButton label={t('admin.ai.profiles.backToDraft')} onBack={onBack} />}
      actionBar={
        <ActionBar
          status={
            running
              ? t('admin.ai.profiles.replay.runningBody', { done: c.done, total })
              : t('admin.ai.profiles.replay.doneBody', {
                  draft: c.draft.passed,
                  published: c.published.passed,
                  total,
                  version: c.published.version,
                })
          }
          primary={
            <Button icon="circle-check" disabled={running} onClick={onPublish}>
              {t('admin.ai.profiles.publish.action', { version: c.draft.version })}
            </Button>
          }
        />
      }
    >
      {running && (
        <Banner tone="info" icon="loader-circle" title={t('admin.ai.profiles.replay.runningTitle')}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {t('admin.ai.profiles.replay.runningBody', { done: c.done, total })}
            <Meter value={c.done} max={total} label={t('admin.ai.profiles.replay.progress')} />
          </span>
        </Banner>
      )}
      {c.source.kind === 'testSet' && (
        <Banner tone="info" icon="lock">
          {t('admin.ai.profiles.replay.personal')}
        </Banner>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(22rem, 1fr))',
          gap: 'var(--space-3)',
        }}
      >
        <Side
          side={c.published}
          total={total}
          title={t('admin.ai.profiles.replay.side.published', { version: c.published.version })}
        />
        <Side
          side={c.draft}
          total={total}
          title={t('admin.ai.profiles.replay.side.draft', { version: c.draft.version })}
        />
      </div>
      <Section title={t('admin.ai.profiles.replay.cases')}>
        <ReplayCases
          cases={c.cases}
          published={c.published.version}
          draft={c.draft.version}
          done={!running}
        />
      </Section>
      {overlay}
    </Page>
  );
}
