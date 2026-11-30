// The prototype's bar: the lanes once building has started (Main, and a lane for each change being
// built), the change's versions, Compare and Comment.
import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../../components/Chip.tsx';
import { captionText } from '../../../components/styles.ts';
import { segLook, segTrack } from '../frame/Segmented.tsx';
import { group, row } from './parts.tsx';
import type { ProtoView } from './protoView.ts';
import { ReasonButton as Button } from './ReasonButton.tsx';
import { RecordFeedback } from './RecordFeedback.tsx';
import type { ProtoSample } from './types.ts';

export function LaneBar({
  proto,
  lane,
  onAction,
}: { proto: ProtoSample; lane: string } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <fieldset aria-label={t('studio.loop.proto.lanes')} style={group}>
      <Button
        onClick={() => onAction?.('proto.main')}
        disabled={!onAction}
        size="sm"
        variant={lane === 'main' ? 'tonal' : 'secondary'}
        icon="git-branch"
        aria-pressed={lane === 'main'}
      >
        {t('studio.loop.proto.main')}
      </Button>
      {proto.lanes.map((l) => (
        <Button
          onClick={() => onAction?.('LaneBar')}
          disabled={!onAction}
          key={l.id}
          size="sm"
          variant={lane === l.id ? 'tonal' : 'secondary'}
          aria-pressed={lane === l.id}
          title={l.name}
        >
          <span translate="no" style={{ fontFamily: 'var(--font-mono)' }}>
            {l.id}
          </span>
          <span>{l.name}</span>
          {l.behind && (
            <Chip tone="attention" size="sm">
              {t('studio.loop.proto.behind', { count: l.behindCount ?? l.behind.length })}
            </Chip>
          )}
        </Button>
      ))}
    </fieldset>
  );
}

interface VersionBarProps {
  compareWhy?: string;
  hideCompare?: boolean;
  proto: ProtoSample;
  view: ProtoView;
  onCompare?: (a: string, b: string) => void;
  onVersion?: (version: string) => void;
  onComment?: () => void;
  onRecord?: () => void;
}

export function VersionBar(props: VersionBarProps) {
  const { proto, view, onVersion } = props;
  const versions = view.live
    ? proto.versions
    : proto.versions.filter((version) => version.v === 'v1' || view.version === 'v2');
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div style={row}>
        <VersionChoices versions={versions} view={view} onVersion={onVersion} />
        <VersionActions {...props} versions={versions} />
      </div>
      <RecordFeedback result={view.record} />
    </div>
  );
}

function VersionActions({
  compareWhy,
  hideCompare,
  view,
  versions,
  onCompare,
  onRecord,
  onComment,
}: VersionBarProps & { versions: ProtoSample['versions'] }) {
  const t = useT();
  const needsVersions = view.live ? versions.length < 2 : view.version !== 'v2';
  return (
    <>
      {!hideCompare && (
        <Button
          size="sm"
          variant="secondary"
          icon="columns-3"
          disabled={!onCompare || needsVersions}
          why={needsVersions ? (compareWhy ?? t('studio.loop.design.why.compare')) : undefined}
          onClick={() =>
            onCompare?.(
              versions.find((version) => version.v !== view.version)?.v ?? '',
              view.version,
            )
          }
          aria-pressed={Boolean(view.compare)}
        >
          {t('studio.loop.proto.compare')}
        </Button>
      )}
      {onRecord && !view.reviewOnly && (
        <Button
          disabled={
            view.record?.busy ||
            !!view.record?.why ||
            (!!view.record?.review && view.record.review.phase !== 'saved')
          }
          loading={view.record?.busy}
          why={
            view.record?.why ?? (view.record?.busy ? t('studio.loop.design.recording') : undefined)
          }
          size="sm"
          variant="secondary"
          onClick={onRecord}
        >
          {t('studio.loop.proto.recordVersion')}
        </Button>
      )}
      <CommentAction view={view} onComment={onComment} />
    </>
  );
}

function CommentAction({ view, onComment }: Pick<VersionBarProps, 'view' | 'onComment'>) {
  const t = useT();
  if (view.approved && !view.live && !view.reviewOnly) return null;
  return (
    <Button
      disabled={!onComment}
      size="sm"
      variant="secondary"
      icon="message-square"
      aria-pressed={Boolean(view.comment)}
      onClick={onComment}
    >
      {t(view.comment ? 'studio.loop.proto.commenting' : 'studio.loop.proto.comment')}
    </Button>
  );
}

function VersionChoices({
  versions,
  view,
  onVersion,
}: {
  versions: ProtoSample['versions'];
  view: ProtoView;
  onVersion?: (version: string) => void;
}) {
  const t = useT();
  return (
    <fieldset
      aria-label={t('studio.loop.proto.versions')}
      style={{ ...group, ...segTrack, margin: 0, border: 0 }}
    >
      {versions.map((v) => (
        <Button
          disabled={!onVersion}
          key={v.v}
          onClick={() => onVersion?.(v.v)}
          size="sm"
          variant="ghost"
          style={segLook(view.version === v.v)}
          aria-pressed={view.version === v.v}
          icon={
            (view.approvedVersion ?? (view.approved ? view.version : undefined)) === v.v
              ? 'shield-check'
              : undefined
          }
        >
          <strong>{v.v}</strong>
          <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
            {t(
              (view.approvedVersion ?? (view.approved ? view.version : undefined)) === v.v
                ? 'studio.loop.proto.approvedTag'
                : 'studio.loop.proto.draft',
            )}
          </span>
        </Button>
      ))}
    </fieldset>
  );
}
