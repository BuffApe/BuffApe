import type { Chat, NewChat } from '@buffcore/contracts/workbench';
import { useLocale, useT } from '@buffcore/i18n/react';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { PrototypePage } from '../studio/loop/PrototypePage.tsx';
import type { PrototypeChecks } from '../studio/loop/PrototypeVersionBar.tsx';
import { useDesignApproval } from '../studio/loop/useDesignApproval.ts';
import { viewerCanBuild } from '../studio/loop/usePlanningSave.ts';
import { usePrototypeRecord } from '../studio/loop/usePrototypeRecord.ts';
import { useWorkspaceMarks } from '../studio/marks/WorkspaceMarks.tsx';
import type { StudioActions } from './actions.ts';
import { catchUpChange } from './catch-up.ts';
import { useFresh } from './fresh.ts';
import { commentMessage, openPrototype, protoSample, protoView } from './prototype.ts';
import { usePrototypeHome } from './prototype-home.ts';
import { useServedComp } from './ServedComp.tsx';
import { usePrototypeScenes } from './usePrototypeScenes.ts';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';
import { usePrototypeUi } from './usePrototypeUi.ts';
import type { StudioAnswer } from './useStudio.ts';

interface ServedPrototypeProps {
  every?: number;
  change?: string;
  version?: number;
  state: StudioAnswer;
  actions: StudioActions;
  onComment?: (text: string) => void;
  onStep?: (body: NewChat, text: string) => void;
  journey?: string;
  /** The journey Play asked for was played here, so the page forgets the request. */
  onPlayed?: () => void;
  prototypeTurn?: Pick<Chat, 'work' | 'state' | 'change'>;
}

type Page = ComponentProps<typeof PrototypePage>;
type PrototypeModel = ReturnType<typeof usePrototypeModel>;

function usePrototypePage(props: ServedPrototypeProps): { page: Page } {
  const model = usePrototypeModel(props);
  const level = props.state.effectiveLevel;
  const { appUrl, stack } = props.state;
  const running = stack.answers?.app ?? (appUrl ? true : undefined);
  const [address, rememberAddress] = useState({ configured: stack.app, url: appUrl });
  const sameAddress = address.configured === stack.app;
  if (!sameAddress || ((appUrl !== undefined || running === true) && address.url !== appUrl)) {
    rememberAddress({ configured: stack.app, url: appUrl });
  }
  // A missed probe can omit appUrl, including when a host set a different preview address.
  const previewUrl =
    appUrl ?? (sameAddress && running !== true ? address.url : undefined) ?? stack.app;
  const comp = useServedComp(props.actions.comp, model.view.needsRight);
  const { change, view, locale } = model;
  const marking = { change, version: view.version, locale, shoot: props.actions.markShot };
  const workspace = useWorkspaceMarks(props.actions.prototypeHome ? marking : undefined);
  // One object per request, so the preview tries it once, not on every render.
  const name = props.journey ? model.planned(props.journey) : undefined;
  const play = useMemo(
    () => (props.journey ? { id: props.journey, name } : undefined),
    [props.journey, name],
  );
  return {
    page: {
      comp,
      appUrl: stack.state === 'running' ? appUrl : undefined,
      simple: props.actions.prototypeHome ? { checks: prototypeChecks(model) } : undefined,
      home: props.actions.prototypeHome
        ? {
            url: previewUrl,
            running,
            snapshotReady: stack.appRecent ?? running,
            frameBlocked: stack.appFrame === 'blocked',
            source: model.home,
            previewIdentity: JSON.stringify([stack.app, model.change]),
            product: props.state.product.name,
            ...(play ? { play, onPlayed: props.onPlayed } : {}),
            onDev: () => props.actions.go?.('dev'),
          }
        : undefined,
      workspace,
      sample: model.sample,
      level: level ?? null,
      view: feedbackView(model.view, model.recording, model.signing, model.t),
      ...prototypeHandlers(model),
      ...versionHandlers(model),
      snapshot: props.actions.snapshot
        ? {
            reply: model.snapshot.reply,
            loading: model.snapshot.loading,
            checking: model.snapshot.checking,
            silent: model.snapshot.silent,
            empty: model.snapshot.empty,
            failure: model.snapshot.failure,
            pending: model.snapshot.pending,
            record: {
              ...model.recording.result,
              why: model.signing.result.busy
                ? model.t('studio.loop.design.approving')
                : model.recording.result.why,
            },
            onSave: () => void model.recording.save(),
            onStart: model.snapshot.start,
            onStop: () => void model.snapshot.stop(),
            critique:
              !model.critique?.change || model.critique.change === model.change
                ? model.critique
                : undefined,
            onRecord: async () => {
              if (model.snapshot.reply?.linked) return;
              if (await model.snapshot.check()) void model.recording.record();
            },
          }
        : undefined,
    },
  };
}

