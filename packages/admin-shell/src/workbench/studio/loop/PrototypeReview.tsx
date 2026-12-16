import { useT } from '@buffcore/i18n/react';
import { Disclosure } from '../../../components/Disclosure.tsx';
import { Place } from '../frame/Place.tsx';
import { ApprovalSignatures, hasRuleSigners } from './ApprovalSignatures.tsx';
import { ControlReason } from './ControlReason.tsx';
import { CritiqueNote } from './CritiqueNote.tsx';
import { DesignApprove } from './DesignApprove.tsx';
import { DesignLevel } from './DesignLevel.tsx';
import { LaneInfo } from './LaneInfo.tsx';
import { LaneBar, VersionBar } from './ProtoBar.tsx';
import { ApprovalRecord, Compare } from './ProtoCompare.tsx';
import type { PrototypePageProps } from './PrototypePage.tsx';
import { PrototypeSceneTools } from './PrototypeScenes.tsx';
import { PrototypeSnapshot } from './PrototypeSnapshot.tsx';
import { ChoiceCard } from './parts.tsx';
import { canApprove, type ProtoView } from './protoView.ts';
import { SnapshotProblems } from './SnapshotProblems.tsx';
/** The existing approval action, with the effective level and named-person limits explained. */
export function ApproveBlock({
  view,
  onApprove,
  versionWhy,
}: {
  view: ProtoView;
  onApprove?: () => void;
  versionWhy?: string;
}) {
  const t = useT();
  return (
    <div style={{ display: 'grid', justifyItems: 'end', gap: 'var(--space-1)' }}>
      <DesignApprove
        label={t('studio.loop.proto.approve', { version: view.version })}
        needsRight={view.needsRight}
        result={view.approvalResult}
        onClick={onApprove}
        why={
          view.approvalWhy ??
          (view.record?.saved === false
            ? (view.record.why ?? t('studio.loop.planning.why.save'))
            : !view.version
              ? (versionWhy ?? t('studio.loop.design.why.version'))
              : view.record?.busy
                ? t('studio.loop.design.recording')
                : undefined)
        }
      />
      <ApprovalSignatures rule={view.signatures} />
      {view.waiting && view.approvedVersion && (
        <p role="status" style={{ margin: 0 }}>
          {t('studio.prototype.waiting', {
            version: view.waiting.version,
            count: view.waiting.count,
            approved: view.approvedVersion,
          })}
        </p>
      )}
    </div>
  );
}

/** Why no Approve shows beside an approved earlier version: an older one is selected, or the window closed. */
export function ApproveWhy({ view }: { view: ProtoView }) {
  const t = useT();
  const { approvedVersion: approved, latest, waiting } = view;
  if (view.reviewOnly || view.approved || canApprove(view) || !approved) return null;
  const words =
    view.newest && waiting?.closed
      ? t('studio.prototype.closed', { version: waiting.version, approved })
      : latest && t('studio.prototype.why.older', { latest, approved });
  return words ? (
    <p role="status" style={{ margin: 0 }}>
      {words}
    </p>
  ) : null;
}

function PrototypeInfo({
  sample,
  view,
  onBuild,
  onChange,
  onAction,
  onCatchUp,
  onReopen,
}: Pick<
  PrototypePageProps,
  'sample' | 'onBuild' | 'onChange' | 'onAction' | 'onCatchUp' | 'onReopen'
> & {
  view: ProtoView;
}) {
  const { proto } = sample;
  const lane = view.lane;
  return (
    <ControlReason
      disabled={
        lane
          ? !onCatchUp && !onAction
          : view.approved
            ? !onBuild || !onChange
            : !view.live && !view.reviewOnly && !onAction
      }
    >
      {lane ? (
        <LaneInfo proto={proto} lane={lane} onAction={onAction} onCatchUp={onCatchUp} />
      ) : view.approved ? (
        <ApprovalRecord
          proto={proto}
          version={view.version}
          onBuild={onBuild}
          onChange={onChange}
          onReopen={onReopen}
        />
      ) : view.live || view.reviewOnly ? null : (
        <ChoiceCard
          onAction={onAction}
          def={sample.choices.list}
          agent={sample.product.agent.name}
        />
      )}
    </ControlReason>
  );
}

