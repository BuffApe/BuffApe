import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import {
  AgentPanelPreview,
  type AgentPanelPreviewProps,
} from '../../../packages/admin-shell/src/workbench/studio/frame/AgentPanelPreview.tsx';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import type { ControlledAgent } from '../../../packages/admin-shell/src/workbench/studio/frame/panelControls.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { hasRuleSigners } from '../../../packages/admin-shell/src/workbench/studio/loop/ApprovalSignatures.tsx';
import { BrandPage } from '../../../packages/admin-shell/src/workbench/studio/loop/BrandPage.tsx';
import { PrototypePage } from '../../../packages/admin-shell/src/workbench/studio/loop/PrototypePage.tsx';
import { ReleasePage } from '../../../packages/admin-shell/src/workbench/studio/run/ReleasePage.tsx';
import { SetupPage } from '../../../packages/admin-shell/src/workbench/studio/run/SetupPage.tsx';
import type {
  StudioAgentPanel,
  StudioPage,
} from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import { WorkPage } from '../../../packages/admin-shell/src/workbench/studio/work/DrawnWorkPage.tsx';
import type { PanelControlSample } from './studio-agent-controls.ts';
import { builtPanelLines, type PanelLinesLook } from './studio-agent-lines.ts';
import { studioLater } from './studio-later-sample.ts';
import { studioSample } from './studio-sample.ts';

const inert = {
  onAction: () => {},
  onPick: () => {},
  onChoose: () => {},
  onPlan: () => {},
  onCompare: () => {},
  onPair: () => {},
  onVersion: () => {},
  onCommentMode: () => {},
  onDevice: () => {},
  onFocus: () => {},
  onData: () => {},
  onMarks: () => {},
  onFullScreen: () => {},
  onJourney: () => {},
  onPlayer: () => {},
  onBuild: () => {},
  onChange: () => {},
  onLevel: () => {},
  onProject: () => {},
  onHelp: () => {},
  onDark: () => {},
  onPanel: () => {},
  onGo: () => {},
  onRemoveAttachment: () => {},
};

export interface StudioDrawnProps {
  builtControls?: PanelControlSample;
  builtPanel?: (typeof builtPanelLines)[PanelLinesLook];
  panelLook?: AgentPanelPreviewProps['look'];
  sample?: typeof studioSample;
  later?: typeof studioLater;
  page?: 'brand' | 'prototype' | 'work' | 'release' | 'setup';
  viewer?: boolean;
  reviewer?: string;
  liveComment?: boolean;
  signatures?: {
    required: number;
    signed: readonly string[];
    waiting: readonly string[];
    until?: string;
  };
  attachments?: StudioAgentPanel['attachments'];
  attachmentError?: StudioAgentPanel['attachmentError'];
  appUrl?: string;
}

function DrawnPage(props: StudioDrawnProps) {
  const sample = props.sample ?? studioSample;
  const later = props.later ?? studioLater;
  switch (props.page) {
    case 'brand':
      return (
        <BrandPage
          {...inert}
          sample={sample}
          level="guide"
          picked={sample.brandPick.id}
          needsRight={props.viewer ? 'approve' : undefined}
          signatures={props.signatures}
        />
      );
    case 'work':
      return <DrawnWork {...props} />;
    case 'release':
      return (
        <ReleasePage
          {...inert}
          release={later.release}
          needsRight={props.viewer ? 'release' : undefined}
        />
      );
    case 'setup':
      return (
        <SetupPage
          {...inert}
          setup={later.setup}
          needsRight={props.viewer ? 'settings' : undefined}
        />
      );
    default:
      return <DrawnPrototype {...props} />;
  }
}

