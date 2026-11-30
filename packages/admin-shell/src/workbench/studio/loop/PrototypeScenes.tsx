import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { useLayout } from '../frame/layout.ts';
import { Place } from '../frame/Place.tsx';
import { CanvasBar } from './CanvasBar.tsx';
import { ControlReason } from './ControlReason.tsx';
import { Canvas, Parts } from './ProtoCanvas.tsx';
import { ProtoJourneys } from './ProtoJourneys.tsx';
import type { PrototypePageProps } from './PrototypePage.tsx';
import { homeLink, homeStack } from './PrototypeUnavailable.tsx';
import { prototypeAddress } from './prototype-bridge.ts';
import type { ProtoView } from './protoView.ts';

type WorkingProps = Pick<
  PrototypePageProps,
  | 'sample'
  | 'home'
  | 'onComment'
  | 'onContext'
  | 'onDevice'
  | 'onOrientation'
  | 'onFocus'
  | 'onJourney'
  | 'onPlayer'
  | 'onData'
  | 'onMarks'
  | 'onFullScreen'
  | 'onConsoleRetry'
> & {
  view: ProtoView;
};

export function PrototypeSceneTools(props: WorkingProps) {
  const { sample, view } = props;
  const { proto } = sample;
  const { ref, layout } = useLayout();
  const journeys = sample.journeys.flatMap((role) => role.journeys);
  return (
    <>
      <CanvasBar {...props} />
      <div
        ref={ref}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-4)',
          alignItems: 'flex-start',
        }}
      >
        {!props.home && <JourneyColumn {...props} narrow={layout === 'narrow'} />}
        <div style={{ flex: '3 1 24rem', minWidth: 0, display: 'grid', gap: 'var(--space-3)' }}>
          <Canvas
            {...props}
            proto={proto}
            journey={journeys.find((journey) => journey.id === view.journey) ?? journeys[0]}
          />
        </div>
      </div>
      {(!view.live || proto.parts.length > 0) && <Parts proto={proto} />}
    </>
  );
}

function JourneyColumn(props: WorkingProps & { narrow: boolean }) {
  const { sample, view, narrow } = props;
  const journeys = sample.journeys.flatMap((role) => role.journeys);
  const chosen = journeys.find((journey) => journey.id === view.journey) ?? journeys[0];
  const show = !view.live || journeys.some((journey) => journey.steps.length > 0);
  return (
    <ControlReason
      style={{ flex: '1 1 14rem', maxWidth: narrow ? undefined : '18rem' }}
      disabled={show && (!props.onJourney || !props.onPlayer || !chosen?.steps.length)}
    >
      {show && (
        <ProtoJourneys {...props} step={view.step} journey={view.journey} playing={view.playing} />
      )}
      <Place id="side:prototype" />
    </ControlReason>
  );
}

export function PrototypeScenes(props: PrototypePageProps & { view: ProtoView }) {
  const t = useT();
  const [expanded, expand] = useState(false);
  const url = prototypeAddress(props.sample.proto.consoleUrl);
  if (!props.home || (props.home.source === 'missing' && !props.view.comment)) return null;
  if (url) url.search = 'scenes';
  return (
    <section data-section="scenes" style={homeStack}>
      <h2 style={{ margin: 0, fontSize: 'var(--font-size-body-lg)' }}>
        {t('studio.prototype.scenes')}
      </h2>
      <p style={{ margin: 0 }}>{t('studio.prototype.sceneHelp')}</p>
      {url && props.home.source === 'present' && (
        <a href={url.href} target="_blank" rel="noopener noreferrer" style={homeLink}>
          {t('studio.prototype.browse')}
        </a>
      )}
      <details
        open={expanded || !!props.view.comment}
        onToggle={(event) => expand(event.currentTarget.open)}
      >
        <summary style={homeLink}>{t('studio.prototype.scenes')}</summary>
        {(expanded || props.view.comment) && <PrototypeSceneTools {...props} />}
      </details>
    </section>
  );
}
