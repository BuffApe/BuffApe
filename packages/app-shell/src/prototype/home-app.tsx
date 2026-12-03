/**
 * The prototype home: one app over a small in-memory store, with its states, journeys and look
 * panel outside it (PROTOTYPE.md; PROCESS.md stage 4). A product passes its own store (a seed and
 * a reducer), named states, journeys, its screens as `render`, and its strings; this module owns
 * the panel, the look (display, language, text size) and the journey player.
 *
 * Development only, like the scenes: a product's `/prototype` route loads it behind `__DEV__`, and
 * a production build leaves it and the sample data out.
 */
import { useT } from '@buffcore/i18n/react';
import { Button, Text } from '@buffcore/ui';
import { useRef, useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { previewSeed, prototypeNavigation, studioPreview } from './home-bridge.ts';
import { usePrototypePlayer, usePrototypeReady } from './home-discovery.ts';
import { applyStep, journeyLook, replayJourney } from './home-journey.ts';
import { HomePanel } from './home-panel.tsx';
import { EmbeddedPlayer } from './home-player.tsx';
import { styles } from './home-styles.ts';
import type {
  PrototypeControls,
  PrototypeHomeProps,
  PrototypeLook,
  PrototypePlay,
} from './home-types.ts';

/** Whether the window has room for the panel beside the app. */
function useWide(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS !== 'web' || width >= 1000;
}

/** The strip above the app on a phone: the product, and the panel's door. */
function Strip({ product, onOpen }: { product: string; onOpen: () => void }) {
  const t = useT();
  return (
    <View style={styles.strip}>
      <View style={styles.stripProduct}>
        <Text variant="label">{product}</Text>
      </View>
      <Button size="sm" variant="secondary" onPress={onOpen}>
        {t('shell.prototype.open')}
      </Button>
    </View>
  );
}

export function PrototypeHome<
  Page extends { screen: Screen },
  State extends string,
  Screen extends string,
  Action,
>({
  product,
  locales,
  states,
  previewStates,
  journeys,
  start,
  seed,
  reduce,
  render,
  look,
  onLook,
  play: firstPlay,
  embedded = false,
}: PrototypeHomeProps<Page, State, Screen, Action>) {
  const wide = useWide();
  const t = useT();
  const search = Platform.OS === 'web' ? globalThis.location.search : '';
  const parentPlayer = embedded && studioPreview(search);
  const connected = embedded && !parentPlayer && !!prototypeNavigation(search);
  const first = firstPlay ? journeys.find((journey) => journey.key === firstPlay.key) : undefined;
  const [page, setPage] = useState<Page>(() =>
    first && firstPlay
      ? replayJourney(seed(first.base), first, firstPlay.step, reduce)
      : seed(start),
  );
  const [started, setStarted] = useState<State>(() => first?.base ?? start);
  const [play, setPlay] = useState<PrototypePlay | null>(
    first && firstPlay ? { key: first.key, step: firstPlay.step } : null,
  );
  usePrototypeReady(
    embedded,
    journeys,
    t,
    parentPlayer ? (previewStates ?? noPreviewStates) : undefined,
    states,
    parentPlayer && new URLSearchParams(search).get('stepCaption') === '1' ? play : null,
  );
  const [drawer, setDrawer] = useState(false);
  /** The look the journey started from: Back replays the steps' own looks over it. */
  const baseLook = useRef<PrototypeLook>(look);

  const restart = (state: State) => {
    setPlay(null);
    setStarted(state);
    setPage(seed(state));
    setDrawer(false);
  };

  const startJourney = (key: string) => {
    const journey = journeys.find((candidate) => candidate.key === key);
    if (!journey) return;
    baseLook.current = look;
    setStarted(journey.base);
    setPage(replayJourney(seed(journey.base), journey, 0, reduce));
    setPlay({ key, step: 0 });
    setDrawer(false);
    const next = journeyLook(baseLook.current, journey, 0);
    if (next.mode !== look.mode || next.locale !== look.locale || next.scale !== look.scale)
      onLook(next);
  };

  const next = () => {
    const journey = play ? journeys.find((candidate) => candidate.key === play.key) : undefined;
    const step = journey?.steps[(play?.step ?? -1) + 1];
    if (!journey || !play || !step) return;
    setPage(applyStep(page, step, reduce));
    setPlay({ key: journey.key, step: play.step + 1 });
    const nextLook = journeyLook(baseLook.current, journey, play.step + 1);
    if (
      nextLook.mode !== look.mode ||
      nextLook.locale !== look.locale ||
      nextLook.scale !== look.scale
    )
      onLook(nextLook);
  };

  const back = () => {
    const journey = play ? journeys.find((candidate) => candidate.key === play.key) : undefined;
    if (!journey || !play || play.step === 0) return;
    const step = play.step - 1;
    setPage(replayJourney(seed(journey.base), journey, step, reduce));
    setPlay({ key: journey.key, step });
    onLook(journeyLook(baseLook.current, journey, step));
  };

  // The studio's preview player: a step or a data choice, shown at once without a reload.
  // A data choice and another journey both start from the look before any journey changed it.
  const resting = useRef<PrototypeLook>(look);
  if (!play) resting.current = look;
  const showLook = (next: PrototypeLook) => {
    if (next.mode !== look.mode || next.locale !== look.locale || next.scale !== look.scale)
      onLook(next);
  };
  usePrototypePlayer(parentPlayer, (choice) => {
    if (!('journey' in choice)) {
      const seeded = 'data' in choice && previewSeed(states, previewStates, choice.data);
      restart(seeded || start);
      return showLook(resting.current);
    }
    const journey = journeys.find((candidate) => candidate.key === choice.journey);
    if (!journey) return;
    const step = choice.step < journey.steps.length ? choice.step : 0;
    if (play?.key !== journey.key) baseLook.current = resting.current;
    setStarted(journey.base);
    setPage(replayJourney(seed(journey.base), journey, step, reduce));
    setPlay({ key: journey.key, step });
    showLook(journeyLook(baseLook.current, journey, step));
  });

  const takeOver = () => {
    setPlay(null);
    setDrawer(false);
  };

  const controls: PrototypeControls = { look, setLook: onLook };
  /** A real button's action: the same reducer the journeys apply at once. */
  const dispatch = (action: Action) => setPage((current) => reduce(current, action));
  const panel = (
    <HomePanel
      states={states}
      journeys={journeys}
      started={started}
      play={play}
      look={look}
      locales={locales}
      onStartState={restart}
      onStartJourney={startJourney}
      onNext={next}
      onBack={back}
      onTakeOver={takeOver}
      onReset={() => restart(started)}
      onLook={onLook}
      {...(wide || embedded ? {} : { onClose: () => setDrawer(false) })}
    />
  );

  return (
    <View style={[styles.root, wide && !embedded ? styles.rowRoot : styles.columnRoot]}>
      {embedded ? null : wide ? (
        <View style={styles.panel}>{panel}</View>
      ) : (
        <Strip product={product} onOpen={() => setDrawer(true)} />
      )}
      <View style={styles.app} aria-label={product} testID="prototype-app">
        {render(page, controls, dispatch)}
      </View>
      {connected &&
        play &&
        (() => {
          const journey = journeys.find((candidate) => candidate.key === play.key);
          const step = journey?.steps[play.step];
          return journey && step ? (
            <EmbeddedPlayer
              caption={step.caption}
              step={play.step}
              total={journey.steps.length}
              onNext={next}
              onTakeOver={takeOver}
            />
          ) : null;
        })()}
      {!embedded && !wide && drawer ? (
        <View style={styles.scrim}>
          <View style={styles.drawer} aria-modal role="dialog" aria-label={product}>
            {panel}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const noPreviewStates = {};
