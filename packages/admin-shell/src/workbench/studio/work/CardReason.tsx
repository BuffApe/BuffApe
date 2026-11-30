import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { D, muted, Row, Seal, small, strong, useTx } from './parts.tsx';
import type { Reason } from './types.ts';

function WhyDetails({
  id,
  r,
  onAction,
}: { id: string; r: Reason } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <section
      aria-label={t('studio.later.why.region', { id })}
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--surface-sunken)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      <span style={small}>{t('studio.later.why.title')}</span>
      <span style={muted}>
        {t('studio.later.why.decided')} <D style={strong}>{r.by}</D>
      </span>
      <p style={{ ...muted, color: 'var(--text-body)' }}>
        <D>{r.why}</D>
      </p>
      {r.always && <Seal />}
      {r.act && (
        <Row>
          <Button
            onClick={() => onAction?.(`why.act.${r.act}`)}
            disabled={!onAction}
            variant="secondary"
            size="sm"
          >
            {t(`studio.later.why.act.${r.act}`)}
          </Button>
        </Row>
      )}
    </section>
  );
}

/** A reason on a narrow card wraps inside it, the icon at its first line. */
const wraps = {
  whiteSpace: 'normal',
  alignItems: 'flex-start',
  minWidth: 0,
  maxWidth: '100%',
  paddingBlock: 'var(--space-1)',
  borderRadius: 'var(--radius-control)',
  boxSizing: 'border-box',
} as const;

export function Why({
  id,
  r,
  open,
  onAction,
}: { id: string; r: Reason; open?: boolean } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  const you = r.on === 'you';
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Chip
          tone={you ? 'brand' : 'neutral'}
          icon={you ? 'user' : 'clock'}
          size="sm"
          style={wraps}
        >
          {you
            ? t(`studio.later.why.you.${r.topic}`)
            : tx('studio.later.why.on', { ref: r.ref ?? '' })}
        </Chip>
        <Button
          onClick={() => onAction?.('why.details')}
          disabled={!onAction}
          variant="ghost"
          size="sm"
          aria-expanded={open}
          iconEnd={open ? 'chevron-up' : 'chevron-down'}
        >
          {t('studio.later.why.details')}
        </Button>
      </Row>
      {open && <WhyDetails onAction={onAction} id={id} r={r} />}
    </div>
  );
}
