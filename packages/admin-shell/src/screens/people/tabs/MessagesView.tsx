// An account's Messages tab: the delivery log, one row per message per channel (what kind, on
// which channel, to whom, in which language, when, and what became of it). Email and push rows
// keep no body; an in-app row shows its title as sent. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { DataList } from '../../../components/DataList.tsx';
import type { IconName } from '../../../components/icons.ts';
import type { Tone } from '../../../components/tone.ts';
import { useFormat } from '../../../hooks.ts';
import { caption, stack, TabBody } from './parts.tsx';
import type { MessageChannel, MessageRow, MessageStatus } from './types.ts';

export interface MessagesViewProps {
  messages: readonly MessageRow[];
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

const STATUS: Record<MessageStatus, [Tone, IconName]> = {
  queued: ['neutral', 'clock'],
  sent: ['neutral', 'mail'],
  delivered: ['success', 'circle-check'],
  bounced: ['attention', 'triangle-alert'],
  failed: ['error', 'circle-alert'],
  held: ['info', 'moon'],
  'no-service': ['attention', 'power'],
};

const CHANNEL_ICON: Record<MessageChannel, IconName> = {
  email: 'mail',
  push: 'smartphone',
  'in-app': 'bell',
};

/** What became of it, with the provider's reason or when a held message goes. */
function Outcome({ row }: { row: MessageRow }) {
  const t = useT();
  const f = useFormat();
  const [tone, icon] = STATUS[row.status];
  const detail =
    row.status === 'held' && row.heldUntil
      ? t('admin.messages.heldUntil', { date: f.dateTime(row.heldUntil) })
      : row.status === 'no-service'
        ? t('admin.messages.noServiceWhy')
        : null;
  return (
    <span style={{ ...stack, alignItems: 'flex-start', gap: 'var(--space-1)' }}>
      <Badge tone={tone} icon={icon}>
        {t(`admin.messages.status.${row.status}`)}
      </Badge>
      {detail && <span style={{ ...caption, whiteSpace: 'normal' }}>{detail}</span>}
      {row.reason && (
        <span translate="no" style={{ ...caption, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
          {row.reason}
        </span>
      )}
    </span>
  );
}

export function MessagesView({ messages, state }: MessagesViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <TabBody sub={t('admin.messages.sub')}>
      {state ?? (
        <DataList
          label={t('admin.messages.listLabel')}
          cols={[
            { k: t('admin.messages.cols.message'), w: 'minmax(0,1.7fr)' },
            { k: t('admin.messages.cols.channel'), w: 'minmax(0,0.9fr)' },
            { k: t('admin.messages.cols.to'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.messages.cols.sent'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.messages.cols.outcome'), w: 'minmax(0,1.6fr)' },
          ]}
          rows={messages.map((m) => ({
            id: m.id,
            cells: [
              {
                v: m.label,
                el: (
                  <span style={stack}>
                    <span style={{ color: 'var(--text-strong)' }}>{m.label}</span>
                    <span style={{ ...caption, whiteSpace: 'normal' }}>
                      {m.title ?? t('admin.messages.noCopy')}
                    </span>
                  </span>
                ),
              },
              {
                v: m.channel,
                el: (
                  <Badge tone="neutral" icon={CHANNEL_ICON[m.channel]}>
                    {t(`admin.messages.channel.${m.channel}`)}
                  </Badge>
                ),
              },
              {
                v: m.to,
                el: (
                  <span style={stack}>
                    <span>{m.to}</span>
                    <span style={caption}>{f.language(m.locale)}</span>
                  </span>
                ),
              },
              { v: f.dateTime(m.at), sort: m.at },
              { v: m.status, el: <Outcome row={m} /> },
            ],
          }))}
          empty={t('admin.messages.empty')}
        />
      )}
    </TabBody>
  );
}
