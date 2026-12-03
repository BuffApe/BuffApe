import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Choice, LoadedProps, Navigation, Props } from './PrototypeApp.tsx';
import { PrototypeAppFrame } from './PrototypeAppFrame.tsx';
import { PrototypeAppView } from './PrototypeAppView.tsx';
import { useShowPreview } from './PrototypePreviewSlot.tsx';
import type { DataState } from './protoView.ts';
import { usePrototypeFrame } from './usePrototypeFrame.ts';
import type { StageShow } from './workspace-state.tsx';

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

/** The running app's part of the workspace, shown in the slot above it (PrototypePreviewSlot). */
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
  // One step mover for as long as the app runs: what draws over the stage keeps its hold on it.
  const latest = useRef({ selected, model, onNavigate, preview });
  useLayoutEffect(() => {
    latest.current = { selected, model, onNavigate, preview };
  });
  const onStep = useCallback((next: number) => {
    const { selected, model, onNavigate } = latest.current;
    if (selected && model.preview && model.alive() && next >= 0 && next < selected.steps)
      onNavigate({ journey: selected, step: next, overlay: true });
  }, []);
  const partAt = useCallback((x: number, y: number) => latest.current.model.partAt(x, y), []);
  // A mark in the change list shows its device, and its journey step or sample data, again.
  const onShow = useCallback((place: StageShow) => {
    const { model, onNavigate, preview } = latest.current;
    preview.onDevice?.(place.device);
    if (place.device === 'tablet') preview.onOrientation?.(place.orientation ?? 'portrait');
    if (!model.alive()) return;
    const journey = model.journeys?.find((entry) => entry.key === place.journey);
    const data = (place.data ?? 'full') as DataState;
    if (journey) onNavigate({ journey, step: place.step ?? 0, overlay: true });
    else if (!place.journey && model.preview?.includes(data)) onNavigate({ data });
  }, []);
  useShowPreview({
    product,
    app,
    ready,
    href: ready ? href : undefined,
    roles: preview.roles,
    journeys,
    left: model.left,
    journey: selected?.key,
    device: preview.device ?? 'mobile',
    orientation: preview.orientation,
    onDevice: preview.onDevice,
    onOrientation: preview.onOrientation,
    dataStates: model.preview,
    data: !selected && model.preview?.includes(data) ? data : undefined,
    onPlay: play,
    partAt,
    onShow,
    onData: (choice) => {
      if (model.alive() && model.preview?.includes(choice)) onNavigate({ data: choice });
    },
    play:
      current && (model.preview || opening)
        ? {
            title: current.title,
            step,
            total: current.steps,
            caption: caption?.key === current.key && caption.step === step ? caption.text : '',
            pending: !ready,
            onStep,
          }
        : undefined,
  });
  return null;
}
