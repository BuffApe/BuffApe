// Rail: the collapsible navigation. Logical start and end only.
import type { CSSProperties } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { focusRing, useInteraction } from './interaction.ts';
import { captionText } from './styles.ts';

export interface RailEntry {
  id: string;
  label: string;
  icon: IconName;
  /** Out of role: shown disabled, with this reason. */
  disabledReason?: string;
}

export interface RailSection {
  key: string;
  /** None: its screens show without a title (Overview). */
  title?: string;
  /**
   * The heading of the group it sits in ("System"), shown once above the group's first section;
   * a group's sections come one after another. None: ungrouped, as before groups.
   */
  group?: string;
  items: readonly RailEntry[];
}

const hairline = {
  height: 'var(--border-width-hairline)',
  background: 'var(--border-hairline)',
  margin: 'var(--space-1) var(--space-2)',
} as const;

/** A group's heading: stronger than a section's title; a line when the rail is folded. */
function GroupHeading({ text, collapsed }: { text: string; collapsed: boolean }) {
  if (collapsed) return <span aria-hidden="true" style={hairline} />;
  return (
    <h2
      style={{
        margin: 0,
        padding: 'var(--space-2) var(--space-3) 0',
        fontSize: 'var(--font-size-label)',
        lineHeight: 'var(--line-height-caption)',
        fontWeight: 'var(--weight-bold)',
        color: 'var(--text-strong)',
      }}
    >
      {text}
    </h2>
  );
}

function RailItem({
  item,
  on,
  collapsed,
  onGo,
}: {
  item: RailEntry;
  on: boolean;
  collapsed: boolean;
  onGo: (id: string) => void;
}) {
  const [st, h] = useInteraction();
  const off = Boolean(item.disabledReason);
  return (
    <button
      type="button"
      title={off ? `${item.label}: ${item.disabledReason}` : collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      aria-current={on ? 'page' : undefined}
      aria-disabled={off || undefined}
      onClick={off ? undefined : () => onGo(item.id)}
      {...h}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        minHeight: 'var(--control-sm)',
        paddingInline: collapsed ? 0 : 'var(--space-3)',
        justifyContent: collapsed ? 'center' : 'flex-start',
        border: 0,
        borderRadius: 'var(--radius-control)',
        background: on
          ? 'var(--surface-selected)'
          : st.hover && !off
            ? 'var(--surface-hover)'
            : 'transparent',
        color: off ? 'var(--text-disabled)' : on ? 'var(--brand-ink)' : 'var(--text-body)',
        fontFamily: 'var(--font-body)',
        fontSize: 'var(--font-size-label)',
        fontWeight: on ? 'var(--weight-bold)' : 'var(--weight-medium)',
        cursor: off ? 'default' : 'pointer',
        textAlign: 'start',
        ...focusRing(st.focus),
      }}
    >
      <Icon name={item.icon} size="var(--icon-md)" />
      {!collapsed && <span style={{ flex: 1, minWidth: 0 }}>{item.label}</span>}
      {!collapsed && off && <Icon name="lock" size="var(--icon-sm)" label={item.disabledReason} />}
    </button>
  );
}

export interface RailProps {
  sections: readonly RailSection[];
  current?: string;
  onGo: (id: string) => void;
  collapsed?: boolean;
  label: string;
  style?: CSSProperties;
}

/** The console's navigation, built from the registered sections. */
export function Rail({ sections, current, onGo, collapsed = false, label, style }: RailProps) {
  return (
    <nav
      aria-label={label}
      style={{
        height: '100%',
        boxSizing: 'border-box',
        width: collapsed ? 'var(--width-rail-collapsed)' : 'var(--width-rail)',
        background: 'var(--surface-page)',
        borderInlineEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        display: 'flex',
        flexDirection: 'column',
        padding: 'var(--space-3) var(--space-2)',
        gap: 'var(--space-3)',
        overflow: 'auto',
        ...style,
      }}
    >
      {sections.map((s, i) => (
        <div
          key={s.key}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}
        >
          {s.group && s.group !== sections[i - 1]?.group && (
            <GroupHeading text={s.group} collapsed={collapsed} />
          )}
          {collapsed && s.title ? (
            // Folded, a group's line already sets its sections apart.
            s.group ? null : (
              <span aria-hidden="true" style={hairline} />
            )
          ) : s.title ? (
            <span style={{ ...captionText, padding: 'var(--space-1) var(--space-3)' }}>
              {s.title}
            </span>
          ) : null}
          {s.items.map((it) => (
            <RailItem
              key={it.id}
              item={it}
              on={current === it.id}
              collapsed={collapsed}
              onGo={onGo}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}
