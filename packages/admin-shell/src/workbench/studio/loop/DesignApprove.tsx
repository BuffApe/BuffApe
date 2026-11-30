import { useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Button } from '../../../components/Button.tsx';
import { visuallyHidden } from '../../../components/field.tsx';
import { studioCard } from '../../../components/look.ts';
import { captionText } from '../../../components/styles.ts';
import { RightAction } from '../frame/RightAction.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { DesignResult } from './useDesignApproval.ts';

export function DesignApprove({
  label,
  why,
  needsRight,
  onClick,
  result,
  compact,
}: {
  label: string;
  why?: string;
  needsRight?: 'approve';
  onClick?: () => void;
  result?: DesignResult;
  compact?: 'desktop' | 'phone';
}) {
  const t = useT();
  const reasonId = useId();
  const reason = result?.busy ? t('studio.loop.design.approving') : why;
  if (compact) {
    const unavailable = needsRight
      ? t('studio.drawn.needs', { right: t('studio.drawn.right.approve') })
      : reason;
    return (
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <Button
          variant="secondary"
          size="sm"
          icon="shield-check"
          onClick={onClick}
          disabled={!!unavailable}
          loading={result?.busy}
          title={unavailable}
          aria-describedby={unavailable ? reasonId : undefined}
          style={{
            minBlockSize: compact === 'phone' ? 'var(--target)' : 'var(--line-height-body-sm)',
            minInlineSize: 'var(--target)',
            paddingBlock: 0,
            paddingInline: 'var(--space-2)',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </Button>
        {unavailable && (
          <span id={reasonId} style={visuallyHidden}>
            {unavailable}
          </span>
        )}
        {result?.output && (
          <span
            role="status"
            style={{
              ...captionText,
              ...studioCard,
              position: 'absolute',
              insetBlockStart: '100%',
              insetInlineEnd: 0,
              inlineSize: 'max-content',
              maxInlineSize: 'var(--width-margin)',
              padding: 'var(--space-2)',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              zIndex: 1,
            }}
          >
            {result.output}
          </span>
        )}
      </span>
    );
  }
  return (
    <span style={{ display: 'inline-grid', gap: 'var(--space-1)', justifyItems: 'end' }}>
      {needsRight ? (
        <RightAction size="sm" icon="shield-check" needsRight={needsRight}>
          {label}
        </RightAction>
      ) : (
        <ReasonButton
          size="sm"
          icon="shield-check"
          why={reason}
          loading={result?.busy}
          onClick={onClick}
        >
          {label}
        </ReasonButton>
      )}
      {result?.output && (
        <span role="status" style={{ ...captionText, whiteSpace: 'pre-wrap' }}>
          {result.output}
        </span>
      )}
    </span>
  );
}
