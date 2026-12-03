// Marking the running prototype and the one Send (0.8.45, slice M), in the workspace: the marks
// layer over the drawn app's screen with a comment's note open, the change list in the chat panel
// (the phone's foot bar counts the marks), and the message of marks waiting as one card while the
// agent works.
import { useT } from '@buffcore/i18n/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import type {
  ControlledAgent,
  TurnMessage,
} from '../../../packages/admin-shell/src/workbench/studio/frame/panelControls.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { useWorkspaceStage } from '../../../packages/admin-shell/src/workbench/studio/loop/workspace-state.tsx';
import {
  type Mark,
  type MarkPlace,
  marks,
  useMarkSheet,
} from '../../../packages/admin-shell/src/workbench/studio/marks/marks.ts';
import {
  MarksOverlay,
  stagePlace,
} from '../../../packages/admin-shell/src/workbench/studio/marks/WorkspaceMarks.tsx';
import { studioSample } from './studio-sample.ts';
import type { SimpleData, SimpleDevice, SimplePane } from './studio-simple-data.ts';
import { ScenePage } from './studio-simple-view.tsx';

const tap = () => {};
const key = 'C-003:v5';

export interface MarksSample {
  notes: readonly string[];
  more: string;
  part: string;
  queuedWords: string;
}

interface Props {
  data: SimpleData;
  sample: MarksSample;
  look: 'marking' | 'queued';
  pane: SimplePane;
  device: SimpleDevice;
}

/** Three marks on the drawn screen, placed by its size: a comment, an area and a drawing. */
function seed(app: HTMLElement, place: MarkPlace, sample: MarksSample) {
  const width = app.clientWidth;
  const height = app.clientHeight;
  const view = { width, height };
  const at = (x: number, y: number) => [Math.round(width * x), Math.round(height * y)] as const;
  const [cx, cy] = at(0.62, 0.3);
  const [ax, ay] = at(0.08, 0.42);
  const shapes: Omit<Mark, 'id' | 'note'>[] = [
    { kind: 'comment', part: sample.part, place, view, box: { x: cx, y: cy, w: 0, h: 0 } },
    {
      kind: 'area',
      place,
      view,
      box: { x: ax, y: ay, w: Math.round(width * 0.84), h: Math.round(height * 0.16) },
    },
    {
      kind: 'draw',
      place,
      view,
      points: [0.1, 0.3, 0.5, 0.7, 0.9].map((x, i) => at(x * 0.8 + 0.1, 0.72 + (i % 2) * 0.02)),
    },
  ];
  marks.reset();
  marks.activate({ key, change: 'C-003', version: 'v5', locale: 'en', mode: 'light' });
  shapes.forEach((shape, i) => void marks.add(key, { ...shape, note: sample.notes[i] ?? '' }));
  marks.more(key, sample.more);
}

/** The marks layer, seeded once the stage's screen is measured with three marks on its place. */
function SeededMarks({ sample, onReady }: { sample: MarksSample; onReady: () => void }) {
  const t = useT();
  const stage = useWorkspaceStage();
  const done = useRef(false);
  useLayoutEffect(() => {
    if (done.current || !stage?.screen?.clientWidth) return;
    done.current = true;
    seed(stage.screen, stagePlace(stage, t('studio.marks.screen.start')), sample);
    onReady();
  });
  return <MarksOverlay sheet={key} />;
}

export function StudioMarks({ data, sample, look, pane, device }: Props) {
  const t = useT();
  const dark = useDarkMode();
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const count = useMarkSheet(key).marks.length;
  const agentLabel = t('studio.frame.narrow.agent');
  useLayoutEffect(() => {
    if (!ready) return;
    if (look === 'marking')
      root.current
        ?.querySelector<HTMLButtonElement>('[data-marks-layer] li:first-child button')
        ?.click();
    if (pane === 'agent')
      Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])
        .find((tab) => tab.textContent === agentLabel)
        ?.click();
  }, [ready, look, pane, agentLabel]);
  const messages: TurnMessage[] = [
    { from: 'you', text: data.chat.you },
    { from: 'agent', text: data.chat.reply },
    ...(look === 'queued' ? [{ from: 'you' as const, text: sample.queuedWords }] : []),
  ];
  const queued = look === 'queued' && ready;
  const agent: ControlledAgent = {
    name: data.agent,
    about: t('studio.frame.page.prototype'),
    where: data.product.machine,
    messages,
    running: look === 'queued',
    turn: {
      seconds: 42,
      onStop: tap,
      composer: {
        value: '',
        onChange: tap,
        onMarks: tap,
        onUnqueue: tap,
        ...(queued
          ? {
              queued: true,
              card: { change: 'C-003', version: 'v5', pictures: 1, marks: marks.sheet(key).marks },
            }
          : {}),
      },
    },
  };
  return (
    <div ref={root} style={{ height: '100%' }}>
      <StudioFrame
        product={{ ...studioSample.product, name: data.product.name, branch: data.product.branch }}
        page="prototype"
        level="guide"
        rail={{ form: 'loop', stage: 'prototype' }}
        layout={pane === 'agent' ? 'narrow' : undefined}
        dark={dark}
        onGo={tap}
        onLevel={tap}
        onProject={tap}
        onHelp={tap}
        onDark={tap}
        onPanel={tap}
        onSend={tap}
        agent={agent}
      >
        <ScenePage
          data={data}
          look="journey"
          device={device}
          marking={{
            overlay: <SeededMarks sample={sample} onReady={() => setReady(true)} />,
            changes: count,
            tool: look === 'marking' ? 'comment' : 'select',
          }}
        />
      </StudioFrame>
    </div>
  );
}
