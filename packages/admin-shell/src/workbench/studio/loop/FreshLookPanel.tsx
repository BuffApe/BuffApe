// "A fresh look before you save" (0.8.43, the approved review drawing): a second agent's findings
// beside Save, each with Take or Leave. Save is never blocked by them, nor by a review still running.
import type { FreshFinding, FreshReview } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { useNarrow } from '../../../use-narrow.ts';
import { NARROW_BELOW } from '../frame/layout.ts';

export interface FreshLook {
  review: FreshReview;
  /** The step's agent, by name. */
  agent: string;
  /** A finding whose Take could not be sent: the agent was still working. */
  busy?: string;
  onTake?: (finding: FreshFinding) => void;
  onLeave?: (finding: FreshFinding) => void;
}

const control = { minBlockSize: 'var(--control-lg)' } as const;

/** Whether there is anything to show: a review running, findings not left, or a clean read. */
export function freshShown(look: FreshLook | undefined): look is FreshLook {
  const review = look?.review;
  if (!review || review.state === 'failed') return false;
  if (review.state === 'running') return true;
  return review.findings.length === 0 || review.findings.some((f) => f.answer !== 'left');
}

function Finding({ finding, look }: { finding: FreshFinding; look: FreshLook }) {
  const t = useT();
  return (
    <li
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        paddingBlockStart: 'var(--space-3)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-strong)' }}>{finding.text}</p>
      {finding.answer === 'taken' ? (
        <p
          role="status"
          style={{
            ...captionText,
            margin: 0,
            color: 'var(--success-ink)',
            display: 'flex',
            gap: 'var(--space-2)',
          }}
        >
          <Icon name="check" size="var(--icon-sm)" />
          {t('studio.fresh.taken')}
        </p>
      ) : (
        <>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Button
              size="md"
              variant="secondary"
              style={control}
              disabled={!look.onTake}
              onClick={() => look.onTake?.(finding)}
            >
              {t('studio.fresh.take')}
            </Button>
            <Button
              size="md"
              variant="ghost"
              style={control}
              disabled={!look.onLeave}
              onClick={() => look.onLeave?.(finding)}
            >
              {t('studio.fresh.leave')}
            </Button>
          </span>
          {look.busy === finding.id && (
            <p role="status" style={{ ...captionText, margin: 0 }}>
              {t('studio.fresh.busy')}
            </p>
          )}
        </>
      )}
    </li>
  );
}

export function FreshLookPanel({ look }: { look: FreshLook }) {
  const t = useT();
  const { review } = look;
  const shown = review.findings.filter((finding) => finding.answer !== 'left');
  const intro =
    review.state === 'running'
      ? t('studio.fresh.running')
      : review.findings.length
        ? t('studio.fresh.intro')
        : t('studio.fresh.none');
  return (
    <Panel title={t('studio.fresh.title')}>
      <p
        role={review.state === 'running' ? 'status' : undefined}
        style={{ ...bodyText, margin: 0 }}
      >
        {intro}
      </p>
      {review.state === 'done' && shown.length > 0 && (
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gap: 'var(--space-3)',
          }}
        >
          {shown.map((finding) => (
            <Finding key={finding.id} finding={finding} look={look} />
          ))}
        </ul>
      )}
      {review.seconds !== undefined && (
        <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
          {t('studio.fresh.turn', { agent: look.agent, seconds: review.seconds })}
        </p>
      )}
    </Panel>
  );
}

/** The findings beside Save on a wide page (3 to 2), stacked on a phone. */
export function BesideSave({ look, save }: { look: FreshLook; save: ReactNode }) {
  const phone = useNarrow(NARROW_BELOW);
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-4)',
        alignItems: 'start',
        gridTemplateColumns: phone ? 'minmax(0, 1fr)' : 'minmax(0, 3fr) minmax(0, 2fr)',
      }}
    >
      <FreshLookPanel look={look} />
      <div style={{ display: 'grid', gap: 'var(--space-4)', minInlineSize: 0 }}>{save}</div>
    </div>
  );
}
