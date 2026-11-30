// One inbox item the shell has no special screen for: its facts, the product's panel for its kind
// when there is one, and the detail its module wrote. A view: props in, UI out.
import type { InboxItem } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { JsonView } from '../../components/JsonView.tsx';
import { KV } from '../../components/KV.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { AssignControl } from './AssignControl.tsx';
import { BackButton } from './BackButton.tsx';
import { type Names, useWord } from './labels.ts';
import { StatusBadge } from './StatusBadge.tsx';

export interface ItemViewProps {
  item: InboxItem;
  meId: string;
  names: Names;
  onBack: () => void;
  onAssign: (assigneeId: string | null) => void;
  /** The product's panel for this kind (`createAdmin({ inboxKinds: { <kind>: { Panel } } })`). */
  panel?: ReactNode;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

export function ItemView({
  item,
  meId,
  names,
  onBack,
  onAssign,
  panel,
  notice,
  overlay,
}: ItemViewProps) {
  const t = useT();
  const f = useFormat();
  const word = useWord();
  return (
    <Page
      audit={false}
      title={item.subject}
      actions={
        <>
          <BackButton onBack={onBack} />
          <AssignControl item={item} meId={meId} names={names} onAssign={onAssign} />
        </>
      }
    >
      {notice}
      <Panel>
        <KV
          items={[
            [
              t('admin.inbox.field.displayId'),
              <span key="id" style={monoText}>
                {item.displayId}
              </span>,
            ],
            [t('admin.inbox.field.kind'), word('kinds', item.kind)],
            [t('admin.inbox.field.status'), <StatusBadge key="status" status={item.status} />],
            ...(item.priority === 'high'
              ? [
                  [
                    t('admin.inbox.field.priority'),
                    <Badge key="priority" tone="error" icon="triangle-alert">
                      {t('admin.inbox.priority.high')}
                    </Badge>,
                  ] as const,
                ]
              : []),
            [t('admin.inbox.field.created'), f.dateTime(item.createdAt)],
            ...(item.resolvedAt
              ? [
                  [
                    t('admin.inbox.field.resolved'),
                    item.resolution
                      ? t('admin.inbox.resolvedAs', {
                          date: f.dateTime(item.resolvedAt),
                          how: word('resolutions', item.resolution),
                        })
                      : f.dateTime(item.resolvedAt),
                  ] as const,
                ]
              : []),
            [
              t('admin.inbox.field.about'),
              <span key="ref" style={monoText}>
                {item.ref}
              </span>,
            ],
          ]}
        />
      </Panel>
      {panel}
      <Panel title={t('admin.inbox.detail')}>
        <JsonView value={item.detail} label={t('admin.inbox.detail')} />
      </Panel>
      {overlay}
    </Page>
  );
}
