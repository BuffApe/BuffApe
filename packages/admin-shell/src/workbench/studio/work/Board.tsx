import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useId } from 'react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import { ChangeRows } from './Card.tsx';
import type { WorkChange, WorkPlan, WorkUi } from './types.ts';
import { WorkBoard } from './WorkBoard.tsx';

const PREVIEW = 3;
const priority = {
  waiting: 0,
  building: 1,
  finished: 1,
  ready: 2,
  blocked: 3,
  done: 4,
  later: 5,
} as const;
const active = ({ state }: WorkChange) => priority[state] < priority.done;
const target = { minBlockSize: 'max(var(--control-md), var(--target))' };

function Fold({
  label,
  summary,
  open,
  onToggle,
  children,
}: {
  label: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  children: (labelId: string) => ReactNode;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  return (
    <div style={{ borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)' }}>
      <Button
        variant="ghost"
        fullWidth
        icon={open ? 'chevron-down' : 'chevron-right'}
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        style={{
          ...target,
          justifyContent: 'flex-start',
          padding: 'var(--space-2) var(--space-3)',
        }}
      >
        <span id={labelId} style={{ flex: 1, textAlign: 'start', overflowWrap: 'anywhere' }}>
          {label}
        </span>
        {summary && (
          <>
            {' '}
            <span style={{ ...captionText, textAlign: 'end' }}>{summary}</span>
          </>
        )}
      </Button>
      <div id={id} hidden={!open} style={{ paddingBlockEnd: 'var(--space-2)' }}>
        {open && children(labelId)}
      </div>
    </div>
  );
}

type Rows = Omit<React.ComponentProps<typeof ChangeRows>, 'changes' | 'headings'>;
type Props = Rows & {
  plan: WorkPlan;
  changes: readonly WorkChange[];
  ui: WorkUi;
  onUi: (ui: WorkUi) => void;
};

function List({ changes, ui, onUi, ...rows }: Omit<Props, 'plan'>) {
  const t = useT();
  const visible = changes.filter(active);
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      {visible.length > 0 && <ChangeRows changes={visible} headings {...rows} />}
      {(['done', 'later'] as const).map((state) => {
        const folded = changes.filter((change) => change.state === state);
        if (!folded.length) return null;
        const open = ui.open[state] ?? Boolean(ui.filters.query.trim());
        return (
          <Fold
            key={state}
            label={t(`studio.work.count.${state}`, { count: folded.length })}
            open={open}
            onToggle={() => onUi({ ...ui, open: { ...ui.open, [state]: !open } })}
          >
            {() => <ChangeRows changes={folded} {...rows} />}
          </Fold>
        );
      })}
    </div>
  );
}

function Preview({
  changes,
  full,
  labelId,
  onToggle,
  ...rows
}: Rows & {
  changes: readonly WorkChange[];
  full: boolean;
  labelId: string;
  onToggle: () => void;
}) {
  const t = useT();
  const id = useId();
  return (
    <>
      <div id={id}>
        <ChangeRows changes={full ? changes : changes.slice(0, PREVIEW)} {...rows} />
      </div>
      {changes.length > PREVIEW && (
        <Button
          variant="ghost"
          aria-expanded={full}
          aria-controls={id}
          aria-describedby={labelId}
          onClick={onToggle}
          style={target}
        >
          {full ? t('studio.work.showFewer') : t('studio.work.showAll', { count: changes.length })}
        </Button>
      )}
    </>
  );
}

function Grouped({
  plan,
  ui,
  onUi,
  changes,
  by,
  ...rows
}: Props & { by: 'milestone' | 'journey' }) {
  const t = useT();
  const milestone = by === 'milestone';
  const groups = new Map(
    (milestone ? plan.milestones : plan.journeys).map((name) => [name, [] as WorkChange[]]),
  );
  for (const change of changes) groups.get(change[by])?.push(change);
  const ranked = [...groups].flatMap(([name, items]) => {
    const first = items[0];
    if (!first) return [];
    const current = milestone && name === plan.currentMilestone;
    return [{ name, items, current, rank: milestone ? Number(!current) : priority[first.state] }];
  });
  return (
    <div>
      {ranked
        .toSorted((a, b) => a.rank - b.rank)
        .map(({ name, items, current }) => {
          const key = `${by}:${name}`;
          const full = ui.full[key] ?? false;
          const open =
            ui.open[key] ??
            (Boolean(ui.filters.query.trim()) || current || (!milestone && items.some(active)));
          const count = items.length;
          const done = milestone ? items.filter(({ state }) => state === 'done').length : 0;
          const summary =
            done === count
              ? t('studio.work.count.done', { count })
              : done
                ? t('studio.work.progress', { done, total: count })
                : t('studio.work.count.changes', { count });
          return (
            <Fold
              key={key}
              label={name || t(`studio.work.unassigned.${by}`)}
              summary={summary}
              open={open}
              onToggle={() => onUi({ ...ui, open: { ...ui.open, [key]: !open } })}
            >
              {(labelId) => (
                <Preview
                  changes={items}
                  labelId={labelId}
                  full={full}
                  onToggle={() => onUi({ ...ui, full: { ...ui.full, [key]: !full } })}
                  {...rows}
                />
              )}
            </Fold>
          );
        })}
    </div>
  );
}

export function Board({ plan, changes, ...props }: Props) {
  if (props.ui.mode === 'board') return <WorkBoard plan={plan} changes={changes} {...props} />;
  const sorted = changes.toSorted((a, b) => priority[a.state] - priority[b.state]);
  return props.ui.mode === 'list' ? (
    <List {...props} changes={sorted} />
  ) : (
    <Grouped
      {...props}
      changes={sorted}
      plan={plan}
      by={props.ui.mode as 'milestone' | 'journey'}
    />
  );
}
