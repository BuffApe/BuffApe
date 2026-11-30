// The canvas: the product's own scene pages; a comment pins on top of them.
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useState } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import type { Frame } from '../../../components/DeviceFrame.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { PrototypeComment } from '../../app/prototype.ts';
import { AppScene, ConsoleScene } from '../frame/RealApp.tsx';
import { ConsolePreview } from './ConsolePreview.tsx';
import { AreaPicker, CommentCard, Pin } from './ProtoComment.tsx';
import { Peek, row } from './parts.tsx';
import type { ProtoView } from './protoView.ts';
import type { JourneyDef, ProtoSample } from './types.ts';

function Labelled({
  label,
  children,
  width = '17rem',
}: {
  label: string;
  children: ReactNode;
  width?: string;
}) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 'var(--space-2)',
        width,
        maxWidth: '100%',
      }}
    >
      <span style={{ ...captionText, display: 'flex', gap: 'var(--space-2)' }}>{label}</span>
      {children}
    </div>
  );
}

/** The data states: the full sample and the state picked, in the app's own look, side by side. */
function States({
  proto,
  view,
  onConsoleRetry,
}: {
  proto: ProtoSample;
  view: ProtoView;
  onConsoleRetry?: () => void;
}) {
  const t = useT();
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-4)',
      }}
    >
      <Labelled label={t(`studio.loop.proto.data.${view.data}`)}>
        <Peek height="30rem">
          <AppScene
            scene={proto.scenes[view.data === 'full' ? 'app' : view.data]}
            frame={
              view.device === 'tablet' ? 'tablet' : view.device === 'desktop' ? 'desktop' : 'phone'
            }
            orientation={view.orientation ?? 'portrait'}
            title={t(`studio.loop.proto.data.${view.data}`)}
          />
        </Peek>
      </Labelled>
      <Labelled label={t('studio.loop.proto.show.console')} width="34rem">
        <ConsoleCanvas
          scene={proto.scenes.console}
          url={proto.consoleUrl}
          live={view.live}
          source={proto.consoleRead}
          onRetry={onConsoleRetry}
          frame={consoleFrame(view)}
          orientation={view.orientation ?? 'portrait'}
        />
      </Labelled>
    </div>
  );
}

interface CanvasProps {
  onConsoleRetry?: () => void;
  proto: ProtoSample;
  view: ProtoView;
  journey?: JourneyDef;
  onComment?: (comment: PrototypeComment) => void;
  onContext?: (screen: string, step: number) => void;
}

export function Canvas({
  proto,
  view,
  journey,
  onComment,
  onContext,
  onConsoleRetry,
}: CanvasProps) {
  const [area, onArea] = useState({ x: 0, y: 0, w: 100, h: 100 });
  if (view.states) return <States proto={proto} view={view} onConsoleRetry={onConsoleRetry} />;
  const phone = proto.stepScenes[view.step] ?? proto.scenes.app;
  const showPhone = view.focus !== 'console';
  const showConsole = view.focus !== 'patient';
  return (
    <div
      style={{
        display: 'grid',
        minInlineSize: 0,
        gap: 'var(--space-4)',
        gridTemplateColumns:
          view.device === 'tablet' || view.device === 'desktop'
            ? 'repeat(auto-fit, minmax(min(100%, 24rem), 1fr))'
            : view.comment || (showPhone && showConsole)
              ? 'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))'
              : showPhone
                ? 'minmax(0, 15rem)'
                : 'minmax(0, 1fr)',
        alignItems: 'start',
      }}
    >
      {(showPhone || view.live) && (
        <div hidden={!showPhone}>
          <PhoneCanvas
            scene={phone}
            device={view.device}
            orientation={view.orientation ?? 'portrait'}
            comment={view.comment}
            area={area}
            onArea={onComment && view.comment ? onArea : undefined}
          />
        </div>
      )}
      {view.comment && (
        <CommentCard
          proto={onContext ? { ...proto, comment: { ...proto.comment, screen: phone } } : proto}
          text={proto.comment.text}
          step={view.step}
          context={{
            stepName: journey?.steps[view.step],
            stepCount: journey?.steps.length,
            screenName: proto.others.find((scene) => scene.scene === phone)?.label,
          }}
          onComment={onComment}
          onContext={onContext}
          area={area}
          onArea={onArea}
        />
      )}
      {(showConsole || view.live) && (
        <div hidden={!showConsole}>
          <ConsoleCanvas
            scene={proto.scenes.console}
            url={proto.consoleUrl}
            live={view.live}
            source={proto.consoleRead}
            onRetry={onConsoleRetry}
            frame={consoleFrame(view)}
            orientation={view.orientation ?? 'portrait'}
          />
        </div>
      )}
    </div>
  );
}

const consoleFrame = (view: ProtoView): Frame =>
  view.device === 'tablet' ? 'tablet' : view.device === 'desktop' ? 'desktop' : 'admin';

function ConsoleCanvas({
  scene,
  live,
  url,
  source,
  onRetry,
  frame,
  orientation,
}: {
  scene: string;
  live?: boolean;
  url?: string;
  source?: ProtoSample['consoleRead'];
  onRetry?: () => void;
  frame: Frame;
  orientation: ProtoView['orientation'];
}) {
  const t = useT();
  return live || !scene ? (
    <ConsolePreview
      scene={scene}
      url={url}
      source={source}
      onRetry={onRetry}
      frame={frame}
      orientation={orientation}
    />
  ) : (
    <ConsoleScene
      scene={scene}
      title={t('studio.loop.proto.show.console')}
      frame={frame}
      orientation={orientation}
    />
  );
}

/** Where each part of the console comes from: the product's own, BuffCore's, an extension's. */
export function Parts({ proto }: { proto: ProtoSample }) {
  const t = useT();
  const tone = { product: 'brand', buffcore: 'neutral', extension: 'info' } as const;
  return (
    <Panel title={t('studio.loop.proto.parts')}>
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
        {t('studio.loop.proto.partsHelp')}
      </p>
      <div style={row}>
        {proto.parts.map((p) => (
          <Chip
            key={p.name}
            tone={tone[p.from]}
            size="sm"
            icon={p.from === 'extension' ? 'layers' : undefined}
          >
            <span translate="no">{p.name}</span> · {t(`studio.loop.proto.from.${p.from}`)}
          </Chip>
        ))}
      </div>
    </Panel>
  );
}

function PhoneCanvas({
  scene,
  comment,
  area,
  onArea,
  device,
  orientation,
}: {
  scene: string;
  device?: ProtoView['device'];
  orientation?: ProtoView['orientation'];
  comment?: boolean;
  area: PrototypeComment['area'];
  onArea?: (area: PrototypeComment['area']) => void;
}) {
  const t = useT();
  return (
    <div style={{ position: 'relative', minInlineSize: 0 }}>
      <AppScene
        scene={scene}
        frame={device === 'tablet' ? 'tablet' : device === 'desktop' ? 'desktop' : 'phone'}
        orientation={orientation}
        title={t('studio.loop.proto.show.patient')}
      />
      {onArea && <AreaPicker area={area} onArea={onArea} />}
      {comment && !onArea && (
        <span
          style={{
            position: 'absolute',
            insetBlockStart: '15rem',
            insetInlineEnd: 'var(--space-2)',
          }}
        >
          <Pin n={1} />
        </span>
      )}
    </div>
  );
}
