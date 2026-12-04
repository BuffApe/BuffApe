import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { ClashWarning, OneAtATime, OtherWorktrees, Worktrees } from '../studio/work/FirstBuild.tsx';
import { Stack } from '../studio/work/parts.tsx';
import type { Wait, WorkChange, WorkUi } from '../studio/work/types.ts';
import { Waiting } from '../studio/work/Waiting.tsx';
import { WorkPage } from '../studio/work/WorkPage.tsx';
import type { StudioActions } from './actions.ts';
import { WorkApproval } from './WorkApproval.tsx';
import { WorkBuildActions } from './WorkBuildActions.tsx';
import { MergeHold, WorkMerge } from './WorkMerge.tsx';
import { WorkPlacesApproval } from './WorkPlacesApproval.tsx';
import { WorkPreparation } from './WorkPreparation.tsx';
import { WorkRetry } from './WorkRetry.tsx';
import { canBuildChange, codingPrerequisite, workCallbacks, workView } from './work.ts';
import { workPlan } from './work-plan.ts';

export interface WorkPosition {
  offset: number;
  opener?: string;
  version?: number;
}

interface Props {
  state: StudioState;
  actions: StudioActions;
  ui: WorkUi;
  onUi: (ui: WorkUi) => void;
  position: RefObject<WorkPosition>;
  change?: string;
  onChange: (change?: string) => void;
  onStep?: (body: NewChat, text: string) => unknown;
}

export function ServedWork({
  state,
  actions,
  ui,
  onUi,
  position,
  change,
  onChange,
  onStep,
}: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const [detail, setDetail] = useState(false);
  const [composer, setComposer] = useState(false);
  const view = workView(state, actions);
  const plan = workPlan(state, view.cards);
  const prerequisite = codingPrerequisite(state, change);
  const work = state.work;
  const held = work?.autopilotMergeHeld;
  const readPreview = held !== undefined ? actions.previewMerge : undefined;
  const selected = plan.changes.find(({ card }) => card.id === change);
  const canBuild = canBuildChange(prerequisite, selected?.state);
  const tree = work?.worktrees.find((candidate) => candidate.change === change);
  const rights = state.viewer?.rights;
  const mayHold = state.viewer?.own && (rights === 'all' || rights?.includes('settings'));
  const mayBuild =
    (!state.viewer || state.viewer.own) &&
    (!rights || rights === 'all' || rights.includes('build'));
  const markBuilt = mayBuild ? actions.markBuilt : undefined;
  const recorded = new Set(
    state.plan?.changes
      .filter((entry) => entry.latestPrototypeOnMain !== undefined)
      .map(({ id }) => id),
  );
  const reviews = plan.changes.flatMap(({ card, approvalVersion }): Wait[] =>
    approvalVersion === undefined || (!recorded.has(card.id) && card.col !== 'done')
      ? []
      : [
          {
            kind: 'prototype-approval',
            ref: card.name,
            count: approvalVersion,
            change: card.id,
            go: 'prototype',
          },
        ],
  );
  const stopped = plan.changes.flatMap(({ card, stopped: turn }): Wait[] =>
    turn ? [{ kind: 'turn-stopped', ref: card.name, change: card.id, go: 'work' }] : [],
  );
  const waits = [...reviews, ...stopped];
  useLayoutEffect(() => {
    const pane = scroll.current;
    if (!pane) return;
    const { offset, opener } = position.current;
    pane.scrollTop = offset;
    if (opener) {
      const button = Array.from(
        pane.querySelectorAll<HTMLButtonElement>('[data-work-opener]'),
      ).find((row) => row.dataset.workOpener === opener);
      button?.focus({ preventScroll: true });
      position.current.opener = undefined;
    }
  }, [position]);

  const openPrototype = (id: string, version?: number) => {
    if (!actions.go) return;
    position.current = { offset: scroll.current?.scrollTop ?? 0, opener: id, version };
    onChange(id);
    actions.go('prototype');
  };
  const select = (id: string) => {
    const row = plan.changes.find(({ card }) => card.id === id);
    if (row?.state === 'waiting' && actions.go) return openPrototype(id, row.approvalVersion);
    showDetail(id);
  };
  function showDetail(id: string) {
    onChange(id);
    setDetail(true);
    if (scroll.current) scroll.current.scrollTop = 0;
  }
  const buildActions = ({ card, markBuilt: version }: WorkChange, onBuild: () => void) =>
    version && (
      <WorkBuildActions
        key={`${card.id}:${version.version}:${version.commit}`}
        onBuild={onBuild}
        onMark={markBuilt && (() => markBuilt(card.id, version.version, version.commit))}
      />
    );
  return (
    <WorkPage
      plan={plan}
      ui={ui}
      onUi={onUi}
      unavailable={!state.work && !state.plan}
      selected={detail ? change : undefined}
      scrollRef={scroll}
      onScroll={(top) => {
        position.current.offset = top;
      }}
      approval={(id, narrow, version) => (
        <WorkApproval
          state={state}
          actions={actions}
          change={id}
          narrow={narrow}
          version={version}
        />
      )}
      build={(row) =>
        row.stopped
          ? mayBuild && <WorkRetry onRetry={() => actions.retryTurn?.(row.stopped?.chat ?? '')} />
          : row.state === 'ready' &&
            buildActions(row, () => {
              showDetail(row.card.id);
              setComposer(true);
            })
      }
      {...workCallbacks(actions)}
      onSelect={select}
      detail={
        (detail || composer) && (
          <WorkPreparation
            key={`${change}:${prerequisite.version}`}
            change={change}
            title={selected?.card.name}
            prerequisite={prerequisite}
            canBuild={canBuild}
            build={markBuilt && selected && buildActions(selected, () => setComposer(true))}
            composer={composer}
            onCompose={() => setComposer(true)}
            onClear={() => {
              onChange();
              setDetail(false);
            }}
            onPrototype={change && actions.go ? () => openPrototype(change) : undefined}
            mergePreview={
              change && tree && work && readPreview ? (
                <WorkMerge
                  change={change}
                  revision={JSON.stringify([
                    tree,
                    held,
                    work.merging,
                    work.merges?.find((entry) => entry.change === change),
                  ])}
                  read={readPreview}
                  merge={selected?.card.canMerge ? actions.merge : undefined}
                />
              ) : undefined
            }
            onSend={
              onStep &&
              ((text) => {
                if (!canBuild) return false;
                return onStep({ page: 'work', work: 'coding', change }, text);
              })
            }
          />
        )
      }
      footer={
        <WorkFooter
          view={view}
          waiting={waits.length ? waits : view.waiting}
          onChange={showDetail}
          cards={state.plan?.changes.flatMap(({ id, title, places }) =>
            places?.grants.some(({ approved }) => !approved)
              ? [
                  <li key={id} style={{ flexBasis: '100%', minInlineSize: 0 }}>
                    <WorkPlacesApproval
                      {...{ id, title, places }}
                      viewer={state.viewer}
                      approve={actions.approvePlaces}
                    />
                  </li>,
                ]
              : [],
          )}
          onPrototype={actions.go && openPrototype}
          hold={
            state.effectiveLevel === 'auto' &&
            held !== undefined && (
              <MergeHold held={held} save={mayHold ? actions.holdMerges : undefined} />
            )
          }
          onRelease={actions.go && (() => actions.go?.('release'))}
          onClash={(id) => {
            showDetail(id);
            setComposer(codingPrerequisite(state, id).status === 'ready');
          }}
        />
      }
    />
  );
}

