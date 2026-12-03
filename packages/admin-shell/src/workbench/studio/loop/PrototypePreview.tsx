// The prototype workspace around the running app: the bar (app, device, tools), the journeys and
// screens on the left, the device in the middle with its step bar under it, and on a phone-wide
// studio the bar at the app's foot with the journeys in a sheet.
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useMemo, useState } from 'react';
import { Sheet } from '../../../components/Sheet.tsx';
import { usePrototypeNarrow } from '../frame/layout.ts';
import { PrototypeUnavailable } from './PrototypeUnavailable.tsx';
import type { Left, PlayableJourney } from './prototype-bridge.ts';
import type { DataState, ProtoView } from './protoView.ts';
import type { JourneyRole } from './types.ts';
import { WorkspaceBar } from './WorkspaceBar.tsx';
import { useStepName } from './WorkspaceJourneys.tsx';
import { WorkspaceLeft, type WorkspaceLeftProps } from './WorkspaceLeft.tsx';
import { WorkspaceStage } from './WorkspaceStage.tsx';
import { FootBar, StepBar, type WorkspacePlay } from './WorkspaceSteps.tsx';
import { openJourney, type WorkspaceJourney, workspaceGroups } from './workspace-journeys.ts';
import { type WorkspaceStage as Stage, useWorkspace } from './workspace-state.tsx';

type Device = NonNullable<ProtoView['device']>;
type Orientation = NonNullable<ProtoView['orientation']>;

/** The customer app's journey playing: its step, the app's words for it, and how to move. */
export interface PreviewPlay {
  title: string;
  step: number;
  total: number;
  caption: string;
  pending?: boolean;
  onStep: (step: number) => void;
}

export interface PrototypePreviewProps {
  product: string;
  /** The customer app's frame, or what stands in for it. */
  app: ReactNode;
  ready?: boolean;
  href?: string;
  /** The plan's journeys, by role and app. */
  roles: readonly JourneyRole[];
  /** The journeys the running app plays. */
  journeys: readonly PlayableJourney[];
  left?: readonly Left[];
  /** The app's journey playing (its key). */
  journey?: string;
  device: Device;
  orientation?: Orientation;
  onDevice?: (device: Device) => void;
  onOrientation?: (orientation: Orientation) => void;
  data?: DataState;
  dataStates?: readonly DataState[];
  onData?: (data: DataState) => void;
  onPlay?: (key: string) => void;
  play?: PreviewPlay;
  /** The running app's part at a point, and showing a marked place again (marking reads them). */
  partAt?: Stage['partAt'];
  onShow?: Stage['show'];
}

/** Which journey each app has open, what a click on one does, and the step bar for the shown app. */
function useJourneys(props: PrototypePreviewProps) {
  const space = useWorkspace();
  const name = useStepName();
  const { roles, journeys, journey, play, onPlay } = props;
  const groups = useMemo(() => workspaceGroups(roles, journeys), [roles, journeys]);
  // An app journey the running app does not play, opened to read its steps.
  const [peek, setPeek] = useState<string>();
  const appOpen = openJourney(groups, 'app', peek, peek ? undefined : journey);
  const consoleOpen = openJourney(groups, 'console', space.console.journey);
  const playing = !!play && !peek && !!appOpen?.key && appOpen.key === journey;
  const onOpen = (picked: WorkspaceJourney) => {
    if (picked.where === 'console') {
      space.setApp('console');
      if (picked.id !== space.console.journey) space.setConsole({ journey: picked.id, step: 0 });
      return;
    }
    space.setApp('app');
    if (!picked.key || !onPlay) return setPeek(picked.id);
    setPeek(undefined);
    if (picked.key !== journey) onPlay(picked.key);
  };
  const toConsole = (journey: WorkspaceJourney) => (step: number) =>
    space.setConsole({ journey: journey.id, step });
  const appPlay: WorkspacePlay | undefined =
    play && !peek
      ? {
          journey: appOpen?.name ?? play.title,
          step: play.step,
          total: play.total,
          caption: play.caption || (appOpen ? name(appOpen, play.step) : ''),
          pending: play.pending,
          onStep: play.onStep,
        }
      : undefined;
  const consolePlay: WorkspacePlay | undefined = consoleOpen && {
    journey: consoleOpen.name,
    step: space.console.step,
    total: consoleOpen.steps.length,
    caption: name(consoleOpen, space.console.step),
    onStep: toConsole(consoleOpen),
  };
  const onApp = space.app === 'app';
  const shownPlay = onApp ? appPlay : consolePlay;
  // What the customer app shows, whichever journey the list has open (a mark records it).
  const shown = journey ? openJourney(groups, 'app', undefined, journey) : undefined;
  const appWhere = {
    journey: play && shown?.key === journey ? journey : undefined,
    step: play?.step,
    screen: play ? play.caption || (shown ? name(shown, play.step) : play.title) : '',
  };
  return {
    list: {
      groups,
      open: onApp ? appOpen : consoleOpen,
      step: shownPlay?.step ?? 0,
      onOpen,
      onStep: onApp
        ? playing && !play?.pending
          ? play?.onStep
          : undefined
        : consoleOpen && toConsole(consoleOpen),
    },
    play: shownPlay,
    where: onApp
      ? appWhere
      : { journey: consoleOpen?.id, step: consolePlay?.step, screen: consolePlay?.caption ?? '' },
  };
}

