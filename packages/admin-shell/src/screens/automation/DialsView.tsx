// Automation › Dials: every action machines and agents may ask for, its risk, its dial (Off, Draft
// or Ask first) and what people did with its drafts. Changing a dial asks first. A person in the
// console always acts directly; dials govern only API keys, MCP clients and agents. A view: props
// in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Dial, DialRow } from './types.ts';

export interface DialsViewProps {
  dials: readonly DialRow[];
  onChange: (row: DialRow) => void;
  /** What the last change said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** The dial's sheet, or the question asked before a change. */
  overlay?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = { display: 'flex', flexDirection: 'column', minWidth: 0 } as const;
const badges = { display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' } as const;

export function DialBadge({ dial }: { dial: Dial }) {
  const t = useT();
  const icon = dial === 'off' ? 'power' : dial === 'draft' ? 'pencil' : 'circle-help';
  return (
    <Badge tone={dial === 'off' ? 'neutral' : 'info'} icon={icon}>
      {t(`admin.automation.dial.${dial}`)}
    </Badge>
  );
}

export function RiskBadges({ row }: { row: Pick<DialRow, 'risk' | 'alwaysHuman'> }) {
  const t = useT();
  return (
    <span style={badges}>
      {row.risk === 'high' ? (
        <Badge tone="attention" icon="triangle-alert">
          {t('admin.automation.risk.high')}
        </Badge>
      ) : (
        <Badge>{t('admin.automation.risk.low')}</Badge>
      )}
      {row.alwaysHuman && <Badge icon="user">{t('admin.automation.alwaysHuman')}</Badge>}
    </span>
  );
}

function DialCell({ row }: { row: DialRow }) {
  const t = useT();
  const f = useFormat();
  return (
    <span style={{ ...stack, gap: 'var(--space-1)' }}>
      <span style={badges}>
        <DialBadge dial={row.dial} />
      </span>
      <span style={caption}>
        {row.changed
          ? t('admin.automation.changedBy', {
              name: row.changed.by,
              date: f.dateTime(row.changed.at),
            })
          : t('admin.automation.byDefault')}
      </span>
    </span>
  );
}

function Records({ records }: { records: DialRow['records'] }) {
  const t = useT();
  const f = useFormat();
  const total = records.approved + records.edited + records.rejected;
  if (!total) return <span style={caption}>{t('admin.automation.records.none')}</span>;
  return (
    <span style={caption}>
      {f.list([
        t('admin.automation.records.approved', { count: records.approved }),
        t('admin.automation.records.edited', { count: records.edited }),
        t('admin.automation.records.rejected', { count: records.rejected }),
      ])}
    </span>
  );
}

export function DialsView({ dials, onChange, notice, state, overlay }: DialsViewProps) {
  const t = useT();
  return (
    <Page audit={false} title={t('admin.rail.dials')} sub={t('admin.automation.dials.sub')}>
      {notice}
      {state ?? (
        <DataList
          label={t('admin.rail.dials')}
          cols={[
            { k: t('admin.automation.cols.action'), w: 'minmax(0,2.2fr)' },
            { k: t('admin.automation.cols.risk'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.automation.cols.dial'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.automation.cols.records'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.automation.cols.change'), w: 'minmax(0,0.9fr)', end: true },
          ]}
          rows={dials.map((row) => ({
            id: row.key,
            cells: [
              {
                v: row.action,
                el: (
                  <span style={stack}>
                    <span style={{ color: 'var(--text-strong)' }}>{row.action}</span>
                    <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
                      {row.key}
                    </span>
                  </span>
                ),
              },
              { v: row.risk, el: <RiskBadges row={row} /> },
              { v: row.dial, el: <DialCell row={row} /> },
              { el: <Records records={row.records} /> },
              {
                el: (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="sliders-horizontal"
                    aria-label={t('admin.automation.changeNamed', { action: row.action })}
                    onClick={() => onChange(row)}
                  >
                    {t('admin.automation.change')}
                  </Button>
                ),
              },
            ],
          }))}
          empty={t('admin.automation.dials.empty')}
        />
      )}
      {overlay}
    </Page>
  );
}
