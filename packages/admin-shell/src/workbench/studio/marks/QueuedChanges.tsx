// A message of marks waiting for the turn to end: one card that lists each mark with its note and
// place and the pictures that go with it, and the queue's own line (Edit, Back to the box).
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import type { MarksCard } from '../frame/panelControls.ts';
import { KIND_ICON, MarkNumber } from './MarkNumber.tsx';
import { markWhat, markWhere } from './marks-message.ts';

const row = { display: 'flex', gap: 'var(--space-1)', alignItems: 'center' } as const;

export function QueuedChanges({
  card,
  agent,
  onUnqueue,
}: {
  card: MarksCard;
  agent: string;
  onUnqueue?: () => void;
}) {
  const t = useT();
  const title = t('studio.marks.queued.title', {
    count: card.marks.length,
    change: card.change,
    version: card.version,
  });
  return (
    <li data-queued-marks style={{ display: 'grid', gap: 'var(--space-1)', justifyItems: 'end' }}>
      <section
        aria-label={title}
        style={{
          marginInlineStart: 'var(--space-6)',
          display: 'grid',
          gap: 'var(--space-3)',
          padding: 'var(--space-3)',
          background: 'var(--surface-sunken)',
          border: 'var(--border-width-hairline) dashed var(--border-default)',
          borderRadius: 'var(--radius-panel)',
          minWidth: 0,
          justifySelf: 'stretch',
        }}
      >
        <strong style={{ color: 'var(--text-strong)', fontSize: 'var(--font-size-label)' }}>
          {title}
        </strong>
        <ol
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gap: 'var(--space-2)',
          }}
        >
          {card.marks.map((mark, i) => (
            <li
              key={mark.id}
              style={{
                display: 'grid',
                gridTemplateColumns: 'auto minmax(0, 1fr)',
                gap: 'var(--space-2)',
              }}
            >
              <MarkNumber n={i + 1} />
              <span style={{ display: 'grid', minWidth: 0, overflowWrap: 'anywhere' }}>
                {mark.note.trim() && (
                  <span style={{ fontSize: 'var(--font-size-label)', color: 'var(--text-body)' }}>
                    {mark.note}
                  </span>
                )}
                <span style={{ ...captionText, ...row }}>
                  <Icon name={KIND_ICON[mark.kind]} size="var(--icon-sm)" />
                  {markWhat(mark, t)} · {markWhere(mark, t)}
                </span>
              </span>
            </li>
          ))}
        </ol>
        <span style={{ ...captionText, ...row }}>
          <Icon name="eye" size="var(--icon-sm)" />
          {card.pictures
            ? t('studio.marks.queued.pictures', { count: card.pictures })
            : t('studio.marks.queued.noPictures')}
        </span>
      </section>
      <span
        role="status"
        style={{
          ...captionText,
          ...row,
          flexWrap: 'wrap',
          gap: 'var(--space-2)',
          justifyContent: 'end',
        }}
      >
        <Icon name="clock" size="var(--icon-sm)" />
        {t('studio.marks.queued.status', { agent })}
        <Button
          size="sm"
          variant="ghost"
          icon="pencil"
          onClick={() => {
            onUnqueue?.();
            // The marks are listed again above the box: the first note takes the cursor.
            requestAnimationFrame(() =>
              document.querySelector<HTMLTextAreaElement>('[data-change-list] textarea')?.focus(),
            );
          }}
        >
          {t('studio.marks.queued.edit')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onUnqueue}>
          {t('studio.frame.turn.unqueue')}
        </Button>
      </span>
    </li>
  );
}
