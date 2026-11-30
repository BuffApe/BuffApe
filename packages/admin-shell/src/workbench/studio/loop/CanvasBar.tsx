import { useT } from '@buffcore/i18n/react';
import { IconButton } from '../../../components/IconButton.tsx';
import { Select } from '../../../components/Select.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { captionText } from '../../../components/styles.ts';
import { Tabs } from '../../../components/Tabs.tsx';
import { ControlReason } from './ControlReason.tsx';
import { group, row } from './parts.tsx';
import type { DataState, ProtoView } from './protoView.ts';
import { ReasonButton } from './ReasonButton.tsx';
import { TabletOrientation } from './TabletOrientation.tsx';

const DATA: readonly DataState[] = ['full', 'empty', 'loading', 'error'];
const SHOW = ['both', 'patient', 'console'] as const;
interface Props {
  view: ProtoView;
  onDevice?: (device: NonNullable<ProtoView['device']>) => void;
  onOrientation?: (orientation: NonNullable<ProtoView['orientation']>) => void;
  onFocus?: (focus: ProtoView['focus']) => void;
  onData?: (data: DataState) => void;
  onMarks?: (on: boolean) => void;
  onFullScreen?: () => void;
}

/** All canvas controls use the page's width; marks and playback sit below. */
export function CanvasBar(props: Props) {
  const { view, onDevice, onFocus, onData, onMarks, onFullScreen } = props;
  const t = useT();
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div data-canvas-controls style={{ ...row, gap: 'var(--space-2)', alignItems: 'start' }}>
        <ControlReason disabled={!onFocus}>
          <Tabs
            label={t('studio.loop.proto.show')}
            value={view.focus}
            onChange={onFocus}
            disabled={!onFocus}
            tabs={SHOW.map((s) => [s, t(`studio.loop.proto.show.${s}`)] as const)}
          />
        </ControlReason>
        <Devices view={view} onDevice={onDevice} />
        <Select
          size="sm"
          labelHidden
          label={t('studio.loop.proto.data')}
          value={view.data}
          disabled={!onData}
          help={!onData ? t('studio.loop.design.why.unavailable') : undefined}
          onChange={(value) => onData?.(value as DataState)}
          options={DATA.map((s) => ({ value: s, label: t(`studio.loop.proto.data.${s}`) }))}
        />
        <span style={{ flex: 1 }} />
        <ReasonButton
          size="sm"
          variant="secondary"
          icon="eye"
          disabled={!onFullScreen}
          why={!onFullScreen ? t('studio.loop.design.why.unavailable') : undefined}
          onClick={onFullScreen}
        >
          {t('studio.loop.proto.fullScreen')}
        </ReasonButton>
      </div>
      <TabletOrientation view={view} onOrientation={props.onOrientation} />
      <CanvasStatus view={view} onMarks={onMarks} />
    </div>
  );
}

function CanvasStatus({ view, onMarks }: Pick<Props, 'view' | 'onMarks'>) {
  const t = useT();
  return (
    <div style={{ ...row, gap: 'var(--space-4)' }}>
      <ControlReason disabled={!onMarks}>
        <Switch
          on={view.marks ?? true}
          disabled={!onMarks}
          onChange={onMarks}
          label={t('studio.loop.proto.marks')}
        />
      </ControlReason>
      <span style={captionText}>{playing(view, t)}</span>
    </div>
  );
}

function playing(view: ProtoView, t: ReturnType<typeof useT>) {
  if (view.comment) return t('studio.loop.proto.playing.comment');
  if (!view.version || !view.journey)
    return [
      !view.version && t('studio.loop.design.playing.noVersion'),
      !view.journey && t('studio.loop.design.playing.noJourney'),
    ]
      .filter(Boolean)
      .join(' \u00b7 ');
  return t(
    view.approved ? 'studio.loop.proto.playing.approved' : 'studio.loop.proto.playing.draft',
    { version: view.version },
  );
}

function Devices({ view, onDevice }: Pick<Props, 'view' | 'onDevice'>) {
  const t = useT();
  return (
    <ControlReason disabled={!onDevice}>
      <fieldset aria-label={t('studio.loop.proto.device')} style={{ ...group, flexWrap: 'nowrap' }}>
        {(['mobile', 'tablet', 'desktop'] as const).map((device) => (
          <IconButton
            key={device}
            size="sm"
            icon={device === 'desktop' ? 'monitor' : 'smartphone'}
            label={t(`studio.loop.proto.device.${device}`)}
            pressed={device === (view.device ?? 'mobile')}
            disabled={!onDevice}
            onClick={() => onDevice?.(device)}
          />
        ))}
      </fieldset>
    </ControlReason>
  );
}
