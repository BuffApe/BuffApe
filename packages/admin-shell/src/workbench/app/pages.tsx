import {
  type Chat,
  type NewChat,
  REVIEW_STEPS,
  type StudioState,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import { Page } from '../../components/Page.tsx';
import { EmptyState } from '../../components/states.tsx';
import { ContentPlace } from '../studio/content/ContentPlace.tsx';
import { Place } from '../studio/frame/Place.tsx';
import { AutoChoices } from '../studio/loop/AutoChoices.tsx';
import { ServedBrand } from '../studio/loop/ServedBrand.tsx';
import { ServedPlanning } from '../studio/loop/ServedPlanning.tsx';
import { DevicesPage } from '../studio/run/DevicesPage.tsx';
import { DevServerPage } from '../studio/run/DevServerPage.tsx';
import { ReleaseIcon } from '../studio/run/ReleaseIcon.tsx';
import { ReleasePage } from '../studio/run/ReleasePage.tsx';
import { ReleasesPage } from '../studio/run/ReleasesPage.tsx';
import type { StudioPage } from '../studio/types.ts';
import { initialWorkUi } from '../studio/work/WorkPage.tsx';
import type { ServerForm } from '../types.ts';
import type { StudioActions } from './actions.ts';
import { briefHasContent } from './loop.ts';
import { PlanWait } from './plan-wait.tsx';
import { devicesProps, devProps, releaseProps, releasesProps } from './run.ts';
import { ServedAgents } from './ServedAgents.tsx';
import { ServedPrototype } from './ServedPrototype.tsx';
import { ServedSetup } from './ServedSetup.tsx';
import { ServedStart } from './ServedStart.tsx';
import { ServedWork, type WorkPosition } from './ServedWork.tsx';
import { useShownChoices } from './shown-choices.ts';
import { useIcon } from './useIcon.ts';

/** Route built pages through their fact mappers and container callbacks. */
interface StudioPagesProps {
  every?: number;
  change?: string;
  onChange?: (change?: string) => void;
  state: StudioState;
  page: StudioPage;
  actions: StudioActions;
  onLevel?: StudioActions['level'];
  /** The agent the top bar names, for the Start page's level rows. */
  agentName?: string;
  onComment?: (text: string) => void;
  /** Sends to a step's chat: `false` when the message did not go. */
  onStep?: (body: NewChat, text: string, fresh?: boolean, quiet?: boolean) => unknown;
  prototypeTurn?: React.ComponentProps<typeof ServedPrototype>['prototypeTurn'];
  /** The chat the panel shows: a planning step's own carries its questions and choices. */
  stepChat?: Chat;
  /** The step's chat was read: until then its card does not guess what it asks. */
  stepRead?: boolean;
}

export function StudioPages(props: StudioPagesProps) {
  const iconSrc = useIcon(props.state.appIcon?.fingerprint, props.actions.readIcon);
  const [journey, pickJourney] = useState<string>();
  const [chosen, pickChange] = useState<string>();
  const [workUi, onWorkUi] = useState(initialWorkUi);
  const workPosition = useRef<WorkPosition>({ offset: 0 });
  const change = props.onChange ? props.change : chosen;
  useEffect(() => {
    // Prototype has taken the initial selection. Keep the opener for restoring Work's focus.
    if (props.page === 'prototype') workPosition.current.version = undefined;
  }, [props.page]);
  const [server, onServer] = useState<ServerForm>({
    destination: '',
    addressKind: 'domain',
    address: '',
  });
  const onPlay = (id: string) => {
    pickJourney(id);
    props.actions.go?.('prototype');
  };
  const onPlayed = () => pickJourney(undefined);
  const choices = useShownChoices(props.state.work);
  // A Play request lives only until the person leaves Prototype, so it never starts later.
  const shown = useRef(props.page);
  useEffect(() => {
    if (shown.current === 'prototype' && props.page !== 'prototype') pickJourney(undefined);
    shown.current = props.page;
  }, [props.page]);
  return (
    <>
      {/* A planning step's card says what was chosen there; Work keeps its merges' banner. */}
      {!(REVIEW_STEPS as readonly string[]).includes(props.page) && (
        <AutoChoices viewer={props.state.viewer} choices={choices} page={props.page} />
      )}
      <PageRoute
        {...props}
        change={change}
        onChange={props.onChange ?? pickChange}
        journey={journey}
        onPlay={onPlay}
        onPlayed={onPlayed}
        server={server}
        onServer={onServer}
        iconSrc={iconSrc}
        work={{ ui: workUi, onUi: onWorkUi, position: workPosition }}
      />
    </>
  );
}

type PageRouteProps = StudioPagesProps & {
  change?: string;
  onChange: (change?: string) => void;
  journey?: string;
  onPlay: (id: string) => void;
  onPlayed: () => void;
  server: ServerForm;
  onServer: (server: ServerForm) => void;
  iconSrc?: string;
  work: Pick<ComponentProps<typeof ServedWork>, 'ui' | 'onUi' | 'position'>;
};

function PageRoute(props: PageRouteProps) {
  const { state, page, actions, onComment, onStep, journey, onPlay, server, onServer } = props;
  const t = useT();
  // A cold studio can answer before the plan reader finishes. An empty plan still has a plan.
  if (!state.plan && ['brief', 'plan', 'brand', 'journeys', 'structure'].includes(page))
    return (
      <Page title={t(`studio.frame.page.${page}`)}>
        <PlanWait />
      </Page>
    );
  if (page === 'structure')
    return (
      <ServedLoop
        state={state}
        page={page}
        actions={actions}
        onStep={onStep}
        chat={props.stepChat}
        chatRead={props.stepRead}
      />
    );
  if (page === 'prototype')
    return (
      <ServedPrototype
        every={props.every}
        change={props.change}
        version={
          props.work.position.current.opener === props.change
            ? props.work.position.current.version
            : undefined
        }
        prototypeTurn={props.prototypeTurn}
        state={state}
        actions={actions}
        onComment={onComment}
        onStep={onStep}
        journey={journey}
        onPlayed={props.onPlayed}
      />
    );
  // Fresh means chats known to be none; chats the viewer cannot read are unknown, so the Brief.
  if (page === 'brief' && !briefHasContent(state) && state.chats?.length === 0)
    return (
      <ServedStart
        state={state}
        actions={actions}
        onStep={onStep}
        onLevel={props.onLevel}
        agentName={props.agentName}
      />
    );
  if (['brief', 'plan', 'journeys', 'brand'].includes(page))
    return (
      <ServedLoop
        state={state}
        page={page}
        actions={actions}
        onStep={onStep}
        onPlay={onPlay}
        iconSrc={props.iconSrc}
        chat={props.stepChat}
        chatRead={props.stepRead}
      />
    );
  if (page === 'agents') return <ServedAgents state={state} actions={actions} />;
  if (page === 'content')
    return actions.content ? (
      <ContentPlace product={state.product.name} actions={actions.content} />
    ) : (
      <Page title={t('studio.frame.page.content')}>
        <EmptyState title={t('admin.common.notBuilt')} />
      </Page>
    );
  if (page === 'work' || page === 'build')
    return (
      <ServedWork
        {...props.work}
        state={state}
        actions={actions}
        onStep={onStep}
        change={props.change}
        onChange={props.onChange}
      />
    );
  if (['dev', 'devices', 'release', 'setup'].includes(page))
    return (
      <ServedRun
        state={state}
        page={page}
        actions={actions}
        server={server}
        onServer={onServer}
        icon={
          <ReleaseIcon state={state} actions={actions} iconSrc={props.iconSrc} onStep={onStep} />
        }
      />
    );
  return (
    <Page title={t(`studio.frame.page.${page}`)}>
      <Place id={`tabs:${page}`} />
      <EmptyState title={t('admin.common.notBuilt')} />
    </Page>
  );
}

type PageProps = { state: StudioState; page: StudioPage; actions: StudioActions };

type LoopPageProps = PageProps & {
  onStep?: (body: NewChat, text: string, fresh?: boolean, quiet?: boolean) => unknown;
  onPlay?: (id: string) => void;
  iconSrc?: string;
  chat?: Chat;
  chatRead?: boolean;
};

function ServedLoop(props: LoopPageProps) {
  const [role, pickRole] = useState<string>();
  return props.page === 'brand' ? (
    <ServedBrand {...props} />
  ) : (
    // Keyed by step: a card's queue, its working line and its done lines never cross steps.
    <ServedPlanning key={props.page} {...props} role={role} onRole={pickRole} />
  );
}

function ServedRun({
  state,
  page,
  actions,
  server,
  onServer,
  icon,
}: PageProps & {
  server: ServerForm;
  onServer: (server: ServerForm) => void;
  icon?: ReactNode;
}) {
  const [history, showHistory] = useState(false);
  if (page === 'dev')
    return <DevServerPage dev={devProps(state)} onStack={actions.stack} onRun={actions.run} />;
  if (page === 'devices')
    return (
      <DevicesPage
        devices={devicesProps(state)}
        onRun={actions.run}
        onPrototype={() => actions.go?.('prototype')}
      />
    );
  if (page === 'setup') return <ServedSetup {...{ state, server, actions }} />;
  if (history)
    return (
      <ReleasesPage
        releases={releasesProps(state)}
        onRun={actions.run}
        onRelease={() => showHistory(false)}
      />
    );
  return (
    <ReleasePage
      release={releaseProps(state)}
      server={server}
      onServer={onServer}
      onRun={actions.approveRelease}
      needsRight={
        state.viewer &&
        state.viewer.rights !== 'all' &&
        !state.viewer.rights.includes('approve:release')
          ? 'release'
          : undefined
      }
      onReleases={() => showHistory(true)}
      icon={icon}
    />
  );
}
