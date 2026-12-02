// A host's rail entries at the rail's end, as ordinary rail rows under the host's name. Each opens
// its module on the `page` place, in the same main area as the studio's own pages.
import { Icon } from '../../../components/Icon.tsx';
import { ICON_PATHS, type IconName } from '../../../components/icons.ts';
import { usePlaces } from '../../app/places.ts';
import { eyebrow, Row } from './railParts.tsx';

const iconOf = (name?: string): IconName =>
  name && Object.hasOwn(ICON_PATHS, name) ? (name as IconName) : 'layers';

export function HostRailEntries({ collapsed }: { collapsed: boolean }) {
  const host = usePlaces();
  const rail = host?.rail;
  if (!host || !rail?.entries.length) return null;
  return (
    <div
      data-studio-place="rail.end"
      data-host-rail=""
      style={{ display: 'grid', gap: 'var(--space-1)', marginBlockStart: 'var(--space-3)' }}
    >
      {rail.label && !collapsed && (
        <span style={eyebrow} translate="no">
          {rail.label}
        </span>
      )}
      {rail.entries.map((entry) => (
        <Row
          key={entry.id}
          on={host.selected?.place === 'page' && host.selected.id === entry.id}
          collapsed={collapsed}
          label={entry.label}
          onClick={() => host.select('page', entry.id)}
        >
          <Icon name={iconOf(entry.icon)} size="var(--icon-md)" />
          {!collapsed && (
            <span style={{ flex: 1, minWidth: 0 }} translate="no">
              {entry.label}
            </span>
          )}
        </Row>
      ))}
    </div>
  );
}