export function PrototypeReview(
  props: Omit<PrototypePageProps, 'view'> & { view: ProtoView; snapshotOk?: boolean },
) {
  const t = useT();
  const { sample, view, onCompare, onAction, onVersion, onCommentMode, onRecord } = props;
  const { proto } = sample;
  const lane = view.lane;
  return (
    <>
      {props.home && props.simple && (
        <>
          {props.reviewPanel}
          <DesignLevel
            level={props.level === null ? undefined : (props.level ?? 'guide')}
            needsRight={!!view.needsRight}
            named={hasRuleSigners(view.signatures)}
          />
        </>
      )}
      {props.home && !props.simple && (
        <section
          style={{ display: 'grid', gap: 'var(--space-3)' }}
          aria-label={props.simple ? undefined : t('studio.prototype.review')}
        >
          {!props.simple && (
            <h2 style={{ margin: 0, fontSize: 'var(--font-size-body-lg)' }}>
              {t('studio.prototype.review')}
            </h2>
          )}
          <p style={{ margin: 0 }}>{t('studio.prototype.working')}</p>
          {props.reviewPanel}
          <DesignLevel
            level={props.level === null ? undefined : (props.level ?? 'guide')}
            needsRight={!!view.needsRight}
            named={hasRuleSigners(view.signatures)}
          />
          {!props.simple && <ApproveWhy view={view} />}
          {!props.simple && canApprove(view) && (
            <>
              <ApproveBlock
                view={view}
                onApprove={props.onApprove}
                versionWhy={t('studio.prototype.why.approve')}
              />
              {view.needsRight && (
                <p role="status" style={{ margin: 0 }}>
                  {t('studio.prototype.why.right')}
                </p>
              )}
            </>
          )}
        </section>
      )}
      {props.snapshot && !view.reviewOnly && props.simple && (
        // Approve does the save, the check and the version: only what the person reads shows; the
        // save, check and record tools wait, folded, for the rare fix by hand.
        <>
          {props.snapshot.reply?.status === 'failed' && (
            <SnapshotProblems reply={props.snapshot.reply} />
          )}
          {props.snapshot.critique && <CritiqueNote critique={props.snapshot.critique} />}
          <div data-prototype-details style={{ display: 'contents' }}>
            <Disclosure summary={t('studio.frame.details')}>
              <PrototypeSnapshot
                {...props.snapshot}
                quiet
                problems={false}
                critique={undefined}
                available={props.home ? props.snapshotOk === true : undefined}
              />
            </Disclosure>
          </div>
        </>
      )}
      {props.snapshot && !view.reviewOnly && !props.simple && (
        <PrototypeSnapshot
          {...props.snapshot}
          available={props.home ? props.snapshotOk === true : undefined}
        />
      )}
      {lane ? (
        <LaneBar proto={proto} lane={lane} onAction={onAction} />
      ) : (
        <VersionBar
          compareWhy={props.home ? t('studio.prototype.why.compare') : undefined}
          proto={proto}
          view={
            props.snapshot
              ? { ...view, record: undefined }
              : props.home
                ? {
                    ...view,
                    record: {
                      ...view.record,
                      why: view.record?.why ?? t('studio.prototype.why.record'),
                    },
                  }
                : view
          }
          onCompare={props.simple ? undefined : onCompare}
          hideCompare={!!props.simple}
          onVersion={onVersion}
          onComment={onCommentMode}
          onRecord={props.snapshot ? undefined : onRecord}
        />
      )}
      <Place id="tabs:prototype" />
      <PrototypeInfo {...props} />
      {!props.simple && view.compare ? (
        <ControlReason disabled={!onCompare || !!(view.live && view.pair && !props.onPair)}>
          <Compare
            proto={proto}
            live={view.live}
            pair={view.pair}
            version={view.version}
            approvedVersion={view.approvedVersion}
            onPair={props.onPair}
            onClose={onCompare && (() => onCompare(view.version, view.version))}
          />
        </ControlReason>
      ) : props.home ? null : (
        <PrototypeSceneTools {...props} />
      )}
    </>
  );
}
