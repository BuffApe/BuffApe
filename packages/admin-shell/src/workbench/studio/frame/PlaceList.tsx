// The rail's second form: the product's places, the foundations and this computer's pages, and the
// default agent at its foot.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { visuallyHidden } from '../../../components/field.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { captionText } from '../../../components/styles.ts';
import type { AgentCard, StudioRail as RailState, StudioPage } from '../types.ts';
import { eyebrow, Row } from './railParts.tsx';

export const PLACES: readonly { id: StudioPage; icon: IconName }[] = [
  { id: 'work', icon: 'columns-3' },
  { id: 'issues', icon: 'triangle-alert' },
  { id: 'plan', icon: 'list-checks' },
  { id: 'prototype', icon: 'mouse-pointer' },
  { id: 'release', icon: 'tag' },
  { id: 'live', icon: 'eye' },
  { id: 'extensions', icon: 'layers' },
  { id: 'content', icon: 'file-text' },
  { id: 'setup', icon: 'settings' },
];
export const FOUNDATIONS: readonly { id: StudioPage; icon: IconName }[] = [
  { id: 'brief', icon: 'file-text' },
  { id: 'brand', icon: 'sparkles' },
  { id: 'journeys', icon: 'git-branch' },
  { id: 'structure', icon: 'columns-3' },
];
export const COMPUTER: readonly { id: StudioPage; icon: IconName }[] = [
  { id: 'agents', icon: 'message-square' },
  { id: 'devices', icon: 'smartphone' },
  { id: 'dev', icon: 'wrench' },
];
export type Places = Extract<RailState, { form: 'places' }>;

export function PlaceList({
  title,
  data = false,
  items,
  rail,
  page,
  collapsed,
  onGo,
}: {
  title: string;
  /** The title is data (the product's name), not words to translate. */
  data?: boolean;
  items: typeof PLACES;
  rail?: Places;
  page: StudioPage;
  collapsed: boolean;
  onGo: (page: StudioPage) => void;
}) {
  const t = useT();
  return (
    <>
      {!collapsed && (
        <span style={eyebrow} translate={data ? 'no' : undefined}>
          {title}
        </span>
      )}
      <ul
        style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-1)' }}
      >
        {items.map(({ id, icon }) => {
          const mark = rail?.marks?.[id];
          const label = t(
            id === 'release' || id === 'live'
              ? `studio.frame.place.${id}`
              : `studio.frame.page.${id}`,
          );
          return (
            <li key={id}>
              <Row on={page === id} collapsed={collapsed} label={label} onClick={() => onGo(id)}>
                <Icon name={icon} size="var(--icon-md)" />
                {!collapsed && <span style={{ flex: 1, minWidth: 0 }}>{label}</span>}
                {!collapsed && mark?.count ? (
                  <span style={count(mark.hot)}>
                    <span aria-hidden="true">{mark.count}</span>
                    <span style={visuallyHidden}>
                      {t('studio.frame.waiting', { count: mark.count })}
                    </span>
                  </span>
                ) : null}
                {!collapsed && mark?.meta ? (
                  <span style={{ ...captionText, fontFamily: 'var(--font-mono)' }}>
                    {mark.meta}
                  </span>
                ) : null}
              </Row>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** A place's count: a filled yellow circle, red when something failed. */
function count(hot?: boolean) {
  return {
    minInlineSize: 'calc(var(--space-5) + var(--space-1) / 2)',
    blockSize: 'calc(var(--space-5) + var(--space-1) / 2)',
    paddingInline: 'calc(var(--space-1) * 1.5)',
    boxSizing: 'border-box',
    borderRadius: 'var(--radius-pill)',
    display: 'inline-grid',
    placeItems: 'center',
    background: hot ? 'var(--error-solid)' : 'var(--brand-solid)',
    color: hot ? 'var(--error-on-solid)' : 'var(--brand-on-solid)',
    fontFamily: 'var(--font-mono)',
    fontSize: 'var(--font-size-label)',
    lineHeight: 1,
    fontWeight: 'var(--weight-semibold)',
  } as const;
}

/** The rail's foot: the default agent in a bordered card. */
export function AgentFoot({ agent, onGo }: { agent: AgentCard; onGo: (page: StudioPage) => void }) {
  const t = useT();
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={t('studio.frame.agent.default', { name: agent.name })}
      onClick={() => onGo('agents')}
      style={{
        width: '100%',
        justifyContent: 'flex-start',
        alignItems: 'flex-start',
        textAlign: 'start',
        gap: 'var(--space-3)',
        padding: 'var(--space-3)',
        height: 'auto',
        flexShrink: 0,
        fontSize: 'var(--font-size-body-sm)',
        fontWeight: 'var(--weight-regular)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <span
        role="img"
        aria-label={agent.busy ? t('studio.frame.agent.working') : undefined}
        aria-hidden={agent.busy ? undefined : true}
        style={{
          flex: 'none',
          width: 'var(--space-2)',
          height: 'var(--space-2)',
          marginBlockStart: 'calc(var(--space-1) * 1.5)',
          borderRadius: 'var(--radius-pill)',
          background: agent.busy ? 'var(--attention-solid)' : 'var(--success-solid)',
        }}
      />
      <span style={{ display: 'grid', minWidth: 0 }}>
        <strong
          translate="no"
          style={{ color: 'var(--text-strong)', fontWeight: 'var(--weight-medium)' }}
        >
          {agent.name}
        </strong>
        <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t(agent.busy ? 'studio.frame.agent.working' : 'studio.frame.agent.defaultLine')}
        </span>
      </span>
    </Button>
  );
}
