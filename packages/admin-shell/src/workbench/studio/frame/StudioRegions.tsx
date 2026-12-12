import { useT } from '@buffcore/i18n/react';
import { Component, createRef, type ReactNode } from 'react';
import { Tabs } from '../../../components/Tabs.tsx';
import type { FrameLayout } from '../types.ts';
import { PAGE_MIN, PANEL_MIN, PanelResize } from './PanelResize.tsx';

export type Pane = 'page' | 'loop' | 'agent';
type Content = { page: ReactNode; rail: ReactNode; panel?: (visible: boolean) => ReactNode };
type Selection = { pane: Pane; onPane: (pane: Pane) => void };
type Props = Content &
  Selection & {
    layout: FrameLayout;
    panelOpen: boolean;
    contained: boolean;
    /** The rail shows only its icons (the person's choice, or the width's). */
    folded: boolean;
    /** The chat panel's width the person set on a desktop, or undefined for the studio's own. */
    panelWidth?: number;
    onPanelWidth?: (width: number | undefined) => void;
  };

function RegionTabs({ pane, onPane, agent }: Selection & { agent: boolean }) {
  const t = useT();
  return (
    <Tabs
      label={t('studio.frame.narrow')}
      value={pane}
      onChange={onPane}
      tabs={[
        ['page', t('studio.frame.narrow.page')],
        ['loop', t('studio.frame.narrow.loop')],
        ...(agent ? [['agent', t('studio.frame.narrow.agent')] as const] : []),
      ]}
    />
  );
}

function PaneSlot({
  id,
  narrow,
  visible,
  children,
}: {
  id: Pane;
  narrow: boolean;
  visible: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const tab = narrow
    ? { role: 'tabpanel', 'aria-label': t(`studio.frame.narrow.${id}`) }
    : undefined;
  return (
    <div
      {...tab}
      data-studio-pane={id}
      hidden={!visible}
      inert={!visible}
      style={{
        minHeight: 0,
        minInlineSize: 0,
        overflow: narrow ? 'auto' : undefined,
        // The chat's resize edge sits on its start.
        position: id === 'agent' && !narrow ? 'relative' : undefined,
      }}
    >
      {children}
    </div>
  );
}

const columns = (folded: boolean, panel: boolean, width?: number) => {
  const rail = folded ? 'var(--width-rail-collapsed)' : 'var(--width-rail)';
  // The person's width holds between the floor and what leaves the page its room (the floor wins).
  const agent =
    width === undefined
      ? 'clamp(calc(var(--width-margin) * .8), 30%, var(--width-margin))'
      : `clamp(${PANEL_MIN}px, ${width}px, calc(100% - ${rail} - ${PAGE_MIN}px))`;
  return `${rail} minmax(0, 1fr)${panel ? ` ${agent}` : ''}`;
};

/** The page keeps its DOM parent when the layout or shown pane changes. */
export class StudioRegions extends Component<Props> {
  private root = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(previous: Props) {
    if (
      previous.layout === this.props.layout &&
      previous.pane === this.props.pane &&
      previous.panelOpen === this.props.panelOpen
    )
      return null;
    const root = this.root.current;
    const active = root?.ownerDocument.activeElement;
    return active && root?.contains(active) ? active : null;
  }

  override componentDidUpdate(_previous: Props, _state: unknown, focused: Element | null) {
    if (!focused || (focused.isConnected && !focused.closest('[hidden], [inert]'))) return;
    const root = this.root.current;
    if (!root) return;
    const { activeElement, body } = root.ownerDocument;
    if (activeElement !== body && activeElement !== focused) return;
    const { layout, pane } = this.props;
    const destination =
      layout === 'narrow'
        ? '[role="tab"][aria-selected="true"]'
        : `[data-studio-pane="${pane}"]:not([hidden])`;
    const target =
      root.querySelector<HTMLElement>(destination) ??
      root.querySelector<HTMLElement>('[data-studio-pane="page"]:not([hidden])');
    if (target?.matches('[data-studio-pane]') && !target.hasAttribute('tabindex')) {
      // Only make the pane focusable while it receives the displaced focus.
      target.tabIndex = -1;
      target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
    }
    target?.focus({ preventScroll: true });
  }

  override render() {
    const { layout, pane, onPane, page, rail, panel, panelOpen, folded } = this.props;
    const { contained, panelWidth, onPanelWidth } = this.props;
    const narrow = layout === 'narrow';
    const showRail = !narrow || pane === 'loop';
    const showPanel = !!panel && (narrow ? pane === 'agent' : panelOpen);
    return (
      <div
        ref={this.root}
        style={{
          display: 'grid',
          minHeight: 0,
          minInlineSize: 0,
          overflow: contained || narrow ? 'hidden' : undefined,
          gridTemplateRows: narrow ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)',
          gridTemplateColumns: narrow ? undefined : columns(folded, showPanel, panelWidth),
        }}
      >
        {narrow && <RegionTabs pane={pane} onPane={onPane} agent={!!panel} />}
        <PaneSlot id="loop" narrow={narrow} visible={showRail}>
          {showRail && rail}
        </PaneSlot>
        <PaneSlot id="page" narrow={narrow} visible={!narrow || pane === 'page'}>
          {page}
        </PaneSlot>
        <PaneSlot id="agent" narrow={narrow} visible={showPanel}>
          {showPanel && !narrow && onPanelWidth && (
            <PanelResize width={panelWidth} onWidth={onPanelWidth} />
          )}
          {panel?.(showPanel)}
        </PaneSlot>
      </div>
    );
  }
}
