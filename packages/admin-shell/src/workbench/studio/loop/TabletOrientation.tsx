import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { bodyText } from '../../../components/styles.ts';
import { ControlReason } from './ControlReason.tsx';
import { group } from './parts.tsx';
import type { ProtoView } from './protoView.ts';

export function TabletOrientation({
  view,
  onOrientation,
}: {
  view: ProtoView;
  onOrientation?: (orientation: NonNullable<ProtoView['orientation']>) => void;
}) {
  const t = useT();
  if (view.device === 'desktop') {
    return <p style={{ ...bodyText, margin: 0 }}>{t('studio.loop.proto.orientation.desktop')}</p>;
  }
  if (view.device !== 'tablet') return null;
  return (
    <ControlReason disabled={!onOrientation}>
      <fieldset style={group}>
        <legend style={{ ...bodyText, padding: 0, marginBlockEnd: 'var(--space-2)' }}>
          {t('studio.loop.proto.orientation')}
        </legend>
        {(['portrait', 'landscape'] as const).map((orientation) => (
          <Button
            key={orientation}
            size="lg"
            variant={(view.orientation ?? 'portrait') === orientation ? 'primary' : 'secondary'}
            aria-pressed={(view.orientation ?? 'portrait') === orientation}
            disabled={!onOrientation}
            onClick={() => onOrientation?.(orientation)}
            style={{
              minBlockSize: 'var(--control-lg)',
              height: 'auto',
              maxInlineSize: '100%',
              whiteSpace: 'normal',
              overflowWrap: 'anywhere',
              paddingBlock: 'var(--space-2)',
            }}
          >
            {t(`studio.loop.proto.orientation.${orientation}`)}
          </Button>
        ))}
      </fieldset>
    </ControlReason>
  );
}
