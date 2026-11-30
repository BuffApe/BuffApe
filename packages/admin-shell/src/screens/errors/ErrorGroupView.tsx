// One error group: what, where, how often; then its latest occurrences with the scrubbed stack and request ID.
import { useT } from '@buffcore/i18n/react';
import { CopyButton } from '../../components/CopyButton.tsx';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { ErrorStatusBadge } from './ErrorStatusBadge.tsx';
import type { Group, Occurrence } from './types.ts';

function OccurrencePanel({ event }: { event: Occurrence }) {
  const t = useT();
  const f = useFormat();
  const tags = Object.entries(event.tags);
  return (
    <Panel title={f.dateTime(event.at)}>
      <KV
        items={[
          [t('admin.errors.cols.source'), t(`admin.errors.sources.${event.source}`)],
          [
            t('admin.errors.where'),
            event.where ? (
              <span key="w" style={monoText}>
                {event.where}
              </span>
            ) : (
              t('admin.common.none')
            ),
          ],
          [
            t('admin.errors.cols.release'),
            event.release ? (
              <span key="r" style={monoText}>
                {event.release}
              </span>
            ) : (
              t('admin.common.none')
            ),
          ],
          [
            t('admin.common.requestId'),
            event.requestId ? (
              <span
                key="q"
                style={{
                  display: 'inline-flex',
                  gap: 'var(--space-2)',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                <span style={monoText}>{event.requestId}</span>
                <CopyButton
                  text={event.requestId}
                  label={t('admin.common.copy')}
                  copiedLabel={t('admin.common.copied')}
                />
              </span>
            ) : (
              t('admin.common.none')
            ),
          ],
          [
            t('admin.errors.person'),
            event.actorId ? (
              <span key="a" style={monoText}>
                {event.actorId}
              </span>
            ) : (
              t('admin.common.none')
            ),
          ],
          ...tags.map(
            ([k, v]) =>
              [
                k,
                <span key={k} style={monoText}>
                  {String(v)}
                </span>,
              ] as const,
          ),
        ]}
      />
      <span style={{ ...bodyText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>
        {event.message}
      </span>
      <span style={captionText}>{t('admin.errors.stack')}</span>
      {event.stack ? (
        <pre
          style={{
            ...monoText,
            margin: 0,
            padding: 'var(--space-3)',
            background: 'var(--surface-sunken)',
            borderRadius: 'var(--radius-control)',
            overflow: 'auto',
            maxHeight: '20rem',
            color: 'var(--text-body)',
            direction: 'ltr',
          }}
        >
          {event.stack}
        </pre>
      ) : (
        <span style={captionText}>{t('admin.errors.noStack')}</span>
      )}
    </Panel>
  );
}

export interface ErrorGroupViewProps {
  group: Group;
  events: readonly Occurrence[];
}

/** One group: what, where, how often; then its latest occurrences. */
export function ErrorGroupView({ group, events }: ErrorGroupViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <>
      <Panel title={group.title} action={<ErrorStatusBadge status={group.status} />}>
        <KV
          cols={2}
          items={[
            [t('admin.errors.cols.source'), t(`admin.errors.sources.${group.source}`)],
            [
              t('admin.errors.where'),
              group.where ? (
                <span key="w" style={monoText}>
                  {group.where}
                </span>
              ) : (
                t('admin.common.none')
              ),
            ],
            [t('admin.errors.cols.count'), f.number(group.count)],
            [t('admin.errors.cols.people'), f.number(group.people)],
            [t('admin.errors.firstSeen'), f.dateTime(group.firstSeenAt)],
            [t('admin.errors.cols.lastSeen'), f.dateTime(group.lastSeenAt)],
            [t('admin.errors.firstRelease'), group.firstRelease ?? t('admin.common.none')],
            [t('admin.errors.lastRelease'), group.lastRelease ?? t('admin.common.none')],
          ]}
        />
      </Panel>
      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-display)',
          fontSize: 'var(--font-size-body)',
          color: 'var(--text-strong)',
        }}
      >
        {t('admin.errors.occurrences', { count: events.length })}
      </h2>
      {events.length === 0 && <span style={captionText}>{t('admin.errors.noOccurrences')}</span>}
      {events.map((e) => (
        <OccurrencePanel key={e.id} event={e} />
      ))}
    </>
  );
}
