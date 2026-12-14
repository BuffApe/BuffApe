import { useT } from '@buffcore/i18n/react';
import { ApprovalSignatures, hasRuleSigners } from './ApprovalSignatures.tsx';
import type { BrandPageProps } from './BrandPage.tsx';
import { DesignApprove } from './DesignApprove.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import { nextReason } from './SaveStep.tsx';
import type { Direction } from './types.ts';

type Props = Omit<BrandPageProps, 'picked'> & { d?: Direction };

export function BrandActions(props: Props) {
  const { d, onPick, sample, onChoose } = props;
  const t = useT();
  const label = t('studio.loop.choice.forMe');
  if (props.approval || props.approvedBy) return <BrandNext {...props} />;
  if (!d && props.inUse) return null;
  if (!d)
    return (
      <ReasonButton
        size="sm"
        variant="ghost"
        icon="sparkles"
        disabled={!onChoose}
        onClick={() => onChoose?.(label)}
      >
        {label}
      </ReasonButton>
    );
  return (
    <>
      <ReasonButton disabled={!onPick} size="sm" variant="ghost" onClick={() => onPick?.()}>
        {t(sample.directions.length === 3 ? 'studio.loop.brand.seeAll' : 'studio.frame.page.brand')}
      </ReasonButton>
      <BrandApprove {...props} d={d} />
      <BrandNext {...props} />
    </>
  );
}

function BrandNext({ approval, approvedBy, onJourneys, level, signatures, needsRight }: Props) {
  const t = useT();
  const label = t('studio.loop.planning.journeys.write');
  return (
    <ReasonButton
      size="sm"
      disabled={!onJourneys}
      why={
        !approval && !approvedBy
          ? t('studio.loop.design.why.brand', {
              approver:
                level === null || hasRuleSigners(signatures) || needsRight
                  ? 'unknown'
                  : level === 'auto'
                    ? 'auto'
                    : 'you',
            })
          : undefined
      }
      onClick={() => onJourneys?.(label)}
    >
      {label}
    </ReasonButton>
  );
}

function BrandApprove(props: Props & { d: Direction }) {
  const t = useT();
  // Approve saves the step itself, so only a turn still writing (or the look not applied) holds it.
  const why =
    props.approvalWhy ??
    (props.approvalPending
      ? t('studio.loop.design.why.applying')
      : nextReason(props.draft && { ...props.draft, save: undefined }, t));
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <DesignApprove
        label={t('studio.loop.brand.approve')}
        why={why}
        needsRight={props.needsRight}
        result={props.approvalResult}
        onClick={props.onApprove && (() => props.onApprove?.(props.d.id))}
      />
      <ApprovalSignatures rule={props.signatures} />
    </div>
  );
}
