// Automation › Approvals (E5): calls an action's rule held for a person, waiting oldest first, or
// decided newest first. Each says the action in words, who asked and through which door, and why
// it waits. Open one to approve, edit (when its rule allows) or decline. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { Chip } from '../../components/Chip.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { useRuleWords } from '../rules/words.ts';
import type { ApprovalCaller, ApprovalRow, ApprovalsData, ApprovalsTab } from './types.ts';

export interface ApprovalsViewProps extends ApprovalsData {
  onTab: (tab: ApprovalsTab) => void;
  onOpen: (row: ApprovalRow) => void;
  /** What the last decision said. */
  notice?: ReactNode;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
  /** The opened call, or the question asked before deciding it. */
  overlay?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const stack = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-1)',
  minWidth: 0,
} as const;

/** The door in words, and whom an MCP client acts for. */
export function useDoorText() {
  const t = useT();
  return (caller: ApprovalCaller) =>
    caller.for
      ? t('admin.approvals.doorFor', {
          door: t(`admin.approvals.door.${caller.door}`),
          name: caller.for,
        })
      : t(`admin.approvals.door.${caller.door}`);
}

/** Why it waits: the rule that held it, in words. */
export function WhyItWaits({ row, roles }: { row: ApprovalRow } & Pick<ApprovalsData, 'roles'>) {
  const words = useRuleWords({ fields: row.ruleFields, roles });
  return <span>{words.sentence(row.rule)}</span>;
}

const RESOLUTION_TONE = { approved: 'success', edited: 'success', declined: 'neutral' } as const;

export function ApprovalsView(props: ApprovalsViewProps) {
  const { tab, rows, roles, onTab, onOpen, notice, state, overlay } = props;
  const t = useT();
  const f = useFormat();
  const door = useDoorText();
  const waiting = tab === 'waiting';
  return (
    <Page audit={false} title={t('admin.approvals.title')} sub={t('admin.approvals.sub')}>
      {notice}
      <Tabs
        label={t('admin.approvals.title')}
        tabs={[
          ['waiting', t('admin.approvals.tabs.waiting')],
          ['decided', t('admin.approvals.tabs.decided')],
        ]}
        value={tab}
        onChange={onTab}
      />
      {state ?? (
        <DataList
          label={t(`admin.approvals.tabs.${tab}`)}
          cols={[
            { k: t('admin.approvals.cols.action'), w: 'minmax(0,1.8fr)' },
            { k: t('admin.approvals.cols.asked'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.approvals.cols.why'), w: 'minmax(0,1.8fr)' },
            {
              k: t(waiting ? 'admin.approvals.cols.when' : 'admin.approvals.cols.decided'),
              w: 'minmax(0,1.3fr)',
            },
            { k: t('admin.approvals.cols.open'), w: 'minmax(0,0.8fr)', end: true },
          ]}
          rows={rows.map((row) => ({
            id: row.id,
            cells: [
              {
                v: row.action,
                el: (
                  <span style={stack}>
                    <span style={{ color: 'var(--text-strong)' }}>{row.action}</span>
                    <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
                      {row.displayId}
                    </span>
                  </span>
                ),
              },
              {
                v: row.caller.name,
                el: (
                  <span style={stack}>
                    <span>{row.caller.name}</span>
                    <span>
                      <Chip size="sm">{door(row.caller)}</Chip>
                    </span>
                  </span>
                ),
              },
              { el: <WhyItWaits row={row} roles={roles} /> },
              row.decided
                ? {
                    el: (
                      <span style={stack}>
                        <span>
                          <Badge tone={RESOLUTION_TONE[row.decided.resolution]}>
                            {t(`admin.approvals.resolution.${row.decided.resolution}`)}
                          </Badge>
                        </span>
                        <span style={caption}>
                          {t('admin.approvals.byOn', {
                            name: row.decided.by,
                            date: f.dateTime(row.decided.at),
                          })}
                        </span>
                      </span>
                    ),
                  }
                : { v: f.dateTime(row.askedAt), sort: row.askedAt },
              {
                el: (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="eye"
                    aria-label={t('admin.approvals.openNamed', { action: row.action })}
                    onClick={() => onOpen(row)}
                  >
                    {t('admin.approvals.open')}
                  </Button>
                ),
              },
            ],
          }))}
          empty={t(waiting ? 'admin.approvals.empty' : 'admin.approvals.emptyDecided')}
        />
      )}
      {overlay}
    </Page>
  );
}