function WorkFooter({
  view,
  waiting,
  hold,
  onRelease,
  onPrototype,
  onChange,
  onClash,
  cards,
}: {
  view: ReturnType<typeof workView>;
  waiting: readonly Wait[];
  hold?: React.ReactNode;
  onRelease?: () => void;
  onPrototype?: (change: string, version?: number) => void;
  onChange?: (change: string) => void;
  onClash: (id: string) => void;
  cards?: ReactNode[];
}) {
  const t = useT();
  const first = view.first;
  if (
    !hold &&
    !waiting.length &&
    !cards?.length &&
    !first?.queue &&
    !first?.clashes?.length &&
    !first?.worktrees.length &&
    !first?.others?.length
  )
    return null;
  return (
    <Stack>
      {hold}
      <Waiting
        list={waiting}
        onAction={onRelease}
        onPrototype={onPrototype}
        onChange={onChange}
        cards={cards}
      />
      {first?.queue && <OneAtATime q={first.queue} />}
      {first?.clashes?.map((clash) => (
        <ClashWarning onBoth={onClash} key={`${clash.a}/${clash.b}`} clash={clash} />
      ))}
      {!!first?.worktrees.length && (
        <details>
          <summary style={{ minBlockSize: 'var(--target)', cursor: 'pointer' }}>
            {t('studio.later.wt.title')}
          </summary>
          <Worktrees list={first.worktrees} where={t('studio.frame.rail.computerShort')} />
        </details>
      )}
      {!!first?.others?.length && (
        <details>
          <summary style={{ minBlockSize: 'var(--target)', cursor: 'pointer' }}>
            {t('studio.later.wt.others')}
          </summary>
          <OtherWorktrees list={first.others} />
        </details>
      )}
    </Stack>
  );
}
