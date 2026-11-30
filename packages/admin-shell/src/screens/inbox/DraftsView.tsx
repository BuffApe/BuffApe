// Inbox › AI drafts: actions an AI agent, an API key or an MCP client asked to take, waiting for a
// person (oldest first), and how finished ones ended. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { EndedBadge, LoadMore, TitleCell } from './queue-parts.tsx';
import type { DraftCaller, DraftDial, DraftRow } from './queue-types.ts';
import type { QueueTab } from './SafetyView.tsx';

export interface DraftsViewProps {
  drafts: readonly DraftRow[];
  tab: QueueTab;
  onTab: (tab: QueueTab) => void;
  onOpen: (draft: DraftRow) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

/** Who asked, in words: "Support replies (AI)", "API key “Nightly script”", "Claude for Ana". */
export function useCallerText() {
  const t = useT();
  return (caller: DraftCaller) =>
    caller.via === 'mcp'
      ? t('admin.inbox.caller.mcp', { name: caller.name, person: caller.for })
      : t(`admin.inbox.caller.${caller.via === 'agent' ? 'agent' : 'apiKey'}`, {
          name: caller.name,
        });
}

/** The dial the draft waits under: Draft (edit, then send) or Ask first (approve as it is). */
export function DialBadge({ dial }: { dial: DraftDial }) {
  const t = useT();
  return (
    <Badge tone="info" icon={dial === 'draft' ? 'pencil' : 'circle-help'}>
      {t(`admin.inbox.dial.${dial}`)}
    </Badge>
  );
}

export function DraftsView({
  drafts,
  tab,
  onTab,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: DraftsViewProps) {
  const t = useT();
  const f = useFormat();
  const caller = useCallerText();
  return (
    <Page audit={false} title={t('admin.rail.aiDrafts')} sub={t('admin.inbox.drafts.sub')}>
      <Tabs
        label={t('admin.inbox.drafts.tabs')}
        tabs={[
          ['open', t('admin.inbox.tab.waiting')],
          ['closed', t('admin.inbox.tab.finished')],
        ]}
        value={tab}
        onChange={onTab}
      />
      {state ?? (
        <DataList
          label={t('admin.inbox.drafts.listLabel')}
          cols={[
            { k: t('admin.inbox.cols.action'), w: 'minmax(0,1.8fr)' },
            { k: t('admin.inbox.cols.askedBy'), w: 'minmax(0,1.8fr)' },
            { k: t('admin.inbox.cols.dial'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.asked'), w: 'minmax(0,1.3fr)' },
            ...(tab === 'closed' ? [{ k: t('admin.inbox.cols.ended'), w: 'minmax(0,1.1fr)' }] : []),
          ]}
          rows={drafts.map((draft) => ({
            id: draft.id,
            cells: [
              {
                v: draft.action,
                el: <TitleCell title={draft.action} displayId={draft.displayId} />,
              },
              { v: caller(draft.caller) },
              { el: <DialBadge dial={draft.dial} /> },
              { v: f.dateTime(draft.askedAt), sort: draft.askedAt },
              ...(tab === 'closed' ? [{ el: <EndedBadge ended={draft.resolution} /> }] : []),
            ],
          }))}
          onRow={(row) => {
            const draft = drafts.find((x) => x.id === row.id);
            if (draft) onOpen(draft);
          }}
          empty={
            tab === 'open' ? t('admin.inbox.drafts.empty') : t('admin.inbox.drafts.noneFinished')
          }
        />
      )}
      {!state && <LoadMore hasMore={hasMore} loadingMore={loadingMore} onMore={onMore} />}
    </Page>
  );
}
