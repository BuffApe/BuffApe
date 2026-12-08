// The Brand step while the agent makes the looks of the product's own: its progress, the products
// it studies (drawn as shapes: the pictures stay on this computer), and what it could not reach.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { toneVars } from '../../../components/tone.ts';
import type { LooksProgress, WorkState } from '../../app/brand-looks.ts';

const ICON: Record<WorkState, IconName> = {
  done: 'circle-check',
  running: 'loader-circle',
  waiting: 'clock',
  partial: 'triangle-alert',
};
const TONE = {
  done: 'success',
  running: 'brand',
  waiting: 'neutral',
  partial: 'attention',
} as const;

function Work({ progress, product }: { progress: LooksProgress; product: string }) {
  const t = useT();
  return (
    <Panel title={t('studio.looks.work.title')}>
      <ol
        style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-3)' }}
      >
        {progress.work.map((step) => (
          <li
            key={step.key}
            style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 'var(--space-3)' }}
          >
            <span
              style={{
                color:
                  step.state === 'waiting' ? 'var(--text-muted)' : toneVars(TONE[step.state]).ink,
              }}
            >
              <Icon name={ICON[step.state]} />
            </span>
            <span style={{ display: 'grid', gap: 'var(--space-1)' }}>
              <span
                style={{
                  ...bodyText,
                  color: step.state === 'waiting' ? 'var(--text-muted)' : 'var(--text-strong)',
                }}
              >
                {t(`studio.looks.work.${step.key}`, { product })}
              </span>
              {step.key === 'study' && progress.products.length > 0 && (
                <span style={{ ...captionText, color: 'var(--text-muted)' }}>
                  {t('studio.looks.work.captured', { count: progress.products.length })}
                </span>
              )}
            </span>
            <Badge tone={TONE[step.state]}>{t(`studio.looks.state.${step.state}`)}</Badge>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/** A captured page as neutral shapes: a bar, a block and lines. */
function Shape() {
  const line = (size: string) => (
    <span
      style={{
        display: 'block',
        height: 'var(--space-1)',
        width: size,
        borderRadius: 'var(--radius-sm)',
        background: 'var(--border-default)',
      }}
    />
  );
  return (
    <span
      aria-hidden
      style={{
        display: 'grid',
        alignContent: 'start',
        gap: 'var(--space-1)',
        aspectRatio: '16 / 10',
        padding: 'var(--space-2)',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--surface-sunken)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      {line('40%')}
      <span
        style={{
          display: 'block',
          height: 'var(--space-6)',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--surface-hover)',
        }}
      />
      {line('80%')}
      {line('60%')}
    </span>
  );
}

function Products({ products, agent }: { products: string[]; agent: string }) {
  const t = useT();
  const shown = products.slice(0, 8);
  return (
    <Panel title={t('studio.looks.pictures.title', { agent })}>
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          display: 'grid',
          gap: 'var(--space-3)',
          gridTemplateColumns: 'repeat(auto-fill, minmax(7rem, 1fr))',
        }}
      >
        {shown.map((name) => (
          <li key={name} style={{ display: 'grid', gap: 'var(--space-1)' }}>
            <Shape />
            <span translate="no" style={{ ...captionText, color: 'var(--text-muted)' }}>
              {name}
            </span>
          </li>
        ))}
      </ul>
      <p style={{ ...captionText, margin: 0, color: 'var(--text-muted)' }}>
        {products.length > shown.length &&
          `${t('studio.looks.pictures.more', { count: products.length - shown.length })} · `}
        {t('studio.looks.pictures.private')}
      </p>
    </Panel>
  );
}

/** What shows above the looks: the progress while the agent works, or the study's gaps after. */
export function LooksAbove({
  progress,
  product,
  agent,
  onAgain,
}: {
  progress: LooksProgress;
  product: string;
  agent: string;
  onAgain?: () => void;
}) {
  const t = useT();
  if (progress.stage === 'working')
    return (
      <>
        <Work progress={progress} product={product} />
        {progress.products.length > 0 && !progress.looks.length && (
          <Products products={progress.products} agent={agent} />
        )}
      </>
    );
  if (progress.gaps === 'some')
    return (
      <Banner tone="attention" icon="triangle-alert">
        {t('studio.looks.partial', {
          agent,
          studied: progress.products.length,
          total: progress.products.length + progress.skipped,
          skipped: progress.skipped,
        })}
      </Banner>
    );
  if (progress.gaps === 'none')
    return (
      <Banner
        tone="attention"
        icon="triangle-alert"
        action={
          onAgain && (
            <Button size="sm" variant="secondary" onClick={onAgain}>
              {t('studio.looks.again')}
            </Button>
          )
        }
      >
        {t('studio.looks.offline', { agent })}
      </Banner>
    );
  return null;
}