export function PrototypePreview(props: PrototypePreviewProps) {
  const t = useT();
  const narrow = usePrototypeNarrow();
  const space = useWorkspace();
  const [sheet, setSheet] = useState<'journeys' | 'signin'>();
  const journeys = useJourneys(props);
  const device = props.device;
  const orientation = props.orientation ?? 'portrait';
  const screen =
    journeys.where.screen ||
    (space.app === 'console' ? t('studio.workspace.console') : props.product);
  const { journey, step } = journeys.where;
  // Kept while nothing in it changes: what draws over the device reads the stage.
  const data = space.app === 'app' && !journey ? props.data : undefined;
  const where = useMemo(() => ({ journey, step, screen, data }), [journey, step, screen, data]);
  // Play belongs to the journey shown, in its app, on its device: any switch stops it.
  const playing = [space.app, journey ?? '', device, orientation].join(' ');
  const left = (close?: () => void): WorkspaceLeftProps => ({
    ...journeys.list,
    onOpen: (journey) => {
      journeys.list.onOpen(journey);
      if (journey.where === 'console' || journey.key) close?.();
    },
    ready: props.ready,
    left: props.left,
    data: props.data,
    dataStates: props.dataStates,
    onData: props.onData,
    onSignInHelp: props.ready ? () => setSheet('signin') : undefined,
  });
  const stage = (
    <WorkspaceStage
      device={device}
      orientation={orientation}
      narrow={narrow}
      app={props.app}
      where={where}
      partAt={props.partAt}
      show={props.onShow}
      below={!narrow && journeys.play && <StepBar play={journeys.play} context={playing} />}
    />
  );
  return (
    <div
      data-section="app"
      // The app answered and listed what it plays (browser tests wait on it).
      data-app-ready={props.ready ? '' : undefined}
      style={{
        display: 'grid',
        gridTemplateRows: narrow ? 'auto minmax(0, 1fr) auto' : 'auto minmax(0, 1fr)',
        minBlockSize: 0,
        minInlineSize: 0,
      }}
    >
      <WorkspaceBar
        device={device}
        orientation={orientation}
        narrow={narrow}
        onDevice={props.onDevice}
        onOrientation={props.onOrientation}
      />
      {/* One tree at every width: the stage keeps its place, so the app's frame never reloads. */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: narrow
            ? 'minmax(0, 1fr)'
            : 'calc(var(--width-margin) * .72) minmax(0, 1fr)',
          minBlockSize: 0,
        }}
      >
        {!narrow && (
          <aside
            aria-label={t('studio.workspace.left')}
            style={{
              minBlockSize: 0,
              display: 'grid',
              boxSizing: 'border-box',
              padding: 'var(--space-3)',
              background: 'var(--surface-page)',
              borderInlineEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
            }}
          >
            <WorkspaceLeft {...left()} />
          </aside>
        )}
        {stage}
      </div>
      {narrow && <FootBar play={journeys.play} onJourneys={() => setSheet('journeys')} />}
      {sheet === 'journeys' && (
        <Sheet title={t('studio.workspace.left')} onClose={() => setSheet(undefined)}>
          <WorkspaceLeft {...left(() => setSheet(undefined))} />
        </Sheet>
      )}
      {sheet === 'signin' && (
        <Sheet title={t('simple.options.signin')} onClose={() => setSheet(undefined)}>
          <PrototypeUnavailable
            status="cookies"
            product={props.product}
            href={props.href}
            onOpen={() => setSheet(undefined)}
          />
        </Sheet>
      )}
    </div>
  );
}
