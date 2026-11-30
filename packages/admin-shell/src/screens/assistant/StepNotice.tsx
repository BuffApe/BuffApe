import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import type { StepRowProps } from './StepRow.tsx';

/** What a step says about itself when it was kept out, waiting or failed. */
export function StepNotice({
  step,
  n,
  onOpenApprovals,
  onRetry,
}: Pick<StepRowProps, 'step' | 'n' | 'onOpenApprovals' | 'onRetry'>) {
  const t = useT();
  if (step.state === 'refused' && step.refusal) {
    return (
      <Banner
        tone="error"
        title={t('admin.assistant.refused.title', { field: step.refusal.field })}
      >
        {step.refusal.reason}
      </Banner>
    );
  }
  if (step.state === 'waiting') {
    return (
      <Banner
        tone="attention"
        title={t('admin.assistant.waiting.title')}
        action={
          <Button size="sm" variant="secondary" icon="eye" onClick={onOpenApprovals}>
            {t('admin.assistant.waiting.open')}
          </Button>
        }
      >
        {t('admin.assistant.waiting.body')}
      </Banner>
    );
  }
  return <Failure step={step} n={n} onRetry={onRetry} />;
}

function Failure({ step, n, onRetry }: Pick<StepRowProps, 'step' | 'n' | 'onRetry'>) {
  const t = useT();
  if (step.state === 'failed' && step.failure) {
    return (
      <Banner
        tone="error"
        title={t('admin.assistant.failed.title')}
        action={
          onRetry ? (
            <Button size="sm" onClick={onRetry} icon="refresh-cw">
              {t('admin.assistant.failed.retry', { n })}
            </Button>
          ) : undefined
        }
      >
        <span style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <span>{step.failure.what}</span>
          <span>{step.failure.todo}</span>
        </span>
      </Banner>
    );
  }
  return null;
}