export function StudioDrawn(props: StudioDrawnProps) {
  const t = useT();
  const dark = useDarkMode();
  const sample = props.sample ?? studioSample;
  const page: StudioPage = props.page ?? 'prototype';
  return (
    <StudioFrame
      {...inert}
      onAttach={props.attachments || props.attachmentError ? () => {} : undefined}
      panelPreview={
        !props.builtControls && props.panelLook && props.panelLook !== 'markdown' ? (
          <DrawnPreview look={props.panelLook} />
        ) : undefined
      }
      product={sample.product}
      level="guide"
      rail={{ form: 'places' }}
      page={page}
      dark={dark}
      reviewer={props.reviewer}
      panelOpen={!props.reviewer}
      appUrl={props.appUrl}
      agent={drawnAgent(props, page, t)}
    >
      <DrawnPage {...props} />
    </StudioFrame>
  );
}

function DrawnPreview({ look }: { look: AgentPanelPreviewProps['look'] }) {
  const t = useT();
  return (
    <AgentPanelPreview
      look={look}
      text={t(look === 'markdown' ? 'studio.drawn.markdownSample' : 'studio.drawn.failureSample')}
      detail={'Error: spawn claude ENOENT\ncommand: claude --permission-mode acceptEdits'}
      takeover={t('studio.drawn.takeoverSample')}
      onAgents={() => {}}
    />
  );
}

function drawnAgent(props: StudioDrawnProps, page: StudioPage, t: T): ControlledAgent {
  if (props.builtControls) return controlAgent(props.builtControls, page, t);
  const sample = props.sample ?? studioSample;
  return {
    turn: props.builtPanel ? { onRetry: () => {}, onSkip: () => {} } : undefined,
    canApprove: props.viewer ? false : undefined,
    approvalByRule: hasRuleSigners(props.signatures),
    name: sample.product.agent.name,
    about: t(`studio.frame.page.${page}`),
    messages:
      props.builtPanel ??
      (props.panelLook === 'markdown'
        ? builtPanelLines.markdown.map((line) =>
            line.from === 'agent' ? { ...line, text: t('studio.drawn.markdownSample') } : line,
          )
        : page === 'brand'
          ? sample.talk['brand-picked']
          : page === 'prototype'
            ? sample.talk['proto-v1']
            : (props.later ?? studioLater).talk[page as 'work' | 'release' | 'setup']),
    attachments: props.attachments,
    attachmentError: props.attachmentError,
  };
}

function DrawnWork(props: StudioDrawnProps) {
  const t = useT();
  const view = (props.later ?? studioLater).work.work;
  return (
    <WorkPage
      {...inert}
      view={{
        ...view,
        cards: view.cards.map((card) =>
          card.id === 'C-006'
            ? {
                ...card,
                col: 'checks',
                checks: 'passed',
                canMerge: true,
                needsRight: props.viewer ? 'merge' : undefined,
              }
            : card,
        ),
      }}
      where={t('studio.frame.rail.computerShort')}
    />
  );
}

function DrawnPrototype(props: StudioDrawnProps) {
  return (
    <PrototypePage
      {...inert}
      onComment={props.reviewer || props.liveComment ? () => {} : undefined}
      onContext={props.liveComment ? () => {} : undefined}
      sample={props.sample ?? studioSample}
      view={{
        version: 'v1',
        focus: 'patient',
        data: 'full',
        step: 4,
        comment: !!props.reviewer || props.liveComment,
        reviewOnly: !!props.reviewer,
        needsRight: props.viewer ? 'approve' : undefined,
        signatures: props.signatures,
      }}
    />
  );
}

function controlAgent(sample: PanelControlSample, page: StudioPage, t: T): ControlledAgent {
  const { name, messages, running, queuedText, ...turn } = sample;
  return {
    name,
    messages,
    running,
    about: t(`studio.frame.page.${page}`),
    turn: {
      ...turn,
      onStop: () => {},
      onWait: () => {},
      onRetry: () => {},
      onSkip: () => {},
      onAgents: () => {},
      ...(queuedText
        ? { composer: { value: queuedText, queued: true, onChange: () => {}, onUnqueue: () => {} } }
        : {}),
    },
  };
}
