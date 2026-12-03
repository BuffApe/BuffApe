import { type ReactNode, useEffect, useMemo } from 'react';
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
  /** `shown`: the running app was told by a message, so the frame keeps its document. */
  onNavigate: (choice: Choice, shown: boolean) => void;
  onSwitch: () => void;
}) {
  const model = usePrototypeFrame(
    new URL(props.address).origin,
    navigation.id,
    props.address !== props.given ? onSwitch : undefined,
    // One missed probe is not "not running" while the app answered lately.
    props.running === false && props.snapshotReady ? undefined : props.running,
  );
  // The address is fixed for each document the frame loads (a navigation, or a retry of it), with
  // the choice of that moment; a later choice the running app was told leaves it, so no reload.
  const previewing = !!props.preview;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new document takes the current choice
  const url = useMemo(
    () => frameAddress(props, navigation, previewing),
    [props.address, props.locale, props.mode, previewing, navigation.id, model.frameKey],
  );
  const ready = model.journeys !== undefined;
  // In the studio's preview a running app is told the choice; elsewhere the frame reloads with it.
  const go = (choice: Choice) =>
    onNavigate(
      choice,
      !!props.preview &&
        model.show({ journey: choice.journey?.key, step: choice.step, data: choice.data }),
    );
  const play = (key: string) => {
    const journey = model.journeys?.find((candidate) => candidate.key === key);
    if (journey && model.alive()) go({ journey, overlay: model.preview !== undefined });
  };
  // Play on another page: once the running app lists its journeys, that one starts at step 1.
  const asked = props.play;
  const listed = model.journeys;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per request and journey list
  useEffect(() => {
    if (!asked || !listed || !model.alive()) return;
    const journey =
      listed.find((candidate) => candidate.key === asked.id) ??
      listed.find((candidate) => !!asked.name && candidate.title === asked.name);
    if (journey) go({ journey, step: 0, overlay: model.preview !== undefined });
    else props.onPlayed?.();
  }, [asked, listed]);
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
        {...{ app, model, navigation, play }}
        onNavigate={go}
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

function frameAddress(props: LoadedProps, navigation: Navigation, previewing: boolean) {
  const url = new URL(props.address);
  url.search = new URLSearchParams({
    embed: '1',
    apeNav: navigation.id,
    locale: props.locale,
    mode: props.mode,
    ...(navigation.journey ? { journey: navigation.journey.key } : {}),
    ...(previewing ? { studioPreview: '1', stepCaption: '1' } : {}),
    ...(navigation.step !== undefined ? { step: String(navigation.step) } : {}),
    ...(navigation.data ? { data: navigation.data } : {}),
  }).toString();
  return url;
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
