// Operations › Kill switches: every switch (one per AI purpose, plus the ones modules name), on or
// off, and who changed it last. Switching one off or on asks first. A view: props in, UI out.
import type { SwitchRow } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';

export interface KillSwitchesViewProps {
  switches: readonly SwitchRow[];
  /** Operators' names by user ID; someone with no name here is no longer an operator. */
  names: Names;
  onOff: (row: SwitchRow) => void;
  onOn: (row: SwitchRow) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** The question asked before a change. */
  overlay?: ReactNode;
}

const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;
const caption = { ...captionText, fontWeight: 'var(--weight-regular)' };

/** Who changed it last and when: a name, else that they are no longer an operator (never an ID). */
function LastChange({ row, names }: { row: SwitchRow; names: Names }) {
  const t = useT();
  const f = useFormat();
  if (!row.changedAt) return <span style={caption}>{t('admin.switches.neverChanged')}</span>;
  const name = row.changedBy ? names[row.changedBy] : undefined;
  return (
    <span style={stack}>
      <span>{name ?? t('admin.switches.formerOperator')}</span>
      <span style={caption}>{f.dateTime(row.changedAt)}</span>
    </span>
  );
}

export function KillSwitchesView({
  switches,
  names,
  onOff,
  onOn,
  notice,
  state,
  overlay,
}: KillSwitchesViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <Page audit={false} title={t('admin.rail.killSwitches')} sub={t('admin.switches.sub')}>
      {notice}
      {state ?? (
        <DataList
          label={t('admin.switches.listLabel')}
          cols={[
            { k: t('admin.switches.cols.switch'), w: 'minmax(0,2.4fr)' },
            { k: t('admin.switches.cols.kind'), w: 'minmax(0,0.9fr)' },
            { k: t('admin.switches.cols.state'), w: 'minmax(0,0.7fr)' },
            { k: t('admin.switches.cols.changed'), w: 'minmax(0,1.3fr)' },
            { k: t('admin.switches.cols.action'), w: 'minmax(0,0.9fr)', end: true },
          ]}
          rows={switches.map((row) => ({
            id: row.key,
            cells: [
              {
                v: row.key,
                el: (
                  <span style={stack}>
                    <span style={{ ...monoText, color: 'var(--text-strong)' }}>{row.key}</span>
                    {row.description && <span style={caption}>{row.description}</span>}
                    {row.key === 'apps' && row.off && row.backBy && (
                      <span style={caption}>
                        {t('admin.switches.apps.backByRow', { date: f.dateTime(row.backBy) })}
                      </span>
                    )}
                  </span>
                ),
              },
              { v: t(`admin.switches.kinds.${row.kind}`) },
              {
                v: row.off ? 1 : 0,
                el: row.off ? (
                  <Badge tone="attention" icon="power">
                    {t('admin.switches.off')}
                  </Badge>
                ) : (
                  <Badge>{t('admin.switches.on')}</Badge>
                ),
              },
              { v: row.changedAt ?? '', el: <LastChange row={row} names={names} /> },
              {
                el: row.off ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="power"
                    aria-label={t('admin.switches.switchOnNamed', { key: row.key })}
                    onClick={() => onOn(row)}
                  >
                    {t('admin.switches.switchOn')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="danger"
                    icon="power"
                    aria-label={t('admin.switches.switchOffNamed', { key: row.key })}
                    onClick={() => onOff(row)}
                  >
                    {t('admin.switches.switchOff')}
                  </Button>
                ),
              },
            ],
          }))}
          empty={t('admin.switches.empty')}
        />
      )}
      {overlay}
    </Page>
  );
}
