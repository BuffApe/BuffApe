import type { ReactNode } from 'react';
import { groupJourneys } from './ProtoJourneys.tsx';
import type { Choice, LoadedProps, Navigation, Props } from './PrototypeApp.tsx';
import { PrototypeAppFrame } from './PrototypeAppFrame.tsx';
import { PrototypeAppView } from './PrototypeAppView.tsx';
import { PrototypePreview } from './PrototypePreview.tsx';
import { usePrototypeFrame } from './usePrototypeFrame.ts';

export function PrototypeAttempt({
  navigation,
  onNavigate,
  onSwitch,
  ...props
}: LoadedProps & {
  navigation: Navigation;
  onNavigate: (choice: Choice) => void;
  onSwitch: () => void;
}) {
  const search = new URLSearchParams({
    embed: '1',
    apeNav: navigation.id,
    locale: props.locale,
    mode: props.mode,
    ...(navigation.journey ? { journey: navigation.journey.key } : {}),
    ...(props.preview ? { studioPreview: '1' } : {}),
    ...(props.preview && navigation.journey ? { stepCaption: '1' } : {}),
    ...(navigation.step !== undefined ? { step: String(navigation.step) } : {}),
    ...(navigation.data ? { data: navigation.data } : {}),
  }).toString();
  const url = new URL(props.address);
  url.search = search;
  const model = usePrototypeFrame(
    url.origin,
    navigation.id,
    props.address !== props.given ? onSwitch : undefined,
    // One missed probe is not "not running" while the app answered lately.
    props.running === false && props.snapshotReady ? undefined : props.running,
  );
  const ready = model.journeys !== undefined;
  const play = (key: string) => {
    const journey = model.journeys?.find((candidate) => candidate.key === key);
    if (journey && model.alive()) onNavigate({ journey, overlay: model.preview !== undefined });
  };
  const app = (
    <PrototypeAppFrame
      key={model.frameKey}
      frame={model.frame}
      url={url.href}
      href={props.href}
      product={props.product}
      ready={ready}
      enlarged={!!navigation.journey}
      failure={model.failure}
      recoverable={model.recoverable}
      onDev={props.onDev}
      cause={model.cause}
      fill={!!props.preview}
    />
  );
  if (props.preview)
    return (
      <LivePreview
        {...props}
        preview={props.preview}
        {...{ app, model, navigation, onNavigate, play }}
      />
    );
  return (
    <PrototypeAppView
      title={props.product}
      href={props.href}
      ready={ready}
      journeys={model.journeys ?? []}
      left={model.left}
      onPlay={play}
      onSignInHelp={() => model.fail('cookies')}
      app={app}
      reviewPanel={props.reviewPanel?.(ready, true)}
    />
  );
}

function LivePreview({
  app,
  product,
  href,
  preview,
  model,
  navigation,
  onNavigate,
  play,
}: Pick<LoadedProps, 'product' | 'href'> & {
  app: ReactNode;
  preview: NonNullable<Props['preview']>;
  model: ReturnType<typeof usePrototypeFrame>;
  navigation: Navigation;
  onNavigate: (choice: Choice) => void;
  play: (key: string) => void;
}) {
  const ready = model.journeys !== undefined;
  const journeys = model.journeys ?? [];
  const selected = journeys.find((journey) => journey.key === navigation.journey?.key);
  const opening = !ready && !model.failure && navigation.overlay ? navigation.journey : undefined;
  const current = selected ?? opening;
  const requested = navigation.step ?? 0;
  const step = current && requested < current.steps ? requested : 0;
  const caption = model.stepCaption;
  const data = navigation.data ?? 'full';
  return (
    <PrototypePreview
      product={product}
      app={app}
      ready={ready}
      href={ready ? href : undefined}
      groups={groupJourneys(journeys, preview.roles)}
      left={model.left}
      journey={selected?.key}
      device={preview.device ?? 'mobile'}
      onDevice={preview.onDevice}
      dataStates={model.preview}
      data={!selected && model.preview?.includes(data) ? data : undefined}
      onPlay={play}
      onData={(choice) => {
        if (model.alive() && model.preview?.includes(choice)) onNavigate({ data: choice });
      }}
      play={
        current && (model.preview || opening)
          ? {
              step,
              total: current.steps,
              caption: caption?.key === current.key && caption.step === step ? caption.text : '',
              pending: !ready,
              onStep: (next) => {
                if (
                  selected &&
                  model.preview &&
                  model.alive() &&
                  next >= 0 &&
                  next < selected.steps
                )
                  onNavigate({ journey: selected, step: next, overlay: true });
              },
            }
          : undefined
      }
    />
  );
}
