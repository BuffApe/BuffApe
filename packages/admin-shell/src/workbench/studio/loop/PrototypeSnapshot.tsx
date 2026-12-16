import type { FreshCritique } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Loading } from '../../../components/states.tsx';
import { captionText } from '../../../components/styles.ts';
import {
  type SnapshotReply,
  snapshotMatches,
  snapshotReadFailure,
} from '../../app/prototype-snapshot.ts';
import { ReportThis } from '../community/ReportThis.tsx';
import { useErrorShown } from '../community/usage-api.ts';
import { CritiqueNote } from './CritiqueNote.tsx';
import { RecordFeedback } from './RecordFeedback.tsx';
import { SnapshotProblems } from './SnapshotProblems.tsx';
import type { RecordResult } from './usePrototypeRecord.ts';

const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
const button = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;
export interface PrototypeSnapshotProps {
  quiet?: boolean;
  available?: boolean;
  reply?: SnapshotReply;
  loading?: boolean;
  checking?: boolean;
  /** Minutes the saved source has gone unread, after the long limit. */
  silent?: number;
  empty?: boolean;
  failure?: string;
  pending: boolean;
  record: RecordResult;
  onSave: () => void;
  onStart: () => void;
  onStop: () => void;
  onRecord: () => void;
  /** The critique a fresh agent writes after a passing full snapshot. */
  critique?: FreshCritique;
  /** Draw the failed check's problems here; false when the page shows them already. */
  problems?: boolean;
}

