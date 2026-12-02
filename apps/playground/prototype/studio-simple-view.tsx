import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef } from 'react';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import type { TurnMessage } from '../../../packages/admin-shell/src/workbench/studio/frame/panelControls.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { PrototypePreview } from '../../../packages/admin-shell/src/workbench/studio/loop/PrototypePreview.tsx';
import { PrototypeSimplePage } from '../../../packages/admin-shell/src/workbench/studio/loop/PrototypeSimplePage.tsx';
import type { PrototypeSnapshotProps } from '../../../packages/admin-shell/src/workbench/studio/loop/PrototypeSnapshot.tsx';
import { studioSample } from './studio-sample.ts';
import { DrawnNotes } from './studio-simple-app.tsx';
import type { SimpleData, SimpleDevice, SimpleLook, SimplePane } from './studio-simple-data.ts';

const tap = () => {};

interface SceneProps {
  data: SimpleData;
  look: SimpleLook;
  pane: SimplePane;
  device: SimpleDevice;
}

export function StudioSimple({ data, look, pane, device }: SceneProps) {
  const t = useT();
  const dark = useDarkMode();
  const root = useRef<HTMLDivElement>(null);
  const agentLabel = t('studio.frame.narrow.agent');
  const messages: TurnMessage[] = [
    { from: 'you', text: data.chat.you },
    { from: 'agent', text: data.chat.reply, detail: data.chat.detailsIds },
  ];
  useEffect(() => {
    if (pane === 'agent') {
      const tabs = root.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      Array.from(tabs ?? [])
        .find((tab) => tab.textContent === agentLabel)
        ?.click();
    }
  }, [pane, agentLabel]);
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
        agent={{
          name: data.agent,
          about: t('studio.frame.page.prototype'),
          where: data.product.machine,
          messages,
        }}
      >
        <ScenePage data={data} look={look} device={device} />
      </StudioFrame>
    </div>
  );
}

export function ScenePage({ data, look, device }: Omit<SceneProps, 'pane'>) {
  const { approved, ready } = data.versions;
  const sample = {
    ...studioSample,
    proto: {
      ...studioSample.proto,
      versions: studioSample.proto.versions.slice(0, 2).map((version, i) => ({
        ...version,
        v: i === 0 ? approved : ready,
      })),
    },
  };
  const playing = look === 'journey' || look === 'picker';
  const failed = look === 'problem';
  const journey = data.journeys
    .flatMap((group) => group.journeys)
    .find((j) => j.id === data.playing.id);
  const step = data.playing.step - 1;
  return (
    <PrototypeSimplePage
      sample={sample}
      view={{
        version: ready,
        latest: ready,
        approvedVersion: approved,
        newest: true,
        live: failed,
        focus: 'both',
        data: 'full',
        step,
      }}
      simple={{
        checks: failed ? { phase: 'failed', count: data.problems, fixing: true } : undefined,
      }}
      home={failed ? { running: true, source: 'present', product: data.product.name } : undefined}
      snapshot={failed ? failedSnapshot(data, sample.proto.change.id) : undefined}
      onApprove={tap}
      onCompare={tap}
      preview={
        <PrototypePreview
          product={data.product.name}
          device={device === 'phone' ? 'mobile' : device}
          data="full"
          dataStates={['full', 'empty', 'loading', 'error']}
          groups={data.journeys.map((group) => ({
            role: group.role,
            journeys: group.journeys.map(({ id, name, steps }) => ({
              key: id,
              title: name,
              steps: steps.length,
            })),
          }))}
          journey={playing ? journey?.id : undefined}
          initialMenu={look === 'picker' ? 'journeys' : look === 'options' ? 'options' : undefined}
          onData={tap}
          onDevice={tap}
          onPlay={tap}
          play={
            playing
              ? {
                  step,
                  total: data.screens.length,
                  caption: journey?.steps[step] ?? '',
                  onStep: tap,
                }
              : undefined
          }
          app={
            <DrawnNotes
              app={data.app}
              screen={(playing ? data.screens[step] : 'saved') ?? 'saved'}
            />
          }
        />
      }
    />
  );
}

function failedSnapshot(data: SimpleData, change: string): PrototypeSnapshotProps {
  return {
    reply: {
      status: 'failed',
      source: { change, checkout: data.product.branch, commit: 'a'.repeat(40), dirty: false },
      problemCount: data.problems,
      problems: [data.problem],
    },
    pending: false,
    record: {},
    onSave: tap,
    onStart: tap,
    onStop: tap,
    onRecord: tap,
  };
}
