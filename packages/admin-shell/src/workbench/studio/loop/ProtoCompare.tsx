// Draft v2 beside v1: the same screen in each version, then what changed in the screens, the data
// model and the design. And the approval record of the version the build must match.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Select } from '../../../components/Select.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { AppScene } from '../frame/RealApp.tsx';
import { row } from './parts.tsx';
import type { ProtoSample } from './types.ts';

export { ApprovalRecord } from './ProtoApprovalRecord.tsx';

/** A version of the same screen: its commit, and whether it is still a draft. */
function VersionFrame({
  v,
  scene,
  draft,
  approved,
}: {
  v: ProtoSample['versions'][number];
  scene?: string;
  draft: boolean;
  approved?: boolean;
}) {
  const t = useT();
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 'var(--space-2)',
        width: '15rem',
        maxWidth: '100%',
      }}
    >
      <span style={{ ...row, ...captionText }}>
        <strong>{v.v}</strong>
        <span translate="no" style={monoText}>
          {v.commit}
        </span>
        {(draft || approved) && (
          <Chip size="sm">
            {t(approved ? 'studio.loop.proto.approvedTag' : 'studio.loop.proto.draft')}
          </Chip>
        )}
      </span>
      {scene !== undefined && (
        <AppScene scene={scene} title={`${t('studio.loop.proto.show.patient')} ${v.v}`} />
      )}
    </div>
  );
}

export function Compare({
  proto,
  live,
  onClose,
  pair,
  onPair,
  version,
  approvedVersion,
}: {
  proto: ProtoSample;
  version?: string;
  approvedVersion?: string;
  live?: boolean;
  pair?: [string, string];
  onPair?: (a: string, b: string) => void;
  onClose?: () => void;
}) {
  const t = useT();
  const [v1, v2] = pair
    ? pair.map((v) => proto.versions.find((entry) => entry.v === v))
    : proto.versions;
  const scene = proto.stepScenes[4] ?? proto.scenes.app;
  return (
    <section
      aria-label={t('studio.loop.proto.compareLabel')}
      style={{ display: 'grid', gap: 'var(--space-4)' }}
    >
      {live && pair && <ComparePair proto={proto} pair={pair} onPair={onPair} />}
      <ComparedVersions
        versions={[v1, v2]}
        scene={scene}
        live={live}
        approvedVersion={approvedVersion}
      />
      {v2 && (
        <p style={{ ...bodyText, margin: 0 }}>
          <strong>{t('studio.loop.proto.why')}</strong> {v2.why}
        </p>
      )}
      <Differences proto={proto} />
      <div style={row}>
        <Button disabled={!onClose} size="sm" variant="secondary" icon="play" onClick={onClose}>
          {t(live ? 'studio.loop.proto.closeLiveCompare' : 'studio.loop.proto.closeCompare', {
            version: version ?? '',
          })}
        </Button>
      </div>
    </section>
  );
}

function ComparedVersions({
  versions,
  scene,
  live,
  approvedVersion,
}: {
  versions: (ProtoSample['versions'][number] | undefined)[];
  scene: string;
  live?: boolean;
  approvedVersion?: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-4)',
      }}
    >
      {versions.map((v) =>
        v ? (
          <VersionFrame
            key={v.v}
            v={v}
            scene={live ? undefined : scene}
            draft={v === versions[1] && v.v !== approvedVersion}
            approved={v.v === approvedVersion}
          />
        ) : null,
      )}
    </div>
  );
}

function ComparePair({
  proto,
  pair,
  onPair,
}: {
  proto: ProtoSample;
  pair: [string, string];
  onPair?: (a: string, b: string) => void;
}) {
  const t = useT();
  return (
    <div style={row}>
      {(['compareFrom', 'compareTo'] as const).map((key, index) => (
        <Select
          disabled={!onPair}
          key={key}
          label={t(`studio.loop.proto.${key}`)}
          value={pair[index] ?? ''}
          options={proto.versions
            .filter((v) => v.v !== pair[index === 0 ? 1 : 0])
            .map((v) => ({ value: v.v, label: v.v }))}
          onChange={(v) => onPair?.(index === 0 ? v : pair[0], index === 1 ? v : pair[1])}
        />
      ))}
    </div>
  );
}

function Differences({ proto }: { proto: ProtoSample }) {
  const t = useT();
  const diffs: readonly [string, string][] = [
    [t('studio.loop.proto.diff.screens'), proto.diffs.screens],
    [t('studio.loop.proto.diff.data'), proto.diffs.data],
    [t('studio.loop.proto.diff.design'), proto.diffs.design],
  ];
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
      }}
    >
      {diffs.map(([h, text]) => (
        <Panel key={h} title={h}>
          <span style={bodyText}>{text}</span>
        </Panel>
      ))}
    </div>
  );
}
