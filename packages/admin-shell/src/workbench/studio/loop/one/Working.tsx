// While the agent works: what it is doing and for how long, the list it works on (which stays put),
// and what the person pressed meanwhile, each waiting its turn as a "Next" line with Cancel.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../../components/Button.tsx';
import { Icon } from '../../../../components/Icon.tsx';
import { bodyText, captionText } from '../../../../components/styles.ts';
import { cardHeading, cardList, cardRow, tall } from './TurnCard.tsx';

/** What the agent's running turn came from on this page, when the page knows. */
export interface OneWorking {
  kind: 'fix' | 'answers' | 'step';
  /** The findings it fixes, or the answers it reads. */
  items: readonly string[];
  seconds: number;
}

/** Something pressed while the agent worked, sent in order once its turn ends. */
export interface OneQueued {
  id: string;
  kind: 'answers' | 'fix' | 'reply' | 'keep';
  count: number;
  /** The words that go, shown under the line (absent for a fix). */
  text?: string;
}

export function WorkingBlock({ agent, working }: { agent: string; working: OneWorking }) {
  const t = useT();
  const count = working.items.length;
  const heading =
    working.kind === 'fix' && count
      ? t('studio.one.work.fixing', { agent, count })
      : working.kind === 'answers' && count
        ? t('studio.one.work.answers', { agent, count })
        : t('studio.one.work.step', { agent });
  return (
    <>
      <div
        role="status"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 'var(--space-3)' }}
      >
        <h2 style={{ ...cardHeading, flex: '1 1 16rem' }}>{heading}</h2>
        <span style={{ ...captionText, fontVariantNumeric: 'tabular-nums' }}>
          {t('studio.one.work.time', { seconds: working.seconds })}
        </span>
      </div>
      {count > 0 && (
        <ul aria-label={heading} style={cardList}>
          {working.items.map((item) => (
            <li key={item} style={{ ...cardRow, color: 'var(--text-muted)' }}>
              <span aria-hidden="true" style={{ color: 'var(--text-subtle)' }}>
                ·
              </span>
              <span style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function NextLines({
  next,
  onCancel,
}: {
  next: readonly OneQueued[];
  onCancel?: (id: string) => void;
}) {
  const t = useT();
  return next.map((item) => {
    const what = t(`studio.one.next.${item.kind}`, { count: item.count });
    return (
      <div
        key={item.id}
        data-next=""
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 'var(--space-3)',
          padding: 'var(--space-2) var(--space-2) var(--space-2) var(--space-4)',
          background: 'var(--surface-sunken)',
          borderRadius: 'var(--radius-control)',
        }}
      >
        <span style={{ color: 'var(--text-muted)', display: 'inline-flex' }}>
          <Icon name="clock" size="var(--icon-md)" />
        </span>
        <p style={{ ...bodyText, margin: 0, flex: '1 1 14rem', minInlineSize: 0 }}>
          <strong style={{ color: 'var(--text-strong)' }}>{t('studio.one.next')}</strong> {what}
          {item.text && (
            <span
              style={{
                display: 'block',
                color: 'var(--text-muted)',
                overflowWrap: 'anywhere',
                whiteSpace: 'pre-line',
              }}
            >
              {t('studio.one.next.quote', { text: item.text })}
            </span>
          )}
        </p>
        <Button
          size="md"
          variant="ghost"
          style={tall}
          aria-label={t('studio.one.next.cancel', { what })}
          disabled={!onCancel}
          onClick={() => onCancel?.(item.id)}
        >
          {t('admin.common.cancel')}
        </Button>
      </div>
    );
  });
}