function usePrototypeModel(props: ServedPrototypeProps) {
  const { state, actions, journey } = props;
  const t = useT();
  const { locale } = useLocale();
  const change = props.change ?? openPrototype(state);
  const journeys = protoSample(state, change).journeys.flatMap((r) => r.journeys);
  const { ui, update: setUi, player } = usePrototypeUi(journeys, journey, props.version);
  const source = usePrototypeScenes(actions.prototypeScenes);
  const home = usePrototypeHome(
    actions.prototypeHome,
    `${state.stack.state}:${state.stack.app}:${change}`,
  );
  // The snapshot route is own-only, and a viewer without `own: true` is someone else.
  const own = !state.viewer || state.viewer.own === true;
  const confirmed = useRef(state);
  if (!state.stackUnconfirmed) confirmed.current = state;
  const {
    stack: { output: _output, ...ports },
    ...facts
  } = confirmed.current;
  const critique = useFresh(actions, 'prototype').reply?.critique;
  const snapshot = usePrototypeSnapshot(
    actions,
    { ...facts, stack: ports },
    change,
    own,
    props.every,
  );
  const sample = protoSample(state, change, { ...ui, t }, source.scenes);
  sample.proto.consoleRead = { pending: source.pending, failure: source.failure };
  const view = protoView(state, change, ui);
  const signing = useDesignApproval(`${change}:${view.version}`);
  function takeSnapshot(): void {
    recording.reset();
    void snapshot.start();
  }
  const recording = usePrototypeRecord(
    actions,
    change,
    state.runs[`version:${change}`],
    signing.result.busy,
    state.versions?.find((record) => record.change === change)?.versions.length,
    { check: snapshot.check, start: takeSnapshot },
  );
  // One click saves: unsaved scenes list their files as soon as the snapshot knows of them, for a
  // viewer who may save them (the save route needs the `build` right).
  const reply = snapshot.reply;
  const listFiles =
    viewerCanBuild(state) &&
    !!actions.snapshot &&
    !!reply &&
    !snapshot.pending &&
    reply.status !== 'running' &&
    !reply.linked &&
    reply.source.dirty &&
    !recording.result.review &&
    !recording.result.busy;
  // biome-ignore lint/correctness/useExhaustiveDependencies: list once each time it becomes needed.
  useEffect(() => {
    if (listFiles) void recording.save();
  }, [listFiles]);
  return {
    ...props,
    t,
    locale,
    change,
    ui,
    setUi,
    player,
    sample,
    view,
    signing,
    recording,
    source,
    home,
    snapshot: { ...snapshot, own, start: takeSnapshot },
    critique,
    planned: (id: string) => journeys.find((entry) => entry.id === id)?.name,
  };
}

function prototypeHandlers(model: PrototypeModel): Partial<Page> {
  const { actions, change, onStep, onComment, ui, setUi, player, sample, t, locale } = model;
  return {
    onConsoleRetry: model.source.retry,
    onCatchUp: actions.catchUp && (() => void catchUpChange(actions, change, t, onStep)),
    onDevice: (device) => setUi({ device }),
    onData: (data) => setUi({ data }),
    onOrientation: (orientation) => setUi({ orientation }),
    onFocus: (focus) => setUi({ focus }),
    onJourney: (journey) => setUi({ journey, step: 0 }),
    onPlayer: player,
    onBuild: onStep && ((label) => onStep({ page: 'work', work: 'coding', change }, label)),
    onChange:
      onStep &&
      ((label) =>
        onStep(
          sample.proto.approved.agent
            ? { page: 'prototype', work: 'design', change }
            : { page: 'plan', work: 'planning', change },
          label,
        )),
    onContext: (screen, step) => setUi({ ...ui, screen, step }),
    onCommentMode: () => setUi({ ...ui, comment: !ui.comment }),
    onComment: onComment && ((comment) => onComment(commentMessage(comment, t, locale))),
  };
}

function versionHandlers(model: PrototypeModel): Partial<Page> {
  const { actions, change, ui, setUi, sample, view, recording, signing } = model;
  const number = (version: string) => Number(version.slice(1));
  const compare = (a: string, b: string) => {
    setUi({ ...ui, compare: a !== b, pair: [a, b] });
    if (a !== b) actions.run(`compare:${change}:${number(a)}:${number(b)}`);
  };
  return {
    onVersion: (version) => setUi({ ...ui, version: number(version), compare: false }),
    onApprove:
      actions.approvePrototype &&
      (() => {
        if (
          view.version &&
          !recording.result.busy &&
          recording.result.saved !== false &&
          !prototypeChecks(model)
        )
          void signing.approve(() => actions.approvePrototype?.(change, number(view.version)));
      }),
    onReopen: actions.reopenPrototype && (() => void actions.reopenPrototype?.(change)),
    onRecord: change && !model.snapshot.reply?.linked ? () => void recording.record() : undefined,
    onCompare: compare,
    onPair: sample.proto.versions.length >= 3 ? compare : undefined,
  };
}

function prototypeChecks({
  actions,
  snapshot,
  prototypeTurn,
  change,
}: PrototypeModel): PrototypeChecks | undefined {
  if (!actions.prototypeHome) return;
  if (snapshot.pending || snapshot.reply?.status === 'running') return { phase: 'running' };
  if (actions.snapshot && snapshot.own) {
    if (snapshot.loading) return { phase: 'reading' };
    if (!snapshot.reply && !snapshot.empty) return { phase: 'unavailable' };
  }
  if (snapshot.reply?.status !== 'failed') return;
  return {
    phase: 'failed',
    count: snapshot.reply.problemCount ?? snapshot.reply.problems?.length,
    fixing:
      prototypeTurn?.state === 'running' &&
      prototypeTurn.work === 'design' &&
      prototypeTurn.change === change,
  };
}

export function ServedPrototype(props: ServedPrototypeProps) {
  const { page } = usePrototypePage(props);
  return <PrototypePage {...page} />;
}

function feedbackView(
  view: ReturnType<typeof protoView>,
  recording: ReturnType<typeof usePrototypeRecord>,
  signing: ReturnType<typeof useDesignApproval>,
  t: ReturnType<typeof useT>,
): ReturnType<typeof protoView> {
  return {
    ...view,
    record: {
      ...recording.result,
      why: signing.result.busy ? t('studio.loop.design.approving') : recording.result.why,
    },
    approvalResult: signing.result,
  };
}
