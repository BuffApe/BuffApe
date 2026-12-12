// The frame's rail, in its two forms: the loop's nine steps until the first build starts, then the
// product's places. Completion seals name no signer; the legend lists person-only actions. Each row is a
// BuffCore Button (the shared Rail has no step number, hint, count or seal yet).
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { usePlaces } from '../../app/places.ts';
import type { AgentCard, StudioFrameProps, StudioPage } from '../types.ts';
import { HostRailEntries } from './HostRailEntries.tsx';
import { LoopSteps } from './LoopSteps.tsx';
import { Place } from './Place.tsx';
import { AgentFoot, FOUNDATIONS, PLACES, PlaceList } from './PlaceList.tsx';
import { Row } from './railParts.tsx';

/** The rail's foot: the default agent, and on the loop one line saying what the shield marks. */
function RailFoot({
  agent,
  loop,
  onGo,
}: {
  agent: AgentCard;
  loop: boolean;
  onGo: (page: StudioPage) => void;
}) {
  const t = useT();
  return (
    <>
      {loop && (
        <span
          style={{
            ...captionText,
            fontWeight: 'var(--weight-regular)',
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
            paddingInline: 'var(--space-3)',
          }}
        >
          <Icon name="shield-check" size="var(--icon-sm)" />
          {t('studio.frame.seal.key')}
        </span>
      )}
      <AgentFoot agent={agent} onGo={onGo} />
    </>
  );
}

/** The product's places, then the foundations to reopen. */
function Places({
  rail,
  places,
  page,
  product,
  collapsed,
  onGo,
  reviewer,
}: {
  rail: Extract<StudioFrameProps['rail'], { form: 'places' }>;
  places?: readonly StudioPage[];
  page: StudioPage;
  product: StudioFrameProps['product'];
  collapsed: boolean;
  onGo: (page: StudioPage) => void;
  reviewer?: string;
}) {
  const t = useT();
  return (
    <>
      <PlaceList
        title={product.name}
        data
        items={places ? PLACES.filter(({ id }) => places.includes(id)) : PLACES}
        rail={rail}
        page={page}
        collapsed={collapsed}
        onGo={onGo}
      />
      {!reviewer && (
        <PlaceList
          title={t('studio.frame.rail.foundations')}
          items={places ? FOUNDATIONS.filter(({ id }) => places.includes(id)) : FOUNDATIONS}
          page={page}
          collapsed={collapsed}
          onGo={onGo}
        />
      )}
    </>
  );
}

type RailProps = Pick<StudioFrameProps, 'rail' | 'page' | 'product' | 'places'> & {
  level?: StudioFrameProps['level'];
  collapsed: boolean;
  /** Fills the width it is given (a phone's tab) instead of the rail's own. */
  block?: boolean;
  /** Folds the rail to its icons, or opens it; a desktop's own control, absent on a phone. */
  onCollapse?: (collapsed: boolean) => void;
  reviewer?: string;
  onGo: (page: StudioPage) => void;
};

export function StudioRail(props: RailProps) {
  const { rail, places, page, product, collapsed, block, onGo, reviewer } = props;
  const t = useT();
  const facts = usePlaces()?.state;
  const writing = facts?.chats
    ?.filter((chat) => !chat.change && chat.state === 'running')
    .map((chat) => chat.title);
  const go = useGo(onGo);
  return (
    <nav
      aria-label={t(rail.form === 'places' ? 'studio.frame.rail.places' : 'studio.frame.rail.loop')}
      style={railStyle(collapsed, block)}
    >
      {rail.form === 'loop' ? (
        <LoopSteps
          level={props.level}
          working={writing}
          places={places}
          stage={rail.stage}
          page={page}
          collapsed={collapsed}
          onGo={go}
        />
      ) : (
        <Places
          places={places}
          rail={rail}
          page={page}
          product={product}
          collapsed={collapsed}
          onGo={go}
          reviewer={reviewer}
        />
      )}
      <span style={{ flex: 1 }} />
      {!collapsed && !reviewer && (
        <RailFoot agent={product.agent} loop={rail.form === 'loop'} onGo={go} />
      )}
      <Place id="page" />
      <HostRailEntries collapsed={collapsed} />
      <Place id="rail.end" />
      {props.onCollapse && <RailFold collapsed={collapsed} onCollapse={props.onCollapse} />}
    </nav>
  );
}

/** The rail's own fold: to its icons and back, the person's choice remembered by the frame. */
function RailFold({
  collapsed,
  onCollapse,
}: {
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
}) {
  const t = useT();
  const label = t(collapsed ? 'studio.frame.rail.expand' : 'studio.frame.rail.collapse');
  return (
    <Row
      on={false}
      collapsed={collapsed}
      label={label}
      expanded={!collapsed}
      onClick={() => onCollapse(!collapsed)}
    >
      <Icon name={collapsed ? 'panel-left-open' : 'panel-left-close'} size="var(--icon-md)" />
      {!collapsed && <span style={{ flex: 1, color: 'var(--text-muted)' }}>{label}</span>}
    </Row>
  );
}

/** Returning to a built page closes any host page or tab. */
function useGo(onGo: (page: StudioPage) => void) {
  const host = usePlaces();
  return (page: StudioPage) => {
    host?.select();
    onGo(page);
  };
}

function railStyle(collapsed: boolean, block?: boolean) {
  return {
    height: '100%',
    boxSizing: 'border-box' as const,
    width: block ? '100%' : collapsed ? 'var(--width-rail-collapsed)' : 'var(--width-rail)',
    flex: 'none',
    background: 'var(--surface-page)',
    borderInlineEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
    paddingBlock: 'var(--space-4)',
    paddingInline: collapsed ? 0 : 'var(--space-3)',
    display: 'flex',
    flexDirection: 'column' as const,
    gap: 'var(--space-2)',
    overflow: 'auto',
  };
}
