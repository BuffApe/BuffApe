// The studio's frame: the top bar, the rail (the loop's steps, then the product's places), the page
// and the agent's panel. Wide, the three sit side by side; at a laptop's width the rail folds to its
// icons and the panel stays; on a phone the three are tabs. Views are props in, UI out.
import { type ReactNode, useEffect, useState } from 'react';
import { StudioLook } from '../../../components/look.ts';
import { usePlaces } from '../../app/places.ts';
import { VersionBanner } from '../community/VersionBanner.tsx';
import type { FrameLayout, StudioFrameProps, StudioPage } from '../types.ts';
import { AgentPanel } from './AgentPanel.tsx';
import { PrototypeFrameNarrow, StudioPaneContext, useLayout } from './layout.ts';
import { useMachine } from './machine.ts';
import { HostPage, Place } from './Place.tsx';
import type { ControlledAgent } from './panelControls.ts';
import { AppUrl } from './RealApp.tsx';
import { StudioRail } from './StudioRail.tsx';
import { type Pane, StudioRegions } from './StudioRegions.tsx';
import { STUDIO_SCROLLBARS } from './scrollbars.ts';
import { useStoredNumber, useStoredWord } from './stored-choice.ts';
import { TopBar } from './TopBar.tsx';

const WIDE = { narrow: false };
const NARROW = { narrow: true };

export function StudioFrame(props: StudioFrameProps) {
  const { ref, layout, known } = useLayout(props.layout, props.page === 'prototype');
  const host = usePlaces();
  const children = <AppUrl url={props.appUrl}>{props.children}</AppUrl>;
  if (host?.parts?.screen?.length) return <Place id="screen" />;
  if (props.cover) {
    return (
      <div
        ref={ref}
        data-studio-frame
        style={{ height: '100%', background: 'var(--surface-canvas)' }}
      >
        <style>{STUDIO_SCROLLBARS}</style>
        {children}
      </div>
    );
  }
  return (
    <div
      ref={ref}
      data-studio-frame
      data-layout={layout}
      data-prototype-layout={props.page === 'prototype' ? '' : undefined}
      data-prototype-layout-known={props.page === 'prototype' && known ? '' : undefined}
      style={{
        height: '100%',
        maxHeight: props.page === 'prototype' ? '100dvh' : undefined,
        minHeight: props.page === 'prototype' ? 0 : undefined,
        overflow: props.page === 'prototype' ? 'hidden' : undefined,
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr)',
        background: 'var(--surface-canvas)',
        color: 'var(--text-body)',
      }}
    >
      <style>{STUDIO_SCROLLBARS}</style>
      <StudioLook value={layout === 'narrow' ? NARROW : WIDE}>
        <FrameTop props={props} layout={layout} />
        <Body props={props} layout={layout}>
          {children}
        </Body>
      </StudioLook>
    </div>
  );
}

function FrameTop({ props, layout }: { props: StudioFrameProps; layout: FrameLayout }) {
  const host = usePlaces();
  return (
    <TopStrip>
      <TopBar
        bounded={props.page === 'prototype'}
        product={props.product}
        level={props.level}
        onLevel={props.onLevel}
        agentName={props.agent.name}
        onProject={props.onProject}
        onHelp={props.onHelp}
        dark={props.dark}
        onDark={props.onDark}
        panelOpen={props.panelOpen ?? true}
        onPanel={props.onPanel}
        reviewer={props.reviewer}
        compact={layout === 'narrow'}
        places={props.places}
        page={props.page}
        settingsOpen={props.settingsOpen}
        language={props.language}
        onGo={
          props.onGo &&
          ((to) => {
            host?.select();
            props.onGo?.(to);
          })
        }
      />
    </TopStrip>
  );
}

/** The rail, the page and the agent's panel, laid out for the width. */
function Body({
  props,
  layout,
  children,
}: {
  props: StudioFrameProps;
  layout: FrameLayout;
  children: ReactNode;
}) {
  const machine = useMachine(props.product);
  const [pane, setPane] = useState<Pane>('page');
  const narrow = layout === 'narrow';
  const prototype = props.page === 'prototype';
  const open = props.panelOpen ?? true;
  const focus = (props.agent as ControlledAgent).turn?.composer?.focus;
  useEffect(() => {
    if (focus) setPane('agent');
  }, [focus]);
  const go = (to: StudioPage) => {
    props.onGo?.(to);
    setPane('page');
  };
  // On a desktop the person may fold the rail to its icons or open it; until they do, a mid width
  // and the Prototype (which gives the device room) fold it. The chat panel keeps the width they set.
  const [railChoice, setRailChoice] = useStoredWord('rail', RAIL_CHOICES, 'auto');
  const [panelWidth, setPanelWidth] = useStoredNumber('panel.width');
  const fits = layout === 'mid' || (layout === 'wide' && prototype);
  const folded = !narrow && (railChoice === 'auto' ? fits : railChoice === 'icons');
  const rail = frameRail(props, layout, go, {
    folded,
    onFold: narrow || props.reviewer ? undefined : (fold) => setRailChoice(fold ? 'icons' : 'full'),
  });
  const panel = props.reviewer
    ? undefined
    : (visible: boolean) =>
        props.panelPreview != null ? (
          visible ? (
            props.panelPreview
          ) : null
        ) : (
          <AgentPanel
            simple={prototype}
            hidden={!visible}
            focusComposer={visible}
            agent={props.agent}
            where={machine.short}
            onSend={props.onSend}
            onAttach={props.onAttach}
            onRemoveAttachment={props.onRemoveAttachment}
          />
        );
  const page = (
    <PageColumn contained={prototype}>
      <StudioPaneContext.Provider value={setPane}>
        <PrototypeFrameNarrow value={prototype ? narrow : undefined}>
          {children}
        </PrototypeFrameNarrow>
      </StudioPaneContext.Provider>
    </PageColumn>
  );
  return (
    <StudioRegions
      layout={layout}
      pane={pane}
      onPane={setPane}
      page={page}
      rail={rail}
      panel={panel}
      panelOpen={open}
      contained={prototype}
      folded={folded}
      panelWidth={panelWidth}
      onPanelWidth={setPanelWidth}
    />
  );
}

function PageColumn({ children, contained }: { children: ReactNode; contained?: boolean }) {
  return (
    <main
      id="studio-page"
      style={{
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        overflow: contained ? 'auto' : undefined,
        background: 'var(--surface-canvas)',
      }}
    >
      <HostPage>{children}</HostPage>
    </main>
  );
}

/** The optional strip shares the top row, keeping the page's remaining height. */
function TopStrip({ children }: { children: ReactNode }) {
  const host = usePlaces();
  if (!host?.parts?.['top.below']?.length) {
    return (
      <>
        {children}
        <VersionBanner />
      </>
    );
  }
  return (
    <div>
      {children}
      <VersionBanner />
      <Place id="top.below" />
    </div>
  );
}

const RAIL_CHOICES = ['auto', 'icons', 'full'] as const;

function frameRail(
  props: StudioFrameProps,
  layout: FrameLayout,
  go: (page: StudioPage) => void,
  fold: { folded: boolean; onFold?: (folded: boolean) => void },
) {
  return (
    <StudioRail
      level={props.level}
      rail={props.reviewer ? { form: 'places' } : props.rail}
      places={props.reviewer ? ['prototype'] : props.places}
      reviewer={props.reviewer}
      page={props.page}
      product={props.product}
      collapsed={fold.folded}
      onCollapse={fold.onFold}
      block={layout === 'narrow'}
      onGo={go}
    />
  );
}