/** The approved manual path, with source and execution supplied by the container. */
export function PrototypeSnapshot(props: PrototypeSnapshotProps) {
  const { reply, pending, record, onSave, onStart, onStop, onRecord } = props;
  const t = useT();
  useErrorShown(reply?.status === 'failed' && 'prototype', 'check_failed');
  const running = pending || reply?.status === 'running';
  const sourceMissing = !reply;
  const ready = snapshotMatches(reply);
  const linked = !!reply?.linked;
  // Main's servers are needed only to snapshot main: a change in its own checkout starts its own.
  const needsStack = props.available === false && !linked;
  const saveNeeded = linked
    ? record.saved === false || (reply?.status === 'passed' && !!reply.proof)
    : record.saved === false || reply?.source.dirty || (reply?.status === 'passed' && !ready);
  const status = !reply
    ? 'unavailable'
    : linked
      ? 'linked'
      : reply.source.dirty
        ? 'unsaved'
        : reply.status === 'passed' && !ready
          ? 'mismatch'
          : reply.status;
  const retry = reply && ['serversNeeded', 'stopped', 'failed'].includes(reply.status);
  const result = !running && reply?.status === 'passed' ? reply.result : undefined;
  const reused = running ? undefined : reply?.result?.reused;
  const withoutApi = running ? undefined : reply?.result?.withoutApi;
  return (
    <section aria-label={t('studio.loop.snapshot.journey')} style={stack}>
      <Panel title={t('studio.loop.snapshot.source')}>
        {reply && <Identity source={reply.source} />}
        {props.checking && !props.loading && (
          <p role="status" style={{ ...captionText, margin: 0 }}>
            {t('studio.loop.snapshot.checking')}
          </p>
        )}
        {props.loading ? (
          <Loading label={props.checking ? t('studio.loop.snapshot.checking') : undefined} />
        ) : (
          (sourceMissing || props.empty) && (
            <p
              role={props.empty ? 'status' : 'alert'}
              style={{ margin: 0, overflowWrap: 'anywhere' }}
            >
              {props.silent !== undefined && !props.empty
                ? t('studio.loop.snapshot.silent', { count: props.silent })
                : t(
                    props.empty
                      ? sourceMissing
                        ? 'studio.loop.snapshot.addChange'
                        : 'studio.loop.snapshot.empty'
                      : snapshotReadFailure(props.failure),
                  )}
            </p>
          )
        )}
        {reply?.source.dirty && !linked && (
          <p role="status">{t('studio.loop.snapshot.status.unsaved')}</p>
        )}
        {saveNeeded && !listing(record) && (
          <Button
            variant={props.quiet ? 'secondary' : undefined}
            size="lg"
            style={button}
            disabled={running || record.busy}
            onClick={onSave}
          >
            {t('studio.loop.snapshot.save')}
          </Button>
        )}
        <RecordFeedback result={record} />
      </Panel>
      <Panel title={t('studio.loop.snapshot.take')}>
        {result && (
          <p role="status" style={{ margin: 0 }}>
            {t('studio.loop.snapshot.result', { count: result.scenes })}
          </p>
        )}
        {running && (
          <p role="status" style={{ margin: 0 }}>
            {t(
              reply?.status === 'running' && reply.progress?.total !== undefined
                ? 'studio.loop.snapshot.progress'
                : 'studio.loop.snapshot.status.running',
              {
                done: reply?.progress?.done ?? 0,
                total: reply?.progress?.total ?? 0,
              },
            )}
          </p>
        )}
        {reply && !running && status !== 'failed' && !(result && status === 'passed') && (
          <p role={status === 'mismatch' ? 'alert' : 'status'} style={{ margin: 0 }}>
            {t(`studio.loop.snapshot.status.${status}`, {
              page: t('studio.frame.page.dev'),
              path: reply?.source.checkout ?? '',
              here: reply?.here ? 'yes' : 'no',
              coding: reply?.coding ? 'yes' : 'no',
              change: reply?.source.change ?? '',
            })}
          </p>
        )}
        {reply?.status === 'running' && reply.run && <Identity source={reply.run} />}
        {reply?.proof && (
          <section aria-label={t('studio.loop.snapshot.proof')} style={stack}>
            <strong>{t('studio.loop.snapshot.proof')}</strong>
            <Identity source={reply.proof} />
          </section>
        )}
        {reply?.status === 'failed' && props.problems !== false && (
          <SnapshotProblems reply={reply} />
        )}
        {reply?.status === 'failed' && <ReportThis area="prototype" code="check_failed" />}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <Button
            size="lg"
            style={button}
            disabled={needsStack || sourceMissing || reply.source.dirty || running || record.busy}
            variant={ready || props.quiet ? 'secondary' : 'primary'}
            onClick={onStart}
          >
            {t(retry ? 'studio.loop.snapshot.retry' : 'studio.loop.snapshot.take')}
          </Button>
          {needsStack && (
            <p role="status" style={{ margin: 0 }}>
              {t('studio.prototype.why.snapshot')}
            </p>
          )}
          {running && (
            <Button size="lg" style={button} variant="secondary" onClick={onStop}>
              {t('studio.loop.snapshot.stop')}
            </Button>
          )}
        </div>
      </Panel>
      <Panel title={t('studio.loop.proto.recordVersion')}>
        <p id="prototype-record-reason" style={{ margin: 0 }}>
          {record.why ??
            t(
              record.recorded
                ? 'studio.loop.snapshot.recorded'
                : props.available !== undefined
                  ? 'studio.prototype.why.record'
                  : 'studio.loop.snapshot.hold',
            )}
        </p>
        <Button
          variant={props.quiet ? 'secondary' : undefined}
          size="lg"
          style={button}
          disabled={
            !ready ||
            linked ||
            running ||
            record.busy ||
            !!record.why ||
            record.recorded ||
            (!!record.review && record.review.phase !== 'saved')
          }
          loading={record.busy}
          aria-describedby="prototype-record-reason"
          onClick={onRecord}
        >
          {t('studio.loop.proto.recordVersion')}
        </Button>
      </Panel>
      <Panel title={t('studio.loop.snapshot.approve')}>
        <p style={{ margin: 0 }}>{t('studio.loop.snapshot.approval')}</p>
        {reused?.map(({ scene, commit }) => (
          <p key={scene} style={{ margin: 0, overflowWrap: 'anywhere' }}>
            <span translate="no">{scene}</span>{' '}
            <Chip size="sm">
              {t('studio.loop.snapshot.reused', { commit: commit.slice(0, 12) })}
            </Chip>
          </p>
        ))}
        {withoutApi?.map((scene) => (
          <p key={scene} style={{ margin: 0, overflowWrap: 'anywhere' }}>
            <span translate="no">{scene}</span>{' '}
            <Chip size="sm">{t('studio.loop.snapshot.noApi')}</Chip>
          </p>
        ))}
      </Panel>
      {props.critique && <CritiqueNote critique={props.critique} />}
    </section>
  );
}

function Identity({ source }: { source: Pick<SnapshotReply['source'], 'checkout' | 'commit'> }) {
  const t = useT();
  return (
    <dl style={{ ...stack, margin: 0, gap: 'var(--space-1)', overflowWrap: 'anywhere' }}>
      <dt style={captionText}>{t('studio.loop.snapshot.checkout')}</dt>
      <dd translate="no" style={{ margin: 0 }}>
        {source.checkout}
      </dd>
      <dt style={captionText}>{t('studio.loop.snapshot.commit')}</dt>
      <dd translate="no" style={{ margin: 0 }}>
        {source.commit}
      </dd>
    </dl>
  );
}

/** The file list's own Save stands in for the panel's while the list shows. */
function listing(record: RecordResult) {
  return ['loading', 'preview', 'changed', 'refused', 'saving'].includes(
    record.review?.phase ?? '',
  );
}
