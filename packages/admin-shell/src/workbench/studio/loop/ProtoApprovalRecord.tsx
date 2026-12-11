// The record of an approved prototype version (split from ProtoCompare.tsx): who approved, a person
// or AI (S4), when, which commit, and what the person can do next.
import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { KV } from '../../../components/KV.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { agentLabel } from '../../app/agents.ts';
import { Path, row, Seal } from './parts.tsx';
import type { ProtoSample } from './types.ts';

/** The record of an approval: who, when, which commit. The build reads it; it never changes. */
export function ApprovalRecord({
  proto,
  version,
  onBuild,
  onChange,
  onReopen,
}: {
  proto: ProtoSample;
  version: string;
  onBuild?: (label: string) => void;
  onChange?: (label: string) => void;
  /** A person reopens an AI approval (S4), at every level. */
  onReopen?: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <Panel
      title={
        <span style={row}>
          <Seal>{t('studio.loop.proto.versionApproved', { version })}</Seal>
          {proto.approved.ai && (
            <Chip tone="info" icon="sparkles" size="sm">
              {t('studio.loop.proto.aiApproval')}
            </Chip>
          )}
          {t('studio.loop.proto.mustMatch', { change: proto.change.id, version })}
        </span>
      }
    >
      <KV cols={2} items={approvalItems(proto, locale, t)} />
      <p style={{ ...bodyText, margin: 0 }}>{proto.record}</p>
      <ApprovedActions onBuild={onBuild} onChange={onChange} />
      {proto.approved.ai && (
        <div style={row}>
          <Button
            size="sm"
            variant="secondary"
            icon="rotate-ccw"
            disabled={!onReopen}
            onClick={() => onReopen?.()}
          >
            {t('studio.loop.proto.reopen')}
          </Button>
          <span style={captionText}>{t('studio.loop.proto.reopenHelp')}</span>
        </div>
      )}
    </Panel>
  );
}

function approvalItems(proto: ProtoSample, locale: string, t: ReturnType<typeof useT>) {
  const a = proto.approved;
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(a.at));
  const mono = (s: string) => (
    <span translate="no" style={monoText}>
      {s}
    </span>
  );
  return [
    [
      t('studio.loop.proto.rec.by'),
      <span key="by" translate="no">
        {a.ai
          ? t('studio.loop.proto.rec.ai', {
              model: a.ai.model ?? a.agent ?? '',
              reason: a.ai.reason,
            })
          : a.agent
            ? t(a.forYou === true ? 'studio.auto.chosen' : 'studio.auto.chosenFor', {
                agent: agentLabel(a.agent),
                by: a.by,
              })
            : a.by}
      </span>,
    ],
    [t('studio.loop.proto.rec.when'), when],
    [t('studio.loop.proto.rec.commit'), mono(a.commit)],
    [t('studio.loop.proto.rec.fingerprint'), mono(a.fingerprint)],
    [t('studio.loop.proto.rec.file'), <Path key="file">{a.file}</Path>],
  ] as const;
}

function ApprovedActions({
  onBuild,
  onChange,
}: {
  onBuild?: (label: string) => void;
  onChange?: (label: string) => void;
}) {
  const t = useT();
  const buildLabel = t('studio.loop.proto.startBuild');
  const changeLabel = t('studio.loop.proto.startChange');
  return (
    <div style={row}>
      <Button size="sm" icon="wrench" disabled={!onBuild} onClick={() => onBuild?.(buildLabel)}>
        {buildLabel}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        icon="git-branch"
        disabled={!onChange}
        onClick={() => onChange?.(changeLabel)}
      >
        {changeLabel}
      </Button>
    </div>
  );
}
