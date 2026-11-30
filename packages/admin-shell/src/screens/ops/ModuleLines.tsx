// Status's lines from modules and extensions (BR3): one list per module, under its name, the module
// with the worst line first and its worst line first. The same states and look as the built-in
// lines; Unknown is never green, and a line's name links to the module's screen that explains it.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { focusRing, useInteraction } from '../../components/interaction.ts';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { ModuleGroup, ModuleLine } from './status-types.ts';
import { DETAIL, NAME, STATE } from './TrafficList.tsx';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;
const link = {
  border: 0,
  padding: 0,
  background: 'transparent',
  color: 'var(--text-link)',
  font: 'inherit',
  textAlign: 'start',
  cursor: 'pointer',
  borderRadius: 'var(--radius-control)',
} as const;

/** Worst first: what needs looking at, then what can't be known, then what works or is off. */
const RANK: Record<ModuleLine['status'], number> = {
  down: 0,
  degraded: 1,
  unknown: 2,
  healthy: 3,
  off: 4,
};

const worst = (lines: readonly ModuleLine[]) => Math.min(...lines.map((l) => RANK[l.status]));

/** Each module's lines worst first, and the modules by their worst line (ties keep their order). */
export function worstFirst(groups: readonly ModuleGroup[]): ModuleGroup[] {
  return groups
    .filter((g) => g.lines.length > 0)
    .map((g) => ({ ...g, lines: [...g.lines].sort((a, b) => RANK[a.status] - RANK[b.status]) }))
    .sort((a, b) => worst(a.lines) - worst(b.lines));
}

function Detail({ line, checkedAt }: { line: ModuleLine; checkedAt: string }) {
  const t = useT();
  const f = useFormat();
  const seen =
    line.lastSeenAt === undefined
      ? null
      : line.lastSeenAt
        ? t('admin.ops.status.lastSeen', { date: f.ago(line.lastSeenAt, checkedAt) })
        : t('admin.ops.status.module.neverSeen');
  return (
    <span style={stack}>
      {line.value && <span>{line.value}</span>}
      {seen && <span style={caption}>{seen}</span>}
    </span>
  );
}

/** A line's name; with a screen to open, a link to it. */
function Name({ line }: { line: ModuleLine }) {
  const [st, h] = useInteraction();
  if (!line.onOpen) return <span>{line.name}</span>;
  return (
    <button
      type="button"
      onClick={line.onOpen}
      {...h}
      style={{
        ...link,
        textDecoration: st.hover ? 'none' : 'underline',
        ...focusRing(st.focus),
      }}
    >
      {line.name}
    </button>
  );
}

function Group({ group, checkedAt }: { group: ModuleGroup; checkedAt: string }) {
  const t = useT();
  return (
    <DataList
      label={group.name}
      cols={[
        { k: group.name, w: NAME },
        { k: t('admin.ops.status.cols.state'), w: STATE },
        { k: t('admin.ops.status.cols.detail'), w: DETAIL },
      ]}
      rows={group.lines.map((line) => ({
        id: line.key,
        cells: [
          { v: line.name, el: <Name line={line} /> },
          {
            el:
              line.status === 'off' ? (
                <Badge icon="power">{t('admin.ops.status.off')}</Badge>
              ) : (
                <Badge status={line.status} />
              ),
          },
          { el: <Detail line={line} checkedAt={checkedAt} /> },
        ],
      }))}
    />
  );
}

/** Every module's lines, worst first; each line's age counts to when the checks ran. */
export function ModuleLines({
  groups,
  checkedAt,
}: {
  groups: readonly ModuleGroup[];
  checkedAt: string;
}) {
  return (
    <>
      {worstFirst(groups).map((g) => (
        <Group key={g.key} group={g} checkedAt={checkedAt} />
      ))}
    </>
  );
}
