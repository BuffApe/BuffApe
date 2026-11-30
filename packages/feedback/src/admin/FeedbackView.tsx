// Feedback in the console, as a view: props in, UI out (FeedbackScreen wires it). Opening it is a
// named sensitive read, so the page shows the audit line.
import { Badge, Button, DataList, Page, useFormat } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';

export interface FeedbackRow {
  id: string;
  text: string;
  sentAt: string;
  closedAt: string | null;
}

export interface FeedbackViewProps {
  items: readonly FeedbackRow[];
  onClose: (id: string) => void;
  /** The item being closed, while its call runs. */
  closing?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or an error, shown instead of the list. */
  state?: ReactNode;
}

const stack: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'var(--space-2)',
};

/** Members' feedback, newest first: when, what they wrote, and whether it is closed. */
export function FeedbackView(props: FeedbackViewProps) {
  const { items, onClose, closing, hasMore, loadingMore, onMore, state } = props;
  const t = useT();
  const f = useFormat();
  const status = (item: FeedbackRow) =>
    item.closedAt ? (
      <Badge tone="success" icon="circle-check">
        {t('feedback.admin.closed')}
      </Badge>
    ) : (
      <span style={stack}>
        <Badge tone="attention">{t('feedback.admin.open')}</Badge>
        <Button
          variant="secondary"
          size="sm"
          loading={closing === item.id}
          onClick={() => onClose(item.id)}
        >
          {t('feedback.admin.close')}
        </Button>
      </span>
    );
  return (
    <Page title={t('feedback.admin.title')} audit>
      {state ?? (
        <>
          <DataList
            label={t('feedback.admin.listLabel')}
            cols={[
              { k: t('feedback.admin.cols.sent'), w: 'minmax(0,1.2fr)' },
              { k: t('feedback.admin.cols.text'), w: 'minmax(0,3fr)' },
              { k: t('feedback.admin.cols.status'), w: 'minmax(0,1.2fr)' },
            ]}
            rows={items.map((item) => ({
              id: item.id,
              cells: [
                { v: f.dateTime(item.sentAt), sort: item.sentAt },
                { v: item.text },
                {
                  v: t(item.closedAt ? 'feedback.admin.closed' : 'feedback.admin.open'),
                  el: status(item),
                },
              ],
            }))}
            empty={t('feedback.admin.empty')}
          />
          {hasMore && onMore && (
            <div>
              <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
                {t('admin.common.loadMore')}
              </Button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
