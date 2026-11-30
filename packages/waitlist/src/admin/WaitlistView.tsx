// The waitlist in the console, as a view: props in, UI out (wired once the prototype is approved).
// The list holds email addresses, a named sensitive read, so the page shows the audit line.
import {
  Badge,
  Banner,
  Button,
  DataList,
  KV,
  Page,
  Panel,
  TextField,
  useFormat,
} from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';

export interface WaitlistRow {
  id: string;
  email: string;
  source: string | null;
  referrals: number;
  joinedAt: string;
  confirmedAt: string | null;
  invitedAt: string | null;
}

export interface WaitlistSummary {
  waiting: number;
  unconfirmed: number;
  invited: number;
  sources: readonly { source: string | null; joined: number; invited: number }[];
}

export interface WaitlistViewProps {
  summary: WaitlistSummary;
  entries: readonly WaitlistRow[];
  /** How many to invite next, as typed. */
  count: string;
  onCount: (value: string) => void;
  onInvite: () => void;
  inviting?: boolean;
  /** The batch just sent: how many were invited. */
  invitedNow?: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or an error, shown instead of the page's content. */
  state?: ReactNode;
}

const row: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  gap: 'var(--space-3)',
};

/** The list, its sources, and inviting the next batch. */
export function WaitlistView(props: WaitlistViewProps) {
  const { summary, entries, count, onCount, onInvite, inviting, invitedNow, state } = props;
  const t = useT();
  const f = useFormat();
  const wanted = Number(count);
  const canInvite = Number.isInteger(wanted) && wanted >= 1 && wanted <= summary.waiting;
  const status = (entry: WaitlistRow) =>
    entry.invitedAt ? (
      <Badge tone="success" icon="circle-check">
        {t('waitlist.admin.invited')}
      </Badge>
    ) : entry.confirmedAt ? (
      <Badge tone="attention">{t('waitlist.admin.waiting')}</Badge>
    ) : (
      <Badge tone="neutral">{t('waitlist.admin.unconfirmed')}</Badge>
    );
  const statusWord = (entry: WaitlistRow) =>
    t(
      entry.invitedAt
        ? 'waitlist.admin.invited'
        : entry.confirmedAt
          ? 'waitlist.admin.waiting'
          : 'waitlist.admin.unconfirmed',
    );
  const sourceName = (source: string | null) => source ?? t('waitlist.admin.direct');
  return (
    <Page title={t('waitlist.admin.title')} audit>
      {state ?? (
        <>
          <Panel title={t('waitlist.admin.inviteTitle')}>
            <div style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-4)' }}>
              <KV
                cols={3}
                items={[
                  [t('waitlist.admin.waiting'), f.number(summary.waiting)],
                  [t('waitlist.admin.unconfirmed'), f.number(summary.unconfirmed)],
                  [t('waitlist.admin.invited'), f.number(summary.invited)],
                ]}
              />
              {invitedNow !== undefined ? (
                <Banner tone="success" icon="circle-check">
                  {t('waitlist.admin.invitedNow', { count: invitedNow })}
                </Banner>
              ) : null}
              <div style={row}>
                <TextField
                  label={t('waitlist.admin.count')}
                  type="number"
                  value={count}
                  onChange={onCount}
                  help={t('waitlist.admin.countHelp')}
                />
                <Button loading={Boolean(inviting)} disabled={!canInvite} onClick={onInvite}>
                  {t('waitlist.admin.invite', { count: canInvite ? wanted : 0 })}
                </Button>
              </div>
            </div>
          </Panel>
          <DataList
            label={t('waitlist.admin.sources')}
            cols={[
              { k: t('waitlist.admin.cols.source'), w: 'minmax(0,2fr)' },
              { k: t('waitlist.admin.cols.joined'), w: 'minmax(0,1fr)' },
              { k: t('waitlist.admin.cols.invited'), w: 'minmax(0,1fr)' },
            ]}
            rows={summary.sources.map((s) => ({
              id: s.source ?? '',
              cells: [
                { v: sourceName(s.source) },
                { v: f.number(s.joined), sort: s.joined },
                { v: f.number(s.invited), sort: s.invited },
              ],
            }))}
            empty={t('waitlist.admin.empty')}
          />
          <DataList
            label={t('waitlist.admin.listLabel')}
            cols={[
              { k: t('waitlist.admin.cols.email'), w: 'minmax(0,2.4fr)' },
              { k: t('waitlist.admin.cols.source'), w: 'minmax(0,1fr)' },
              { k: t('waitlist.admin.cols.referrals'), w: 'minmax(0,0.8fr)' },
              { k: t('waitlist.admin.cols.joinedAt'), w: 'minmax(0,1.2fr)' },
              { k: t('waitlist.admin.cols.status'), w: 'minmax(0,1fr)' },
            ]}
            rows={entries.map((entry) => ({
              id: entry.id,
              cells: [
                { v: entry.email },
                { v: sourceName(entry.source) },
                { v: f.number(entry.referrals), sort: entry.referrals },
                { v: f.dateTime(entry.joinedAt), sort: entry.joinedAt },
                { v: statusWord(entry), el: status(entry) },
              ],
            }))}
            empty={t('waitlist.admin.empty')}
          />
          {props.hasMore && props.onMore && (
            <div>
              <Button
                variant="secondary"
                loading={Boolean(props.loadingMore)}
                onClick={props.onMore}
              >
                {t('admin.common.loadMore')}
              </Button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
